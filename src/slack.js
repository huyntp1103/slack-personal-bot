'use strict';

const { WebClient } = require('@slack/web-api');

const slack = new WebClient(process.env.SLACK_BOT_TOKEN);
// User token (xoxp-) needed for search.messages — bot tokens cannot search.
// Required user scope: search:read.
const userClient = new WebClient(process.env.SLACK_USER_TOKEN);

/**
 * Browser-session client for the web-client-only methods (`subscriptions.thread.*`), which reject an
 * `xoxp-` token (`not_allowed_token_type`). Needs `SLACK_WEB_TOKEN` (the `xoxc-…` token) and
 * `SLACK_WEB_COOKIE` (the `d` cookie value) from a logged-in browser session. Built lazily, null when unset.
 */
let webClient;
function getWebClient() {
  const token = process.env.SLACK_WEB_TOKEN;
  const cookie = process.env.SLACK_WEB_COOKIE;
  if (!token || !cookie) return null;
  if (!webClient) {
    const value = cookie.startsWith('d=') ? cookie : `d=${cookie}`;
    webClient = new WebClient(token, { headers: { Cookie: value } });
  }
  return webClient;
}

/**
 * Builds a clickable Slack archive URL for a given channel + thread ts.
 * Returns null if SLACK_WORKSPACE env var is not set.
 *
 * Slack archive URL format: https://<workspace>.slack.com/archives/<channel>/p<ts-without-dot>
 * e.g. ts "1712345678.901234" → "p1712345678901234"
 */
function buildThreadLink(channel, ts) {
  const workspace = process.env.SLACK_WORKSPACE;
  if (!workspace || !channel || !ts) return null;
  return `https://${workspace}.slack.com/archives/${channel}/p${String(ts).replace('.', '')}`;
}

/**
 * Replies to an existing Slack thread.
 * Bot must have chat:write or chat:write.public scope.
 *
 * @param {string} channel - Slack channel ID
 * @param {string} ts - Thread timestamp in dot format (e.g. 1712345678.901234)
 * @param {string} text - also the notification/fallback text when `blocks` is set
 * @param {{notify?: boolean, blocks?: object[]}} [opts] - notify=false suppresses
 *   the "✅ Replied in Slack" preview, for callers that emit their own single
 *   summary instead. The DRY_RUN preview is always emitted — it's the only output
 *   in that mode. `blocks` renders interactive Block Kit content (e.g. the
 *   "Review again" button); `text` stays as the fallback.
 */
async function replyToThread(channel, ts, text, opts = {}) {
  const { notify = true, blocks } = opts;
  const threadLink = buildThreadLink(channel, ts);
  const location = threadLink ?? `Channel: \`${channel}\` Thread: \`${ts}\``;

  if (process.env.DRY_RUN === 'true') {
    await preview(`👉 *Please reply in Slack*\nThread: ${location}\nMessage: ${text}`);
    return;
  }

  if (notify) {
    await preview(`✅ *Replied in Slack*\nThread: ${location}\nMessage: ${text}`);
  }

  try {
    await slack.chat.postMessage({ channel, thread_ts: ts, text, ...(blocks ? { blocks } : {}) });
    console.log(`[Slack] Replied to thread ${ts} in ${channel}`);
  } catch (err) {
    console.log(`[Slack] replyToThread(${channel}, ${ts}) failed:`, err.message);
  }
}

/**
 * Posts a plain message (optionally as a thread reply) and returns its ts. A
 * real post — unlike `replyToThread` it ignores DRY_RUN and emits no preview —
 * meant for my own private channels, where the message *is* the output.
 * Never throws.
 *
 * @param {string} channel
 * @param {string} text
 * @param {{threadTs?: string, blocks?: object[], unfurl?: boolean}} [opts] - `blocks` (Block Kit)
 *   renders instead of `text`, which stays as the notification fallback; `unfurl: false`
 *   posts links as plain links, without Slack's link/media previews
 * @returns {Promise<string|null>} the new message's ts, null when the post failed
 */
async function postToChannel(channel, text, { threadTs, blocks, unfurl } = {}) {
  try {
    const res = await slack.chat.postMessage({
      channel,
      text,
      ...(blocks ? { blocks } : {}),
      ...(threadTs ? { thread_ts: threadTs } : {}),
      ...(unfurl === false ? { unfurl_links: false, unfurl_media: false } : {}),
    });
    return res?.ts ?? null;
  } catch (err) {
    console.log(`[Slack] postToChannel(${channel}) failed:`, err.message);
    return null;
  }
}

/**
 * All messages of a thread, root first (`conversations.replies`).
 *
 * @param {string} channel
 * @param {string} threadTs - the root message's ts
 * @returns {Promise<object[]>} empty when the call failed
 */
async function fetchThreadMessages(channel, threadTs) {
  try {
    const res = await slack.conversations.replies({ channel, ts: threadTs, limit: 1000 });
    return res.messages || [];
  } catch (err) {
    console.log(`[Slack] fetchThreadMessages(${channel}, ${threadTs}) failed:`, err.message);
    return [];
  }
}

/**
 * Fetches a single message by channel + timestamp.
 * Requires channels:history scope.
 *
 * @param {string} channel
 * @param {string} ts
 * @returns {Promise<object|null>}
 */
async function fetchMessage(channel, ts) {
  try {
    const result = await slack.conversations.history({
      channel,
      latest: ts,
      limit: 1,
      inclusive: true,
    });
    return result.messages?.[0] ?? null;
  } catch (err) {
    console.log(`[Slack] fetchMessage(${channel}, ${ts}) failed:`, err.message);
    return null;
  }
}

/**
 * Fetches one thread reply by its own timestamp. `fetchMessage` can't do this —
 * `conversations.history` only lists top-level messages, so for a reply it
 * returns the nearest root instead. `conversations.replies` accepts a reply's
 * ts; the result is matched on `ts` so a thread listing starting at the root
 * can't be mistaken for the reply.
 *
 * @param {string} channel
 * @param {string} ts - the reply's own timestamp
 * @returns {Promise<object|null>} null when not found or the call failed
 */
async function fetchThreadReply(channel, ts) {
  try {
    const result = await slack.conversations.replies({ channel, ts, limit: 1000 });
    return (result.messages || []).find(m => m.ts === ts) ?? null;
  } catch (err) {
    console.log(`[Slack] fetchThreadReply(${channel}, ${ts}) failed:`, err.message);
    return null;
  }
}

/**
 * Searches all of the user's accessible Slack content (public + private channels,
 * DMs, group DMs) using the user-token search.messages API. Paginates internally.
 *
 * Each match has shape: { text, ts, user, channel: { id, name, is_private, is_im, ... } }
 *
 * @param {string} query - Slack search modifier string, e.g. "from:<@U123> on:2026-05-09"
 * @returns {Promise<Array<object>>}
 */
async function searchMyMessages(query) {
  const matches = [];
  let page = 1;
  let totalPages = 1;
  try {
    do {
      const res = await userClient.search.messages({
        query,
        count: 100,
        sort: 'timestamp',
        sort_dir: 'desc',
        page,
      });
      const got = res.messages?.matches || [];
      matches.push(...got);
      totalPages = res.messages?.paging?.pages || 1;
      page++;
    } while (page <= totalPages && page <= 50); // safety cap: 50 pages × 100 = 5000 messages
  } catch (err) {
    console.log('[Slack] searchMyMessages failed:', err.message);
  }
  return matches;
}

/**
 * Posts a preview message to terminal and SLACK_BOT_PRIVATE_CHANNEL_REVIEW_CODE (if configured).
 * Always runs regardless of DRY_RUN, so you can audit actions before/while they execute.
 *
 * @param {string} text
 */
async function preview(text, opts = {}) {
  const { tag = true } = opts;
  const userId = process.env.MY_SLACK_USER_ID;
  const finalText = tag && userId ? `${text}\n<@${userId}>` : text;

  console.log(`[PREVIEW] ${finalText}`);

  const channel = process.env.SLACK_BOT_PRIVATE_CHANNEL_REVIEW_CODE;
  if (!channel) return;

  try {
    await slack.chat.postMessage({ channel, text: finalText });
  } catch (err) {
    console.log(`[PREVIEW] post failed:`, err.message);
  }
}

/**
 * Adds an emoji reaction to a Slack message — used to mark the original message
 * (the one with the PR link) once the bot approves that PR on GitHub.
 * Bot must have the reactions:write scope.
 *
 * @param {string} channel
 * @param {string} ts - message timestamp in dot format
 * @param {string} emoji - reaction name without colons, e.g. 'white_check_mark'
 * @returns {Promise<{ok: boolean, error?: string}>} ok=true once Slack accepted
 *   it (or it was already there) — callers use this to surface a failure
 *   instead of it silently vanishing into server logs no one is watching.
 */
async function reactToMessage(channel, ts, emoji) {
  if (process.env.DRY_RUN === 'true') {
    await preview(`👉 *Please react :${emoji}: to this message*\nChannel: \`${channel}\` Thread: \`${ts}\``);
    return { ok: true };
  }

  try {
    await slack.reactions.add({ channel, timestamp: ts, name: emoji });
    console.log(`[Slack] Reacted :${emoji}: to ${ts} in ${channel}`);
    return { ok: true };
  } catch (err) {
    // Someone (or a prior run) already put this reaction there — not worth surfacing.
    if (err.data?.error === 'already_reacted') return { ok: true };
    console.log(`[Slack] reactToMessage(${channel}, ${ts}, ${emoji}) failed:`, err.message);
    return { ok: false, error: err.data?.error || err.message };
  }
}

const RATE_LIMIT_RETRIES = 3; // waits of the server's retry-after, per call, before the scan gives up
const MAX_RATE_LIMIT_WAIT_SECONDS = 30; // a longer retry-after is not waited out inside a slash command
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Calls `fn`, waiting out a short Slack rate limit (a few times) before letting the error through. */
async function withRateLimitRetry(fn) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const wait = err.retryAfter || 1;
      if (err.code !== 'slack_webapi_rate_limited_error' || attempt >= RATE_LIMIT_RETRIES || wait > MAX_RATE_LIMIT_WAIT_SECONDS) throw err;
      console.log(`[Slack] rate limited — waiting ${wait}s (retry ${attempt + 1}/${RATE_LIMIT_RETRIES})`);
      await sleep(wait * 1000);
    }
  }
}

/** Does message `m` come from one of the ids (a user `U…`/`W…`, bot `B…` or app `A…` id)? */
function isFromAgent(m, agentIds) {
  return [m.user, m.bot_id, m.app_id, m.bot_profile?.app_id].some(id => id && agentIds.includes(id));
}

/**
 * `/clear-notification` — marks a conversation read (user token), up to its newest message, when
 * **at least one** unread message in it was written by one of `agentIds` (users, bots, apps/agents).
 * Slack can only move a whole conversation's read cursor, so anyone else's unread messages in that
 * conversation are marked read too. Conversations with none of the ids' messages are left alone.
 * Mark-as-read only: Slack has no API to clear Activity entries. Thread replies aren't looked at.
 * Needs user scopes `channels|groups|im|mpim:read`, `:history` and `:write`.
 *
 * @param {string[]} agentIds
 * @returns {Promise<{checked: number, marked: number, skipped: number, failed: number, rateLimited: number}>}
 *   `rateLimited` is the retry-after (seconds) when the scan stopped on a rate limit, else 0.
 */
async function markAgentMessagesRead(agentIds) {
  const result = { checked: 0, marked: 0, skipped: 0, failed: 0, rateLimited: 0 };
  const unmatched = new Map(); // sender description → unread messages, from skipped conversations
  if (!agentIds || agentIds.length === 0) return result;

  const candidates = (await unreadConversationsFromCounts()) ?? (await unreadConversationsFromInfo(result));
  if (!candidates) return result;
  console.log(`[clear-notification] ${candidates.length} conversation(s) to look at; agent ids: ${agentIds.join(', ')}`);

  for (const { id, lastRead, known } of candidates) {
    if (result.rateLimited) break;
    try {
      // A never-read `0000…` cursor on a channel whose unread state is only a guess would sweep the
      // channel's whole history — skip it. DMs with a reported unread count are fine.
      if (!known && (!lastRead || /^0+(\.0+)?$/.test(lastRead))) continue;

      const res = await withRateLimitRetry(() => userClient.conversations.history({ channel: id, oldest: lastRead || '0', limit: 200 }));
      const unread = res.messages || [];
      if (!known && unread.length === 0) continue;
      result.checked++;
      const senders = unread.map(m => [m.user, m.bot_id, m.app_id, m.bot_profile?.app_id].filter(Boolean).join('/') || '?');
      console.log(`[clear-notification] ${id}: last_read=${lastRead}, fetched ${unread.length} message(s) from [${senders.join(', ')}], has_more=${!!res.has_more}`);
      if (unread.length === 0 || !unread.some(m => isFromAgent(m, agentIds))) {
        console.log(`[clear-notification] ${id}: skipped (${unread.length === 0 ? 'no messages after last_read — unread is probably thread replies' : 'none of the unread messages is from the listed ids'})`);
        for (const m of unread) {
          const who = `${[m.user, m.bot_id, m.app_id, m.bot_profile?.app_id].filter(Boolean).join('/') || '?'} ${m.bot_profile?.name || m.username || ''}`.trim();
          unmatched.set(who, (unmatched.get(who) || 0) + 1);
        }
        result.skipped++;
        continue;
      }
      const newest = unread.reduce((a, m) => (Number(m.ts) > Number(a) ? m.ts : a), unread[0].ts);
      await withRateLimitRetry(() => userClient.conversations.mark({ channel: id, ts: newest }));
      result.marked++;
      console.log(`[clear-notification] ${id}: marked read up to ${newest}`);
    } catch (err) {
      if (err.code === 'slack_webapi_rate_limited_error') {
        result.rateLimited = err.retryAfter || 1;
        break;
      }
      console.log(`[Slack] markAgentMessagesRead(${id}) failed:`, err.message);
      if (err.data?.error !== 'channel_not_found') result.failed++; // e.g. a closed/deactivated DM
    }
  }
  const top = [...unmatched].sort((a, b) => b[1] - a[1]).slice(0, 20);
  if (top.length) console.log(`[clear-notification] senders of unread messages in skipped conversations (none match ${agentIds.join(', ')}):\n${top.map(([who, n]) => `  ${n}× ${who}`).join('\n')}`);
  return result;
}

/**
 * Fast path: one `client.counts` call (the web-client method the Slack app draws its sidebar from;
 * undocumented, needs the browser-session client) gives every channel/DM/group DM with its
 * `has_unreads` and `last_read`. Returns the unread ones as `{ id, lastRead, known }` (`known` —
 * Slack says it's unread), or null when the session client is unset or the call/shape fails, so the
 * caller falls back to `unreadConversationsFromInfo`.
 */
async function unreadConversationsFromCounts() {
  const client = getWebClient();
  if (!client) return null;
  try {
    const res = await withRateLimitRetry(() => client.apiCall('client.counts', {}));
    const groups = ['channels', 'mpims', 'ims'].filter(k => Array.isArray(res[k]));
    if (groups.length === 0) {
      console.log(`[clear-notification] client.counts: unexpected response (keys: ${Object.keys(res).join(', ')}) — falling back to conversations.info`);
      return null;
    }
    const all = groups.flatMap(k => res[k]);
    const unread = all.filter(c => c && c.id && (c.has_unreads || c.mention_count > 0));
    console.log(`[clear-notification] client.counts: ${all.length} conversation(s), ${unread.length} unread (keys: ${Object.keys(res).join(', ')}; first item keys: ${all[0] ? Object.keys(all[0]).join(', ') : '-'})`);
    return unread.map(c => ({ id: c.id, lastRead: c.last_read, known: true }));
  } catch (err) {
    console.log('[clear-notification] client.counts failed — falling back to conversations.info:', err.data?.error || err.message);
    return null;
  }
}

/**
 * Slow path (no browser session, or `client.counts` failed): list my conversations and ask
 * `conversations.info` for each (~50/min). DMs report `unread_count_display`; for channels a user
 * token leaves it undefined, so those become `known: false` candidates judged by their history.
 * Returns null when even the listing failed (recorded in `result`).
 */
async function unreadConversationsFromInfo(result) {
  const channels = [];
  let cursor;
  try {
    do {
      const res = await withRateLimitRetry(() => userClient.users.conversations({
        types: 'public_channel,private_channel,mpim,im',
        exclude_archived: true,
        limit: 200,
        cursor,
      }));
      channels.push(...(res.channels || []));
      cursor = res.response_metadata?.next_cursor || undefined;
    } while (cursor);
  } catch (err) {
    console.log('[Slack] markAgentMessagesRead: listing conversations failed:', err.message);
    if (err.code === 'slack_webapi_rate_limited_error') result.rateLimited = err.retryAfter || 1;
    else result.failed++;
    return null;
  }

  const candidates = [];
  for (const { id } of channels) {
    try {
      const { channel } = await withRateLimitRetry(() => userClient.conversations.info({ channel: id }));
      const count = channel?.unread_count_display;
      if (!channel || count === 0) continue;
      candidates.push({ id, lastRead: channel.last_read, known: count > 0 });
    } catch (err) {
      if (err.code === 'slack_webapi_rate_limited_error') {
        result.rateLimited = err.retryAfter || 1;
        break;
      }
      console.log(`[Slack] markAgentMessagesRead(${id}) failed:`, err.message);
      if (err.data?.error !== 'channel_not_found') result.failed++;
    }
  }
  return candidates;
}

const MAX_THREAD_PAGES = 50; // getView returns ~10 threads a page → up to ~500 followed threads per run

/**
 * Thread half of `/clear-notification`: Activity also counts unread thread replies, which a
 * conversation's read cursor doesn't cover. Uses Slack's web-client methods (undocumented; they
 * reject `xoxp-` tokens) through `getWebClient()`: `subscriptions.thread.getView` lists the threads
 * I follow with their unread replies, ~10 per page whatever `limit` says, newest first;
 * `subscriptions.thread.mark` moves one thread's read cursor. Pages with
 * `response_metadata.next_cursor`, else re-asks for the top page (`max_ts` is not a cursor — it tracks "now", so re-asking with
 * it only returns the same top threads). A thread is marked read when at least one unread reply is
 * from `agentIds`. Stops when there is no cursor / `has_more` is false, a page brings no thread not
 * seen yet, or MAX_THREAD_PAGES.
 *
 * @returns {Promise<{checked: number, marked: number, skipped: number, failed: number, error: string|null}>}
 */
async function markAgentThreadsRead(agentIds) {
  const result = { checked: 0, marked: 0, skipped: 0, failed: 0, error: null };
  if (!agentIds || agentIds.length === 0) return result;

  const client = getWebClient();
  if (!client) {
    result.error = 'SLACK_WEB_TOKEN / SLACK_WEB_COOKIE not set';
    return result;
  }

  const seen = new Set();
  let cursor;
  for (let page = 1; page <= MAX_THREAD_PAGES; page++) {
    let view;
    try {
      view = await withRateLimitRetry(() => client.apiCall('subscriptions.thread.getView', cursor ? { limit: 50, cursor } : { limit: 50 }));
    } catch (err) {
      console.log(`[clear-notification] threads: getView (page ${page}) failed:`, err.data?.error || err.message);
      result.error = err.data?.error || err.message;
      return result;
    }
    const threads = view.threads || [];
    let fresh = 0;
    for (const t of threads) {
      const root = t.root_msg || {};
      const channel = root.channel || t.channel_id || t.channel;
      const threadTs = root.thread_ts || root.ts;
      const key = `${channel}/${threadTs}`;
      if (seen.has(key)) continue;
      seen.add(key);
      fresh++;
      await handleThread(client, t, channel, threadTs, agentIds, result);
    }
    const next = view.response_metadata?.next_cursor || '';
    console.log(`[clear-notification] threads: page ${page} — ${threads.length} thread(s), ${fresh} new, has_more=${!!view.has_more}, next_cursor=${next ? `${next.slice(0, 24)}…` : '-'}, response_metadata=${JSON.stringify(view.response_metadata || {}).slice(0, 200)}`);
    // No cursor → ask for the top page again: marked threads drop out of it, so it still moves on
    // until only threads that aren't from the listed ids are left (then a page brings nothing new).
    if (!view.has_more || fresh === 0 || (next && next === cursor)) break;
    cursor = next || undefined;
  }
  return result;
}

/** One followed thread of `markAgentThreadsRead`: mark it read when an unread reply is from `agentIds`. */
async function handleThread(client, t, channel, threadTs, agentIds, result) {
  const unread = t.unread_replies || [];
  if (!channel || !threadTs || unread.length === 0) return;
  result.checked++;
  const senders = unread.map(m => [m.user, m.bot_id, m.app_id, m.bot_profile?.app_id].filter(Boolean).join('/') || '?');
  console.log(`[clear-notification] thread ${channel}/${threadTs}: ${unread.length} unread reply(ies) from [${senders.join(', ')}]`);
  if (!unread.some(m => isFromAgent(m, agentIds))) {
    result.skipped++;
    return;
  }
  const newest = unread.reduce((a, m) => (Number(m.ts) > Number(a) ? m.ts : a), unread[0].ts);
  try {
    await withRateLimitRetry(() => client.apiCall('subscriptions.thread.mark', { channel, thread_ts: threadTs, ts: newest }));
    result.marked++;
    console.log(`[clear-notification] thread ${channel}/${threadTs}: marked read up to ${newest}`);
  } catch (err) {
    console.log(`[clear-notification] thread ${channel}/${threadTs}: mark failed:`, err.data?.error || err.message);
    result.failed++;
    result.error = err.data?.error || err.message;
  }
}

/**
 * Deletes the bot's own messages — top-level and thread replies — in a channel — used by `/clear-message`
 * to empty one of the SLACK_BOT_PRIVATE_CHANNEL* channels. `day` (YYYY-MM-DD, Asia/Bangkok) limits it to
 * that day; null clears everything. Messages not posted by a bot are skipped
 * (Slack would refuse them anyway). Paginates conversations.history, and conversations.replies for threads.
 *
 * @returns {Promise<{deleted: number, failed: number}>}
 */
async function clearChannelHistory(channel, day) {
  const range = {};
  if (day) {
    range.oldest = String(new Date(`${day}T00:00:00+07:00`).getTime() / 1000);
    range.latest = String(new Date(`${day}T23:59:59.999+07:00`).getTime() / 1000);
    range.inclusive = true;
  }

  const roots = [];
  let cursor;
  try {
    do {
      const res = await slack.conversations.history({ channel, limit: 200, cursor, ...range });
      roots.push(...(res.messages || []));
      cursor = res.response_metadata?.next_cursor || undefined;
    } while (cursor);
  } catch (err) {
    console.log(`[Slack] clearChannelHistory(${channel}) history failed:`, err.message);
  }

  // Thread replies first, then the roots they hang off.
  const timestamps = [];
  for (const root of roots) {
    if (root.reply_count > 0) {
      let replyCursor;
      try {
        do {
          const res = await slack.conversations.replies({ channel, ts: root.ts, limit: 200, cursor: replyCursor });
          for (const m of res.messages || []) {
            if (m.ts !== root.ts && m.bot_id) timestamps.push(m.ts);
          }
          replyCursor = res.response_metadata?.next_cursor || undefined;
        } while (replyCursor);
      } catch (err) {
        console.log(`[Slack] clearChannelHistory(${channel}) replies of ${root.ts} failed:`, err.message);
      }
    }
  }
  for (const root of roots) {
    if (root.bot_id) timestamps.push(root.ts);
  }

  let deleted = 0;
  let failed = 0;
  for (const ts of timestamps) {
    const result = await deleteMessage(channel, ts);
    if (result.ok) deleted++;
    else failed++;
  }
  return { deleted, failed };
}

/**
 * Deletes a message the bot posted — used to clean up the "Starting code
 * review..." status message once the review completes. Bot must have
 * chat:write scope; Slack only allows deleting messages the bot itself sent.
 * Respects DRY_RUN the same way `replyToThread`/`reactToMessage` do: previewed
 * instead of deleted for real.
 *
 * @param {string} channel
 * @param {string} ts - message timestamp in dot format
 * @param {{ignoreDryRun?: boolean}} [opts] - delete for real even under DRY_RUN,
 *   for my own private channels where `postToChannel` also posts for real
 * @returns {Promise<{ok: boolean, error?: string}>}
 */
async function deleteMessage(channel, ts, { ignoreDryRun = false } = {}) {
  if (process.env.DRY_RUN === 'true' && !ignoreDryRun) {
    await preview(`👉 *Please delete this message*\nChannel: \`${channel}\` Thread: \`${ts}\``);
    return { ok: true };
  }

  try {
    await slack.chat.delete({ channel, ts });
    console.log(`[Slack] Deleted message ${ts} in ${channel}`);
    return { ok: true };
  } catch (err) {
    console.log(`[Slack] deleteMessage(${channel}, ${ts}) failed:`, err.message);
    return { ok: false, error: err.data?.error || err.message };
  }
}

/**
 * Deletes one message whoever wrote it: tries the bot token first (works for the
 * bot's own messages), then the user token (works for mine, needs the
 * `chat:write` user scope). Ignores DRY_RUN — the trigger is an explicit 🗑️.
 *
 * @param {string} channel
 * @param {string} ts
 * @returns {Promise<{ok: boolean, error?: string}>}
 */
async function deleteAnyMessage(channel, ts) {
  try {
    await slack.chat.delete({ channel, ts });
    return { ok: true };
  } catch (botErr) {
    try {
      await userClient.chat.delete({ channel, ts });
      return { ok: true };
    } catch (userErr) {
      const error = userErr.data?.error || userErr.message;
      console.log(`[Slack] deleteAnyMessage(${channel}, ${ts}) failed:`, error);
      return { ok: false, error };
    }
  }
}

/**
 * Deletes a whole thread — every reply, then the root — for real (ignores
 * DRY_RUN; meant for my own private channels). The bot's own messages go
 * through the bot token; anyone else's (my hints) need the user token, which
 * only works with the `chat:write` user scope. Best-effort: a message that
 * can't be deleted is counted, not thrown.
 *
 * @param {string} channel
 * @param {string} threadTs - the root message's ts
 * @returns {Promise<{deleted: number, failed: number}>}
 */
async function deleteThread(channel, threadTs) {
  const messages = await fetchThreadMessages(channel, threadTs);
  // Root last, so a half-finished sweep still leaves a thread to retry from.
  const ordered = [...messages.filter(m => m.ts !== threadTs), ...messages.filter(m => m.ts === threadTs)];
  if (!ordered.length) ordered.push({ ts: threadTs, bot_id: 'unknown' });

  let deleted = 0;
  let failed = 0;
  for (const m of ordered) {
    try {
      await (m.bot_id ? slack : userClient).chat.delete({ channel, ts: m.ts });
      deleted++;
    } catch (err) {
      failed++;
      console.log(`[Slack] deleteThread(${channel}) couldn't delete ${m.ts}:`, err.data?.error || err.message);
    }
  }
  return { deleted, failed };
}

/**
 * Sweeps a thread and deletes every "Starting code review for PR #<n>..."
 * message it finds, not just one — a thread can carry more than one if the PR
 * was reviewed multiple times (e.g. via the "Review again" button), a run
 * crashed before it ever got to clean up after itself, or messages predate
 * this cleanup existing at all. Matches on the exact bot-generated text.
 * Best-effort: a failed fetch or an individual delete failure is logged, not
 * thrown.
 *
 * @param {string} channel
 * @param {string} threadTs
 * @param {string} [prNumber] - scope deletion to just this PR's starting
 *   message (another PR's starting message in the same thread — a message can
 *   link several — is then left alone). Omit to match any PR number, e.g. for
 *   a manual whole-thread cleanup.
 * @returns {Promise<number>} how many messages were actually deleted
 */
async function deleteStartingReviewMessages(channel, threadTs, prNumber) {
  const pattern = prNumber
    ? new RegExp(`^Starting code review for PR #${prNumber}\\. Will post results here shortly\\.$`)
    // Whole-thread sweep: a cancelled run leaves its "❌ Review of PR #<n>
    // cancelled by <@user>." notice behind too, so that goes with it.
    : /^(Starting code review for PR #\d+\. Will post results here shortly\.|(?:❌|:x:) Review of PR #\d+ cancelled by <@[A-Z0-9]+(?:\|[^>]*)?>\.)$/;

  let messages;
  try {
    const res = await slack.conversations.replies({ channel, ts: threadTs, limit: 1000 });
    messages = res.messages || [];
  } catch (err) {
    console.log(`[Slack] deleteStartingReviewMessages(${channel}, ${threadTs}) failed to fetch replies:`, err.message);
    return 0;
  }

  const targets = messages.filter(m => pattern.test(m.text || ''));
  let deleted = 0;
  for (const m of targets) {
    const result = await deleteMessage(channel, m.ts);
    if (result.ok) deleted++;
  }
  return deleted;
}

/**
 * Posts an ephemeral reply to a Slack interaction's `response_url` — visible only
 * to the person who clicked, and never added to the thread. Used to tell a
 * teammate why their "Review again" click didn't start a run.
 *
 * @param {string} responseUrl - payload.response_url from the interaction
 * @param {string} text
 * @returns {Promise<boolean>} true when Slack accepted it
 */
async function respondEphemeral(responseUrl, text) {
  if (!responseUrl) return false;
  try {
    const res = await fetch(responseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ response_type: 'ephemeral', replace_original: false, text }),
    });
    if (!res.ok) {
      console.log(`[Slack] respondEphemeral failed: ${res.status}`);
      return false;
    }
    return true;
  } catch (err) {
    console.log('[Slack] respondEphemeral error:', err.message);
    return false;
  }
}

/**
 * Replaces the message a Block Kit button lives on, via the interaction's
 * `response_url` — used to swap a completion reply's buttons for a final status
 * line once someone has acted on it, so the buttons can't be pressed twice.
 * Without `blocks` the old ones are dropped (text only); pass `blocks` to keep
 * rich formatting, since plain `text` collapses line breaks into one paragraph.
 *
 * @param {string} responseUrl - payload.response_url from the interaction
 * @param {string} text - the full replacement message (also the notification fallback)
 * @param {{blocks?: object[], unfurl?: boolean}} [opts] - `unfurl: false` keeps links free of previews
 * @returns {Promise<boolean>} true when Slack accepted it (response_urls expire after 30 min)
 */
async function replaceOriginal(responseUrl, text, { blocks, unfurl } = {}) {
  if (!responseUrl) return false;
  try {
    const res = await fetch(responseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        replace_original: true,
        text,
        ...(blocks ? { blocks } : {}),
        ...(unfurl === false ? { unfurl_links: false, unfurl_media: false } : {}),
      }),
    });
    if (!res.ok) {
      console.log(`[Slack] replaceOriginal failed: ${res.status}`);
      return false;
    }
    return true;
  } catch (err) {
    console.log('[Slack] replaceOriginal error:', err.message);
    return false;
  }
}

let botUserId = null;

/**
 * The bot's own Slack user ID (what `<@U...>` mentions of the bot contain).
 * SLACK_BOT_USER_ID wins; otherwise `auth.test` is asked once and remembered.
 * A failed lookup is not cached, so the next message retries.
 *
 * @returns {Promise<string|null>}
 */
async function getBotUserId() {
  const fromEnv = (process.env.SLACK_BOT_USER_ID || '').trim();
  if (fromEnv) return fromEnv;
  if (botUserId) return botUserId;
  try {
    const res = await slack.auth.test();
    botUserId = res?.user_id ?? null;
  } catch (err) {
    console.log('[Slack] getBotUserId failed:', err.message);
  }
  return botUserId;
}

/**
 * Uploads a text file into a thread (`files.uploadV2`; needs the `files:write`
 * bot scope). Never throws.
 *
 * @param {string} channel
 * @param {string} threadTs
 * @param {{filename: string, content: string, title?: string, comment?: string}} file
 * @returns {Promise<{ok: boolean, error?: string}>}
 */
async function uploadFileToThread(channel, threadTs, { filename, content, title, comment }) {
  try {
    await slack.filesUploadV2({
      channel_id: channel,
      thread_ts: threadTs,
      filename,
      title: title || filename,
      file: Buffer.from(content, 'utf8'),
      ...(comment ? { initial_comment: comment } : {}),
    });
    return { ok: true };
  } catch (err) {
    const error = err.data?.error || err.message;
    console.log(`[Slack] uploadFileToThread(${channel}) failed:`, error);
    return { ok: false, error };
  }
}

module.exports = {
  replyToThread,
  fetchMessage,
  fetchThreadReply,
  preview,
  reactToMessage,
  deleteMessage,
  deleteAnyMessage,
  clearChannelHistory,
  markAgentMessagesRead,
  markAgentThreadsRead,
  deleteStartingReviewMessages,
  deleteThread,
  searchMyMessages,
  buildThreadLink,
  respondEphemeral,
  postToChannel,
  fetchThreadMessages,
  replaceOriginal,
  getBotUserId,
  uploadFileToThread,
};
