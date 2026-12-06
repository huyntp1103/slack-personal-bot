'use strict';

jest.mock('../src/jira', () => ({
  transitionIssue: jest.fn(),
  addComment: jest.fn(),
  getIssue: jest.fn(),
  getIssueSummary: jest.fn(),
}));
jest.mock('../src/slack', () => ({
  replyToThread: jest.fn(),
  fetchMessage: jest.fn(),
  preview: jest.fn(),
  searchMyMessages: jest.fn(),
  buildThreadLink: jest.fn(),
  respondEphemeral: jest.fn(),
  postToChannel: jest.fn(),
  fetchThreadMessages: jest.fn(),
  replaceOriginal: jest.fn(),
  reactToMessage: jest.fn(),
  deleteMessage: jest.fn(),
  deleteAnyMessage: jest.fn(),
  fetchThreadReply: jest.fn(),
  deleteStartingReviewMessages: jest.fn(),
  clearChannelHistory: jest.fn(),
  markAgentMessagesRead: jest.fn(),
  markAgentThreadsRead: jest.fn(),
  deleteThread: jest.fn(),
  getBotUserId: jest.fn(),
  uploadFileToThread: jest.fn(),
}));
jest.mock('../src/github', () => ({
  fetchPrData: jest.fn(),
  fetchPrTitle: jest.fn(),
  fetchPrCommits: jest.fn(),
  approvePr: jest.fn(),
}));
jest.mock('../src/clientReport', () => ({
  ...jest.requireActual('../src/clientReport'),
  runClientReport: jest.fn(),
  cancelClientReport: jest.fn(),
  deleteClientReportNote: jest.fn(),
}));
jest.mock('../src/squad', () => ({
  ...jest.requireActual('../src/squad'),
  runSquadQuestion: jest.fn(),
  runSquadExport: jest.fn(),
  squadSkipReason: jest.fn(),
  saveSquadExport: jest.fn(),
  deleteSquadExport: jest.fn(),
}));
jest.mock('../src/techBlog', () => ({
  ...jest.requireActual('../src/techBlog'),
  runTechBlogScan: jest.fn(),
  runReadTechBlog: jest.fn(),
}));
jest.mock('../src/prFollowUp', () => ({
  runPrFollowUp: jest.fn(),
  followUpSkipReason: jest.fn(),
}));
jest.mock('../src/review', () => ({
  runPrReview: jest.fn(),
  reviewSkipReason: jest.fn(),
  cancelReview: jest.fn(),
}));

const { clearChannelHistory, markAgentMessagesRead, markAgentThreadsRead, deleteThread } = require('../src/slack');
const { deleteClientReportNote } = require('../src/clientReport');
const { transitionIssue, addComment, getIssue, getIssueSummary } = require('../src/jira');
const { fetchMessage, searchMyMessages, preview, replyToThread, buildThreadLink, respondEphemeral, replaceOriginal, reactToMessage, deleteMessage, deleteAnyMessage, fetchThreadReply, deleteStartingReviewMessages } = require('../src/slack');
const { fetchPrData, fetchPrTitle, fetchPrCommits, approvePr } = require('../src/github');
const { runPrReview, reviewSkipReason, cancelReview } = require('../src/review');
const { runPrFollowUp, followUpSkipReason } = require('../src/prFollowUp');
const { runClientReport, cancelClientReport } = require('../src/clientReport');
const { runTechBlogScan, runReadTechBlog } = require('../src/techBlog');
const { getBotUserId, uploadFileToThread } = require('../src/slack');
const { runSquadQuestion, runSquadExport, squadSkipReason, saveSquadExport, deleteSquadExport } = require('../src/squad');
const { postToChannel, fetchThreadMessages } = require('../src/slack');

process.env.MY_SLACK_USER_ID = 'U093ZDNQJF3';
process.env.SLACK_REVIEW_CODE_CHANNEL = 'C05F65TBB9P';
process.env.SLACK_CLIENT_REPORT_CHANNEL = 'C03H5DCAZ45,C064GEV0D6Z';
process.env.SLACK_BOT_PRIVATE_CHANNEL_CLIENT_REPORT = 'CPRIVATE';
process.env.SLACK_SQUAD_CHANNEL = 'CSQUAD';
process.env.SLACK_SQUAD_ALLOWED_USERS = 'UMATE, UMATE2';
process.env.JIRA_HOST = 'https://everfit.atlassian.net/';
process.env.ID_IN_REVIEW = '41';
process.env.ID_QA_READY = '51';
process.env.SLACK_SIGNING_SECRET = '';
process.env.QA_NOTIFY_DELAY_MINUTES = '15';
process.env.MY_GITHUB_USERNAME = 'huynguyen-everfit';

const request = require('supertest');
const app = require('../src/index');

/**
 * Polls `predicate` on a real timer until it's true. supertest drives a real
 * HTTP round trip (socket connect/write/body-parse), so a fixed number of
 * setImmediate/microtask ticks is not a reliable way to wait for a handler to
 * reach some point mid-flight — it can pass "by luck" without actually
 * exercising the code being tested. Polling on an observable side effect
 * (e.g. a mock's call count) is deterministic regardless of how many ticks
 * the real I/O underneath needs.
 */
function waitUntil(predicate, { timeout = 2000, interval = 5 } = {}) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    (function check() {
      if (predicate()) return resolve();
      if (Date.now() - start > timeout) return reject(new Error('waitUntil: timed out'));
      setTimeout(check, interval);
    })();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  transitionIssue.mockResolvedValue(true);
  addComment.mockResolvedValue(undefined);
  getIssue.mockResolvedValue({ fields: { issuetype: { name: 'Task' }, description: null } });
  fetchPrTitle.mockResolvedValue('feat: UP-69726 some feature');
  fetchPrData.mockResolvedValue({ title: 'feat: UP-69726 some feature', baseBranch: 'develop' });
  fetchPrCommits.mockResolvedValue([]);
  approvePr.mockResolvedValue(true);
  fetchMessage.mockResolvedValue({
    text: '<https://github.com/Everfit-io/everfit-api/pull/16391>',
  });
  searchMyMessages.mockResolvedValue([]);
  preview.mockResolvedValue(undefined);
  getIssueSummary.mockResolvedValue(null);
  respondEphemeral.mockResolvedValue(true);
  replaceOriginal.mockResolvedValue(true);
  reactToMessage.mockResolvedValue({ ok: true });
  deleteStartingReviewMessages.mockResolvedValue(0);
  postToChannel.mockResolvedValue('1800.000001');
  fetchThreadMessages.mockResolvedValue([]);
});

// ─── url_verification ─────────────────────────────────────────────────────────

describe('POST /slack/events — url_verification', () => {
  test('responds with challenge', async () => {
    const res = await request(app)
      .post('/slack/events')
      .send({ type: 'url_verification', challenge: 'abc123' });
    expect(res.status).toBe(200);
    expect(res.body.challenge).toBe('abc123');
  });
});

// ─── handleReviewMessage ──────────────────────────────────────────────────────

function reviewMessagePayload(overrides = {}) {
  return {
    type: 'event_callback',
    event: {
      type: 'message',
      user: 'U093ZDNQJF3',
      channel: 'C05F65TBB9P',
      text: '<https://github.com/Everfit-io/everfit-api/pull/16391>',
      ts: '1712345678.901234',
      ...overrides,
    },
  };
}

describe('handleReviewMessage', () => {
  test('transitions to In Review when valid message', async () => {
    await request(app).post('/slack/events').send(reviewMessagePayload());
    expect(transitionIssue).toHaveBeenCalledWith('UP-69726', '41');
  });

  test('ignores messages from other users', async () => {
    await request(app).post('/slack/events').send(reviewMessagePayload({ user: 'UOTHER' }));
    expect(transitionIssue).not.toHaveBeenCalled();
  });

  test('ignores messages from other channels', async () => {
    await request(app).post('/slack/events').send(reviewMessagePayload({ channel: 'COTHER' }));
    expect(transitionIssue).not.toHaveBeenCalled();
  });

  test('ignores thread replies', async () => {
    await request(app).post('/slack/events').send(
      reviewMessagePayload({ ts: '111.222', thread_ts: '111.000' })
    );
    expect(transitionIssue).not.toHaveBeenCalled();
  });

  test('ignores messages without a GitHub PR link', async () => {
    await request(app).post('/slack/events').send(
      reviewMessagePayload({ text: 'just a regular message' })
    );
    expect(transitionIssue).not.toHaveBeenCalled();
  });

  test('extracts Jira key from PR title when not in message text', async () => {
    fetchPrTitle.mockResolvedValue('feat: UP-99999 some feature');
    await request(app).post('/slack/events').send(
      reviewMessagePayload({ text: '<https://github.com/Everfit-io/everfit-api/pull/16391>' })
    );
    expect(transitionIssue).toHaveBeenCalledWith('UP-99999', '41');
  });

  test('does nothing when no Jira key is found in the message or the PR title', async () => {
    fetchPrTitle.mockResolvedValue('chore: cleanup dependencies');
    await request(app).post('/slack/events').send(
      reviewMessagePayload({ text: '<https://github.com/Everfit-io/everfit-api/pull/16391>' })
    );
    expect(transitionIssue).not.toHaveBeenCalled();
  });
});

// ─── POST /slack/events — signature verification ───────────────────────────────
//
// Every other describe block in this file runs with SLACK_SIGNING_SECRET=''
// (dev mode — verification skipped), so the actual HMAC check in
// verifySlackSignature() needs its own coverage with a real secret configured.

describe('POST /slack/events — signature verification', () => {
  const crypto = require('crypto');
  const SECRET = 'test-signing-secret';

  afterEach(() => {
    process.env.SLACK_SIGNING_SECRET = '';
  });

  function sign(rawBody, timestamp) {
    return 'v0=' + crypto.createHmac('sha256', SECRET).update(`v0:${timestamp}:${rawBody}`).digest('hex');
  }

  test('accepts a correctly signed request and processes the event', async () => {
    process.env.SLACK_SIGNING_SECRET = SECRET;
    const raw = JSON.stringify(reviewMessagePayload());
    const timestamp = String(Math.floor(Date.now() / 1000));

    await request(app)
      .post('/slack/events')
      .set('Content-Type', 'application/json')
      .set('x-slack-request-timestamp', timestamp)
      .set('x-slack-signature', sign(raw, timestamp))
      .send(raw);

    expect(transitionIssue).toHaveBeenCalledWith('UP-69726', '41');
  });

  test('ignores a request with an incorrect signature', async () => {
    process.env.SLACK_SIGNING_SECRET = SECRET;
    const raw = JSON.stringify(reviewMessagePayload());
    const timestamp = String(Math.floor(Date.now() / 1000));

    await request(app)
      .post('/slack/events')
      .set('Content-Type', 'application/json')
      .set('x-slack-request-timestamp', timestamp)
      .set('x-slack-signature', 'v0=' + '0'.repeat(64))
      .send(raw);

    expect(transitionIssue).not.toHaveBeenCalled();
  });

  test('ignores a request missing the signature headers', async () => {
    process.env.SLACK_SIGNING_SECRET = SECRET;
    await request(app).post('/slack/events').send(reviewMessagePayload());
    expect(transitionIssue).not.toHaveBeenCalled();
  });

  test('ignores a replayed request older than 5 minutes', async () => {
    process.env.SLACK_SIGNING_SECRET = SECRET;
    const raw = JSON.stringify(reviewMessagePayload());
    const staleTimestamp = String(Math.floor(Date.now() / 1000) - 400);

    await request(app)
      .post('/slack/events')
      .set('Content-Type', 'application/json')
      .set('x-slack-request-timestamp', staleTimestamp)
      .set('x-slack-signature', sign(raw, staleTimestamp))
      .send(raw);

    expect(transitionIssue).not.toHaveBeenCalled();
  });

  test('skips verification entirely when SLACK_SIGNING_SECRET is unset (dev mode)', async () => {
    process.env.SLACK_SIGNING_SECRET = '';
    await request(app).post('/slack/events').send(reviewMessagePayload());
    expect(transitionIssue).toHaveBeenCalledWith('UP-69726', '41');
  });

  test('always skips retried deliveries regardless of signature validity', async () => {
    process.env.SLACK_SIGNING_SECRET = SECRET;
    await request(app)
      .post('/slack/events')
      .set('x-slack-retry-num', '1')
      .send(reviewMessagePayload());
    expect(transitionIssue).not.toHaveBeenCalled();
  });
});

// ─── handleReactionAdded ──────────────────────────────────────────────────────

function reactionPayload(overrides = {}) {
  return {
    type: 'event_callback',
    event: {
      type: 'reaction_added',
      user: 'U093ZDNQJF3',
      reaction: 'white_check_mark',
      item_user: 'U093ZDNQJF3', // my own message → routes to QA Ready flow
      item: {
        type: 'message',
        channel: 'C05F65TBB9P',
        ts: '1712345678.901234',
      },
      ...overrides,
    },
  };
}

describe('handleReactionAdded', () => {
  beforeEach(() => jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] }));
  afterEach(() => jest.useRealTimers());

  // Helper: send reaction, advance all timers, flush pending microtasks
  async function sendReaction(payload = reactionPayload()) {
    await request(app).post('/slack/events').send(payload);
    await jest.runAllTimersAsync();
  }

  test('does NOT transition before the delay elapses', async () => {
    await request(app).post('/slack/events').send(reactionPayload());
    // Timers have not been advanced yet → transition hasn't fired
    expect(transitionIssue).not.toHaveBeenCalled();
  });

  test('transitions to QA Ready after the delay', async () => {
    await sendReaction();
    expect(transitionIssue).toHaveBeenCalledWith('UP-69726', '51');
  });

  test('adds comment with DEV env after delay (develop base)', async () => {
    await sendReaction();
    expect(addComment).toHaveBeenCalledWith('UP-69726', 'Ready for QA testing on DEV');
  });

  test('ignores reactions from other users', async () => {
    await sendReaction(reactionPayload({ user: 'UOTHER' }));
    expect(transitionIssue).not.toHaveBeenCalled();
  });

  test('ignores non-checkmark reactions', async () => {
    await sendReaction(reactionPayload({ reaction: 'thumbsup' }));
    expect(transitionIssue).not.toHaveBeenCalled();
  });

  test('skips if base branch is not in allowlist', async () => {
    fetchPrData.mockResolvedValue({ title: 'feat: UP-69726 feature', baseBranch: 'feature/foo' });
    await sendReaction();
    expect(transitionIssue).not.toHaveBeenCalled();
  });

  test('transitions for base branch main but does not comment or reply', async () => {
    const { replyToThread } = require('../src/slack');
    fetchPrData.mockResolvedValue({ title: 'feat: UP-69726 feature', baseBranch: 'main' });
    await sendReaction();
    expect(transitionIssue).toHaveBeenCalledWith('UP-69726', '51');
    expect(addComment).not.toHaveBeenCalled();
    expect(replyToThread).not.toHaveBeenCalled();
  });

  test('transitions for base branch master but does not comment or reply', async () => {
    fetchPrData.mockResolvedValue({ title: 'feat: UP-69726 feature', baseBranch: 'master' });
    await sendReaction();
    expect(transitionIssue).toHaveBeenCalledWith('UP-69726', '51');
    expect(addComment).not.toHaveBeenCalled();
  });

  test('releasing_staging: filters commits by my username, dedupes by Jira key, processes each ticket with STAGING env', async () => {
    fetchPrData.mockResolvedValue({ title: 'release', baseBranch: 'releasing_staging' });
    fetchPrCommits.mockResolvedValue([
      { message: 'feat: UP-100 thing', authorLogin: 'huynguyen-everfit', committerLogin: 'huynguyen-everfit' },
      { message: 'fix: UP-100 follow-up', authorLogin: 'huynguyen-everfit', committerLogin: 'huynguyen-everfit' }, // duplicate key
      { message: 'feat: UP-200 other', authorLogin: 'huynguyen-everfit', committerLogin: 'huynguyen-everfit' },
      { message: 'chore: UP-999 from teammate', authorLogin: 'someone-else', committerLogin: 'someone-else' }, // filtered out
    ]);
    await sendReaction();
    expect(transitionIssue).toHaveBeenCalledWith('UP-100', '51');
    expect(transitionIssue).toHaveBeenCalledWith('UP-200', '51');
    expect(transitionIssue).not.toHaveBeenCalledWith('UP-999', '51');
    expect(transitionIssue).toHaveBeenCalledTimes(2);
    expect(addComment).toHaveBeenCalledTimes(2);
    expect(addComment).toHaveBeenCalledWith('UP-100', 'Ready for QA testing on STAGING');
    expect(addComment).toHaveBeenCalledWith('UP-200', 'Ready for QA testing on STAGING');
  });

  test('releasing_staging: cherry-picked commits (I am committer, not author) are included', async () => {
    fetchPrData.mockResolvedValue({ title: 'release', baseBranch: 'releasing_staging' });
    fetchPrCommits.mockResolvedValue([
      { message: 'fix: UP-300 cherry-picked from teammate', authorLogin: 'teammate', committerLogin: 'huynguyen-everfit' },
      { message: 'fix: UP-400 not mine at all', authorLogin: 'teammate', committerLogin: 'teammate' },
    ]);
    await sendReaction();
    expect(transitionIssue).toHaveBeenCalledWith('UP-300', '51');
    expect(transitionIssue).not.toHaveBeenCalledWith('UP-400', '51');
    expect(addComment).toHaveBeenCalledWith('UP-300', 'Ready for QA testing on STAGING');
  });

  test('releasing_staging: skips if no commits authored or committed by me have a Jira key', async () => {
    fetchPrData.mockResolvedValue({ title: 'release', baseBranch: 'releasing_staging' });
    fetchPrCommits.mockResolvedValue([
      { message: 'chore: UP-1 from someone else', authorLogin: 'someone-else', committerLogin: 'someone-else' },
    ]);
    await sendReaction();
    expect(transitionIssue).not.toHaveBeenCalled();
  });

  test('skips comment and Slack reply if transition returns false', async () => {
    transitionIssue.mockResolvedValue(false);
    await sendReaction();
    expect(addComment).not.toHaveBeenCalled();
  });

  test('does nothing when the original message cannot be fetched', async () => {
    fetchMessage.mockResolvedValue(null);
    await sendReaction();
    expect(transitionIssue).not.toHaveBeenCalled();
  });

  test('does nothing when the fetched message has no PR URL', async () => {
    fetchMessage.mockResolvedValue({ text: 'just chatting, no link here' });
    await sendReaction();
    expect(transitionIssue).not.toHaveBeenCalled();
  });

  test('does nothing when GitHub PR data cannot be fetched', async () => {
    fetchPrData.mockResolvedValue(null);
    await sendReaction();
    expect(transitionIssue).not.toHaveBeenCalled();
  });

  test('does nothing when no Jira key is found in message or PR title (non-releasing_staging)', async () => {
    fetchPrData.mockResolvedValue({ title: 'chore: cleanup', baseBranch: 'develop' });
    await sendReaction();
    expect(transitionIssue).not.toHaveBeenCalled();
  });

  test('logs but does not throw when a Bug ticket description has no matching Slack thread link', async () => {
    const { replyToThread } = require('../src/slack');
    getIssue.mockResolvedValue({
      fields: { issuetype: { name: 'Bug' }, description: 'no slack link in this description' },
    });
    await expect(sendReaction()).resolves.not.toThrow();
    expect(replyToThread).not.toHaveBeenCalled();
  });

  test('swallows errors thrown while resolving post-transition Bug/thread info', async () => {
    getIssue.mockRejectedValue(new Error('jira down'));
    await expect(sendReaction()).resolves.not.toThrow();
    // The transition itself (and comment) already happened before the failure.
    expect(transitionIssue).toHaveBeenCalledWith('UP-69726', '51');
    expect(addComment).toHaveBeenCalledWith('UP-69726', 'Ready for QA testing on DEV');
  });

  test('replies to Slack thread for Bug tickets with DEV env (develop base)', async () => {
    const { replyToThread } = require('../src/slack');
    replyToThread.mockResolvedValue(undefined);
    getIssue.mockResolvedValue({
      fields: {
        issuetype: { name: 'Bug' },
        description: 'https://workspace.slack.com/archives/C0ABC1234/p1712345678901234',
      },
    });
    await sendReaction();
    expect(replyToThread).toHaveBeenCalledWith(
      'C0ABC1234',
      '1712345678.901234',
      'Dạ card này test được ở DEV rồi ạ'
    );
  });

  test('replies to Slack thread for Bug tickets with STAGING env (releasing_staging base)', async () => {
    const { replyToThread } = require('../src/slack');
    replyToThread.mockResolvedValue(undefined);
    fetchPrData.mockResolvedValue({ title: 'release', baseBranch: 'releasing_staging' });
    fetchPrCommits.mockResolvedValue([
      { message: 'feat: UP-100 thing', authorLogin: 'huynguyen-everfit', committerLogin: 'huynguyen-everfit' },
    ]);
    getIssue.mockResolvedValue({
      fields: {
        issuetype: { name: 'Bug' },
        description: 'https://workspace.slack.com/archives/C0ABC1234/p1712345678901234',
      },
    });
    await sendReaction();
    expect(replyToThread).toHaveBeenCalledWith(
      'C0ABC1234',
      '1712345678.901234',
      'Dạ card này test được ở STAGING rồi ạ'
    );
  });

  test('skips Slack reply for non-Bug tickets', async () => {
    const { replyToThread } = require('../src/slack');
    getIssue.mockResolvedValue({
      fields: { issuetype: { name: 'Story' }, description: null },
    });
    await sendReaction();
    expect(replyToThread).not.toHaveBeenCalled();
  });
});

// ─── POST /git/push ───────────────────────────────────────────────────────────

describe('POST /git/push', () => {
  test('transitions to In Progress', async () => {
    await request(app)
      .post('/git/push')
      .send({ jiraKey: 'UP-69726' });
    expect(transitionIssue).toHaveBeenCalledWith('UP-69726', process.env.ID_IN_PROGRESS);
  });

  test('ignores requests with no jiraKey', async () => {
    await request(app).post('/git/push').send({});
    expect(transitionIssue).not.toHaveBeenCalled();
  });
});

// ─── GET /jira/tickets-by-day ─────────────────────────────────────────────────

describe('GET /jira/tickets-by-day', () => {
  test('rejects malformed date', async () => {
    const res = await request(app).get('/jira/tickets-by-day?date=2026/05/10');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/YYYY-MM-DD/);
  });

  test('returns empty tickets when search returns nothing', async () => {
    searchMyMessages.mockResolvedValue([]);
    const res = await request(app).get('/jira/tickets-by-day?date=2026-05-10');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ date: '2026-05-10', messagesScanned: 0, tickets: [] });
  });

  test('queries Slack search with `from:<@USER> on:DATE`', async () => {
    await request(app).get('/jira/tickets-by-day?date=2026-05-10');
    expect(searchMyMessages).toHaveBeenCalledWith('from:<@U093ZDNQJF3> on:2026-05-10');
  });

  test('returns flat deduped list of tickets across channels with summaries', async () => {
    searchMyMessages.mockResolvedValue([
      { text: 'review giup em UP-100', channel: { id: 'C1', name: 'backend-review-code' } },
      { text: 'fix UP-100 lan 2',      channel: { id: 'C1', name: 'backend-review-code' } }, // dupe
      { text: 'and also UP-200',       channel: { id: 'C1', name: 'backend-review-code' } },
      { text: 'standup: UP-300 va ABC-99', channel: { id: 'C2', name: 'team-be' } },
    ]);
    getIssueSummary.mockImplementation(async (key) => {
      if (key === 'UP-100') return 'Fix login bug';
      if (key === 'UP-200') return 'Add caching';
      if (key === 'UP-300') return null; // missing summary still appears
      return 'Some title';
    });

    const res = await request(app).get('/jira/tickets-by-day?date=2026-05-10');

    expect(res.status).toBe(200);
    expect(res.body.messagesScanned).toBe(4);
    expect(res.body.tickets).toEqual([
      { key: 'UP-100', summary: 'Fix login bug' },
      { key: 'UP-200', summary: 'Add caching' },
      { key: 'UP-300', summary: null },
      { key: 'ABC-99', summary: 'Some title' },
    ]);
  });

  test('excludes channels listed in IGNORED_AUDIT_CHANNELS', async () => {
    process.env.IGNORED_AUDIT_CHANNELS = 'C0AMZQ68TSP, CSOMETHING';
    searchMyMessages.mockResolvedValue([
      { text: 'UP-100 in noisy channel', channel: { id: 'C0AMZQ68TSP', name: 'noisy' } },
      { text: 'UP-200 in real work',     channel: { id: 'C1', name: 'team-be' } },
    ]);
    getIssueSummary.mockResolvedValue('title');

    const res = await request(app).get('/jira/tickets-by-day?date=2026-05-10');

    expect(res.body.messagesScanned).toBe(1);
    expect(res.body.tickets).toEqual([
      { key: 'UP-200', summary: 'title' },
    ]);
    delete process.env.IGNORED_AUDIT_CHANNELS;
  });

  test('preview includes a clickable Slack link per ticket with title', async () => {
    searchMyMessages.mockResolvedValue([
      { text: 'UP-100 done', channel: { id: 'C1', name: 'team-be' } },
    ]);
    getIssueSummary.mockResolvedValue('Fix login bug');

    await request(app).get('/jira/tickets-by-day?date=2026-05-10');

    expect(preview).toHaveBeenCalledTimes(1);
    const text = preview.mock.calls[0][0];
    expect(text).toContain('2026-05-10');
    expect(text).toContain('<https://everfit.atlassian.net/browse/UP-100|UP-100>: Fix login bug');
    expect(text).not.toContain('team-be'); // no channel header
  });

  test('preview shows just the link (no colon) when summary is null', async () => {
    searchMyMessages.mockResolvedValue([
      { text: 'UP-1', channel: { id: 'C1', name: 'team-be' } },
    ]);
    getIssueSummary.mockResolvedValue(null);

    await request(app).get('/jira/tickets-by-day?date=2026-05-10');
    const text = preview.mock.calls[0][0];
    expect(text).toContain('<https://everfit.atlassian.net/browse/UP-1|UP-1>');
    expect(text).not.toContain('UP-1: ');
  });
});

// ─── POST /slack/commands (slash commands) ────────────────────────────────────

describe('POST /slack/commands — /tickets', () => {
  let fetchMock;

  beforeEach(() => {
    fetchMock = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchMock;
    searchMyMessages.mockResolvedValue([
      { text: 'standup: lam UP-100 va UP-200', channel: { id: 'C1', name: 'team-be', is_private: true } },
    ]);
  });

  afterEach(() => {
    delete global.fetch;
  });

  test('silently ignores users other than MY_SLACK_USER_ID', async () => {
    const res = await request(app)
      .post('/slack/commands')
      .type('form')
      .send({
        command: '/tickets',
        text: '',
        user_id: 'UOTHER',
        response_url: 'https://hooks.slack.com/x',
      });
    // Slack still needs a 200, but we send no body — nothing shown to the user
    expect(res.status).toBe(200);
    expect(res.body).toEqual({});
    expect(res.text).toBe('OK'); // Express sendStatus(200) default body
    expect(searchMyMessages).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('acks immediately with ephemeral "running" message', async () => {
    const res = await request(app)
      .post('/slack/commands')
      .type('form')
      .send({
        command: '/tickets',
        text: '',
        user_id: 'U093ZDNQJF3',
        response_url: 'https://hooks.slack.com/x',
      });
    expect(res.status).toBe(200);
    expect(res.body.response_type).toBe('ephemeral');
    expect(res.body.text).toContain('Running');
  });

  test('posts the audit report to response_url for default (today)', async () => {
    await request(app)
      .post('/slack/commands')
      .type('form')
      .send({
        command: '/tickets',
        text: '',
        user_id: 'U093ZDNQJF3',
        response_url: 'https://hooks.slack.com/RESPONSE',
      });

    // Allow async followup to flush
    await new Promise(setImmediate);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe('https://hooks.slack.com/RESPONSE');
    const body = JSON.parse(opts.body);
    expect(body.response_type).toBe('ephemeral');
    expect(body.text).toContain('<https://everfit.atlassian.net/browse/UP-100|UP-100>');
    expect(body.text).toContain('<https://everfit.atlassian.net/browse/UP-200|UP-200>');
    expect(body.text).not.toContain('team-be'); // no channel header in flat report
  });

  test('honours an explicit YYYY-MM-DD argument', async () => {
    await request(app)
      .post('/slack/commands')
      .type('form')
      .send({
        command: '/tickets',
        text: '2026-05-09',
        user_id: 'U093ZDNQJF3',
        response_url: 'https://hooks.slack.com/RESPONSE',
      });
    await new Promise(setImmediate);

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.text).toContain('2026-05-09');
  });

  test('rejects malformed date with ephemeral error', async () => {
    await request(app)
      .post('/slack/commands')
      .type('form')
      .send({
        command: '/tickets',
        text: '2026/05/09',
        user_id: 'U093ZDNQJF3',
        response_url: 'https://hooks.slack.com/RESPONSE',
      });
    await new Promise(setImmediate);

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.text).toMatch(/Invalid date/);
    expect(searchMyMessages).not.toHaveBeenCalled();
  });

  test('replies with "unknown command" for unrecognised slash command', async () => {
    await request(app)
      .post('/slack/commands')
      .type('form')
      .send({
        command: '/something-else',
        text: '',
        user_id: 'U093ZDNQJF3',
        response_url: 'https://hooks.slack.com/RESPONSE',
      });
    await new Promise(setImmediate);

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.text).toMatch(/Unknown command/);
  });

  test('swallows an async failure in the /tickets follow-up without crashing the request', async () => {
    searchMyMessages.mockRejectedValue(new Error('slack search down'));
    const res = await request(app)
      .post('/slack/commands')
      .type('form')
      .send({
        command: '/tickets',
        text: '',
        user_id: 'U093ZDNQJF3',
        response_url: 'https://hooks.slack.com/RESPONSE',
      });
    await new Promise(setImmediate);

    expect(res.status).toBe(200); // the ack already went out before the failure
    expect(fetchMock).not.toHaveBeenCalled(); // the failed follow-up never reached response_url
  });

  test('swallows a response_url post failure without throwing', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));
    await expect(
      request(app)
        .post('/slack/commands')
        .type('form')
        .send({
          command: '/tickets',
          text: '',
          user_id: 'U093ZDNQJF3',
          response_url: 'https://hooks.slack.com/RESPONSE',
        })
    ).resolves.toBeDefined();
    await new Promise(setImmediate);
  });
});

describe('POST /slack/commands — /clear-notification', () => {
  let fetchMock, saved;
  const send = (command = '/clear-notification', user_id = 'U093ZDNQJF3') =>
    request(app).post('/slack/commands').type('form')
      .send({ command, text: '', user_id, channel_id: 'C_ANY', response_url: 'https://hooks.slack.com/x' });
  const lastText = () => JSON.parse(fetchMock.mock.calls.at(-1)[1].body).text;
  const textAt = i => JSON.parse(fetchMock.mock.calls[i][1].body).text;

  let savedChannels;
  beforeEach(() => {
    saved = process.env.CLEAR_NOTIFICATIONS_FROM;
    savedChannels = process.env.CLEAR_NOTIFICATIONS_CHANNELS;
    process.env.CLEAR_NOTIFICATIONS_FROM = 'W1, A2 ,';
    process.env.CLEAR_NOTIFICATIONS_CHANNELS = 'true';
    fetchMock = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchMock;
    markAgentMessagesRead.mockReset().mockResolvedValue({ checked: 3, marked: 2, skipped: 1, failed: 0, rateLimited: 0 });
    markAgentThreadsRead.mockReset().mockResolvedValue({ checked: 4, marked: 3, skipped: 1, failed: 0, error: null });
  });
  afterEach(() => {
    delete global.fetch;
    if (saved === undefined) delete process.env.CLEAR_NOTIFICATIONS_FROM; else process.env.CLEAR_NOTIFICATIONS_FROM = saved;
    if (savedChannels === undefined) delete process.env.CLEAR_NOTIFICATIONS_CHANNELS; else process.env.CLEAR_NOTIFICATIONS_CHANNELS = savedChannels;
  });

  test.each([[undefined], [''], ['false'], ['off'], ['nope']])('CLEAR_NOTIFICATIONS_CHANNELS=%p → threads only, one reply, no channels/DMs scan', async value => {
    if (value === undefined) delete process.env.CLEAR_NOTIFICATIONS_CHANNELS; else process.env.CLEAR_NOTIFICATIONS_CHANNELS = value;
    await send();
    await waitUntil(() => fetchMock.mock.calls.length > 0);
    await new Promise(r => setTimeout(r, 20));
    expect(markAgentThreadsRead).toHaveBeenCalledWith(['W1', 'A2']);
    expect(markAgentMessagesRead).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(textAt(0)).toBe('Threads: marked 3 of 4 with unread replies (1 not from the listed ids).');
  });

  test.each([['1'], ['ON'], [' yes ']])('CLEAR_NOTIFICATIONS_CHANNELS=%p turns the channels/DMs scan on', async value => {
    process.env.CLEAR_NOTIFICATIONS_CHANNELS = value;
    await send();
    await waitUntil(() => fetchMock.mock.calls.length > 1);
    expect(markAgentMessagesRead).toHaveBeenCalledWith(['W1', 'A2']);
  });

  test('with the channels/DMs scan off, a thread API error is still reported', async () => {
    delete process.env.CLEAR_NOTIFICATIONS_CHANNELS;
    markAgentThreadsRead.mockResolvedValueOnce({ checked: 0, marked: 0, skipped: 0, failed: 0, error: 'not_allowed_token_type' });
    await send();
    await waitUntil(() => fetchMock.mock.calls.length > 0);
    expect(textAt(0)).toBe('Threads: could not read them (not_allowed_token_type).');
    expect(markAgentMessagesRead).not.toHaveBeenCalled();
  });

  test('posts the thread result first, then the channels/DMs result', async () => {
    await send();
    await waitUntil(() => fetchMock.mock.calls.length > 1);
    expect(markAgentThreadsRead).toHaveBeenCalledWith(['W1', 'A2']);
    expect(markAgentMessagesRead).toHaveBeenCalledWith(['W1', 'A2']);
    expect(markAgentThreadsRead.mock.invocationCallOrder[0]).toBeLessThan(markAgentMessagesRead.mock.invocationCallOrder[0]);
    expect(textAt(0)).toBe('Threads: marked 3 of 4 with unread replies (1 not from the listed ids).\n⏳ Now checking channels and DMs…');
    expect(textAt(1)).toBe('✅ Marked 2 conversations as read (3 with unread messages checked) — 1 left unread because none of their unread messages is from the listed ids.');
  });

  test('the thread result is posted before the channels/DMs scan finishes', async () => {
    let finish;
    markAgentMessagesRead.mockReturnValue(new Promise(r => { finish = r; }));
    await send();
    await waitUntil(() => fetchMock.mock.calls.length > 0);
    expect(textAt(0)).toContain('Threads: marked 3 of 4');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    finish({ checked: 0, marked: 0, skipped: 0, failed: 0, rateLimited: 0 });
    await waitUntil(() => fetchMock.mock.calls.length > 1);
    expect(lastText()).toBe('✅ Marked 0 conversations as read (0 with unread messages checked).');
  });

  test('reports failures and a rate limit', async () => {
    markAgentMessagesRead.mockResolvedValue({ checked: 1, marked: 1, skipped: 0, failed: 2, rateLimited: 20 });
    await send();
    await waitUntil(() => fetchMock.mock.calls.length > 1);
    expect(lastText()).toBe('✅ Marked 1 conversation as read (1 with unread messages checked) — 2 failed — check the server log and the user token scopes — stopped early: Slack rate limit — run it again in 20s.');
  });

  test('reports when the thread API is unavailable or a thread mark fails', async () => {
    markAgentThreadsRead.mockResolvedValueOnce({ checked: 0, marked: 0, skipped: 0, failed: 0, error: 'not_allowed_token_type' });
    await send();
    await waitUntil(() => fetchMock.mock.calls.length > 1);
    expect(textAt(0)).toBe('Threads: could not read them (not_allowed_token_type).\n⏳ Now checking channels and DMs…');

    fetchMock.mockClear();
    markAgentThreadsRead.mockResolvedValueOnce({ checked: 2, marked: 1, skipped: 0, failed: 1, error: 'boom' });
    await send();
    await waitUntil(() => fetchMock.mock.calls.length > 1);
    expect(textAt(0)).toContain('Threads: marked 1 of 2 with unread replies — 1 failed (boom).');
  });

  test('without CLEAR_NOTIFICATIONS_FROM it says so and scans nothing', async () => {
    delete process.env.CLEAR_NOTIFICATIONS_FROM;
    await send();
    await waitUntil(() => fetchMock.mock.calls.length > 0);
    expect(markAgentMessagesRead).not.toHaveBeenCalled();
    expect(markAgentThreadsRead).not.toHaveBeenCalled();
    expect(lastText()).toContain('not configured');
  });
});

describe('runScheduledClearNotifications (hourly /clear-notification)', () => {
  let saved, savedChannels, logSpy;
  beforeEach(() => {
    saved = process.env.CLEAR_NOTIFICATIONS_FROM;
    savedChannels = process.env.CLEAR_NOTIFICATIONS_CHANNELS;
    process.env.CLEAR_NOTIFICATIONS_FROM = 'W1, A2 ,';
    delete process.env.CLEAR_NOTIFICATIONS_CHANNELS;
    app.resetScheduledClearNotificationsState();
    preview.mockClear();
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    markAgentMessagesRead.mockReset().mockResolvedValue({ checked: 3, marked: 2, skipped: 1, failed: 0, rateLimited: 0 });
    markAgentThreadsRead.mockReset().mockResolvedValue({ checked: 4, marked: 3, skipped: 1, failed: 0, error: null });
  });
  afterEach(() => {
    logSpy.mockRestore();
    if (saved === undefined) delete process.env.CLEAR_NOTIFICATIONS_FROM; else process.env.CLEAR_NOTIFICATIONS_FROM = saved;
    if (savedChannels === undefined) delete process.env.CLEAR_NOTIFICATIONS_CHANNELS; else process.env.CLEAR_NOTIFICATIONS_CHANNELS = savedChannels;
  });
  const logged = () => logSpy.mock.calls.map(c => c.join(' '));

  test('marks threads and logs the result — no preview, no channels/DMs scan by default', async () => {
    await app.runScheduledClearNotifications();
    expect(markAgentThreadsRead).toHaveBeenCalledWith(['W1', 'A2']);
    expect(markAgentMessagesRead).not.toHaveBeenCalled();
    expect(preview).not.toHaveBeenCalled();
    expect(logged()).toContain('[clear-notification] scheduled: Threads: marked 3 of 4 with unread replies (1 not from the listed ids).');
  });

  test('runs the channels/DMs scan too when CLEAR_NOTIFICATIONS_CHANNELS is on', async () => {
    process.env.CLEAR_NOTIFICATIONS_CHANNELS = 'true';
    await app.runScheduledClearNotifications();
    expect(markAgentMessagesRead).toHaveBeenCalledWith(['W1', 'A2']);
    expect(logged()).toContain('[clear-notification] scheduled: ✅ Marked 2 conversations as read (3 with unread messages checked) — 1 left unread because none of their unread messages is from the listed ids.');
  });

  test('does nothing without CLEAR_NOTIFICATIONS_FROM', async () => {
    process.env.CLEAR_NOTIFICATIONS_FROM = ' , ';
    await app.runScheduledClearNotifications();
    expect(markAgentThreadsRead).not.toHaveBeenCalled();
    expect(markAgentMessagesRead).not.toHaveBeenCalled();
  });

  test('unreadable threads → one preview per failure streak, again after a success', async () => {
    markAgentThreadsRead.mockResolvedValue({ checked: 0, marked: 0, skipped: 0, failed: 0, error: 'invalid_auth' });
    await app.runScheduledClearNotifications();
    await app.runScheduledClearNotifications();
    expect(preview).toHaveBeenCalledTimes(1);
    expect(preview).toHaveBeenCalledWith("⚠️ *Scheduled /clear-notification can't read threads* — invalid_auth. It keeps retrying every run; this is the only notice until it works again.");
    expect(logged()).toContain('[clear-notification] scheduled: Threads: could not read them (invalid_auth).');

    markAgentThreadsRead.mockResolvedValueOnce({ checked: 1, marked: 1, skipped: 0, failed: 0, error: null });
    await app.runScheduledClearNotifications();
    await app.runScheduledClearNotifications();
    expect(preview).toHaveBeenCalledTimes(2);
  });

  test('a partial failure (some threads read) is logged, not previewed', async () => {
    markAgentThreadsRead.mockResolvedValue({ checked: 5, marked: 2, skipped: 1, failed: 2, error: 'ratelimited' });
    await app.runScheduledClearNotifications();
    expect(preview).not.toHaveBeenCalled();
    expect(logged()).toContain('[clear-notification] scheduled: Threads: marked 2 of 5 with unread replies (1 not from the listed ids) — 2 failed (ratelimited).');
  });
});

describe('POST /slack/commands — /clear-message', () => {
  let fetchMock;
  const PRIVATE_VARS = ['SLACK_BOT_PRIVATE_CHANNEL_REVIEW_CODE', 'SLACK_BOT_PRIVATE_CHANNEL_CLIENT_REPORT', 'SLACK_BOT_PRIVATE_CHANNEL_TECH_BLOG'];
  let savedEnv;

  const send = (text, channel_id = 'C_REVIEW', user_id = 'U093ZDNQJF3') =>
    request(app)
      .post('/slack/commands')
      .type('form')
      .send({ command: '/clear-message', text, user_id, channel_id, response_url: 'https://hooks.slack.com/x' });

  beforeEach(() => {
    savedEnv = Object.fromEntries(PRIVATE_VARS.map(k => [k, process.env[k]]));
    fetchMock = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchMock;
    process.env.SLACK_BOT_PRIVATE_CHANNEL_REVIEW_CODE = 'C_REVIEW';
    process.env.SLACK_BOT_PRIVATE_CHANNEL_CLIENT_REPORT = 'C_CLIENT';
    process.env.SLACK_BOT_PRIVATE_CHANNEL_TECH_BLOG = 'C_TECH';
    clearChannelHistory.mockResolvedValue({ deleted: 3, failed: 0 });
    postToChannel.mockResolvedValue('1.1');
  });

  afterEach(() => {
    delete global.fetch;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  });

  const lastText = () => JSON.parse(fetchMock.mock.calls.at(-1)[1].body).text;

  test('a date clears that day in the channel it is typed in and posts the result there', async () => {
    await send('2026-05-10');
    await waitUntil(() => postToChannel.mock.calls.length > 0);
    expect(clearChannelHistory).toHaveBeenCalledWith('C_REVIEW', '2026-05-10');
    expect(postToChannel).toHaveBeenCalledWith('C_REVIEW', '🧹 Cleared 3 messages from this channel (2026-05-10).');
  });

  test.each([['C_REVIEW'], ['C_CLIENT'], ['C_TECH']])('works in private channel %s', async channel => {
    await send('all', channel);
    await waitUntil(() => postToChannel.mock.calls.length > 0);
    expect(clearChannelHistory).toHaveBeenCalledWith(channel, null);
    expect(postToChannel.mock.calls[0][0]).toBe(channel);
  });

  test('no argument defaults to today', async () => {
    await send('');
    await waitUntil(() => clearChannelHistory.mock.calls.length > 0);
    expect(clearChannelHistory).toHaveBeenCalledWith('C_REVIEW', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
  });

  test('"all" clears everything, case-insensitively, and reports failures and a single message', async () => {
    clearChannelHistory.mockResolvedValue({ deleted: 1, failed: 2 });
    await send('ALL');
    await waitUntil(() => postToChannel.mock.calls.length > 0);
    expect(clearChannelHistory).toHaveBeenCalledWith('C_REVIEW', null);
    expect(postToChannel).toHaveBeenCalledWith('C_REVIEW', '🧹 Cleared 1 message from this channel (all history) — 2 could not be deleted.');
  });

  test('falls back to an ephemeral result when the channel post fails', async () => {
    postToChannel.mockResolvedValue(null);
    await send('all');
    await waitUntil(() => fetchMock.mock.calls.length > 0);
    expect(lastText()).toBe('🧹 Cleared 3 messages from this channel (all history).');
  });

  test('rejects an invalid date without deleting anything', async () => {
    await send('yesterday');
    await waitUntil(() => fetchMock.mock.calls.length > 0);
    expect(clearChannelHistory).not.toHaveBeenCalled();
    expect(postToChannel).not.toHaveBeenCalled();
    expect(lastText()).toBe('❌ Invalid date `yesterday` — use YYYY-MM-DD or `all`.');
  });

  test('refuses in any channel that is not a SLACK_BOT_PRIVATE_CHANNEL* one', async () => {
    await send('all', 'C_PUBLIC');
    await waitUntil(() => fetchMock.mock.calls.length > 0);
    expect(clearChannelHistory).not.toHaveBeenCalled();
    expect(postToChannel).not.toHaveBeenCalled();
    expect(lastText()).toContain('only works in the bot\'s private channels');
  });

  test('refuses without a channel id, and ignores an unset private channel var', async () => {
    delete process.env.SLACK_BOT_PRIVATE_CHANNEL_TECH_BLOG;
    await send('all', '');
    await waitUntil(() => fetchMock.mock.calls.length === 1);
    await send('all', 'C_TECH');
    await waitUntil(() => fetchMock.mock.calls.length === 2);
    expect(clearChannelHistory).not.toHaveBeenCalled();
  });

  test('ignores non-owners', async () => {
    await send('all', 'C_REVIEW', 'UOTHER');
    expect(clearChannelHistory).not.toHaveBeenCalled();
  });
});

describe('POST /slack/commands — signature verification', () => {
  const crypto = require('crypto');
  const SECRET = 'test-signing-secret';

  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    delete global.fetch;
    process.env.SLACK_SIGNING_SECRET = '';
  });

  function sign(rawBody, timestamp) {
    return 'v0=' + crypto.createHmac('sha256', SECRET).update(`v0:${timestamp}:${rawBody}`).digest('hex');
  }

  test('rejects an invalid signature with 401', async () => {
    process.env.SLACK_SIGNING_SECRET = SECRET;
    const raw = 'command=%2Ftickets&text=&user_id=U093ZDNQJF3&response_url=https%3A%2F%2Fhooks.slack.com%2Fx';
    const timestamp = String(Math.floor(Date.now() / 1000));

    const res = await request(app)
      .post('/slack/commands')
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .set('x-slack-request-timestamp', timestamp)
      .set('x-slack-signature', 'v0=' + '0'.repeat(64))
      .send(raw);

    expect(res.status).toBe(401);
  });

  test('accepts a correctly signed request', async () => {
    process.env.SLACK_SIGNING_SECRET = SECRET;
    const raw = 'command=%2Ftickets&text=&user_id=U093ZDNQJF3&response_url=https%3A%2F%2Fhooks.slack.com%2Fx';
    const timestamp = String(Math.floor(Date.now() / 1000));

    const res = await request(app)
      .post('/slack/commands')
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .set('x-slack-request-timestamp', timestamp)
      .set('x-slack-signature', sign(raw, timestamp))
      .send(raw);

    expect(res.status).toBe(200);
    expect(res.body.response_type).toBe('ephemeral');
  });

  test('rejects a request missing the signature headers', async () => {
    process.env.SLACK_SIGNING_SECRET = SECRET;
    const res = await request(app)
      .post('/slack/commands')
      .type('form')
      .send({ command: '/tickets', text: '', user_id: 'U093ZDNQJF3', response_url: 'https://hooks.slack.com/x' });

    expect(res.status).toBe(401);
  });

  test('rejects a replayed request older than 5 minutes', async () => {
    process.env.SLACK_SIGNING_SECRET = SECRET;
    const raw = 'command=%2Ftickets&text=&user_id=U093ZDNQJF3&response_url=https%3A%2F%2Fhooks.slack.com%2Fx';
    const staleTimestamp = String(Math.floor(Date.now() / 1000) - 400);

    const res = await request(app)
      .post('/slack/commands')
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .set('x-slack-request-timestamp', staleTimestamp)
      .set('x-slack-signature', sign(raw, staleTimestamp))
      .send(raw);

    expect(res.status).toBe(401);
  });
});

// ─── handleApproveReaction (✅ on teammate's message) ──────────────────────────

function approvePayload(overrides = {}) {
  return {
    type: 'event_callback',
    event: {
      type: 'reaction_added',
      user: 'U093ZDNQJF3',           // me
      reaction: 'white_check_mark',
      item_user: 'UTEAMMATE',        // teammate posted the message
      item: {
        type: 'message',
        channel: 'C05F65TBB9P',      // SLACK_REVIEW_CODE_CHANNEL
        ts: '1712345678.901234',
      },
      ...overrides,
    },
  };
}

describe('handleApproveReaction', () => {
  beforeEach(() => {
    delete process.env.DRY_RUN;
    fetchMessage.mockResolvedValue({
      ts: '1712345678.901234',
      text: '<https://github.com/Everfit-io/everfit-api/pull/16391>',
    });
  });

  test('approves the single PR linked in a teammate message', async () => {
    await request(app).post('/slack/events').send(approvePayload());
    expect(approvePr).toHaveBeenCalledTimes(1);
    expect(approvePr).toHaveBeenCalledWith('https://github.com/Everfit-io/everfit-api/pull/16391');
  });

  test('approves a PR linked behind a plain-text hyperlink label', async () => {
    fetchMessage.mockResolvedValue({
      ts: '1712345678.901234',
      text: 'PR: github.com/Everfit-io/everfit-api/pull/19942',
      blocks: [{ type: 'rich_text', elements: [{ type: 'link', url: 'https://github.com/Everfit-io/everfit-api/pull/19942' }] }],
    });
    await request(app).post('/slack/events').send(approvePayload());
    await waitUntil(() => approvePr.mock.calls.length === 1);

    expect(approvePr).toHaveBeenCalledWith('https://github.com/Everfit-io/everfit-api/pull/19942');
  });

  test('approves every PR when the message contains multiple links', async () => {
    fetchMessage.mockResolvedValue({
      ts: '1712345678.901234',
      text: 'review giup em <https://github.com/Everfit-io/everfit-api/pull/100> va <https://github.com/Everfit-io/everfit-api/pull/200>',
    });
    await request(app).post('/slack/events').send(approvePayload());
    expect(approvePr).toHaveBeenCalledTimes(2);
    expect(approvePr).toHaveBeenCalledWith('https://github.com/Everfit-io/everfit-api/pull/100');
    expect(approvePr).toHaveBeenCalledWith('https://github.com/Everfit-io/everfit-api/pull/200');
  });

  test('dedupes repeated PR URLs in the same message', async () => {
    fetchMessage.mockResolvedValue({
      ts: '1712345678.901234',
      text: '<https://github.com/o/r/pull/1> and again <https://github.com/o/r/pull/1>',
    });
    await request(app).post('/slack/events').send(approvePayload());
    expect(approvePr).toHaveBeenCalledTimes(1);
  });

  test('ignores reactions from other users', async () => {
    await request(app).post('/slack/events').send(approvePayload({ user: 'UOTHER' }));
    expect(approvePr).not.toHaveBeenCalled();
  });

  test('ignores reactions from outside SLACK_REVIEW_CODE_CHANNEL', async () => {
    await request(app).post('/slack/events').send(
      approvePayload({ item: { type: 'message', channel: 'COTHER', ts: '1.2' } })
    );
    expect(approvePr).not.toHaveBeenCalled();
  });

  test('✅ on MY own message routes to QA flow, not approve', async () => {
    await request(app).post('/slack/events').send(
      approvePayload({ item_user: 'U093ZDNQJF3' })
    );
    expect(approvePr).not.toHaveBeenCalled();
    // QA flow side-effects exercised by the handleReactionAdded tests above; here we
    // only assert that approve is NOT triggered.
  });

  test('ignores messages without a GitHub PR link', async () => {
    fetchMessage.mockResolvedValue({ text: 'just a normal chat' });
    await request(app).post('/slack/events').send(approvePayload());
    expect(approvePr).not.toHaveBeenCalled();
  });

  test('does nothing when the original message cannot be fetched', async () => {
    fetchMessage.mockResolvedValue(null);
    await request(app).post('/slack/events').send(approvePayload());
    expect(approvePr).not.toHaveBeenCalled();
  });

  test('approves even when DRY_RUN=true (PR approval ignores DRY_RUN)', async () => {
    process.env.DRY_RUN = 'true';
    await request(app).post('/slack/events').send(approvePayload());
    expect(approvePr).toHaveBeenCalledTimes(1);
    delete process.env.DRY_RUN;
  });

  test('ignores reactions other than white_check_mark', async () => {
    await request(app).post('/slack/events').send(approvePayload({ reaction: 'thumbsup' }));
    expect(approvePr).not.toHaveBeenCalled();
  });

  test('skips approve flow when item_user is in IGNORED_TEAMMATE', async () => {
    process.env.IGNORED_TEAMMATE = 'U0A08M586LE,UTEAMMATE,U08BE96NYE6';
    await request(app).post('/slack/events').send(approvePayload({ item_user: 'UTEAMMATE' }));
    expect(approvePr).not.toHaveBeenCalled();
    expect(fetchMessage).not.toHaveBeenCalled();
    delete process.env.IGNORED_TEAMMATE;
  });

  test('still approves when item_user is not in IGNORED_TEAMMATE', async () => {
    process.env.IGNORED_TEAMMATE = 'U0A08M586LE,U08BE96NYE6';
    await request(app).post('/slack/events').send(approvePayload({ item_user: 'UTEAMMATE' }));
    expect(approvePr).toHaveBeenCalledTimes(1);
    delete process.env.IGNORED_TEAMMATE;
  });

  test('skips when reaction is on a thread reply (item ts !== fetched message ts)', async () => {
    // event.item.ts = the reply we reacted to, but conversations.history returns
    // the root (different ts) because thread replies aren't in channel history.
    fetchMessage.mockResolvedValue({
      ts: '1712345678.901234', // root
      text: '<https://github.com/Everfit-io/everfit-api/pull/16391>',
    });
    await request(app).post('/slack/events').send(approvePayload({
      item: { type: 'message', channel: 'C05F65TBB9P', ts: '1712345999.000000' }, // reply ts
    }));
    expect(approvePr).not.toHaveBeenCalled();
  });
});

// ─── handleReviewRequestReaction (👀 → Claude Code review) ─────────────────────

const REVIEW_PR_URL = 'https://github.com/Everfit-io/everfit-api/pull/18647';
const REVIEW_COMMENT_URL = `${REVIEW_PR_URL}#issuecomment-5350479923`;

/** Block Kit body expected on the "Starting code review..." reply. */
function cancelBlocksFor(text, prUrl, prNumber) {
  return [
    { type: 'section', text: { type: 'mrkdwn', text } },
    {
      type: 'actions',
      elements: [{
        type: 'button',
        action_id: 'review_pr_cancel',
        text: { type: 'plain_text', text: `Cancel review of #${prNumber}`, emoji: true },
        value: prUrl,
        style: 'danger',
      }],
    },
  ];
}

function eyesPayload(overrides = {}) {
  return {
    type: 'event_callback',
    event: {
      type: 'reaction_added',
      user: 'U093ZDNQJF3',      // me
      reaction: 'eyes',
      item_user: 'UTEAMMATE',
      item: {
        type: 'message',
        channel: 'C05F65TBB9P', // SLACK_REVIEW_CODE_CHANNEL
        ts: '1712345678.901234',
      },
      ...overrides,
    },
  };
}

const REVIEW_THREAD_LINK = 'https://everfit.slack.com/archives/C05F65TBB9P/p1712345678901234';
const REVIEW_DIGEST = [
  '*Key findings (2 total):*',
  '',
  '🔴 *P1 — Must verify before ship*',
  '#1 Localization keys missing from the catalog → raw key strings in push',
  '',
  '🟡 *P2 — Should fix*',
  '#2 Empty actor name fires a malformed notification',
].join('\n');

describe('handleReviewRequestReaction', () => {
  beforeEach(() => {
    replyToThread.mockResolvedValue(undefined);
    buildThreadLink.mockReturnValue(REVIEW_THREAD_LINK);
    reviewSkipReason.mockReturnValue(null); // reviewable by default
    runPrReview.mockResolvedValue({
      ok: true,
      commentUrl: REVIEW_COMMENT_URL,
      counts: { high: 2, medium: 3, low: 1 },
      summary: REVIEW_DIGEST,
    });
    fetchMessage.mockResolvedValue({
      ts: '1712345678.901234',
      text: `review giup em <${REVIEW_PR_URL}>`,
    });
  });

  describe('review model follows who posted the PR', () => {
    const rootBy = user => fetchMessage.mockResolvedValue({
      ts: '1712345678.901234',
      ...(user ? { user } : {}),
      text: `review giup em <${REVIEW_PR_URL}>`,
    });

    test('my own message → claude-sonnet-5-5', async () => {
      rootBy('U093ZDNQJF3');
      await request(app).post('/slack/events').send(eyesPayload());
      expect(runPrReview).toHaveBeenCalledWith(REVIEW_PR_URL, { model: 'claude-sonnet-5-5' });
    });

    test('a teammate\'s message → claude-haiku-5-5', async () => {
      rootBy('UTEAMMATE');
      await request(app).post('/slack/events').send(eyesPayload());
      expect(runPrReview).toHaveBeenCalledWith(REVIEW_PR_URL, { model: 'claude-haiku-5-5' });
    });

    test('a message with no author → claude-haiku-5-5', async () => {
      rootBy(null);
      await request(app).post('/slack/events').send(eyesPayload());
      expect(runPrReview).toHaveBeenCalledWith(REVIEW_PR_URL, { model: 'claude-haiku-5-5' });
    });

    test('the model depends on the message author, not on who reacts', async () => {
      rootBy('UTEAMMATE'); // reactor is me (eyesPayload default), author is not
      await request(app).post('/slack/events').send(eyesPayload());
      expect(runPrReview.mock.calls[0][1].model).toBe('claude-haiku-5-5');
    });
  });

  test('announces the review, runs it, then posts the comment URL in the thread', async () => {
    await request(app).post('/slack/events').send(eyesPayload());

    expect(runPrReview).toHaveBeenCalledTimes(1);
    expect(runPrReview).toHaveBeenCalledWith(REVIEW_PR_URL, expect.any(Object));

    const startText = 'Starting code review for PR #18647. Will post results here shortly.';
    expect(replyToThread).toHaveBeenNthCalledWith(
      1,
      'C05F65TBB9P',
      '1712345678.901234',
      startText,
      { notify: false, blocks: cancelBlocksFor(startText, REVIEW_PR_URL, '18647') }
    );
    expect(replyToThread).toHaveBeenNthCalledWith(
      2,
      'C05F65TBB9P',
      '1712345678.901234',
      `The review of PR #18647 is complete; please view it <${REVIEW_COMMENT_URL}|here>.\n\n${REVIEW_DIGEST}`,
      {
        notify: false,
        blocks: expect.arrayContaining([
          expect.objectContaining({
            type: 'actions',
            elements: [expect.objectContaining({
              action_id: 'review_pr_again',
              value: REVIEW_PR_URL,
            })],
          }),
        ]),
      }
    );
  });

  test('sweeps and deletes "Starting code review" messages before posting the completion reply', async () => {
    await request(app).post('/slack/events').send(eyesPayload());

    expect(deleteStartingReviewMessages).toHaveBeenCalledWith(
      'C05F65TBB9P', '1712345678.901234', '18647'
    );
    expect(deleteStartingReviewMessages.mock.invocationCallOrder[0]).toBeLessThan(
      replyToThread.mock.invocationCallOrder[1]
    );
  });

  test('keeps the "Review again" button on an approved PR (a teammate may push more commits)', async () => {
    runPrReview.mockResolvedValue({
      ok: true,
      commentUrl: REVIEW_COMMENT_URL,
      counts: null,
      summary: null,
      verdict: { verdict: 'APPROVE', reason: 'clean', label: '✅ Ready to merge' },
    });
    await request(app).post('/slack/events').send(eyesPayload());

    const blocks = replyToThread.mock.calls[1][3]?.blocks;
    expect(blocks[0].text.text).toContain('approved on GitHub');
    expect(blocks[1].elements.map(e => e.action_id)).toEqual(['review_pr_again']);
    expect(blocks[1].elements[0].text.text).toBe('🔍 Review #18647 again');
  });

  test('keeps the "Review again" button when nothing was posted', async () => {
    runPrReview.mockResolvedValue({ ok: true, commentUrl: null, counts: null, summary: null });
    await request(app).post('/slack/events').send(eyesPayload());

    const blocks = replyToThread.mock.calls[1][3]?.blocks;
    expect(blocks[1].elements.map(e => e.action_id)).toEqual(['review_pr_again']);
  });

  test('renders the comment URL as a Slack link label, not a raw URL', async () => {
    const doneText = () => replyToThread.mock.calls[1][2];
    await request(app).post('/slack/events').send(eyesPayload());

    expect(doneText()).toContain(`<${REVIEW_COMMENT_URL}|here>`);
    expect(doneText()).not.toContain(`at ${REVIEW_COMMENT_URL}`);
  });

  test('appends the run\'s findings digest below the link', async () => {
    await request(app).post('/slack/events').send(eyesPayload());

    const doneText = replyToThread.mock.calls[1][2];
    expect(doneText).toContain('*Key findings (2 total):*');
    expect(doneText).toContain('🔴 *P1 — Must verify before ship*');
    expect(doneText).toContain('#2 Empty actor name fires a malformed notification');
    // Digest wins over the bare counts when both are present.
    expect(doneText).not.toContain('High ·');
  });

  test('falls back to per-severity counts when the run sent no digest', async () => {
    runPrReview.mockResolvedValue({
      ok: true,
      commentUrl: REVIEW_COMMENT_URL,
      counts: { high: 0, medium: 4, low: 0 },
      summary: null,
    });
    await request(app).post('/slack/events').send(eyesPayload());

    expect(replyToThread.mock.calls[1][2]).toContain('(🔴 0 High · 🟡 4 Medium · 🟢 0 Low)');
  });

  test('omits the recap entirely when the run reported neither', async () => {
    runPrReview.mockResolvedValue({
      ok: true, commentUrl: REVIEW_COMMENT_URL, counts: null, summary: null,
    });
    await request(app).post('/slack/events').send(eyesPayload());

    expect(replyToThread.mock.calls[1][2]).toBe(
      `The review of PR #18647 is complete; please view it <${REVIEW_COMMENT_URL}|here>.`
    );
  });

  test('replaces the ready-to-merge badge with the approval line', async () => {
    runPrReview.mockResolvedValue({
      ok: true,
      commentUrl: REVIEW_COMMENT_URL,
      counts: { high: 0, medium: 0, low: 1 },
      summary: REVIEW_DIGEST,
      verdict: { verdict: 'APPROVE', reason: 'no blocking issues found', label: '✅ Ready to merge' },
    });
    await request(app).post('/slack/events').send(eyesPayload());

    const doneText = replyToThread.mock.calls[1][2];
    expect(doneText).toBe(
      `✅ *PR #18647 approved on GitHub* — no blocking issues found · <${REVIEW_COMMENT_URL}|full review>\n\n${REVIEW_DIGEST}`
    );
  });

  test('collapses to one approval line when nothing was posted (all Confirmed Safe)', async () => {
    runPrReview.mockResolvedValue({
      ok: true,
      commentUrl: null,
      counts: { high: 0, medium: 0, low: 0 },
      summary: null,
      verdict: { verdict: 'APPROVE', reason: 'clean pass, nothing to flag', label: '✅ Ready to merge' },
    });
    await request(app).post('/slack/events').send(eyesPayload());

    expect(replyToThread.mock.calls[1][2]).toBe(
      '✅ *PR #18647 approved on GitHub* — clean pass, nothing to flag'
    );
  });

  test('shows a "needs changes" badge without a reason', async () => {
    runPrReview.mockResolvedValue({
      ok: true,
      commentUrl: REVIEW_COMMENT_URL,
      counts: null,
      summary: null,
      verdict: { verdict: 'REQUEST_CHANGES', reason: null, label: '🚫 Needs changes' },
    });
    await request(app).post('/slack/events').send(eyesPayload());

    expect(replyToThread.mock.calls[1][2]).toBe(
      `The review of PR #18647 is complete; please view it <${REVIEW_COMMENT_URL}|here>.\n*🚫 Needs changes*`
    );
  });

  test('omits the verdict badge when the run reported none', async () => {
    runPrReview.mockResolvedValue({
      ok: true, commentUrl: REVIEW_COMMENT_URL, counts: null, summary: null, verdict: null,
    });
    await request(app).post('/slack/events').send(eyesPayload());

    expect(replyToThread.mock.calls[1][2]).toBe(
      `The review of PR #18647 is complete; please view it <${REVIEW_COMMENT_URL}|here>.`
    );
  });

  test('emits no preview at all on success — the thread reply is the only output', async () => {
    await request(app).post('/slack/events').send(eyesPayload());

    // Both replies pass notify: false, so replyToThread contributes no previews either.
    expect(replyToThread.mock.calls.every(c => c[3]?.notify === false)).toBe(true);
    expect(preview).not.toHaveBeenCalled();
  });

  test('failure preview links back to the reacted Slack thread, shortened', async () => {
    runPrReview.mockResolvedValue({ ok: false, error: 'boom' });
    await request(app).post('/slack/events').send(eyesPayload());

    expect(buildThreadLink).toHaveBeenCalledWith('C05F65TBB9P', '1712345678.901234');
    expect(preview.mock.calls[0][0]).toContain(`<${REVIEW_THREAD_LINK}|Go to thread>`);
  });

  test('failure preview omits the thread line when SLACK_WORKSPACE is unset', async () => {
    buildThreadLink.mockReturnValue(null);
    runPrReview.mockResolvedValue({ ok: false, error: 'boom' });
    await request(app).post('/slack/events').send(eyesPayload());

    expect(preview.mock.calls[0][0]).not.toContain('Go to thread');
  });

  test('says nothing was posted when the review found nothing', async () => {
    runPrReview.mockResolvedValue({ ok: true, commentUrl: null, counts: { high: 0, medium: 0, low: 0 } });
    await request(app).post('/slack/events').send(eyesPayload());

    expect(replyToThread).toHaveBeenNthCalledWith(
      2,
      'C05F65TBB9P',
      '1712345678.901234',
      '✅ *PR #18647 approved on GitHub* — no blocking findings.',
      {
        notify: false,
        blocks: [
          { type: 'section', text: { type: 'mrkdwn', text: '✅ *PR #18647 approved on GitHub* — no blocking findings.' } },
          expect.objectContaining({ type: 'actions' }),
        ],
      }
    );
  });

  test('reports failures to the preview channel only, not the team thread', async () => {
    runPrReview.mockResolvedValue({ ok: false, error: 'claude exited 1: boom' });
    await request(app).post('/slack/events').send(eyesPayload());

    expect(replyToThread).toHaveBeenCalledTimes(1); // only the "starting" reply
    const previewText = preview.mock.calls.map(c => c[0]).join('\n');
    expect(previewText).toContain('Code review failed');
    expect(previewText).toContain('claude exited 1: boom');
    // A failure never reaches the "starting" message cleanup — it stays as-is.
    expect(deleteStartingReviewMessages).not.toHaveBeenCalled();
  });

  test('reviews every PR linked in the message, deduped', async () => {
    fetchMessage.mockResolvedValue({
      ts: '1712345678.901234',
      text: 'em co 2 PR <https://github.com/Everfit-io/everfit-api/pull/100> va <https://github.com/Everfit-io/everfit-api/pull/200> va lai <https://github.com/Everfit-io/everfit-api/pull/100>',
    });
    await request(app).post('/slack/events').send(eyesPayload());

    expect(runPrReview).toHaveBeenCalledTimes(2);
    expect(runPrReview).toHaveBeenCalledWith('https://github.com/Everfit-io/everfit-api/pull/100', expect.any(Object));
    expect(runPrReview).toHaveBeenCalledWith('https://github.com/Everfit-io/everfit-api/pull/200', expect.any(Object));
  });

  test('reviews my own message too (👀 is not routed by item_user)', async () => {
    await request(app).post('/slack/events').send(eyesPayload({ item_user: 'U093ZDNQJF3' }));
    expect(runPrReview).toHaveBeenCalledTimes(1);
  });

  test('ignores 👀 from other users', async () => {
    await request(app).post('/slack/events').send(eyesPayload({ user: 'UOTHER' }));
    expect(runPrReview).not.toHaveBeenCalled();
  });

  test('ignores 👀 outside SLACK_REVIEW_CODE_CHANNEL', async () => {
    await request(app).post('/slack/events').send(
      eyesPayload({ item: { type: 'message', channel: 'COTHER', ts: '1.2' } })
    );
    expect(runPrReview).not.toHaveBeenCalled();
  });

  test('ignores messages without a GitHub PR link', async () => {
    fetchMessage.mockResolvedValue({ ts: '1712345678.901234', text: 'just a normal chat' });
    await request(app).post('/slack/events').send(eyesPayload());
    expect(runPrReview).not.toHaveBeenCalled();
    expect(replyToThread).not.toHaveBeenCalled();
  });

  test('does nothing when the original message cannot be fetched', async () => {
    fetchMessage.mockResolvedValue(null);
    await request(app).post('/slack/events').send(eyesPayload());
    expect(runPrReview).not.toHaveBeenCalled();
    expect(replyToThread).not.toHaveBeenCalled();
  });

  test('skips when 👀 is on a thread reply (item ts !== fetched message ts)', async () => {
    await request(app).post('/slack/events').send(eyesPayload({
      item: { type: 'message', channel: 'C05F65TBB9P', ts: '1712345999.000000' },
    }));
    expect(runPrReview).not.toHaveBeenCalled();
  });

  test('does not approve when findings were posted and no verdict came back', async () => {
    await request(app).post('/slack/events').send(eyesPayload());
    expect(approvePr).not.toHaveBeenCalled();
    expect(transitionIssue).not.toHaveBeenCalled();
  });

  test('never touches Jira — 👀 only reviews', async () => {
    runPrReview.mockResolvedValue({ ok: true, commentUrl: null, counts: null, summary: null });
    await request(app).post('/slack/events').send(eyesPayload());
    expect(transitionIssue).not.toHaveBeenCalled();
  });

  test('ignores a second 👀 while the same PR is still under review, then allows one after it finishes', async () => {
    let finishFirst;
    runPrReview.mockImplementationOnce(() => new Promise(resolve => {
      finishFirst = () => resolve({ ok: true, commentUrl: REVIEW_COMMENT_URL });
    }));

    const first = request(app).post('/slack/events').send(eyesPayload());
    first.catch(() => {});
    // Wait until the first run is genuinely parked inside the never-resolving
    // runPrReview call — it only gets there after reviewsInFlight.add(prUrl),
    // so this proves the guard is armed before the duplicate is sent.
    await waitUntil(() => runPrReview.mock.calls.length === 1);

    const second = request(app).post('/slack/events').send(eyesPayload());
    second.catch(() => {}); // supertest requests are lazy until awaited/then'd
    // fetchMessage is called unconditionally on every 👀, guard or not — wait
    // for it so we know the duplicate's handler actually ran to completion,
    // rather than the assertion below passing only because it hadn't yet.
    await waitUntil(() => fetchMessage.mock.calls.length === 2);
    await second;

    expect(runPrReview).toHaveBeenCalledTimes(1); // the in-flight guard caught the duplicate

    finishFirst();
    await first;

    // Guard releases once the first run finishes — a third 👀 now goes through.
    await request(app).post('/slack/events').send(eyesPayload());
    await waitUntil(() => runPrReview.mock.calls.length === 2);
  });

  test('skips a disallowed repo without ever announcing the review in the thread', async () => {
    reviewSkipReason.mockReturnValue(
      '"everfit-cms" is not in REVIEW_ALLOWED_REPOS (everfit-api, file-service)'
    );
    await request(app).post('/slack/events').send(eyesPayload());

    expect(runPrReview).not.toHaveBeenCalled();
    expect(replyToThread).not.toHaveBeenCalled(); // no dangling "Starting code review"
    expect(preview).toHaveBeenCalledTimes(1);
    expect(preview.mock.calls[0][0]).toContain('Code review skipped');
    expect(preview.mock.calls[0][0]).toContain('not in REVIEW_ALLOWED_REPOS');
  });

  test('skip preview still links back to the reacted thread', async () => {
    reviewSkipReason.mockReturnValue('no local clone for "everfit-cms"');
    await request(app).post('/slack/events').send(eyesPayload());

    expect(preview.mock.calls[0][0]).toContain(`<${REVIEW_THREAD_LINK}|Go to thread>`);
  });

  // ─── "noted, not fixing now" button (P3-only reviews) ───────────────────────

  describe('acknowledge button eligibility', () => {
    const ACK_LABEL = '👍 #18647 noted, not fixing now';
    const run = async result => {
      runPrReview.mockResolvedValue({ ok: true, commentUrl: REVIEW_COMMENT_URL, summary: null, ...result });
      await request(app).post('/slack/events').send(eyesPayload());
      await waitUntil(() => replyToThread.mock.calls.length >= 2);
      return (replyToThread.mock.calls[1][3]?.blocks || []).filter(b => b.type === 'actions').flatMap(b => b.elements);
    };
    const p3Only = { counts: { high: 0, medium: 0, low: 2 }, verdict: { verdict: 'COMMENT', reason: 'no blocking defects', label: '💬 Reviewed' } };

    test('P3-only findings with a COMMENT verdict get "Review again" plus the green acknowledge button', async () => {
      const elements = await run(p3Only);

      expect(elements).toEqual([
        {
          type: 'button',
          action_id: 'review_pr_again',
          text: { type: 'plain_text', text: '🔍 Review #18647 again', emoji: true },
          value: REVIEW_PR_URL,
        },
        {
          type: 'button',
          action_id: 'review_pr_ack',
          text: { type: 'plain_text', text: ACK_LABEL, emoji: true },
          value: REVIEW_PR_URL,
          style: 'primary',
        },
      ]);
    });

    test('a Medium finding keeps the acknowledge button off', async () => {
      const elements = await run({ ...p3Only, counts: { high: 0, medium: 1, low: 2 } });
      expect(elements.map(e => e.action_id)).toEqual(['review_pr_again']);
    });

    test('a High finding keeps the acknowledge button off', async () => {
      const elements = await run({ ...p3Only, counts: { high: 1, medium: 0, low: 0 } });
      expect(elements.map(e => e.action_id)).toEqual(['review_pr_again']);
    });

    test('REQUEST_CHANGES blocks it even when only P3 counts were reported', async () => {
      const elements = await run({ ...p3Only, verdict: { verdict: 'REQUEST_CHANGES', reason: 'x', label: '🚫 Needs changes' } });
      expect(elements.map(e => e.action_id)).toEqual(['review_pr_again']);
    });

    test('unreported counts never qualify', async () => {
      const elements = await run({ ...p3Only, counts: null });
      expect(elements.map(e => e.action_id)).toEqual(['review_pr_again']);
    });

    test('zero findings of any severity does not qualify (nothing to acknowledge)', async () => {
      const elements = await run({ ...p3Only, counts: { high: 0, medium: 0, low: 0 } });
      expect(elements.map(e => e.action_id)).toEqual(['review_pr_again']);
    });

    test('an APPROVE verdict whose GitHub approval failed still offers the button', async () => {
      approvePr.mockResolvedValue(false);
      const elements = await run({ ...p3Only, verdict: { verdict: 'APPROVE', reason: 'clean', label: '✅ Ready to merge' } });
      expect(elements.map(e => e.action_id)).toEqual(['review_pr_again', 'review_pr_ack']);
    });

    test('an auto-approved PR gets "Review again" only — never the acknowledge button', async () => {
      runPrReview.mockResolvedValue({
        ok: true, commentUrl: REVIEW_COMMENT_URL, summary: null, ...p3Only,
        verdict: { verdict: 'APPROVE', reason: 'clean', label: '✅ Ready to merge' },
      });
      await request(app).post('/slack/events').send(eyesPayload());
      await waitUntil(() => replyToThread.mock.calls.length >= 2);
      const elements = replyToThread.mock.calls[1][3].blocks[1].elements;
      expect(elements.map(e => e.action_id)).toEqual(['review_pr_again']);
    });
  });

  // ─── PR link shapes ────────────────────────────────────────────────────────

  test('reviews a PR whose message text is a bare "github.com/..." label (real URL only in the rich_text link)', async () => {
    fetchMessage.mockResolvedValue({
      ts: '1712345678.901234',
      text: 'PR: github.com/Everfit-io/everfit-api/pull/19942',
      blocks: [{
        type: 'rich_text',
        elements: [{
          type: 'rich_text_section',
          elements: [
            { type: 'text', text: 'PR: ' },
            { type: 'link', url: 'https://github.com/Everfit-io/everfit-api/pull/19942', text: 'github.com/Everfit-io/everfit-api/pull/19942' },
          ],
        }],
      }],
    });
    await request(app).post('/slack/events').send(eyesPayload());
    await waitUntil(() => runPrReview.mock.calls.length === 1);

    // One review for the one PR — label and href dedupe to the same URL.
    expect(runPrReview).toHaveBeenCalledTimes(1);
    expect(runPrReview).toHaveBeenCalledWith('https://github.com/Everfit-io/everfit-api/pull/19942', expect.any(Object));
  });

  test('reviews a PR written without a scheme when the text field is all there is', async () => {
    fetchMessage.mockResolvedValue({
      ts: '1712345678.901234',
      text: 'PR: github.com/Everfit-io/everfit-api/pull/19942',
    });
    await request(app).post('/slack/events').send(eyesPayload());
    await waitUntil(() => runPrReview.mock.calls.length === 1);

    expect(runPrReview).toHaveBeenCalledWith('https://github.com/Everfit-io/everfit-api/pull/19942', expect.any(Object));
  });

  test('reviews only the linked PR, not one merely mentioned in the unfurl description', async () => {
    const infraPr = 'https://github.com/Everfit-io/everfit-infra/pull/1907';
    fetchMessage.mockResolvedValue({
      ts: '1712345678.901234',
      text: `<!subteam^S1> <${infraPr}|github.com/Everfit-io/everfit-infra/pull/1907>`,
      attachments: [{
        from_url: infraPr,
        title_link: infraPr,
        text: 'Must deploy before <https://github.com/Everfit-io/everfit-microservices/pull/4935|everfit-microservices#4935>.',
      }],
    });
    await request(app).post('/slack/events').send(eyesPayload());
    await waitUntil(() => runPrReview.mock.calls.length === 1);
    await new Promise(resolve => setTimeout(resolve, 30));

    expect(runPrReview).toHaveBeenCalledTimes(1);
    expect(runPrReview).toHaveBeenCalledWith(infraPr, expect.any(Object));
  });

  test('reviews the PR a link actually points at, not the PR its display label names', async () => {
    const target = 'https://github.com/Everfit-io/everfit-api/pull/19942';
    fetchMessage.mockResolvedValue({
      ts: '1712345678.901234',
      text: `PR: <${target}|github.com/Everfit-io/everfit-api/pull/19999>`,
      blocks: [{
        type: 'rich_text',
        elements: [{ type: 'rich_text_section', elements: [
          { type: 'text', text: 'PR: ' },
          { type: 'link', url: target, text: 'github.com/Everfit-io/everfit-api/pull/19999' },
        ] }],
      }],
    });
    await request(app).post('/slack/events').send(eyesPayload());
    await waitUntil(() => runPrReview.mock.calls.length === 1);
    await new Promise(resolve => setTimeout(resolve, 30));

    expect(runPrReview).toHaveBeenCalledTimes(1);
    expect(runPrReview).toHaveBeenCalledWith(target, expect.any(Object));
  });

  test('still ignores a message with no PR link anywhere', async () => {
    fetchMessage.mockResolvedValue({ ts: '1712345678.901234', text: 'PR: coming soon', blocks: [] });
    await request(app).post('/slack/events').send(eyesPayload());
    await new Promise(resolve => setTimeout(resolve, 30));

    expect(runPrReview).not.toHaveBeenCalled();
    expect(replyToThread).not.toHaveBeenCalled();
  });

  // ─── merged PRs ────────────────────────────────────────────────────────────

  test('skips a merged PR without announcing anything in the thread', async () => {
    fetchPrData.mockResolvedValue({ title: 'feat: UP-1 x', baseBranch: 'develop', merged: true });
    await request(app).post('/slack/events').send(eyesPayload());
    await waitUntil(() => preview.mock.calls.length >= 1);

    expect(fetchPrData).toHaveBeenCalledWith(REVIEW_PR_URL);
    expect(runPrReview).not.toHaveBeenCalled();
    expect(replyToThread).not.toHaveBeenCalled();
    expect(approvePr).not.toHaveBeenCalled();
    expect(preview).toHaveBeenCalledTimes(1);
    expect(preview.mock.calls[0][0]).toBe(
      `⏭️ *Code review skipped* — PR <${REVIEW_PR_URL}|#18647>\n\`PR is already merged\`\n<${REVIEW_THREAD_LINK}|Go to thread>`
    );
  });

  test('reviews an open PR (merged: false)', async () => {
    fetchPrData.mockResolvedValue({ title: 'feat: UP-1 x', baseBranch: 'develop', merged: false });
    await request(app).post('/slack/events').send(eyesPayload());
    await waitUntil(() => runPrReview.mock.calls.length === 1);
  });

  test('still reviews when the PR state lookup fails (fetchPrData → null)', async () => {
    fetchPrData.mockResolvedValue(null);
    await request(app).post('/slack/events').send(eyesPayload());
    await waitUntil(() => runPrReview.mock.calls.length === 1);
  });

  test('a merged PR releases the in-flight guard so a later 👀 is evaluated again', async () => {
    fetchPrData.mockResolvedValueOnce({ title: 't', baseBranch: 'develop', merged: true });
    await request(app).post('/slack/events').send(eyesPayload());
    await waitUntil(() => preview.mock.calls.length === 1);
    expect(runPrReview).not.toHaveBeenCalled();

    await request(app).post('/slack/events').send(eyesPayload());
    await waitUntil(() => runPrReview.mock.calls.length === 1);
  });

  // ─── multiple PRs in one message ───────────────────────────────────────────

  describe('multiple PRs in one message', () => {
    const PR_A = 'https://github.com/Everfit-io/everfit-api/pull/30001';
    const PR_B = 'https://github.com/Everfit-io/everfit-api/pull/30002';

    beforeEach(() => {
      fetchMessage.mockResolvedValue({
        ts: '1712345678.901234',
        text: `please review <${PR_A}> and <${PR_B}>`,
      });
    });

    test('starts every review without waiting for the previous one to finish', async () => {
      const finish = {};
      runPrReview.mockImplementation(url => new Promise(resolve => {
        finish[url] = () => resolve({ ok: true, commentUrl: `${url}#issuecomment-1`, counts: null, summary: null });
      }));

      await request(app).post('/slack/events').send(eyesPayload());
      // Both runs are in flight while neither has resolved — sequential code would stop at one.
      await waitUntil(() => runPrReview.mock.calls.length === 2);
      expect(runPrReview).toHaveBeenCalledWith(PR_A, expect.any(Object));
      expect(runPrReview).toHaveBeenCalledWith(PR_B, expect.any(Object));

      finish[PR_B]();
      finish[PR_A]();
      await waitUntil(() => replyToThread.mock.calls.length === 4);
    });

    test('each PR gets its own start reply and completion reply carrying its own PR number', async () => {
      await request(app).post('/slack/events').send(eyesPayload());
      await waitUntil(() => replyToThread.mock.calls.length === 4);

      const texts = replyToThread.mock.calls.map(c => c[2]);
      expect(texts).toContain('Starting code review for PR #30001. Will post results here shortly.');
      expect(texts).toContain('Starting code review for PR #30002. Will post results here shortly.');

      const againValues = replyToThread.mock.calls
        .flatMap(c => c[3]?.blocks || [])
        .filter(b => b.type === 'actions')
        .flatMap(b => b.elements)
        .filter(e => e.action_id === 'review_pr_again')
        .map(e => [e.text.text, e.value]);
      expect(againValues).toEqual(expect.arrayContaining([
        ['🔍 Review #30001 again', PR_A],
        ['🔍 Review #30002 again', PR_B],
      ]));
    });

    test('one failing review does not stop or hide the other', async () => {
      runPrReview.mockImplementation(async url => (
        url === PR_A
          ? { ok: false, error: 'claude exited with code 1' }
          : { ok: true, commentUrl: `${PR_B}#issuecomment-2`, counts: null, summary: null }
      ));

      await request(app).post('/slack/events').send(eyesPayload());
      await waitUntil(() => replyToThread.mock.calls.some(c => c[2].startsWith('The review of PR')));

      expect(preview.mock.calls.some(c => c[0].includes('Code review failed') && c[0].includes('#30001'))).toBe(true);
      expect(replyToThread.mock.calls.some(c => c[2].includes(`${PR_B}#issuecomment-2`))).toBe(true);
    });

    test('an unexpected throw in one run does not abort the other', async () => {
      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      runPrReview.mockImplementation(async url => {
        if (url === PR_A) throw new Error('boom');
        return { ok: true, commentUrl: `${PR_B}#issuecomment-3`, counts: null, summary: null };
      });

      await request(app).post('/slack/events').send(eyesPayload());
      await waitUntil(() => replyToThread.mock.calls.some(c => c[2].startsWith('The review of PR')));
      await waitUntil(() => errSpy.mock.calls.length > 0);

      expect(errSpy).toHaveBeenCalledWith(expect.stringContaining(PR_A), expect.any(Error));
      errSpy.mockRestore();
    });

    test('a merged PR is skipped while the other is still reviewed', async () => {
      fetchPrData.mockImplementation(async url => ({
        title: 't', baseBranch: 'develop', merged: url === PR_A,
      }));

      await request(app).post('/slack/events').send(eyesPayload());
      await waitUntil(() => runPrReview.mock.calls.length === 1);

      expect(runPrReview).toHaveBeenCalledWith(PR_B, expect.any(Object));
      expect(runPrReview).not.toHaveBeenCalledWith(PR_A);
      await waitUntil(() => preview.mock.calls.some(c => c[0].includes('already merged') && c[0].includes('#30001')));
    });
  });

  // ─── auto-approval on a clean review ───────────────────────────────────────

  describe('auto-approval', () => {
    beforeEach(() => {
      approvePr.mockResolvedValue(true);
    });

    test('approves on GitHub when the verdict is APPROVE, even with findings posted', async () => {
      runPrReview.mockResolvedValue({
        ok: true,
        commentUrl: REVIEW_COMMENT_URL,
        counts: { high: 0, medium: 0, low: 1 },
        summary: REVIEW_DIGEST,
        verdict: { verdict: 'APPROVE', reason: 'only nits left', label: '✅ Ready to merge' },
      });
      await request(app).post('/slack/events').send(eyesPayload());

      expect(approvePr).toHaveBeenCalledWith(
        REVIEW_PR_URL,
        '✅ Auto-approved after an automated code review — only nits left'
      );
      expect(replyToThread.mock.calls[1][2]).toBe(
        `✅ *PR #18647 approved on GitHub* — only nits left · <${REVIEW_COMMENT_URL}|full review>\n\n${REVIEW_DIGEST}`
      );
      expect(reactToMessage).toHaveBeenCalledWith('C05F65TBB9P', '1712345678.901234', 'white_check_mark');
    });

    test('approves when nothing was posted and no verdict came back', async () => {
      runPrReview.mockResolvedValue({ ok: true, commentUrl: null, counts: null, summary: null });
      await request(app).post('/slack/events').send(eyesPayload());

      expect(approvePr).toHaveBeenCalledWith(
        REVIEW_PR_URL,
        '✅ Auto-approved after an automated code review — no blocking findings.'
      );
      expect(replyToThread.mock.calls[1][2]).toBe('✅ *PR #18647 approved on GitHub* — no blocking findings.');
      expect(reactToMessage).toHaveBeenCalledWith('C05F65TBB9P', '1712345678.901234', 'white_check_mark');
    });

    test('the approved reply says it once — no "review is complete" or badge above it', async () => {
      runPrReview.mockResolvedValue({
        ok: true,
        commentUrl: REVIEW_COMMENT_URL,
        counts: { high: 0, medium: 0, low: 1 },
        summary: null,
        verdict: { verdict: 'APPROVE', reason: 'only nits left', label: '✅ Ready to merge' },
      });
      await request(app).post('/slack/events').send(eyesPayload());

      const doneText = replyToThread.mock.calls[1][2];
      expect(doneText).not.toContain('is complete');
      expect(doneText).not.toContain('Ready to merge');
      expect(doneText.split('\n')[0]).toBe(
        `✅ *PR #18647 approved on GitHub* — only nits left · <${REVIEW_COMMENT_URL}|full review> (🔴 0 High · 🟡 0 Medium · 🟢 1 Low)`
      );
    });

    test('does not approve when the verdict asks for changes, even with nothing posted', async () => {
      runPrReview.mockResolvedValue({
        ok: true,
        commentUrl: null,
        counts: null,
        summary: null,
        verdict: { verdict: 'REQUEST_CHANGES', reason: 'design needs rework', label: '🚫 Needs changes' },
      });
      await request(app).post('/slack/events').send(eyesPayload());

      expect(approvePr).not.toHaveBeenCalled();
      expect(replyToThread.mock.calls[1][2]).not.toContain('approved on GitHub');
      expect(reactToMessage).not.toHaveBeenCalled();
    });

    test('does not approve a COMMENT verdict with findings posted', async () => {
      runPrReview.mockResolvedValue({
        ok: true,
        commentUrl: REVIEW_COMMENT_URL,
        counts: null,
        summary: null,
        verdict: { verdict: 'COMMENT', reason: 'worth a look', label: '💬 Reviewed' },
      });
      await request(app).post('/slack/events').send(eyesPayload());

      expect(approvePr).not.toHaveBeenCalled();
    });

    test('a failed approval is previewed, never claimed in the thread', async () => {
      approvePr.mockResolvedValue(false);
      runPrReview.mockResolvedValue({ ok: true, commentUrl: null, counts: null, summary: null });
      await request(app).post('/slack/events').send(eyesPayload());

      expect(replyToThread.mock.calls[1][2]).toBe('The review of PR #18647 is complete — no findings to post.');
      expect(preview).toHaveBeenCalledTimes(1);
      expect(preview.mock.calls[0][0]).toContain('PR auto-approve failed');
      expect(preview.mock.calls[0][0]).toContain(`<${REVIEW_THREAD_LINK}|Go to thread>`);
      expect(preview.mock.calls[0][1]).toEqual({ tag: false });
      expect(reactToMessage).not.toHaveBeenCalled();
    });

    test('a failed reaction is previewed with the Slack error, even though the approval succeeded', async () => {
      reactToMessage.mockResolvedValue({ ok: false, error: 'missing_scope' });
      runPrReview.mockResolvedValue({ ok: true, commentUrl: null, counts: null, summary: null });
      await request(app).post('/slack/events').send(eyesPayload());

      expect(approvePr).toHaveBeenCalledTimes(1);
      expect(replyToThread.mock.calls[1][2]).toBe('✅ *PR #18647 approved on GitHub* — no blocking findings.');
      expect(preview).toHaveBeenCalledTimes(1);
      expect(preview.mock.calls[0][0]).toContain('reaction failed');
      expect(preview.mock.calls[0][0]).toContain('missing_scope');
      expect(preview.mock.calls[0][1]).toEqual({ tag: false });
    });

    test('a successful approval stays silent in the preview channel', async () => {
      runPrReview.mockResolvedValue({ ok: true, commentUrl: null, counts: null, summary: null });
      await request(app).post('/slack/events').send(eyesPayload());

      expect(preview).not.toHaveBeenCalled();
    });

    test('approves regardless of DRY_RUN', async () => {
      process.env.DRY_RUN = 'true';
      runPrReview.mockResolvedValue({ ok: true, commentUrl: null, counts: null, summary: null });
      await request(app).post('/slack/events').send(eyesPayload());

      expect(approvePr).toHaveBeenCalledTimes(1);
      delete process.env.DRY_RUN;
    });
  });
});

// ─── handleDeleteStartingReviewsReaction (🗑️ → manual "Starting review" cleanup) ──

function wastebasketPayload(overrides = {}) {
  return {
    type: 'event_callback',
    event: {
      type: 'reaction_added',
      user: 'U093ZDNQJF3', // me
      reaction: 'wastebasket',
      item_user: 'UTEAMMATE',
      item: {
        type: 'message',
        channel: 'C05F65TBB9P', // SLACK_REVIEW_CODE_CHANNEL
        ts: '1712345678.901234',
      },
      ...overrides,
    },
  };
}

describe('handleDeleteStartingReviewsReaction', () => {
  beforeEach(() => {
    buildThreadLink.mockReturnValue(REVIEW_THREAD_LINK);
    fetchMessage.mockResolvedValue({ ts: '1712345678.901234', text: 'whatever is in this thread' });
    deleteStartingReviewMessages.mockResolvedValue(2);
  });

  test('sweeps the thread with no PR number and previews the count', async () => {
    await request(app).post('/slack/events').send(wastebasketPayload());

    expect(deleteStartingReviewMessages).toHaveBeenCalledWith('C05F65TBB9P', '1712345678.901234');
    expect(preview).toHaveBeenCalledWith(
      `🗑️ *Deleted 2 "Starting review" messages*`,
      { tag: false }
    );
  });

  test('singularizes the preview text when exactly one message was deleted', async () => {
    deleteStartingReviewMessages.mockResolvedValue(1);
    await request(app).post('/slack/events').send(wastebasketPayload());

    expect(preview).toHaveBeenCalledWith(
      `🗑️ *Deleted 1 "Starting review" message*`,
      { tag: false }
    );
  });

  test('previews zero deletions too — never silently swallows the reaction', async () => {
    deleteStartingReviewMessages.mockResolvedValue(0);
    await request(app).post('/slack/events').send(wastebasketPayload());

    expect(preview.mock.calls[0][0]).toContain('Deleted 0 "Starting review" messages');
  });

  test('omits the thread line when SLACK_WORKSPACE is unset', async () => {
    buildThreadLink.mockReturnValue(null);
    await request(app).post('/slack/events').send(wastebasketPayload());

    expect(preview.mock.calls[0][0]).not.toContain('Go to thread');
  });

  test('ignores 🗑️ from other users', async () => {
    await request(app).post('/slack/events').send(wastebasketPayload({ user: 'UOTHER' }));
    expect(deleteStartingReviewMessages).not.toHaveBeenCalled();
  });

  test('outside SLACK_REVIEW_CODE_CHANNEL it deletes only the reacted message', async () => {
    deleteAnyMessage.mockResolvedValue({ ok: true });
    await request(app).post('/slack/events').send(
      wastebasketPayload({ item: { type: 'message', channel: 'COTHER', ts: '1.2' } })
    );
    await waitUntil(() => deleteAnyMessage.mock.calls.length === 1);
    expect(deleteAnyMessage).toHaveBeenCalledWith('COTHER', '1.2');
    expect(deleteStartingReviewMessages).not.toHaveBeenCalled();
    expect(fetchMessage).not.toHaveBeenCalled();
  });

  test('outside the review channel a refused delete is previewed', async () => {
    deleteAnyMessage.mockResolvedValue({ ok: false, error: 'cant_delete_message' });
    await request(app).post('/slack/events').send(
      wastebasketPayload({ item: { type: 'message', channel: 'COTHER', ts: '1.2' } })
    );
    await waitUntil(() => preview.mock.calls.length === 1);
    expect(preview).toHaveBeenCalledWith("⚠️ *Couldn't delete the message*\n`cant_delete_message`", { tag: false });
  });

  test('outside the review channel, 🗑️ from other users is ignored', async () => {
    await request(app).post('/slack/events').send(
      wastebasketPayload({ user: 'UOTHER', item: { type: 'message', channel: 'COTHER', ts: '1.2' } })
    );
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(deleteAnyMessage).not.toHaveBeenCalled();
  });

  test('a 🗑️ on a thread reply never sweeps the thread', async () => {
    fetchMessage.mockResolvedValue({ ts: '1712345999.000000', text: 'the nearest root, not the reply' });
    await request(app).post('/slack/events').send(wastebasketPayload());

    expect(deleteStartingReviewMessages).not.toHaveBeenCalled();
  });

  test('does nothing when the reacted message cannot be fetched', async () => {
    fetchMessage.mockResolvedValue(null);
    await request(app).post('/slack/events').send(wastebasketPayload());

    expect(deleteStartingReviewMessages).not.toHaveBeenCalled();
    expect(preview).not.toHaveBeenCalled();
  });

  test('never touches Jira, GitHub, or the team thread', async () => {
    await request(app).post('/slack/events').send(wastebasketPayload());

    expect(transitionIssue).not.toHaveBeenCalled();
    expect(approvePr).not.toHaveBeenCalled();
    expect(replyToThread).not.toHaveBeenCalled();
  });
});

// ─── 🗑️ on one of the bot's own thread replies → delete it ─────────────────────

describe('handleDeleteBotReply (🗑️ on a thread reply)', () => {
  const REPLY_TS = '1712345999.000100';
  const ROOT_TS = '1712345678.901234';

  beforeEach(() => {
    buildThreadLink.mockReturnValue(REVIEW_THREAD_LINK);
    // conversations.history hands back the nearest root for a reply's ts
    fetchMessage.mockResolvedValue({ ts: ROOT_TS, text: 'root with the PR link' });
    fetchThreadReply.mockResolvedValue({ ts: REPLY_TS, thread_ts: ROOT_TS, bot_id: 'B123', text: 'The review is complete' });
    deleteMessage.mockResolvedValue({ ok: true });
  });

  const reactOnReply = (overrides = {}) =>
    request(app).post('/slack/events').send(wastebasketPayload({
      item_user: 'UBOT',
      item: { type: 'message', channel: 'C05F65TBB9P', ts: REPLY_TS },
      ...overrides,
    }));

  test('deletes a reply the bot posted and previews it without a thread link', async () => {
    await reactOnReply();

    expect(fetchThreadReply).toHaveBeenCalledWith('C05F65TBB9P', REPLY_TS);
    expect(deleteMessage).toHaveBeenCalledWith('C05F65TBB9P', REPLY_TS);
    expect(buildThreadLink).not.toHaveBeenCalled();
    expect(preview).toHaveBeenCalledWith(`🗑️ *Deleted the bot's reply*`, { tag: false });
  });

  test('leaves a reply written by a person alone', async () => {
    fetchThreadReply.mockResolvedValue({ ts: REPLY_TS, thread_ts: ROOT_TS, user: 'UTEAMMATE', text: 'LGTM' });
    await reactOnReply();

    expect(deleteMessage).not.toHaveBeenCalled();
    expect(preview).not.toHaveBeenCalled();
  });

  test('does nothing when the reply cannot be fetched', async () => {
    fetchThreadReply.mockResolvedValue(null);
    await reactOnReply();

    expect(deleteMessage).not.toHaveBeenCalled();
    expect(preview).not.toHaveBeenCalled();
  });

  test('surfaces a refused delete instead of claiming success', async () => {
    deleteMessage.mockResolvedValue({ ok: false, error: 'cant_delete_message' });
    await reactOnReply();

    expect(preview).toHaveBeenCalledTimes(1);
    expect(preview).toHaveBeenCalledWith(
      `⚠️ *Couldn't delete the bot's reply*\n\`cant_delete_message\``,
      { tag: false }
    );
  });

  test('ignores 🗑️ on a reply from other users', async () => {
    await reactOnReply({ user: 'UOTHER' });
    expect(fetchThreadReply).not.toHaveBeenCalled();
    expect(deleteMessage).not.toHaveBeenCalled();
  });

  test('ignores 🗑️ on a reply outside SLACK_REVIEW_CODE_CHANNEL', async () => {
    await reactOnReply({ item: { type: 'message', channel: 'COTHER', ts: REPLY_TS } });
    expect(fetchThreadReply).not.toHaveBeenCalled();
    expect(deleteMessage).not.toHaveBeenCalled();
  });

  test('a 🗑️ on the root message still sweeps starting messages and never deletes the root', async () => {
    fetchMessage.mockResolvedValue({ ts: ROOT_TS, text: 'root' });
    deleteStartingReviewMessages.mockResolvedValue(1);
    await request(app).post('/slack/events').send(wastebasketPayload());

    expect(deleteStartingReviewMessages).toHaveBeenCalledWith('C05F65TBB9P', ROOT_TS);
    expect(fetchThreadReply).not.toHaveBeenCalled();
    expect(deleteMessage).not.toHaveBeenCalled();
  });
});

// ─── POST /slack/interactive — "Review again" button ───────────────────────────

function reviewAgainPayload(overrides = {}) {
  return {
    type: 'block_actions',
    user: { id: 'UTEAMMATE' },
    channel: { id: 'C05F65TBB9P' },
    message: { ts: '1712345678.901234', thread_ts: '1712345678.901234' },
    response_url: 'https://hooks.slack.com/actions/T000/123/abc',
    actions: [{ action_id: 'review_pr_again', value: REVIEW_PR_URL }],
    ...overrides,
  };
}

function postInteraction(payload) {
  return request(app)
    .post('/slack/interactive')
    .type('form')
    .send({ payload: JSON.stringify(payload) });
}

describe('POST /slack/interactive — Review again button', () => {
  // The teammate budget is a real per-PR counter with no test-only reset (a
  // process restart is the only reset in production), so every independent
  // test below uses its own PR URL/number to stay isolated from the others.
  let n = 20000;
  const freshPrUrl = () => `https://github.com/Everfit-io/everfit-api/pull/${n++}`;

  beforeEach(() => {
    runPrReview.mockResolvedValue({ ok: true, commentUrl: REVIEW_COMMENT_URL, counts: null, summary: null });
    buildThreadLink.mockReturnValue(null);
  });

  test('a teammate click starts a re-review in the original thread', async () => {
    const prUrl = freshPrUrl();
    const prNumber = prUrl.match(/\/pull\/(\d+)/)[1];
    await postInteraction(reviewAgainPayload({ actions: [{ action_id: 'review_pr_again', value: prUrl }] }));

    expect(runPrReview).toHaveBeenCalledWith(prUrl, expect.any(Object));
    const startText = `Starting code review for PR #${prNumber}. Will post results here shortly.`;
    expect(replyToThread.mock.calls[0]).toEqual([
      'C05F65TBB9P',
      '1712345678.901234',
      startText,
      { notify: false, blocks: cancelBlocksFor(startText, prUrl, prNumber) },
    ]);
  });

  describe('refuses when the PR has no new commits since the last review', () => {
    const SHA_1 = '1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const SHA_2 = '2222222bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    const ownerClick = prUrl => reviewAgainPayload({
      user: { id: 'U093ZDNQJF3' },
      actions: [{ action_id: 'review_pr_again', value: prUrl }],
    });
    const teammateClick = prUrl => reviewAgainPayload({ actions: [{ action_id: 'review_pr_again', value: prUrl }] });
    const prWithHead = headSha => ({ title: 't', baseBranch: 'develop', merged: false, headSha });

    // Runs one full review for `prUrl` (the owner clicking) at head `sha`, and waits for it to finish.
    async function reviewOnce(prUrl, sha) {
      fetchPrData.mockResolvedValue(prWithHead(sha));
      const before = replyToThread.mock.calls.length;
      await postInteraction(ownerClick(prUrl));
      await waitUntil(() => replyToThread.mock.calls.length >= before + 2);
    }

    test('rejects the click, naming the latest commit, and starts nothing', async () => {
      const prUrl = freshPrUrl();
      const prNumber = prUrl.match(/\/pull\/(\d+)/)[1];
      await reviewOnce(prUrl, SHA_1);
      expect(runPrReview).toHaveBeenCalledTimes(1);
      respondEphemeral.mockClear();
      replyToThread.mockClear();

      const click = ownerClick(prUrl);
      await postInteraction(click);
      await waitUntil(() => respondEphemeral.mock.calls.length >= 1);

      expect(runPrReview).toHaveBeenCalledTimes(1);
      expect(replyToThread).not.toHaveBeenCalled();
      expect(respondEphemeral).toHaveBeenCalledWith(
        click.response_url,
        `PR #${prNumber} has no new commits since the last review (latest commit \`1111111\`), so I didn't start another one. Push your fixes, then click again.`
      );
    });

    test('runs again once a new commit has been pushed', async () => {
      const prUrl = freshPrUrl();
      await reviewOnce(prUrl, SHA_1);
      await reviewOnce(prUrl, SHA_2);

      expect(runPrReview).toHaveBeenCalledTimes(2);
      expect(respondEphemeral).not.toHaveBeenCalled();
    });

    test('a rejected click does not spend a teammate\'s budget', async () => {
      const prUrl = freshPrUrl();
      // A teammate's click that finishes a run, then waits for it, at head `sha`.
      async function teammateRun(sha) {
        fetchPrData.mockResolvedValue(prWithHead(sha));
        const before = replyToThread.mock.calls.length;
        await postInteraction(teammateClick(prUrl));
        await waitUntil(() => replyToThread.mock.calls.length >= before + 2);
      }

      await reviewOnce(prUrl, SHA_1);
      // Two same-head clicks are rejected — if they cost budget, the two runs below would not both fit.
      await postInteraction(teammateClick(prUrl));
      await waitUntil(() => respondEphemeral.mock.calls.length >= 1);
      await postInteraction(teammateClick(prUrl));
      await waitUntil(() => respondEphemeral.mock.calls.length >= 2);
      expect(runPrReview).toHaveBeenCalledTimes(1);

      await teammateRun(SHA_2);
      await teammateRun('3333333ccccccccccccccccccccccccccccccccc');
      expect(runPrReview).toHaveBeenCalledTimes(3);

      // …and the budget of 2 is now genuinely spent.
      fetchPrData.mockResolvedValue(prWithHead('4444444ddddddddddddddddddddddddddddddddd'));
      await postInteraction(teammateClick(prUrl));
      await waitUntil(() => respondEphemeral.mock.calls.length >= 3);
      expect(respondEphemeral).toHaveBeenLastCalledWith(expect.any(String), expect.stringContaining('already been re-reviewed 2 times'));
      expect(runPrReview).toHaveBeenCalledTimes(3);
    });

    test('a review that failed does not count as reviewed — the same commit may be retried', async () => {
      const prUrl = freshPrUrl();
      fetchPrData.mockResolvedValue(prWithHead(SHA_1));
      runPrReview.mockResolvedValueOnce({ ok: false, error: 'boom' });
      await postInteraction(ownerClick(prUrl));
      await waitUntil(() => preview.mock.calls.some(c => String(c[0]).includes('Code review failed')));

      await postInteraction(ownerClick(prUrl));
      await waitUntil(() => runPrReview.mock.calls.length >= 2);

      expect(respondEphemeral).not.toHaveBeenCalled();
    });

    test('a cancelled review does not count as reviewed', async () => {
      const prUrl = freshPrUrl();
      fetchPrData.mockResolvedValue(prWithHead(SHA_1));
      runPrReview.mockResolvedValueOnce({ ok: false, cancelled: true, error: 'cancelled' });
      await postInteraction(ownerClick(prUrl));
      await waitUntil(() => runPrReview.mock.calls.length >= 1);
      await waitUntil(() => replyToThread.mock.calls.length >= 1);

      await postInteraction(ownerClick(prUrl));
      await waitUntil(() => runPrReview.mock.calls.length >= 2);

      expect(respondEphemeral).not.toHaveBeenCalled();
    });

    test('fails open when GitHub cannot be reached for the comparison', async () => {
      const prUrl = freshPrUrl();
      await reviewOnce(prUrl, SHA_1);
      fetchPrData.mockResolvedValue(null);
      await postInteraction(ownerClick(prUrl));
      await waitUntil(() => runPrReview.mock.calls.length >= 2);

      expect(respondEphemeral).not.toHaveBeenCalled();
    });

    test('fails open when GitHub returns no head SHA', async () => {
      const prUrl = freshPrUrl();
      await reviewOnce(prUrl, SHA_1);
      fetchPrData.mockResolvedValue(prWithHead(null));
      await postInteraction(ownerClick(prUrl));
      await waitUntil(() => runPrReview.mock.calls.length >= 2);

      expect(respondEphemeral).not.toHaveBeenCalled();
    });

    test('with no earlier review on record (e.g. after a restart) the click is allowed without a lookup', async () => {
      const prUrl = freshPrUrl();
      fetchPrData.mockResolvedValue(prWithHead(SHA_1));
      await postInteraction(ownerClick(prUrl));
      await waitUntil(() => runPrReview.mock.calls.length >= 1);

      // the only fetch is runReviewForPr's own merged-state lookup
      expect(fetchPrData).toHaveBeenCalledTimes(1);
      expect(respondEphemeral).not.toHaveBeenCalled();
    });

    test('a click that lands while another run is in flight gets the in-flight reply, not the no-new-commits one', async () => {
      const prUrl = freshPrUrl();
      await reviewOnce(prUrl, SHA_1);
      respondEphemeral.mockClear();
      let finish;
      runPrReview.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
      fetchPrData.mockResolvedValue(prWithHead(SHA_2));
      await postInteraction(ownerClick(prUrl)); // new commit → starts and stays running
      await waitUntil(() => runPrReview.mock.calls.length >= 2);

      const click = ownerClick(prUrl);
      await postInteraction(click);
      await waitUntil(() => respondEphemeral.mock.calls.length >= 1);

      expect(respondEphemeral).toHaveBeenCalledWith(click.response_url, expect.stringContaining('is being reviewed right now'));
      finish({ ok: true, commentUrl: REVIEW_COMMENT_URL, counts: null, summary: null });
      await waitUntil(() => replyToThread.mock.calls.length >= 4);
    });
  });

  test.each([
    ['U093ZDNQJF3', 'claude-sonnet-5-5'],
    ['UTEAMMATE', 'claude-haiku-5-5'],
    [undefined, 'claude-haiku-5-5'],
  ])('looks up the thread root author (%s) to pick the model: %s', async (author, model) => {
    const prUrl = freshPrUrl();
    fetchMessage.mockResolvedValue({ ts: '1712345678.901234', ...(author ? { user: author } : {}) });
    // the clicker (a teammate) is irrelevant — the root message's author decides
    await postInteraction(reviewAgainPayload({ actions: [{ action_id: 'review_pr_again', value: prUrl }] }));
    await waitUntil(() => runPrReview.mock.calls.length >= 1);

    expect(fetchMessage).toHaveBeenCalledWith('C05F65TBB9P', '1712345678.901234');
    expect(runPrReview).toHaveBeenCalledWith(prUrl, { model });
  });

  test('ignores a click whose label PR number does not match the button value', async () => {
    const prUrl = freshPrUrl();
    const prNumber = prUrl.match(/\/pull\/(\d+)/)[1];
    const payload = reviewAgainPayload({
      actions: [{
        action_id: 'review_pr_again',
        value: prUrl,
        text: { type: 'plain_text', text: '🔍 Review #99999 again' },
      }],
    });
    await postInteraction(payload);

    expect(runPrReview).not.toHaveBeenCalled();
    expect(replyToThread).not.toHaveBeenCalled();
    expect(respondEphemeral).toHaveBeenCalledWith(
      payload.response_url,
      `This button is for PR #99999 but points at PR #${prNumber}, so I didn't start a review. React with 👀 on the message to review it.`
    );
  });

  test('a mismatched click does not spend the teammate budget', async () => {
    const prUrl = freshPrUrl();
    const click = label => reviewAgainPayload({
      actions: [{ action_id: 'review_pr_again', value: prUrl, text: { type: 'plain_text', text: label } }],
    });
    const goodLabel = `🔍 Review #${prUrl.match(/\/pull\/(\d+)/)[1]} again`;

    await postInteraction(click('🔍 Review #1 again'));
    await postInteraction(click('🔍 Review #2 again'));
    await postInteraction(click(goodLabel));
    await postInteraction(click(goodLabel));

    expect(runPrReview).toHaveBeenCalledTimes(2); // both real clicks still fit in the budget of 2
  });

  test('starts the review when the label PR number matches the value', async () => {
    const prUrl = freshPrUrl();
    const prNumber = prUrl.match(/\/pull\/(\d+)/)[1];
    await postInteraction(reviewAgainPayload({
      actions: [{
        action_id: 'review_pr_again',
        value: prUrl,
        text: { type: 'plain_text', text: `🔍 Review #${prNumber} again` },
      }],
    }));

    expect(runPrReview).toHaveBeenCalledWith(prUrl, expect.any(Object));
    expect(respondEphemeral).not.toHaveBeenCalled();
  });

  test('a label without a PR number cannot be compared and does not block the click', async () => {
    const prUrl = freshPrUrl();
    await postInteraction(reviewAgainPayload({
      actions: [{ action_id: 'review_pr_again', value: prUrl, text: { type: 'plain_text', text: 'Review again' } }],
    }));

    expect(runPrReview).toHaveBeenCalledWith(prUrl, expect.any(Object));
  });

  test('the owner can click unlimited times', async () => {
    const prUrl = freshPrUrl();
    const owner = () => reviewAgainPayload({
      user: { id: 'U093ZDNQJF3' },
      actions: [{ action_id: 'review_pr_again', value: prUrl }],
    });
    await postInteraction(owner());
    await postInteraction(owner());
    await postInteraction(owner());

    expect(runPrReview).toHaveBeenCalledTimes(3);
    expect(respondEphemeral).not.toHaveBeenCalled();
  });

  test('teammates are capped at 2 re-reviews per PR', async () => {
    const prUrl = freshPrUrl();
    const click = () => reviewAgainPayload({ actions: [{ action_id: 'review_pr_again', value: prUrl }] });

    await postInteraction(click());
    await postInteraction(click());
    expect(runPrReview).toHaveBeenCalledTimes(2);

    await postInteraction(click());
    expect(runPrReview).toHaveBeenCalledTimes(2); // third click blocked
    expect(respondEphemeral).toHaveBeenCalledWith(
      click().response_url,
      expect.stringContaining('already been re-reviewed 2 times')
    );
  });

  test('the teammate cap is per PR, not global', async () => {
    const prUrl = freshPrUrl();
    const otherPrUrl = freshPrUrl();
    const click = url => reviewAgainPayload({ actions: [{ action_id: 'review_pr_again', value: url }] });

    await postInteraction(click(prUrl));
    await postInteraction(click(prUrl));
    await postInteraction(click(otherPrUrl));

    expect(runPrReview).toHaveBeenCalledTimes(3);
    expect(runPrReview).toHaveBeenCalledWith(otherPrUrl, expect.any(Object));
  });

  test('a different teammate is still bound by the same PR budget', async () => {
    const prUrl = freshPrUrl();
    const click = userId => reviewAgainPayload({
      user: { id: userId },
      actions: [{ action_id: 'review_pr_again', value: prUrl }],
    });

    await postInteraction(click('UTEAMMATE_A'));
    await postInteraction(click('UTEAMMATE_B'));
    await postInteraction(click('UTEAMMATE_C'));

    expect(runPrReview).toHaveBeenCalledTimes(2);
  });

  test('does not start a duplicate run while one is already in flight', async () => {
    const prUrl = freshPrUrl();
    const click = () => reviewAgainPayload({ actions: [{ action_id: 'review_pr_again', value: prUrl }] });

    let finishFirst;
    runPrReview.mockImplementationOnce(() => new Promise(resolve => {
      finishFirst = () => resolve({ ok: true, commentUrl: REVIEW_COMMENT_URL });
    }));

    // supertest only actually sends a request once something calls .then()/
    // .catch() on it; a bare assignment leaves it un-dispatched. Attach a no-op
    // catch immediately so click #1 is genuinely in flight before click #2 fires.
    const first = postInteraction(click());
    first.catch(() => {});
    await new Promise(resolve => setImmediate(resolve));
    await postInteraction(click());

    expect(runPrReview).toHaveBeenCalledTimes(1);
    expect(respondEphemeral).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining('being reviewed right now')
    );

    finishFirst();
    await first;
  });

  test('an in-flight click does not consume a teammate\'s budget', async () => {
    const prUrl = freshPrUrl();
    const click = () => reviewAgainPayload({ actions: [{ action_id: 'review_pr_again', value: prUrl }] });

    let finishFirst;
    runPrReview.mockImplementationOnce(() => new Promise(resolve => {
      finishFirst = () => resolve({ ok: true, commentUrl: REVIEW_COMMENT_URL });
    }));

    // Click #1 starts a run and spends slot 1/2 of the teammate budget. Attach
    // a no-op catch immediately — supertest doesn't actually send a request
    // until something calls .then()/.catch() on it.
    const first = postInteraction(click());
    first.catch(() => {});
    await new Promise(resolve => setImmediate(resolve));
    // Click #2 arrives while #1 is still running — blocked by the in-flight
    // guard, before the budget check ever runs. It must spend nothing.
    await postInteraction(click());
    finishFirst();
    await first;

    // If click #2 had wrongly spent the last slot, the budget would already be
    // exhausted here. Instead exactly one more click succeeds (slot 2/2)...
    await postInteraction(click());
    expect(runPrReview).toHaveBeenCalledTimes(2); // click #1 + this one

    // ...and the next is the real third teammate attempt — over budget.
    await postInteraction(click());
    expect(runPrReview).toHaveBeenCalledTimes(2); // capped
  });

  test('ignores payloads for other action ids', async () => {
    const prUrl = freshPrUrl();
    await postInteraction(reviewAgainPayload({ actions: [{ action_id: 'something_else', value: prUrl }] }));
    expect(runPrReview).not.toHaveBeenCalled();
  });

  test('ignores non block_actions payloads', async () => {
    await postInteraction(reviewAgainPayload({ type: 'view_submission' }));
    expect(runPrReview).not.toHaveBeenCalled();
  });

  test('ignores an unparseable payload instead of crashing', async () => {
    await request(app)
      .post('/slack/interactive')
      .type('form')
      .send({ payload: 'not-json{' });
    expect(runPrReview).not.toHaveBeenCalled();
  });

  test('ignores a click missing channel or message context', async () => {
    const prUrl = freshPrUrl();
    await postInteraction(reviewAgainPayload({
      channel: undefined,
      actions: [{ action_id: 'review_pr_again', value: prUrl }],
    }));
    expect(runPrReview).not.toHaveBeenCalled();
  });

  test('ignores a click with no PR URL in the button value', async () => {
    await postInteraction(reviewAgainPayload({
      actions: [{ action_id: 'review_pr_again', value: '' }],
    }));
    expect(runPrReview).not.toHaveBeenCalled();
  });

  describe('signature verification', () => {
    const crypto = require('crypto');
    const SECRET = 'test-signing-secret';

    afterEach(() => {
      process.env.SLACK_SIGNING_SECRET = '';
    });

    test('ignores an interaction with an invalid signature', async () => {
      process.env.SLACK_SIGNING_SECRET = SECRET;
      const prUrl = freshPrUrl();
      const raw = `payload=${encodeURIComponent(JSON.stringify(
        reviewAgainPayload({ actions: [{ action_id: 'review_pr_again', value: prUrl }] })
      ))}`;
      const timestamp = String(Math.floor(Date.now() / 1000));

      await request(app)
        .post('/slack/interactive')
        .set('Content-Type', 'application/x-www-form-urlencoded')
        .set('x-slack-request-timestamp', timestamp)
        .set('x-slack-signature', 'v0=' + '0'.repeat(64))
        .send(raw);

      expect(runPrReview).not.toHaveBeenCalled();
    });

    test('accepts a correctly signed interaction', async () => {
      process.env.SLACK_SIGNING_SECRET = SECRET;
      const prUrl = freshPrUrl();
      const raw = `payload=${encodeURIComponent(JSON.stringify(
        reviewAgainPayload({ actions: [{ action_id: 'review_pr_again', value: prUrl }] })
      ))}`;
      const timestamp = String(Math.floor(Date.now() / 1000));
      const sig = 'v0=' + crypto.createHmac('sha256', SECRET).update(`v0:${timestamp}:${raw}`).digest('hex');

      await request(app)
        .post('/slack/interactive')
        .set('Content-Type', 'application/x-www-form-urlencoded')
        .set('x-slack-request-timestamp', timestamp)
        .set('x-slack-signature', sig)
        .send(raw);

      expect(runPrReview).toHaveBeenCalledWith(prUrl, expect.any(Object));
    });
  });
});

// ─── POST /slack/interactive — "Cancel review" button ──────────────────────────

function cancelPayload(overrides = {}) {
  return {
    type: 'block_actions',
    user: { id: 'U093ZDNQJF3' }, // owner — only the owner may cancel a review
    channel: { id: 'C05F65TBB9P' },
    message: { ts: '1712345678.901234', thread_ts: '1712345678.901234' },
    response_url: 'https://hooks.slack.com/actions/T000/123/abc',
    actions: [{ action_id: 'review_pr_cancel', value: REVIEW_PR_URL }],
    ...overrides,
  };
}

describe('POST /slack/interactive — acknowledge ("noted, not fixing now") button', () => {
  let n = 40000;
  const freshPrUrl = () => `https://github.com/Everfit-io/everfit-api/pull/${n++}`;
  const prNo = url => url.match(/\/pull\/(\d+)/)[1];
  const ME = 'U093ZDNQJF3';
  const OWNER = 'UPROOWNER';
  const P3_RESULT = {
    ok: true,
    commentUrl: REVIEW_COMMENT_URL,
    counts: { high: 0, medium: 0, low: 2 },
    summary: null,
    verdict: { verdict: 'COMMENT', reason: 'no blocking defects', label: '💬 Reviewed' },
  };
  const COMPLETION_TEXT = 'The review is complete; please view it here.';

  const ackPayload = (prUrl, overrides = {}) => reviewAgainPayload({
    user: { id: OWNER },
    message: {
      ts: '1712345999.000100',
      thread_ts: '1712345678.901234',
      text: COMPLETION_TEXT,
      blocks: [
        { type: 'section', text: { type: 'mrkdwn', text: COMPLETION_TEXT } },
        { type: 'actions', elements: [] },
      ],
    },
    actions: [{
      action_id: 'review_pr_ack',
      value: prUrl,
      text: { type: 'plain_text', text: `👍 #${prNo(prUrl)} noted, not fixing now` },
    }],
    ...overrides,
  });

  /** Runs a P3-only review through the Review-again route so the PR becomes acknowledgeable. */
  async function seedAcknowledgeable(prUrl) {
    runPrReview.mockResolvedValueOnce(P3_RESULT);
    await postInteraction(reviewAgainPayload({
      user: { id: ME },
      actions: [{ action_id: 'review_pr_again', value: prUrl }],
    }));
    await waitUntil(() => replyToThread.mock.calls.length >= 2);
    replyToThread.mockClear();
  }

  beforeEach(() => {
    replyToThread.mockResolvedValue(undefined);
    buildThreadLink.mockReturnValue(null);
    fetchMessage.mockResolvedValue({ ts: '1712345678.901234', user: OWNER, text: 'review giup em' });
  });

  test('the PR poster\'s click approves on GitHub, ✅-reacts the root message and replaces the buttons with a status line', async () => {
    const prUrl = freshPrUrl();
    await seedAcknowledgeable(prUrl);

    const payload = ackPayload(prUrl);
    await postInteraction(payload);
    await waitUntil(() => replaceOriginal.mock.calls.length === 1);

    expect(fetchMessage).toHaveBeenCalledWith('C05F65TBB9P', '1712345678.901234');
    expect(approvePr).toHaveBeenCalledWith(
      prUrl,
      '👍 Acknowledged by the PR owner — only low-severity (P3) findings remain and they are not being fixed now. Approved after an automated code review.'
    );
    expect(reactToMessage).toHaveBeenCalledWith('C05F65TBB9P', '1712345678.901234', 'white_check_mark');
    const status = `👍 <@${OWNER}> noted the P3 findings and is not fixing them now — ✅ *Approved on GitHub*.`;
    expect(replaceOriginal).toHaveBeenCalledWith(
      payload.response_url,
      `${COMPLETION_TEXT}\n${status}`,
      {
        blocks: [
          { type: 'section', text: { type: 'mrkdwn', text: COMPLETION_TEXT } },
          { type: 'section', text: { type: 'mrkdwn', text: status } },
        ],
      }
    );
    expect(replyToThread).not.toHaveBeenCalled(); // replacement worked, no extra thread message
    expect(respondEphemeral).not.toHaveBeenCalled();
  });

  test('I can click it on anyone\'s PR without the root-author lookup', async () => {
    const prUrl = freshPrUrl();
    await seedAcknowledgeable(prUrl);
    fetchMessage.mockClear();

    await postInteraction(ackPayload(prUrl, { user: { id: ME } }));
    await waitUntil(() => approvePr.mock.calls.length === 1);

    expect(fetchMessage).not.toHaveBeenCalled();
    expect(replaceOriginal).toHaveBeenCalledWith(expect.any(String), expect.stringContaining(`<@${ME}>`), expect.any(Object));
  });

  test('another teammate is refused and nothing is approved', async () => {
    const prUrl = freshPrUrl();
    await seedAcknowledgeable(prUrl);

    const payload = ackPayload(prUrl, { user: { id: 'USOMEONEELSE' } });
    await postInteraction(payload);
    await waitUntil(() => respondEphemeral.mock.calls.length === 1);

    expect(respondEphemeral).toHaveBeenCalledWith(
      payload.response_url,
      `Only <@${OWNER}> (who posted this PR) or <@${ME}> can mark these findings as noted.`
    );
    expect(approvePr).not.toHaveBeenCalled();
    expect(reactToMessage).not.toHaveBeenCalled();
    expect(replaceOriginal).not.toHaveBeenCalled();
  });

  test('when the root message cannot be fetched only I may click', async () => {
    const prUrl = freshPrUrl();
    await seedAcknowledgeable(prUrl);
    fetchMessage.mockResolvedValue(null);

    await postInteraction(ackPayload(prUrl));
    await waitUntil(() => respondEphemeral.mock.calls.length === 1);

    expect(respondEphemeral).toHaveBeenCalledWith(expect.any(String), `Only <@${ME}> can mark these findings as noted.`);
    expect(approvePr).not.toHaveBeenCalled();
  });

  test('a PR that was never offered the button is refused as out of date', async () => {
    const prUrl = freshPrUrl();

    await postInteraction(ackPayload(prUrl));
    await waitUntil(() => respondEphemeral.mock.calls.length === 1);

    expect(respondEphemeral).toHaveBeenCalledWith(
      expect.any(String),
      `This review result is out of date for PR #${prNo(prUrl)}. Click "Review again" to get a fresh one.`
    );
    expect(approvePr).not.toHaveBeenCalled();
  });

  test('a second click after a successful acknowledgement is refused', async () => {
    const prUrl = freshPrUrl();
    await seedAcknowledgeable(prUrl);

    await postInteraction(ackPayload(prUrl));
    await waitUntil(() => replaceOriginal.mock.calls.length === 1);
    await postInteraction(ackPayload(prUrl));
    await waitUntil(() => respondEphemeral.mock.calls.length === 1);

    expect(approvePr).toHaveBeenCalledTimes(1);
    expect(respondEphemeral.mock.calls[0][1]).toContain('out of date');
  });

  test('a newer, worse review invalidates the button on the older reply', async () => {
    const prUrl = freshPrUrl();
    await seedAcknowledgeable(prUrl);

    runPrReview.mockResolvedValueOnce({ ...P3_RESULT, counts: { high: 1, medium: 0, low: 2 } });
    await postInteraction(reviewAgainPayload({
      user: { id: ME },
      actions: [{ action_id: 'review_pr_again', value: prUrl }],
    }));
    await waitUntil(() => replyToThread.mock.calls.length >= 2);

    await postInteraction(ackPayload(prUrl));
    await waitUntil(() => respondEphemeral.mock.calls.length === 1);
    expect(approvePr).not.toHaveBeenCalled();
  });

  test('is refused while a re-review of the same PR is running', async () => {
    const prUrl = freshPrUrl();
    await seedAcknowledgeable(prUrl);

    let finish;
    runPrReview.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(P3_RESULT); }));
    await postInteraction(reviewAgainPayload({
      user: { id: ME },
      actions: [{ action_id: 'review_pr_again', value: prUrl }],
    }));
    await waitUntil(() => runPrReview.mock.calls.length === 2);

    await postInteraction(ackPayload(prUrl));
    await waitUntil(() => respondEphemeral.mock.calls.length === 1);
    expect(respondEphemeral.mock.calls[0][1]).toBe(`PR #${prNo(prUrl)} is being reviewed right now — wait for the new result.`);
    expect(approvePr).not.toHaveBeenCalled();

    finish();
    await waitUntil(() => replyToThread.mock.calls.length >= 2);
  });

  test('a failed GitHub approval is reported, keeps the button usable and does not claim success', async () => {
    const prUrl = freshPrUrl();
    await seedAcknowledgeable(prUrl);
    approvePr.mockResolvedValueOnce(false);

    await postInteraction(ackPayload(prUrl));
    await waitUntil(() => respondEphemeral.mock.calls.length === 1);

    expect(respondEphemeral.mock.calls[0][1]).toBe(`Couldn't approve PR #${prNo(prUrl)} on GitHub — try again, or approve it manually.`);
    expect(preview).toHaveBeenCalledWith(
      `⚠️ *PR approve failed after "noted, not fixing now"* — PR <${prUrl}|#${prNo(prUrl)}>`,
      { tag: false }
    );
    expect(reactToMessage).not.toHaveBeenCalled();
    expect(replaceOriginal).not.toHaveBeenCalled();

    // Retry works because the failed attempt didn't consume the acknowledgeable state.
    await postInteraction(ackPayload(prUrl));
    await waitUntil(() => replaceOriginal.mock.calls.length === 1);
    expect(approvePr).toHaveBeenCalledTimes(2);
  });

  test('surfaces a failed ✅ reaction but still finishes the acknowledgement', async () => {
    const prUrl = freshPrUrl();
    await seedAcknowledgeable(prUrl);
    reactToMessage.mockResolvedValue({ ok: false, error: 'missing_scope' });

    await postInteraction(ackPayload(prUrl));
    await waitUntil(() => replaceOriginal.mock.calls.length === 1);

    expect(preview).toHaveBeenCalledWith(
      `⚠️ *PR approved, but the :white_check_mark: reaction failed* — PR <${prUrl}|#${prNo(prUrl)}>\n\`missing_scope\``,
      { tag: false }
    );
  });

  test('falls back to a thread reply when Slack will not take the message replacement', async () => {
    const prUrl = freshPrUrl();
    await seedAcknowledgeable(prUrl);
    replaceOriginal.mockResolvedValue(false);

    await postInteraction(ackPayload(prUrl));
    await waitUntil(() => replyToThread.mock.calls.length === 1);

    expect(replyToThread).toHaveBeenCalledWith(
      'C05F65TBB9P',
      '1712345678.901234',
      `PR #${prNo(prUrl)}: 👍 <@${OWNER}> noted the P3 findings and is not fixing them now — ✅ *Approved on GitHub*.`,
      { notify: false }
    );
  });

  test('keeps the review\'s line breaks: rebuilds from the section block, not the flattened message.text', async () => {
    const prUrl = freshPrUrl();
    await seedAcknowledgeable(prUrl);
    const multiline = [
      `The review of PR #18647 is complete; please view it <${REVIEW_COMMENT_URL}|here>.`,
      '*💬 Reviewed* — No High/Medium findings.',
      '',
      '*Key findings (1 total):*',
      '',
      '🟢 *P3*',
      '#8 `get-submission-answers.service.ts` declares `SubmissionAnswers`',
    ].join('\n');

    await postInteraction(ackPayload(prUrl, {
      message: {
        ts: '1712345999.000100',
        thread_ts: '1712345678.901234',
        // Slack hands the interaction a fallback text with every newline collapsed.
        text: multiline.replace(/\n+/g, ' '),
        blocks: [{ type: 'section', text: { type: 'mrkdwn', text: multiline } }, { type: 'actions', elements: [] }],
      },
    }));
    await waitUntil(() => replaceOriginal.mock.calls.length === 1);

    const [, fallbackText, { blocks }] = replaceOriginal.mock.calls[0];
    expect(blocks[0]).toEqual({ type: 'section', text: { type: 'mrkdwn', text: multiline } });
    expect(blocks[1].text.text).toContain('is not fixing them now');
    expect(blocks).toHaveLength(2); // buttons gone
    expect(fallbackText).toBe(`${multiline}\n${blocks[1].text.text}`);
    expect(fallbackText.split('\n').length).toBeGreaterThan(5);
  });

  test('falls back to message.text when the payload has no section block', async () => {
    const prUrl = freshPrUrl();
    await seedAcknowledgeable(prUrl);

    await postInteraction(ackPayload(prUrl, {
      message: { ts: '1712345999.000100', thread_ts: '1712345678.901234', text: COMPLETION_TEXT },
    }));
    await waitUntil(() => replaceOriginal.mock.calls.length === 1);

    expect(replaceOriginal.mock.calls[0][2].blocks[0].text.text).toBe(COMPLETION_TEXT);
  });

  test('uses just the status line when the payload carries no original text', async () => {
    const prUrl = freshPrUrl();
    await seedAcknowledgeable(prUrl);

    await postInteraction(ackPayload(prUrl, { message: { ts: '1712345999.000100', thread_ts: '1712345678.901234' } }));
    await waitUntil(() => replaceOriginal.mock.calls.length === 1);

    const status = `👍 <@${OWNER}> noted the P3 findings and is not fixing them now — ✅ *Approved on GitHub*.`;
    expect(replaceOriginal.mock.calls[0][1]).toBe(status);
    expect(replaceOriginal.mock.calls[0][2]).toEqual({ blocks: [{ type: 'section', text: { type: 'mrkdwn', text: status } }] });
  });

  test('ignores a click whose label PR number does not match the value', async () => {
    const prUrl = freshPrUrl();
    await seedAcknowledgeable(prUrl);

    await postInteraction(ackPayload(prUrl, {
      actions: [{ action_id: 'review_pr_ack', value: prUrl, text: { type: 'plain_text', text: '👍 #1 noted, not fixing now' } }],
    }));
    await waitUntil(() => respondEphemeral.mock.calls.length === 1);

    expect(respondEphemeral.mock.calls[0][1]).toContain(`This button is for PR #1 but points at PR #${prNo(prUrl)}`);
    expect(approvePr).not.toHaveBeenCalled();
  });

  test('ignores an interaction with no channel', async () => {
    const prUrl = freshPrUrl();
    await postInteraction(ackPayload(prUrl, { channel: undefined }));
    await new Promise(resolve => setTimeout(resolve, 30));

    expect(approvePr).not.toHaveBeenCalled();
    expect(respondEphemeral).not.toHaveBeenCalled();
  });
});

describe('POST /slack/interactive — Cancel review button', () => {
  let n = 30000;
  const freshPrUrl = () => `https://github.com/Everfit-io/everfit-api/pull/${n++}`;

  beforeEach(() => {
    cancelReview.mockReturnValue(true);
    buildThreadLink.mockReturnValue(null);
  });

  test('ignores a click missing channel or message context', async () => {
    await postInteraction(cancelPayload({ channel: undefined }));
    expect(cancelReview).not.toHaveBeenCalled();
  });

  test('rejects a cancel click from anyone but the owner, even for a review actually in flight', async () => {
    const prUrl = freshPrUrl();
    runPrReview.mockImplementationOnce(() => new Promise(() => {}));
    fetchMessage.mockResolvedValue({ ts: '1712345678.901234', text: `<${prUrl}>` });
    const eyesReq = request(app).post('/slack/events').send(eyesPayload({
      item: { type: 'message', channel: 'C05F65TBB9P', ts: '1712345678.901234' },
    }));
    eyesReq.catch(() => {});
    await waitUntil(() => runPrReview.mock.calls.some(c => c[0] === prUrl));

    await postInteraction(cancelPayload({
      user: { id: 'UTEAMMATE' },
      actions: [{ action_id: 'review_pr_cancel', value: prUrl }],
    }));

    expect(cancelReview).not.toHaveBeenCalled();
    // The only replyToThread call so far is the unrelated "Starting..." reply —
    // no cancellation announcement went out.
    expect(replyToThread).not.toHaveBeenCalledWith(
      expect.anything(), expect.anything(), expect.stringContaining('cancelled by'), expect.anything()
    );
    expect(respondEphemeral).toHaveBeenCalledWith(
      'https://hooks.slack.com/actions/T000/123/abc',
      'Only <@U093ZDNQJF3> can cancel a review.'
    );
  });

  test('tells the clicker there is nothing to cancel when the PR is not under review', async () => {
    const prUrl = freshPrUrl(); // never started via 👀, so reviewsInFlight never has it
    await postInteraction(cancelPayload({ actions: [{ action_id: 'review_pr_cancel', value: prUrl }] }));

    expect(cancelReview).not.toHaveBeenCalled();
    expect(respondEphemeral).toHaveBeenCalledWith(
      'https://hooks.slack.com/actions/T000/123/abc',
      expect.stringContaining("isn't currently under review")
    );
    expect(replyToThread).not.toHaveBeenCalled();
  });

  test('cancels an in-flight review and announces it in the thread', async () => {
    const prUrl = freshPrUrl();
    const prNumber = prUrl.match(/\/pull\/(\d+)/)[1];

    // Get the PR into reviewsInFlight via a real 👀 review that never resolves.
    runPrReview.mockImplementationOnce(() => new Promise(() => {}));
    fetchMessage.mockResolvedValue({ ts: '1712345678.901234', text: `<${prUrl}>` });
    const eyesReq = request(app).post('/slack/events').send(eyesPayload({
      item: { type: 'message', channel: 'C05F65TBB9P', ts: '1712345678.901234' },
    }));
    eyesReq.catch(() => {});
    await waitUntil(() => runPrReview.mock.calls.some(c => c[0] === prUrl));

    await postInteraction(cancelPayload({
      actions: [{ action_id: 'review_pr_cancel', value: prUrl }],
    }));

    expect(cancelReview).toHaveBeenCalledWith(prUrl);
    expect(replyToThread).toHaveBeenCalledWith(
      'C05F65TBB9P',
      '1712345678.901234',
      `❌ Review of PR #${prNumber} cancelled by <@U093ZDNQJF3>.`,
      { notify: false }
    );
    expect(respondEphemeral).not.toHaveBeenCalled();
  });

  test('tells the clicker to retry when cancelReview loses the race', async () => {
    const prUrl = freshPrUrl();

    runPrReview.mockImplementationOnce(() => new Promise(() => {}));
    fetchMessage.mockResolvedValue({ ts: '1712345678.901234', text: `<${prUrl}>` });
    const eyesReq = request(app).post('/slack/events').send(eyesPayload({
      item: { type: 'message', channel: 'C05F65TBB9P', ts: '1712345678.901234' },
    }));
    eyesReq.catch(() => {});
    await waitUntil(() => runPrReview.mock.calls.some(c => c[0] === prUrl));

    cancelReview.mockReturnValue(false);
    await postInteraction(cancelPayload({
      actions: [{ action_id: 'review_pr_cancel', value: prUrl }],
    }));

    expect(respondEphemeral).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("Couldn't cancel")
    );
    expect(replyToThread).not.toHaveBeenCalledWith(
      expect.anything(), expect.anything(), expect.stringContaining('cancelled by'), expect.anything()
    );
  });

  test('a cancelled review posts no further completion message, and releases the PR for a later review', async () => {
    const prUrl = freshPrUrl();
    let resolveRun;
    runPrReview.mockImplementationOnce(() => new Promise(resolve => { resolveRun = resolve; }));
    fetchMessage.mockResolvedValue({ ts: '1712345678.901234', text: `<${prUrl}>` });

    const eyesReq = request(app).post('/slack/events').send(eyesPayload({
      item: { type: 'message', channel: 'C05F65TBB9P', ts: '1712345678.901234' },
    }));
    eyesReq.catch(() => {});
    await waitUntil(() => runPrReview.mock.calls.some(c => c[0] === prUrl));

    await postInteraction(cancelPayload({ actions: [{ action_id: 'review_pr_cancel', value: prUrl }] }));
    replyToThread.mockClear();

    // The killed process actually closes now — runPrReview resolves cancelled.
    resolveRun({ ok: false, cancelled: true, error: 'cancelled' });
    await eyesReq;

    // No "review is complete" / approval message — the cancel click already said it.
    expect(replyToThread).not.toHaveBeenCalled();
    // The "starting" message is left in place on cancellation, not deleted.
    expect(deleteStartingReviewMessages).not.toHaveBeenCalled();
    expect(approvePr).not.toHaveBeenCalled();

    // reviewsInFlight must be released once the cancelled run settles (the
    // `finally` in runReviewForPr always runs, even on this early return) —
    // otherwise the PR would be stuck "under review" forever. Confirmed by
    // retrying a plain 👀 until it actually starts a second run: the resolved
    // promise's continuation (the cancelled check + finally cleanup) is a
    // same-process microtask chain with no real I/O, so this settles almost
    // immediately, but a bounded retry loop is used instead of a fixed
    // sleep/tick count to stay deterministic regardless of exact timing.
    const deadline = Date.now() + 2000;
    let started = false;
    while (!started && Date.now() < deadline) {
      const retryReq = request(app).post('/slack/events').send(eyesPayload({
        item: { type: 'message', channel: 'C05F65TBB9P', ts: '1712345678.901234' },
      }));
      retryReq.catch(() => {});
      try {
        await waitUntil(() => runPrReview.mock.calls.filter(c => c[0] === prUrl).length === 2, { timeout: 100 });
        started = true;
      } catch {
        // reviewsInFlight not released yet — loop and try again.
      }
    }
    expect(started).toBe(true);
  });
});

// ─── multiple SLACK_REVIEW_CODE_CHANNEL values ─────────────────────────────────────

describe('SLACK_REVIEW_CODE_CHANNEL with several channels', () => {
  const FIRST = 'C05F65TBB9P';
  const SECOND = 'C073WMRV127';
  const ROOT_TS = '1712345678.901234';
  const inChannel = channel => ({ item: { type: 'message', channel, ts: ROOT_TS } });

  beforeEach(() => {
    // Whitespace and a trailing comma are tolerated.
    process.env.SLACK_REVIEW_CODE_CHANNEL = ` ${FIRST} , ${SECOND} ,`;
    replyToThread.mockResolvedValue(undefined);
    buildThreadLink.mockReturnValue(null);
    reviewSkipReason.mockReturnValue(null);
    runPrReview.mockResolvedValue({ ok: true, commentUrl: null, counts: null, summary: null });
    fetchMessage.mockResolvedValue({
      ts: ROOT_TS,
      text: '<https://github.com/Everfit-io/everfit-api/pull/16391>',
    });
    deleteStartingReviewMessages.mockResolvedValue(0);
  });

  afterEach(() => {
    process.env.SLACK_REVIEW_CODE_CHANNEL = FIRST;
  });

  test.each([FIRST, SECOND])('In Review message trigger works in %s', async channel => {
    await request(app).post('/slack/events').send(reviewMessagePayload({ channel }));
    await waitUntil(() => transitionIssue.mock.calls.length === 1);
    expect(transitionIssue).toHaveBeenCalledWith('UP-69726', '41');
  });

  test.each([FIRST, SECOND])('✅ QA Ready flow works in %s', async channel => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    try {
      await request(app).post('/slack/events').send(reactionPayload(inChannel(channel)));
      await jest.runAllTimersAsync();
    } finally {
      jest.useRealTimers();
    }
    expect(transitionIssue).toHaveBeenCalledWith('UP-69726', '51');
  });

  test.each([FIRST, SECOND])('✅ teammate approve flow works in %s', async channel => {
    await request(app).post('/slack/events').send(approvePayload(inChannel(channel)));
    await waitUntil(() => approvePr.mock.calls.length === 1);
    expect(approvePr).toHaveBeenCalledWith('https://github.com/Everfit-io/everfit-api/pull/16391');
  });

  test.each([FIRST, SECOND])('👀 review flow works in %s and replies in that channel', async channel => {
    await request(app).post('/slack/events').send(eyesPayload(inChannel(channel)));
    await waitUntil(() => runPrReview.mock.calls.length === 1);
    expect(replyToThread.mock.calls[0][0]).toBe(channel);
  });

  test.each([FIRST, SECOND])('🗑️ cleanup works in %s', async channel => {
    await request(app).post('/slack/events').send(wastebasketPayload(inChannel(channel)));
    await waitUntil(() => deleteStartingReviewMessages.mock.calls.length === 1);
    expect(deleteStartingReviewMessages).toHaveBeenCalledWith(channel, ROOT_TS);
  });

  test('a channel that is not in the list is still ignored by every flow', async () => {
    const other = inChannel('COTHER');
    await request(app).post('/slack/events').send(reviewMessagePayload({ channel: 'COTHER' }));
    await request(app).post('/slack/events').send(approvePayload(other));
    await request(app).post('/slack/events').send(eyesPayload(other));
    await request(app).post('/slack/events').send(wastebasketPayload(other));
    await new Promise(resolve => setTimeout(resolve, 30));

    expect(transitionIssue).not.toHaveBeenCalled();
    expect(approvePr).not.toHaveBeenCalled();
    expect(runPrReview).not.toHaveBeenCalled();
    expect(deleteStartingReviewMessages).not.toHaveBeenCalled();
  });

  test('a channel ID that merely contains a configured one does not match', async () => {
    await request(app).post('/slack/events').send(eyesPayload(inChannel(`${SECOND}X`)));
    await request(app).post('/slack/events').send(eyesPayload(inChannel('C073WMRV12')));
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(runPrReview).not.toHaveBeenCalled();
  });

  test('with SLACK_REVIEW_CODE_CHANNEL unset or empty nothing is handled (not even a channel-less event)', async () => {
    for (const value of [undefined, '', ' , ']) {
      if (value === undefined) delete process.env.SLACK_REVIEW_CODE_CHANNEL;
      else process.env.SLACK_REVIEW_CODE_CHANNEL = value;

      await request(app).post('/slack/events').send(reviewMessagePayload({ channel: undefined }));
      await request(app).post('/slack/events').send(eyesPayload(inChannel(undefined)));
      await request(app).post('/slack/events').send(eyesPayload(inChannel('')));
    }
    await new Promise(resolve => setTimeout(resolve, 30));

    expect(transitionIssue).not.toHaveBeenCalled();
    expect(runPrReview).not.toHaveBeenCalled();
  });

  test('a single-channel value keeps working as before', async () => {
    process.env.SLACK_REVIEW_CODE_CHANNEL = FIRST;
    await request(app).post('/slack/events').send(eyesPayload(inChannel(FIRST)));
    await waitUntil(() => runPrReview.mock.calls.length === 1);

    await request(app).post('/slack/events').send(eyesPayload(inChannel(SECOND)));
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(runPrReview).toHaveBeenCalledTimes(1);
  });
});

// ─── 👀 in a client-report channel → copy to private channel + investigate ─────

const SESSION = '0b0f3c1e-5d2a-4a7e-9c11-2f6f1a9d8e77';
const SESSION_LINE = `🧵 session \`${SESSION}\``;
const HINT_TIP = '💬 _Reply in this thread with a hint to keep investigating._';

describe('handleClientReportReaction (👀 in SLACK_CLIENT_REPORT_CHANNEL)', () => {
  const FIRST = 'C03H5DCAZ45';
  const SECOND = 'C064GEV0D6Z';
  const ROOT_TS = '1774413157.652859';
  const COPY_TS = '1800.000001';
  const LINK = 'https://everfitt.slack.com/archives/C03H5DCAZ45/p1774413157652859';
  const eyes = (channel = FIRST, overrides = {}) => eyesPayload({ item: { type: 'message', channel, ts: ROOT_TS }, ...overrides });

  beforeEach(() => {
    fetchMessage.mockResolvedValue({ ts: ROOT_TS, text: 'client cannot see workouts', user: 'UCLIENT' });
    buildThreadLink.mockReturnValue(LINK);
    runClientReport.mockResolvedValue({ ok: true, summary: '*Báo cáo khách hàng — x*', sessionId: SESSION });
  });

  test.each([FIRST, SECOND])('copies the report from %s into the private channel, then replies there with the summary', async channel => {
    await request(app).post('/slack/events').send(eyes(channel));
    await waitUntil(() => postToChannel.mock.calls.length === 3);

    expect(buildThreadLink).toHaveBeenCalledWith(channel, ROOT_TS);
    expect(postToChannel.mock.calls[0]).toEqual([
      'CPRIVATE',
      `📋 *Client report* — <${LINK}|original thread> · posted by <@UCLIENT>\n\nclient cannot see workouts`,
    ]);
    expect(runClientReport).toHaveBeenCalledWith(LINK, { model: 'claude-haiku-5-5', runKey: `CPRIVATE:${COPY_TS}` });
    expect(postToChannel.mock.calls[1]).toEqual(['CPRIVATE', 'Starting client report investigation. Will post results here shortly.', {
      threadTs: COPY_TS,
      blocks: [
        { type: 'section', text: { type: 'mrkdwn', text: 'Starting client report investigation. Will post results here shortly.' } },
        {
          type: 'actions',
          elements: [{
            type: 'button',
            action_id: 'client_report_retry',
            text: { type: 'plain_text', text: '🔄 Retry', emoji: true },
            value: `CPRIVATE:${COPY_TS}`,
          }],
        },
      ],
    }]);
    expect(postToChannel.mock.calls[2]).toEqual([
      'CPRIVATE',
      `*Báo cáo khách hàng — x*\n\n${SESSION_LINE}\n${HINT_TIP}`,
      { threadTs: COPY_TS, blocks: expect.any(Array) },
    ]);
  });

  test('deletes the "Starting…" status once the run is done — before the result is posted', async () => {
    postToChannel.mockResolvedValueOnce(COPY_TS).mockResolvedValueOnce('1800.000002').mockResolvedValue('1800.000003');
    await request(app).post('/slack/events').send(eyes());
    await waitUntil(() => postToChannel.mock.calls.length === 3);

    expect(deleteMessage).toHaveBeenCalledTimes(1);
    expect(deleteMessage).toHaveBeenCalledWith('CPRIVATE', '1800.000002', { ignoreDryRun: true });
    expect(deleteMessage.mock.invocationCallOrder[0]).toBeLessThan(postToChannel.mock.invocationCallOrder[2]);
  });

  test('the status is removed after a failed run too (the failure reply follows it)', async () => {
    runClientReport.mockResolvedValue({ ok: false, error: 'boom' });
    await request(app).post('/slack/events').send(eyes());
    await waitUntil(() => postToChannel.mock.calls.length === 3);

    expect(deleteMessage).toHaveBeenCalledWith('CPRIVATE', COPY_TS, { ignoreDryRun: true });
  });

  test('the status stays untouched while the run is still going', async () => {
    let finish;
    runClientReport.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await request(app).post('/slack/events').send(eyes());
    await waitUntil(() => runClientReport.mock.calls.length === 1);

    expect(deleteMessage).not.toHaveBeenCalled();
    finish({ ok: true, summary: 'xong', sessionId: SESSION });
    await waitUntil(() => deleteMessage.mock.calls.length === 1);
  });

  test('skips the delete when the status post itself failed, and still posts the result', async () => {
    postToChannel.mockResolvedValueOnce(COPY_TS).mockResolvedValueOnce(null).mockResolvedValue('x');
    await request(app).post('/slack/events').send(eyes());
    await waitUntil(() => postToChannel.mock.calls.length === 3);

    expect(deleteMessage).not.toHaveBeenCalled();
  });

  test('copies the message first — the investigation starts only after the copy exists', async () => {
    let finish;
    runClientReport.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await request(app).post('/slack/events').send(eyes());
    await waitUntil(() => runClientReport.mock.calls.length === 1);

    expect(postToChannel).toHaveBeenCalledTimes(2); // the copy + the "Starting…" status
    finish({ ok: true, summary: 'xong', sessionId: SESSION });
    await waitUntil(() => postToChannel.mock.calls.length === 3);
  });

  test('omits the author when the message has none, and tolerates empty text', async () => {
    fetchMessage.mockResolvedValue({ ts: ROOT_TS });
    await request(app).post('/slack/events').send(eyes());
    await waitUntil(() => postToChannel.mock.calls.length === 3);

    expect(postToChannel.mock.calls[0][1]).toBe(`📋 *Client report* — <${LINK}|original thread>\n\n`);
  });

  test('uses CLIENT_REPORT_MODEL when set', async () => {
    process.env.CLIENT_REPORT_MODEL = 'claude-sonnet-5-5';
    try {
      await request(app).post('/slack/events').send(eyes());
      await waitUntil(() => runClientReport.mock.calls.length === 1);
      expect(runClientReport).toHaveBeenCalledWith(LINK, { model: 'claude-sonnet-5-5', runKey: 'CPRIVATE:1800.000001' });
    } finally {
      delete process.env.CLIENT_REPORT_MODEL;
    }
  });

  test('never reviews a PR, replies in the original thread, or touches Jira/GitHub', async () => {
    await request(app).post('/slack/events').send(eyes());
    await waitUntil(() => postToChannel.mock.calls.length === 3);

    expect(runPrReview).not.toHaveBeenCalled();
    expect(replyToThread).not.toHaveBeenCalled();
    expect(transitionIssue).not.toHaveBeenCalled();
    expect(approvePr).not.toHaveBeenCalled();
    expect(preview).not.toHaveBeenCalled();
  });

  test('ignores 👀 from other users', async () => {
    await request(app).post('/slack/events').send(eyes(FIRST, { user: 'UOTHER' }));
    expect(runClientReport).not.toHaveBeenCalled();
    expect(postToChannel).not.toHaveBeenCalled();
  });

  test('ignores a 👀 on a thread reply', async () => {
    fetchMessage.mockResolvedValue({ ts: '1774413999.000000', text: 'nearest root' });
    await request(app).post('/slack/events').send(eyes());
    await waitUntil(() => fetchMessage.mock.calls.length === 1);
    expect(runClientReport).not.toHaveBeenCalled();
    expect(postToChannel).not.toHaveBeenCalled();
  });

  test('does nothing when the reacted message cannot be fetched', async () => {
    fetchMessage.mockResolvedValue(null);
    await request(app).post('/slack/events').send(eyes());
    await waitUntil(() => fetchMessage.mock.calls.length === 1);
    expect(runClientReport).not.toHaveBeenCalled();
    expect(postToChannel).not.toHaveBeenCalled();
  });

  test('skips with a preview when SLACK_WORKSPACE is unset (no thread link to hand the skill)', async () => {
    buildThreadLink.mockReturnValue(null);
    await request(app).post('/slack/events').send(eyes());
    await waitUntil(() => preview.mock.calls.length === 1);

    expect(preview.mock.calls[0][0]).toContain('Client report skipped');
    expect(runClientReport).not.toHaveBeenCalled();
    expect(postToChannel).not.toHaveBeenCalled();
  });

  test('skips with a preview when the private channel is not configured', async () => {
    delete process.env.SLACK_BOT_PRIVATE_CHANNEL_CLIENT_REPORT;
    try {
      await request(app).post('/slack/events').send(eyes());
      await waitUntil(() => preview.mock.calls.length === 1);

      expect(preview.mock.calls[0][0]).toBe('⏭️ *Client report skipped*\n`SLACK_BOT_PRIVATE_CHANNEL_CLIENT_REPORT is not set — nowhere to post the result`');
      expect(runClientReport).not.toHaveBeenCalled();
    } finally {
      process.env.SLACK_BOT_PRIVATE_CHANNEL_CLIENT_REPORT = 'CPRIVATE';
    }
  });

  test('previews a failure and does not investigate when the copy cannot be posted', async () => {
    postToChannel.mockResolvedValue(null);
    await request(app).post('/slack/events').send(eyes());
    await waitUntil(() => preview.mock.calls.length === 1);

    expect(preview).toHaveBeenCalledWith(
      `⚠️ *Client report failed*\n\`couldn't copy the message into SLACK_BOT_PRIVATE_CHANNEL_CLIENT_REPORT\`\n<${LINK}|Go to thread>`
    );
    expect(runClientReport).not.toHaveBeenCalled();
  });

  test('a failed run is reported as a reply in the copy, not publicly', async () => {
    runClientReport.mockResolvedValue({ ok: false, error: 'claude exited 1: boom' });
    await request(app).post('/slack/events').send(eyes());
    await waitUntil(() => postToChannel.mock.calls.length === 3);

    expect(postToChannel.mock.calls[2]).toEqual([
      'CPRIVATE',
      `⚠️ *Client report failed*\n\`claude exited 1: boom\`\n${HINT_TIP}`,
      { threadTs: COPY_TS, blocks: expect.any(Array) },
    ]);
    expect(replyToThread).not.toHaveBeenCalled();
  });

  test('falls back to a Vietnamese notice when the run produced no digest', async () => {
    runClientReport.mockResolvedValue({ ok: true, summary: null, sessionId: SESSION });
    await request(app).post('/slack/events').send(eyes());
    await waitUntil(() => postToChannel.mock.calls.length === 3);

    expect(postToChannel.mock.calls[2][1]).toBe(
      `✅ Đã chạy xong client-report nhưng không có tóm tắt — xem ghi chú trong \`ai-agents-output/client-reports-checking/\` của repo everfit-api.\n\n${SESSION_LINE}\n${HINT_TIP}`
    );
  });

  test('a second 👀 while the first is running is ignored; it can run again afterwards', async () => {
    let finish;
    runClientReport.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));

    await request(app).post('/slack/events').send(eyes());
    await waitUntil(() => runClientReport.mock.calls.length === 1);
    await request(app).post('/slack/events').send(eyes());
    await waitUntil(() => fetchMessage.mock.calls.length === 2);
    expect(runClientReport).toHaveBeenCalledTimes(1);
    expect(postToChannel).toHaveBeenCalledTimes(2);

    finish({ ok: true, summary: 'xong', sessionId: SESSION });
    await waitUntil(() => postToChannel.mock.calls.length === 3);

    await request(app).post('/slack/events').send(eyes());
    await waitUntil(() => runClientReport.mock.calls.length === 2);
  });

  test('a 👀 in a code-review channel is still the PR review flow', async () => {
    reviewSkipReason.mockReturnValue(null);
    replyToThread.mockResolvedValue(undefined);
    runPrReview.mockResolvedValue({ ok: true, commentUrl: null, counts: null, summary: null });
    fetchMessage.mockResolvedValue({ ts: ROOT_TS, text: '<https://github.com/Everfit-io/everfit-api/pull/16391>' });
    await request(app).post('/slack/events').send(eyes('C05F65TBB9P'));
    await waitUntil(() => runPrReview.mock.calls.length === 1);
    expect(runClientReport).not.toHaveBeenCalled();
  });

  test('a channel in neither list is ignored', async () => {
    await request(app).post('/slack/events').send(eyes('COTHER'));
    expect(fetchMessage).not.toHaveBeenCalled();
    expect(runClientReport).not.toHaveBeenCalled();
  });
});

// ─── hint in a copied client report's thread → continue the investigation ──────

describe('handleClientReportFollowUp (reply in SLACK_BOT_PRIVATE_CHANNEL_CLIENT_REPORT)', () => {
  const COPY_TS = '1800.000001';
  const ORIGINAL = 'https://everfitt.slack.com/archives/C03H5DCAZ45/p1774413157652859';
  const rootCopy = {
    ts: COPY_TS,
    text: `📋 *Client report* — <${ORIGINAL}|original thread> · posted by <@UCLIENT>\n\nclient cannot see workouts`,
  };
  const summaryReply = { ts: '1800.000002', bot_id: 'B1', text: `*Báo cáo*\n\n${SESSION_LINE}\n${HINT_TIP}` };
  const hintEvent = (overrides = {}) => ({
    type: 'event_callback',
    event: {
      type: 'message',
      user: 'U093ZDNQJF3',
      channel: 'CPRIVATE',
      text: 'check the cdc consumer for program unassign',
      ts: '1800.000010',
      thread_ts: COPY_TS,
      ...overrides,
    },
  });

  beforeEach(() => {
    fetchThreadMessages.mockResolvedValue([rootCopy, summaryReply, { ts: '1800.000010', text: 'a hint' }]);
    runClientReport.mockResolvedValue({ ok: true, summary: '*Cập nhật*', sessionId: SESSION });
  });

  test('resumes the session found in the thread and replies with the new summary', async () => {
    await request(app).post('/slack/events').send(hintEvent());
    await waitUntil(() => postToChannel.mock.calls.length === 2);

    expect(fetchThreadMessages).toHaveBeenCalledWith('CPRIVATE', COPY_TS);
    expect(runClientReport).toHaveBeenCalledWith(ORIGINAL, {
      model: 'claude-haiku-5-5',
      hint: 'check the cdc consumer for program unassign',
      resumeSessionId: SESSION,
      runKey: `CPRIVATE:${COPY_TS}`,
    });
    expect(postToChannel).toHaveBeenCalledWith(
      'CPRIVATE',
      'Continuing the investigation with your hint. Will post results here shortly.',
      { threadTs: COPY_TS, blocks: expect.any(Array) }
    );
    expect(deleteMessage).toHaveBeenCalledWith('CPRIVATE', COPY_TS, { ignoreDryRun: true });
    expect(postToChannel).toHaveBeenCalledWith(
      'CPRIVATE',
      `*Cập nhật*\n\n${SESSION_LINE}\n${HINT_TIP}`,
      { threadTs: COPY_TS, blocks: expect.any(Array) }
    );
  });

  test('recognises the root and the session footer when Slack returns the emoji as :shortcodes:', async () => {
    fetchThreadMessages.mockResolvedValue([
      { ts: COPY_TS, text: rootCopy.text.replace('📋', ':clipboard:') },
      { ts: '1800.000002', bot_id: 'B1', text: `*Báo cáo*\n\n:thread: session \`${SESSION}\`\n:speech_balloon: _Reply in this thread with a hint to keep investigating._` },
    ]);
    await request(app).post('/slack/events').send(hintEvent());
    await waitUntil(() => runClientReport.mock.calls.length === 1);

    expect(runClientReport).toHaveBeenCalledWith(ORIGINAL, expect.objectContaining({ resumeSessionId: SESSION }));
  });

  test('uses the most recent session when a thread holds several', async () => {
    const newer = '11111111-2222-4333-8444-555555555555';
    fetchThreadMessages.mockResolvedValue([rootCopy, summaryReply, { ts: '1800.000020', bot_id: 'B1', text: `x\n🧵 session \`${newer}\`` }]);
    await request(app).post('/slack/events').send(hintEvent());
    await waitUntil(() => runClientReport.mock.calls.length === 1);

    expect(runClientReport.mock.calls[0][1].resumeSessionId).toBe(newer);
  });

  test('with no session on record it re-runs on the original thread with the hint', async () => {
    fetchThreadMessages.mockResolvedValue([rootCopy]);
    await request(app).post('/slack/events').send(hintEvent());
    await waitUntil(() => runClientReport.mock.calls.length === 1);

    expect(runClientReport).toHaveBeenCalledWith(ORIGINAL, {
      model: 'claude-haiku-5-5',
      hint: 'check the cdc consumer for program unassign',
      resumeSessionId: undefined,
      runKey: 'CPRIVATE:1800.000001',
    });
  });

  test('with neither a session nor an original link it says so and runs nothing', async () => {
    fetchThreadMessages.mockResolvedValue([{ ts: COPY_TS, text: '📋 *Client report* — no link here' }]);
    await request(app).post('/slack/events').send(hintEvent());
    await waitUntil(() => postToChannel.mock.calls.length === 1);

    expect(runClientReport).not.toHaveBeenCalled();
    expect(deleteMessage).not.toHaveBeenCalled();
    expect(postToChannel.mock.calls[0][1]).toContain("Couldn't find the original thread");
  });

  test('a failed continuation is reported in the thread', async () => {
    runClientReport.mockResolvedValue({ ok: false, error: 'timed out' });
    await request(app).post('/slack/events').send(hintEvent());
    await waitUntil(() => postToChannel.mock.calls.length === 2);

    expect(postToChannel.mock.calls[1][1]).toBe(`⚠️ *Client report failed*\n\`timed out\`\n${HINT_TIP}`);
  });

  test('a hint while an investigation is running gets a "still investigating" reply and starts nothing', async () => {
    let finish;
    runClientReport.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await request(app).post('/slack/events').send(hintEvent());
    await waitUntil(() => runClientReport.mock.calls.length === 1);

    await request(app).post('/slack/events').send(hintEvent({ ts: '1800.000011' }));
    await waitUntil(() => postToChannel.mock.calls.length === 2);
    expect(postToChannel.mock.calls[1][1]).toBe('⏳ Still investigating — send your hint again once the summary lands.');
    expect(runClientReport).toHaveBeenCalledTimes(1);

    finish({ ok: true, summary: 'xong', sessionId: SESSION });
    await waitUntil(() => postToChannel.mock.calls.length === 3);
  });

  test.each([
    ['another user', { user: 'UOTHER' }],
    ['a bot message', { bot_id: 'B1' }],
    ['an edited/subtyped message', { subtype: 'message_changed' }],
    ['a top-level post (no thread)', { thread_ts: undefined }],
    ['the root itself', { thread_ts: '1800.000010' }],
    ['an empty reply', { text: '   ' }],
  ])('ignores %s', async (_label, overrides) => {
    await request(app).post('/slack/events').send(hintEvent(overrides));
    await new Promise(r => setTimeout(r, 30));
    expect(fetchThreadMessages).not.toHaveBeenCalled();
    expect(runClientReport).not.toHaveBeenCalled();
  });

  test('ignores a thread whose root is not a copied client report', async () => {
    fetchThreadMessages.mockResolvedValue([{ ts: COPY_TS, text: 'some other message' }]);
    await request(app).post('/slack/events').send(hintEvent());
    await waitUntil(() => fetchThreadMessages.mock.calls.length === 1);

    expect(runClientReport).not.toHaveBeenCalled();
    expect(postToChannel).not.toHaveBeenCalled();
  });

  test('ignores a thread whose messages cannot be fetched', async () => {
    fetchThreadMessages.mockResolvedValue([]);
    await request(app).post('/slack/events').send(hintEvent());
    await waitUntil(() => fetchThreadMessages.mock.calls.length === 1);

    expect(runClientReport).not.toHaveBeenCalled();
  });

  test('messages in other channels never reach this flow', async () => {
    await request(app).post('/slack/events').send(hintEvent({ channel: 'COTHER' }));
    await new Promise(r => setTimeout(r, 30));
    expect(fetchThreadMessages).not.toHaveBeenCalled();
  });

  test('does not run when the private channel is unset (the channel check cannot match undefined)', async () => {
    delete process.env.SLACK_BOT_PRIVATE_CHANNEL_CLIENT_REPORT;
    try {
      await request(app).post('/slack/events').send(hintEvent({ channel: undefined }));
      await new Promise(r => setTimeout(r, 30));
      expect(fetchThreadMessages).not.toHaveBeenCalled();
    } finally {
      process.env.SLACK_BOT_PRIVATE_CHANNEL_CLIENT_REPORT = 'CPRIVATE';
    }
  });
});


describe('POST /slack/interactive — client report "Stop & delete" button', () => {
  const COPY_TS = '1800.000001';
  const NOTE = 'ai-agents-output/client-reports-checking/training/autoflow/2026-10-31-duplicate-workouts.md';
  const rootCopy = { ts: COPY_TS, text: '📋 *Client report* — <https://everfitt.slack.com/archives/C03H5DCAZ45/p1|original thread>\n\nbody' };
  const summary = { ts: '1800.000002', bot_id: 'B1', text: `*Báo cáo*\n*File đã lưu:* \`${NOTE}\`` };
  const stopPayload = (overrides = {}) => ({
    type: 'block_actions',
    user: { id: 'U093ZDNQJF3' },
    channel: { id: 'CPRIVATE' },
    message: { ts: '1800.000002', thread_ts: COPY_TS },
    response_url: 'https://hooks.slack.com/actions/T000/123/abc',
    actions: [{ action_id: 'client_report_stop', value: 'stop' }],
    ...overrides,
  });

  beforeEach(() => {
    fetchThreadMessages.mockResolvedValue([rootCopy, summary]);
    deleteThread.mockResolvedValue({ deleted: 2, failed: 0 });
  });

  test('result replies carry the button (first run)', async () => {
    runClientReport.mockResolvedValue({ ok: true, summary: '*x*', sessionId: SESSION });
    fetchMessage.mockResolvedValue({ ts: '1774413157.652859', text: 'hi', user: 'UCLIENT' });
    buildThreadLink.mockReturnValue('https://everfitt.slack.com/archives/C03H5DCAZ45/p1774413157652859');
    await request(app).post('/slack/events').send(eyesPayload({ item: { type: 'message', channel: 'C03H5DCAZ45', ts: '1774413157.652859' } }));
    await waitUntil(() => postToChannel.mock.calls.length === 3);

    const { blocks } = postToChannel.mock.calls[2][2];
    expect(blocks[1].elements[0]).toMatchObject({ action_id: 'client_report_stop', style: 'danger', value: 'stop' });
    expect(blocks[1].elements[0].text.text).toBe('🛑 Stop & delete');
  });

  test('deletes the saved note and the whole thread, without posting a preview', async () => {
    deleteClientReportNote.mockReturnValue({ ok: true });
    await postInteraction(stopPayload());
    await waitUntil(() => deleteThread.mock.calls.length === 1);

    expect(fetchThreadMessages).toHaveBeenCalledWith('CPRIVATE', COPY_TS);
    expect(deleteClientReportNote).toHaveBeenCalledWith(NOTE);
    expect(deleteThread).toHaveBeenCalledWith('CPRIVATE', COPY_TS);
    expect(preview).not.toHaveBeenCalled();
  });

  test('a note that could not be deleted is logged, not previewed', async () => {
    const err = jest.spyOn(console, 'error').mockImplementation(() => {});
    deleteClientReportNote.mockReturnValue({ ok: false, error: 'EACCES' });
    deleteThread.mockResolvedValue({ deleted: 1, failed: 1 });
    await postInteraction(stopPayload());
    await waitUntil(() => err.mock.calls.length === 1);

    expect(err).toHaveBeenCalledWith(`[ClientReport stop] note not deleted: ${NOTE} (EACCES)`);
    expect(preview).not.toHaveBeenCalled();
    err.mockRestore();
  });

  test('a thread that mentions no note still gets deleted', async () => {
    fetchThreadMessages.mockResolvedValue([rootCopy, { ts: '1800.000002', bot_id: 'B1', text: 'nothing saved' }]);
    await postInteraction(stopPayload());
    await waitUntil(() => deleteThread.mock.calls.length === 1);

    expect(deleteThread).toHaveBeenCalledWith('CPRIVATE', COPY_TS);
    expect(deleteClientReportNote).not.toHaveBeenCalled();
    expect(preview).not.toHaveBeenCalled();
  });

  test('anyone but me is refused ephemerally and nothing is deleted', async () => {
    await postInteraction(stopPayload({ user: { id: 'UOTHER' } }));
    await waitUntil(() => respondEphemeral.mock.calls.length === 1);

    expect(respondEphemeral).toHaveBeenCalledWith(expect.any(String), 'Only <@U093ZDNQJF3> can stop a client report.');
    expect(deleteThread).not.toHaveBeenCalled();
  });

  test('a click outside the private channel is ignored', async () => {
    await postInteraction(stopPayload({ channel: { id: 'COTHER' } }));
    await new Promise(r => setTimeout(r, 50));
    expect(deleteThread).not.toHaveBeenCalled();
    expect(fetchThreadMessages).not.toHaveBeenCalled();
  });

  test('a thread whose root is not a copied report is left alone', async () => {
    fetchThreadMessages.mockResolvedValue([{ ts: COPY_TS, text: 'just a note' }, summary]);
    await postInteraction(stopPayload());
    await waitUntil(() => fetchThreadMessages.mock.calls.length === 1);
    await new Promise(r => setTimeout(r, 50));
    expect(deleteThread).not.toHaveBeenCalled();
  });

  test('is refused while the thread is still being investigated', async () => {
    let finish;
    runClientReport.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    fetchThreadMessages.mockResolvedValue([rootCopy, summary, { ts: '1800.000010', text: 'hint' }]);
    await request(app).post('/slack/events').send({
      type: 'event_callback',
      event: { type: 'message', user: 'U093ZDNQJF3', channel: 'CPRIVATE', text: 'hint', ts: '1800.000010', thread_ts: COPY_TS },
    });
    await waitUntil(() => runClientReport.mock.calls.length === 1);

    await postInteraction(stopPayload());
    await waitUntil(() => respondEphemeral.mock.calls.length === 1);
    expect(respondEphemeral).toHaveBeenCalledWith(expect.any(String), '⏳ Still investigating — try again once the summary lands.');
    expect(deleteThread).not.toHaveBeenCalled();

    finish({ ok: true, summary: 's', sessionId: SESSION });
    await waitUntil(() => postToChannel.mock.calls.length >= 2);
  });

  test('an incomplete payload is ignored', async () => {
    await postInteraction(stopPayload({ channel: undefined }));
    await new Promise(r => setTimeout(r, 50));
    expect(deleteThread).not.toHaveBeenCalled();
  });
});

// ─── Tech blog digest ─────────────────────────────────────────────────────────

describe('POST /slack/commands — /scan-tech-blog', () => {
  let fetchMock;
  const pickAi = { title: 'Agents at scale', url: 'https://eng.example.com/agents', source: 'Example Eng', summary: 'Tóm tắt AI.' };
  const pickOther = { title: 'Sharding <Postgres>', url: 'https://eng.example.com/pg', source: '', summary: 'Tóm tắt DB.' };

  const send = (text = '', user_id = 'U093ZDNQJF3') =>
    request(app)
      .post('/slack/commands')
      .type('form')
      .send({ command: '/scan-tech-blog', text, user_id, response_url: 'https://hooks.slack.com/x' });
  const lastText = () => JSON.parse(fetchMock.mock.calls.at(-1)[1].body).text;

  beforeEach(() => {
    fetchMock = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchMock;
    process.env.SLACK_BOT_PRIVATE_CHANNEL_TECH_BLOG = 'CTECH';
    runTechBlogScan.mockResolvedValue({ ok: true, result: { ai: [pickAi], other: [pickOther] } });
    postToChannel.mockResolvedValue('1900.000001');
  });

  afterEach(() => {
    delete global.fetch;
    delete process.env.SLACK_BOT_PRIVATE_CHANNEL_TECH_BLOG;
  });

  test('ignores users other than the owner', async () => {
    await send('', 'UOTHER');
    expect(runTechBlogScan).not.toHaveBeenCalled();
  });

  test('scans the given UTC day and posts a digest with a Save button per post', async () => {
    await send('2026-10-30');
    await waitUntil(() => fetchMock.mock.calls.length > 0);

    expect(runTechBlogScan).toHaveBeenCalledWith('2026-10-30', {});
    const [channel, text, opts] = postToChannel.mock.calls[0];
    expect(channel).toBe('CTECH');
    expect(opts.unfurl).toBe(false);
    expect(text).toBe('Tech blog digest — 2026-10-30 UTC (2 posts)');
    const buttons = opts.blocks.filter(b => b.type === 'actions').map(b => b.elements[0]);
    expect(buttons.map(b => [b.action_id, b.value])).toEqual([
      ['tech_blog_save_1', pickAi.url],
      ['tech_blog_save_2', pickOther.url],
    ]);
    expect(opts.blocks[2].text.text).toBe('*1. <https://eng.example.com/agents|Agents at scale>* — _Example Eng_\nTóm tắt AI.');
    expect(opts.blocks[5].text.text).toBe('*2. <https://eng.example.com/pg|Sharding  Postgres >*\nTóm tắt DB.');
    expect(lastText()).toBe('✅ Posted 2 post(s) to <#CTECH>.');
  });

  test('the digest ends with a coverage line, naming failed sources', async () => {
    runTechBlogScan.mockResolvedValue({ ok: true, result: { ai: [pickAi], other: [], checked: [
      { source: 'A', status: 'ok' }, { source: 'B', status: 'none' }, { source: 'C', status: 'failed' }, { source: 'D', status: 'failed' },
    ] } });
    await send('2026-10-30');
    await waitUntil(() => postToChannel.mock.calls.length > 0);
    const last = postToChannel.mock.calls[0][2].blocks.at(-1);
    expect(last).toEqual({ type: 'context', elements: [{ type: 'mrkdwn', text: 'Quét 4 nguồn · 1 có bài trong ngày · 1 không có bài · ⚠️ lỗi: C, D' }] });
  });

  test('no argument scans the previous UTC day', async () => {
    await send('');
    await waitUntil(() => runTechBlogScan.mock.calls.length > 0);
    expect(runTechBlogScan.mock.calls[0][0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  test('rejects an invalid date without scanning', async () => {
    await send('yesterday');
    await waitUntil(() => fetchMock.mock.calls.length > 0);
    expect(runTechBlogScan).not.toHaveBeenCalled();
    expect(lastText()).toBe('❌ Invalid date `yesterday` — use YYYY-MM-DD (UTC day to scan).');
  });

  test('an empty window posts a short notice', async () => {
    runTechBlogScan.mockResolvedValue({ ok: true, result: { ai: [], other: [] } });
    await send('2026-10-30');
    await waitUntil(() => fetchMock.mock.calls.length > 0);
    expect(postToChannel).toHaveBeenCalledWith('CTECH', '📭 *Tech blog digest — 2026-10-30 UTC*\nKhông có bài nào đáng đọc trong ngày này.');
    expect(lastText()).toBe('📭 No posts found for 2026-10-30 UTC.');
  });

  test('a failed scan is reported in the channel and to the caller', async () => {
    runTechBlogScan.mockResolvedValue({ ok: false, error: 'boom' });
    await send('2026-10-30');
    await waitUntil(() => fetchMock.mock.calls.length > 0);
    expect(postToChannel).toHaveBeenCalledWith('CTECH', '⚠️ *Tech blog scan failed* (2026-10-30 UTC)\n`boom`');
    expect(lastText()).toBe('⚠️ Scan failed: `boom`');
  });

  test('without the channel configured nothing runs', async () => {
    delete process.env.SLACK_BOT_PRIVATE_CHANNEL_TECH_BLOG;
    await send('2026-10-30');
    await waitUntil(() => fetchMock.mock.calls.length > 0);
    expect(runTechBlogScan).not.toHaveBeenCalled();
    expect(lastText()).toBe('⏭️ `SLACK_BOT_PRIVATE_CHANNEL_TECH_BLOG` is not set.');
  });

  test('a second scan of the same day while one runs is refused', async () => {
    let finish;
    runTechBlogScan.mockReturnValueOnce(new Promise(r => { finish = r; }));
    await send('2026-10-30');
    await waitUntil(() => runTechBlogScan.mock.calls.length === 1);
    await send('2026-10-30');
    await waitUntil(() => fetchMock.mock.calls.length === 1);
    expect(lastText()).toBe('⏳ A tech blog scan for 2026-10-30 UTC is already running.');
    expect(runTechBlogScan).toHaveBeenCalledTimes(1);
    finish({ ok: true, result: { ai: [], other: [] } });
    await waitUntil(() => fetchMock.mock.calls.length === 2);
  });

  test('scans of different days run in parallel, and a finished day can be re-run', async () => {
    const finishers = {};
    runTechBlogScan.mockImplementation(day => new Promise(r => { finishers[day] = r; }));
    await send('2026-10-30');
    await send('2026-10-31');
    await waitUntil(() => runTechBlogScan.mock.calls.length === 2);
    expect(runTechBlogScan.mock.calls.map(c => c[0])).toEqual(['2026-10-30', '2026-10-31']);

    finishers['2026-10-30']({ ok: true, result: { ai: [], other: [] } });
    finishers['2026-10-31']({ ok: true, result: { ai: [], other: [] } });
    await waitUntil(() => fetchMock.mock.calls.length === 2);

    await send('2026-10-30');
    await waitUntil(() => runTechBlogScan.mock.calls.length === 3);
    finishers['2026-10-30']({ ok: true, result: { ai: [], other: [] } });
    await waitUntil(() => fetchMock.mock.calls.length === 3);
    runTechBlogScan.mockReset();
  });
});

describe('POST /slack/interactive — tech blog "Save" button', () => {
  const URL_ = 'https://eng.example.com/agents';
  const blocks = [
    { type: 'section', text: { type: 'mrkdwn', text: 'post' } },
    { type: 'actions', block_id: 'tech_blog_1', elements: [{ action_id: 'tech_blog_save_1', value: URL_ }] },
  ];
  const savePayload = (overrides = {}) => ({
    type: 'block_actions',
    user: { id: 'U093ZDNQJF3' },
    channel: { id: 'CTECH' },
    message: { ts: '1900.000001', text: 'Tech blog digest', blocks },
    response_url: 'https://hooks.slack.com/actions/T000/123/abc',
    actions: [{ action_id: 'tech_blog_save_1', block_id: 'tech_blog_1', value: URL_ }],
    ...overrides,
  });
  const statusOf = call => call[2].blocks.find(b => b.type === 'context')?.elements[0].text;

  beforeEach(() => {
    replaceOriginal.mockResolvedValue(true);
  });

  test('runs read-tech-blog, marks the post saved and replies in the thread', async () => {
    runReadTechBlog.mockResolvedValue({ ok: true, output: 'Saved to ai-agents-output/tech-blogs/agents' });
    await postInteraction(savePayload());
    await waitUntil(() => postToChannel.mock.calls.length === 1);

    expect(runReadTechBlog).toHaveBeenCalledWith(URL_, {});
    expect(replaceOriginal.mock.calls.map(statusOf)).toEqual(['⏳ Đang lưu bài viết…', '✅ Đã lưu']);
    expect(replaceOriginal.mock.calls.every(c => c[2].unfurl === false)).toBe(true);
    expect(replaceOriginal.mock.calls[1][2].blocks).toHaveLength(2); // section + status, button gone
    expect(postToChannel).toHaveBeenCalledWith('CTECH', `💾 *Saved* <${URL_}>\nSaved to ai-agents-output/tech-blogs/agents`, { threadTs: '1900.000001', unfurl: false });
  });

  test('an error keeps the button, shows a failure and tells the thread nothing was saved', async () => {
    runReadTechBlog.mockResolvedValue({ ok: false, error: 'claude exited 1: boom' });
    await postInteraction(savePayload());
    await waitUntil(() => postToChannel.mock.calls.length === 1);

    expect(statusOf(replaceOriginal.mock.calls[1])).toBe('⚠️ Lưu thất bại: `claude exited 1: boom`');
    expect(replaceOriginal.mock.calls[1][2].blocks).toHaveLength(3); // section + status + button
    expect(postToChannel).toHaveBeenCalledWith('CTECH', `⚠️ Lưu thất bại <${URL_}>\nclaude exited 1: boom\nBài này chưa được lưu — đọc và lưu thủ công nếu cần.`, { threadTs: '1900.000001', unfurl: false });
  });

  test('a "nothing was saved" outcome is flagged as not saved — never "Saved" — with the reason in the thread', async () => {
    runReadTechBlog.mockResolvedValue({ ok: false, notSaved: true, error: 'InfoQ blocks bots with a CAPTCHA' });
    await postInteraction(savePayload());
    await waitUntil(() => postToChannel.mock.calls.length === 1);

    expect(statusOf(replaceOriginal.mock.calls[1])).toBe('⚠️ Chưa lưu được: `InfoQ blocks bots with a CAPTCHA`');
    expect(replaceOriginal.mock.calls[1][2].blocks).toHaveLength(3); // button kept
    const [, text] = postToChannel.mock.calls[0];
    expect(text).toBe(`⚠️ Chưa lưu được <${URL_}>\nInfoQ blocks bots with a CAPTCHA\nBài này chưa được lưu — đọc và lưu thủ công nếu cần.`);
    expect(text).not.toContain('Saved');
    expect(replaceOriginal.mock.calls.map(statusOf)).not.toContain('✅ Đã lưu');
  });

  test('only the owner can save', async () => {
    await postInteraction(savePayload({ user: { id: 'UOTHER' } }));
    await waitUntil(() => respondEphemeral.mock.calls.length === 1);
    expect(respondEphemeral).toHaveBeenCalledWith(expect.any(String), 'Only <@U093ZDNQJF3> can save blogs.');
    expect(runReadTechBlog).not.toHaveBeenCalled();
  });

  test('a non-http value is ignored', async () => {
    await postInteraction(savePayload({ actions: [{ action_id: 'tech_blog_save_1', block_id: 'tech_blog_1', value: 'javascript:alert(1)' }] }));
    await new Promise(r => setTimeout(r, 30));
    expect(runReadTechBlog).not.toHaveBeenCalled();
  });

  test('saves running at once keep each other\'s status lines (no stale-snapshot overwrite)', async () => {
    const URL2 = 'https://eng.example.com/second';
    const two = [
      { type: 'section', text: { type: 'mrkdwn', text: 'post 1' } },
      { type: 'actions', block_id: 'tech_blog_1', elements: [{ action_id: 'tech_blog_save_1', value: URL_ }] },
      { type: 'section', text: { type: 'mrkdwn', text: 'post 2' } },
      { type: 'actions', block_id: 'tech_blog_2', elements: [{ action_id: 'tech_blog_save_2', value: URL2 }] },
    ];
    const click = (n, url) => savePayload({
      message: { ts: '1900.000009', text: 'Tech blog digest', blocks: two }, // both clicks carry the original snapshot
      actions: [{ action_id: `tech_blog_save_${n}`, block_id: `tech_blog_${n}`, value: url }],
    });
    let finishFirst;
    let finishSecond;
    runReadTechBlog
      .mockReturnValueOnce(new Promise(r => { finishFirst = r; }))
      .mockReturnValueOnce(new Promise(r => { finishSecond = r; }));

    await postInteraction(click(1, URL_));
    await waitUntil(() => runReadTechBlog.mock.calls.length === 1);
    await postInteraction(click(2, URL2));
    await waitUntil(() => runReadTechBlog.mock.calls.length === 2);
    finishFirst({ ok: true, output: '' });
    await waitUntil(() => replaceOriginal.mock.calls.length === 3);

    const statuses = replaceOriginal.mock.calls.at(-1)[2].blocks.filter(b => b.type === 'context').map(b => b.elements[0].text);
    expect(statuses).toEqual(['✅ Đã lưu', '⏳ Đang lưu bài viết…']);
    expect(replaceOriginal.mock.calls.at(-1)[2].blocks.some(b => b.type === 'actions')).toBe(false);

    finishSecond({ ok: true, output: '' });
    await waitUntil(() => replaceOriginal.mock.calls.length === 4);
    expect(replaceOriginal.mock.calls.at(-1)[2].blocks.filter(b => b.type === 'context').map(b => b.elements[0].text))
      .toEqual(['✅ Đã lưu', '✅ Đã lưu']);
  });

  test('retrying a failed save replaces its warning line instead of stacking another', async () => {
    runReadTechBlog.mockResolvedValueOnce({ ok: false, error: 'blocked' }).mockResolvedValueOnce({ ok: true, output: '' });
    await postInteraction(savePayload());
    await waitUntil(() => replaceOriginal.mock.calls.length === 2);

    // after the failure the message holds: section, warning, button
    const afterFailure = replaceOriginal.mock.calls[1][2].blocks;
    await postInteraction(savePayload({ message: { ts: '1900.000001', text: 'Tech blog digest', blocks: afterFailure } }));
    await waitUntil(() => replaceOriginal.mock.calls.length === 4);

    const last = replaceOriginal.mock.calls.at(-1)[2].blocks;
    expect(last.filter(b => b.type === 'context').map(b => b.elements[0].text)).toEqual(['✅ Đã lưu']);
  });

  test('a second click on the same post while saving is refused', async () => {
    let finish;
    runReadTechBlog.mockReturnValueOnce(new Promise(r => { finish = r; }));
    await postInteraction(savePayload());
    await waitUntil(() => runReadTechBlog.mock.calls.length === 1);
    await postInteraction(savePayload());
    await waitUntil(() => respondEphemeral.mock.calls.length === 1);
    expect(respondEphemeral).toHaveBeenCalledWith(expect.any(String), '⏳ Already saving this post.');
    expect(runReadTechBlog).toHaveBeenCalledTimes(1);
    finish({ ok: true, output: '' });
    await waitUntil(() => replaceOriginal.mock.calls.length === 2);
  });
});


describe('POST /slack/interactive — client report "Retry" button', () => {
  const COPY_TS = '1800.000001';
  const KEY = `CPRIVATE:${COPY_TS}`;
  const ORIGINAL = 'https://everfitt.slack.com/archives/C03H5DCAZ45/p1';
  const rootCopy = { ts: COPY_TS, text: `📋 *Client report* — <${ORIGINAL}|original thread>\n\nbody` };
  const retryPayload = (overrides = {}) => ({
    type: 'block_actions',
    user: { id: 'U093ZDNQJF3' },
    channel: { id: 'CPRIVATE' },
    message: { ts: '1800.000005', thread_ts: COPY_TS },
    response_url: 'https://hooks.slack.com/actions/T000/123/abc',
    actions: [{ action_id: 'client_report_retry', value: KEY }],
    ...overrides,
  });
  const hint = () => request(app).post('/slack/events').send({
    type: 'event_callback',
    event: { type: 'message', user: 'U093ZDNQJF3', channel: 'CPRIVATE', text: 'dig deeper', ts: '1800.000010', thread_ts: COPY_TS },
  });

  let finishers;
  beforeEach(() => {
    finishers = [];
    fetchThreadMessages.mockResolvedValue([rootCopy, { ts: '1800.000002', bot_id: 'B1', text: `*x*\n${SESSION_LINE}` }]);
    runClientReport.mockImplementation(() => new Promise(resolve => { finishers.push(resolve); }));
    postToChannel.mockResolvedValue('1800.000099');
  });

  test('kills the running investigation, then runs it again with the same hint and session', async () => {
    cancelClientReport.mockImplementationOnce(() => { finishers[0]({ ok: false, cancelled: true, error: 'cancelled' }); return true; });
    await hint();
    await waitUntil(() => runClientReport.mock.calls.length === 1);

    await postInteraction(retryPayload());
    await waitUntil(() => runClientReport.mock.calls.length === 2);

    expect(cancelClientReport).toHaveBeenCalledWith(KEY);
    expect(runClientReport.mock.calls[1]).toEqual(runClientReport.mock.calls[0]);
    // one status per attempt, each deleted when its run ends; no result posted for the killed run
    const statuses = postToChannel.mock.calls.filter(c => c[1].startsWith('Continuing the investigation'));
    expect(statuses).toHaveLength(2);
    expect(deleteMessage).toHaveBeenCalledTimes(1);

    finishers[1]({ ok: true, summary: '*Cập nhật*', sessionId: SESSION });
    await waitUntil(() => postToChannel.mock.calls.some(c => c[1].startsWith('*Cập nhật*')));
    expect(postToChannel.mock.calls.filter(c => c[1].startsWith('⚠️'))).toHaveLength(0);
  });

  test('the first investigation (👀) can be retried too', async () => {
    cancelClientReport.mockImplementationOnce(() => { finishers[0]({ ok: false, cancelled: true, error: 'cancelled' }); return true; });
    fetchMessage.mockResolvedValue({ ts: '1774413157.652859', text: 'hi', user: 'UCLIENT' });
    buildThreadLink.mockReturnValue(ORIGINAL);
    postToChannel.mockResolvedValueOnce(COPY_TS).mockResolvedValue('1800.000099');
    await request(app).post('/slack/events').send(eyesPayload({ item: { type: 'message', channel: 'C03H5DCAZ45', ts: '1774413157.652859' } }));
    await waitUntil(() => runClientReport.mock.calls.length === 1);

    await postInteraction(retryPayload());
    await waitUntil(() => runClientReport.mock.calls.length === 2);

    expect(runClientReport.mock.calls[1][0]).toBe(ORIGINAL);
    expect(runClientReport.mock.calls[1][1]).toMatchObject({ runKey: KEY });
    finishers[1]({ ok: true, summary: '*done*', sessionId: SESSION });
    await waitUntil(() => postToChannel.mock.calls.some(c => c[1].startsWith('*done*')));
  });

  test('a hint sent during the first investigation is told to wait', async () => {
    fetchMessage.mockResolvedValue({ ts: '1774413157.652859', text: 'hi', user: 'UCLIENT' });
    buildThreadLink.mockReturnValue(ORIGINAL);
    postToChannel.mockResolvedValueOnce(COPY_TS).mockResolvedValue('1800.000099');
    await request(app).post('/slack/events').send(eyesPayload({ item: { type: 'message', channel: 'C03H5DCAZ45', ts: '1774413157.652859' } }));
    await waitUntil(() => runClientReport.mock.calls.length === 1);

    await hint();
    await waitUntil(() => postToChannel.mock.calls.some(c => c[1].startsWith('⏳ Still investigating')));
    expect(runClientReport).toHaveBeenCalledTimes(1);

    finishers[0]({ ok: true, summary: '*done*', sessionId: SESSION });
    await waitUntil(() => postToChannel.mock.calls.some(c => c[1].startsWith('*done*')));
  });

  test('a second click while the retry is running restarts it again', async () => {
    cancelClientReport.mockImplementation(() => { finishers[finishers.length - 1]({ ok: false, cancelled: true, error: 'cancelled' }); return true; });
    await hint();
    await waitUntil(() => runClientReport.mock.calls.length === 1);
    await postInteraction(retryPayload());
    await waitUntil(() => runClientReport.mock.calls.length === 2);
    await postInteraction(retryPayload());
    await waitUntil(() => runClientReport.mock.calls.length === 3);

    finishers[2]({ ok: true, summary: '*ok*', sessionId: SESSION });
    await waitUntil(() => postToChannel.mock.calls.some(c => c[1].startsWith('*ok*')));
    cancelClientReport.mockReset();
  });

  test('nothing running → ephemeral notice, nothing killed', async () => {
    await postInteraction(retryPayload());
    await waitUntil(() => respondEphemeral.mock.calls.length === 1);

    expect(respondEphemeral).toHaveBeenCalledWith(expect.any(String), 'No investigation is running in this thread — send a hint to start one.');
    expect(cancelClientReport).not.toHaveBeenCalled();
  });

  test('a process that cannot be killed → ephemeral notice and no restart queued', async () => {
    cancelClientReport.mockReturnValueOnce(false);
    await hint();
    await waitUntil(() => runClientReport.mock.calls.length === 1);
    await postInteraction(retryPayload());
    await waitUntil(() => respondEphemeral.mock.calls.length === 1);
    expect(respondEphemeral).toHaveBeenCalledWith(expect.any(String), 'Couldn\'t stop the running investigation right now — try again in a moment.');

    // the run later ends normally: it must not be re-run
    finishers[0]({ ok: true, summary: '*late*', sessionId: SESSION });
    await waitUntil(() => postToChannel.mock.calls.some(c => c[1].startsWith('*late*')));
    expect(runClientReport).toHaveBeenCalledTimes(1);
  });

  test('anyone but me is refused and nothing is killed', async () => {
    await postInteraction(retryPayload({ user: { id: 'UOTHER' } }));
    await waitUntil(() => respondEphemeral.mock.calls.length === 1);
    expect(respondEphemeral).toHaveBeenCalledWith(expect.any(String), 'Only <@U093ZDNQJF3> can retry a client report.');
    expect(cancelClientReport).not.toHaveBeenCalled();
  });

  test('a click outside the private channel, or without a thread, is ignored', async () => {
    await postInteraction(retryPayload({ channel: { id: 'COTHER' } }));
    await postInteraction(retryPayload({ message: { ts: '1800.000005' } }));
    await new Promise(r => setTimeout(r, 50));
    expect(cancelClientReport).not.toHaveBeenCalled();
    expect(respondEphemeral).not.toHaveBeenCalled();
  });
});


// ─── Squad Q&A ────────────────────────────────────────────────────────────────

describe('/slack/events — squad channel Q&A', () => {
  const BOT = 'UBOT';
  const ROOT_TS = '2000.000001';
  const SQUAD_SESSION = '7d3c1f0e-1a2b-4c3d-8e4f-5a6b7c8d9e0f';
  const squadEvent = (overrides = {}) => ({
    type: 'event_callback',
    event: { type: 'message', user: 'UMATE', channel: 'CSQUAD', text: `<@${BOT}> completed_day nghĩa là gì?`, ts: ROOT_TS, ...overrides },
  });
  const send = overrides => request(app).post('/slack/events').send(squadEvent(overrides));
  const botFooter = { ts: '2000.000002', bot_id: 'B1', text: `Câu trả lời\n\n🧵 session \`${SQUAD_SESSION}\`` };

  beforeEach(() => {
    getBotUserId.mockResolvedValue(BOT);
    squadSkipReason.mockReturnValue(null);
    runSquadQuestion.mockResolvedValue({ ok: true, answer: '*Trả lời*\nlà ngày hoàn thành', sessionId: SQUAD_SESSION });
    postToChannel.mockResolvedValue('2000.000099');
    fetchThreadMessages.mockResolvedValue([]);
    delete process.env.SQUAD_MODEL;
    delete process.env.SQUAD_ENABLED;
  });

  describe('SQUAD_ENABLED switch', () => {
    const LIMIT = 'Hiện tại lượng dùng AI trong session (5h) của mình đang gần chạm giới hạn nên mình tạm thời chưa trả lời được — bạn thử lại sau nhé 🙏';
    afterEach(() => { delete process.env.SQUAD_ENABLED; });

    test.each(['false', 'FALSE', ' off ', '0', 'no'])('"%s" turns it off: a teammate\'s tag gets the usage-limit notice in the thread and nothing runs', async value => {
      process.env.SQUAD_ENABLED = value;
      await send();
      await waitUntil(() => postToChannel.mock.calls.length === 1);

      expect(postToChannel.mock.calls[0]).toEqual(['CSQUAD', LIMIT, { threadTs: ROOT_TS }]);
      expect(runSquadQuestion).not.toHaveBeenCalled();
    });

    test('I get a reminder that it is switched off, not the usage-limit text', async () => {
      process.env.SQUAD_ENABLED = 'false';
      await send({ user: 'U093ZDNQJF3' });
      await waitUntil(() => postToChannel.mock.calls.length === 1);

      expect(postToChannel.mock.calls[0][1]).toBe('⏸️ Squad Q&A đang tắt (`SQUAD_ENABLED=false`) — bật lại trong `.env` rồi restart bot.');
      expect(runSquadQuestion).not.toHaveBeenCalled();
    });

    test('a follow-up in a session thread gets the notice too', async () => {
      process.env.SQUAD_ENABLED = 'false';
      fetchThreadMessages.mockResolvedValue([{ ts: ROOT_TS, text: 'q' }, botFooter]);
      await send({ ts: '2000.000010', thread_ts: ROOT_TS, text: 'còn null?' });
      await waitUntil(() => postToChannel.mock.calls.length === 1);

      expect(postToChannel.mock.calls[0][1]).toBe(LIMIT);
      expect(runSquadQuestion).not.toHaveBeenCalled();
    });

    test('untagged chatter stays unanswered while it is off', async () => {
      process.env.SQUAD_ENABLED = 'false';
      await send({ text: 'lunch anyone?' });
      await new Promise(r => setTimeout(r, 30));
      expect(postToChannel).not.toHaveBeenCalled();
    });

    test.each(['true', '1', 'on', ''])('"%s" keeps it on', async value => {
      process.env.SQUAD_ENABLED = value;
      await send();
      await waitUntil(() => runSquadQuestion.mock.calls.length === 1);
    });
  });

  describe('opening a session', () => {
    test('a tag in a root message runs the question and answers in that message\'s thread with both buttons', async () => {
      await send();
      await waitUntil(() => postToChannel.mock.calls.length === 2);

      expect(runSquadQuestion).toHaveBeenCalledWith('completed_day nghĩa là gì?', {
        model: 'claude-sonnet-5-5',
        resumeSessionId: undefined,
        context: undefined,
      });
      expect(postToChannel.mock.calls[0]).toEqual(['CSQUAD', 'Đang tìm hiểu code để trả lời… (có thể mất vài phút)', { threadTs: ROOT_TS }]);
      expect(deleteMessage).toHaveBeenCalledWith('CSQUAD', '2000.000099', { ignoreDryRun: true });

      const [channel, text, opts] = postToChannel.mock.calls[1];
      expect(channel).toBe('CSQUAD');
      expect(opts.threadTs).toBe(ROOT_TS);
      expect(text).toBe(`*Trả lời*\nlà ngày hoàn thành\n\n🧵 session \`${SQUAD_SESSION}\`\n💬 _Trả lời trong thread này để hỏi tiếp._`);
      const buttons = opts.blocks[1].elements;
      expect(buttons[0]).toMatchObject({ action_id: 'squad_export', value: 'export' });
      expect(buttons[0].text.text).toBe('📄 Export markdown');
      expect(buttons[1]).toMatchObject({ action_id: 'squad_stop', style: 'danger', value: 'stop' });
      expect(buttons[1].text.text).toBe('🛑 Stop & delete');
      expect(opts.blocks[0]).toEqual({ type: 'section', text: { type: 'mrkdwn', text } });
    });

    test('SQUAD_MODEL overrides the default model', async () => {
      process.env.SQUAD_MODEL = 'claude-haiku-5-5';
      await send();
      await waitUntil(() => runSquadQuestion.mock.calls.length === 1);
      expect(runSquadQuestion.mock.calls[0][1].model).toBe('claude-haiku-5-5');
    });

    test('I can ask too, and a labelled mention (<@BOT|name>) is stripped', async () => {
      await send({ user: 'U093ZDNQJF3', text: `<@${BOT}|bot> what is end_of_new_use?` });
      await waitUntil(() => runSquadQuestion.mock.calls.length === 1);
      expect(runSquadQuestion.mock.calls[0][0]).toBe('what is end_of_new_use?');
    });

    test('the mention can sit anywhere in the text', async () => {
      await send({ text: `completed_day nghĩa là gì <@${BOT}>?` });
      await waitUntil(() => runSquadQuestion.mock.calls.length === 1);
      expect(runSquadQuestion.mock.calls[0][0]).toBe('completed_day nghĩa là gì ?');
    });

    test('a tag with no question gets a usage hint and runs nothing', async () => {
      await send({ text: `<@${BOT}>` });
      await waitUntil(() => postToChannel.mock.calls.length === 1);
      expect(postToChannel.mock.calls[0][1]).toContain('Hỏi mình về business logic');
      expect(postToChannel.mock.calls[0][2]).toEqual({ threadTs: ROOT_TS });
      expect(runSquadQuestion).not.toHaveBeenCalled();
    });

    test('a failed run is reported with only the Stop & delete button', async () => {
      runSquadQuestion.mockResolvedValue({ ok: false, error: 'timed out after 30 min' });
      await send();
      await waitUntil(() => postToChannel.mock.calls.length === 2);

      const [, text, opts] = postToChannel.mock.calls[1];
      expect(text).toBe('⚠️ *Không trả lời được*\n`timed out after 30 min`\n💬 _Trả lời trong thread này để hỏi tiếp._');
      expect(opts.blocks[1].elements.map(e => e.action_id)).toEqual(['squad_stop']);
    });

    test('a missing clone/skill is reported without posting a status or running claude', async () => {
      squadSkipReason.mockReturnValue('no local clone for "everfit-api" (REVIEW_REPO_ROOT=unset)');
      await send();
      await waitUntil(() => postToChannel.mock.calls.length === 1);

      expect(runSquadQuestion).not.toHaveBeenCalled();
      expect(postToChannel.mock.calls[0][1]).toContain('no local clone for "everfit-api"');
    });

    test('a run that printed nothing still replies, and keeps both buttons', async () => {
      runSquadQuestion.mockResolvedValue({ ok: true, answer: null, sessionId: SQUAD_SESSION });
      await send();
      await waitUntil(() => postToChannel.mock.calls.length === 2);

      expect(postToChannel.mock.calls[1][1]).toContain('✅ Đã chạy xong nhưng không có câu trả lời');
      expect(postToChannel.mock.calls[1][2].blocks[1].elements).toHaveLength(2);
    });
  });

  describe('follow-ups', () => {
    const reply = (overrides = {}) => ({ ts: '2000.000010', thread_ts: ROOT_TS, text: 'còn trường hợp null thì sao?', ...overrides });

    test('an untagged reply in a thread with a session resumes that session', async () => {
      fetchThreadMessages.mockResolvedValue([{ ts: ROOT_TS, text: 'q' }, botFooter]);
      await send(reply());
      await waitUntil(() => postToChannel.mock.calls.length === 2);

      expect(fetchThreadMessages).toHaveBeenCalledWith('CSQUAD', ROOT_TS);
      expect(runSquadQuestion).toHaveBeenCalledWith('còn trường hợp null thì sao?', {
        model: 'claude-sonnet-5-5',
        resumeSessionId: SQUAD_SESSION,
        context: undefined,
      });
      expect(postToChannel.mock.calls[0][1]).toBe('Đang tìm hiểu tiếp câu hỏi của bạn… (có thể mất vài phút)');
      expect(postToChannel.mock.calls[1][2].threadTs).toBe(ROOT_TS);
    });

    test('a tagged reply in a thread with a session also resumes it (tag stripped)', async () => {
      fetchThreadMessages.mockResolvedValue([{ ts: ROOT_TS, text: 'q' }, botFooter]);
      await send(reply({ text: `<@${BOT}> và khi inactive?` }));
      await waitUntil(() => runSquadQuestion.mock.calls.length === 1);
      expect(runSquadQuestion.mock.calls[0]).toEqual(['và khi inactive?', expect.objectContaining({ resumeSessionId: SQUAD_SESSION })]);
    });

    test('the newest session footer wins', async () => {
      const newer = { ts: '2000.000005', bot_id: 'B1', text: '🧵 session `11111111-2222-3333-4444-555555555555`' };
      fetchThreadMessages.mockResolvedValue([{ ts: ROOT_TS, text: 'q' }, botFooter, newer]);
      await send(reply());
      await waitUntil(() => runSquadQuestion.mock.calls.length === 1);
      expect(runSquadQuestion.mock.calls[0][1].resumeSessionId).toBe('11111111-2222-3333-4444-555555555555');
    });

    test('a tag in a thread without a session starts one there, with the thread root as background', async () => {
      fetchThreadMessages.mockResolvedValue([{ ts: ROOT_TS, text: 'Why does the plan skip day 3?' }]);
      await send(reply({ text: `<@${BOT}> giải thích giúp` }));
      await waitUntil(() => postToChannel.mock.calls.length === 2);

      expect(runSquadQuestion).toHaveBeenCalledWith('giải thích giúp', {
        model: 'claude-sonnet-5-5',
        resumeSessionId: undefined,
        context: 'Why does the plan skip day 3?',
      });
      expect(postToChannel.mock.calls[0][1]).toBe('Đang tìm hiểu code để trả lời… (có thể mất vài phút)');
      expect(postToChannel.mock.calls[1][2].threadTs).toBe(ROOT_TS);
    });

    test('an untagged reply in a thread with no session is ordinary chatter', async () => {
      fetchThreadMessages.mockResolvedValue([{ ts: ROOT_TS, text: 'lunch?' }, { ts: '2000.000003', text: 'sure' }]);
      await send(reply());
      await waitUntil(() => fetchThreadMessages.mock.calls.length === 1);
      await new Promise(r => setTimeout(r, 30));

      expect(runSquadQuestion).not.toHaveBeenCalled();
      expect(postToChannel).not.toHaveBeenCalled();
    });

    test('a message sent mid-run gets a "still working" reply and starts nothing', async () => {
      let finish;
      runSquadQuestion.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      fetchThreadMessages.mockResolvedValue([{ ts: ROOT_TS, text: 'q' }, botFooter]);
      await send(reply());
      await waitUntil(() => runSquadQuestion.mock.calls.length === 1);

      await send(reply({ ts: '2000.000011', text: 'thêm nữa' }));
      await waitUntil(() => postToChannel.mock.calls.length === 2);
      expect(postToChannel.mock.calls[1]).toEqual(['CSQUAD', '⏳ Đang xử lý — gửi lại khi có câu trả lời nhé.', { threadTs: ROOT_TS }]);
      expect(runSquadQuestion).toHaveBeenCalledTimes(1);

      finish({ ok: true, answer: 'xong', sessionId: SQUAD_SESSION });
      await waitUntil(() => postToChannel.mock.calls.length === 3);
    });
  });

  describe('filters', () => {
    test.each([
      ['an unlisted user', { user: 'UOTHER' }],
      ['a missing user', { user: undefined }],
      ['a bot message', { bot_id: 'B9' }],
      ['an edited/subtyped message', { subtype: 'message_changed' }],
      ['an empty message', { text: '   ' }],
      ['a root message that does not tag the bot', { text: 'lunch anyone?' }],
      ['a tag of another user', { text: '<@UELSE> hi' }],
    ])('ignores %s', async (_label, overrides) => {
      await send(overrides);
      await new Promise(r => setTimeout(r, 30));
      expect(runSquadQuestion).not.toHaveBeenCalled();
      expect(postToChannel).not.toHaveBeenCalled();
      expect(fetchThreadMessages).not.toHaveBeenCalled();
    });

    test('a message in another channel never reaches the squad flow', async () => {
      await send({ channel: 'COTHER' });
      await new Promise(r => setTimeout(r, 30));
      expect(getBotUserId).not.toHaveBeenCalled();
      expect(runSquadQuestion).not.toHaveBeenCalled();
    });

    test('does nothing when SLACK_SQUAD_CHANNEL is unset', async () => {
      delete process.env.SLACK_SQUAD_CHANNEL;
      try {
        await send({ channel: undefined });
        await new Promise(r => setTimeout(r, 30));
        expect(getBotUserId).not.toHaveBeenCalled();
      } finally {
        process.env.SLACK_SQUAD_CHANNEL = 'CSQUAD';
      }
    });

    test('cannot tell a tag apart when the bot user id is unknown, so a root message is ignored', async () => {
      getBotUserId.mockResolvedValue(null);
      await send();
      await new Promise(r => setTimeout(r, 30));
      expect(runSquadQuestion).not.toHaveBeenCalled();
    });

    test('the second allowed teammate is accepted too', async () => {
      await send({ user: 'UMATE2' });
      await waitUntil(() => runSquadQuestion.mock.calls.length === 1);
    });
  });
});

describe('POST /slack/interactive — squad buttons', () => {
  const THREAD = '2000.000001';
  const SQUAD_SESSION = '7d3c1f0e-1a2b-4c3d-8e4f-5a6b7c8d9e0f';
  const EXPORT_PATH = 'ai-agents-output/domain-concept/2026-11-04-completed-day-7d3c1f0e.md';
  const thread = [
    { ts: THREAD, user: 'UMATE', text: 'completed_day nghĩa là gì?' },
    { ts: '2000.000002', bot_id: 'B1', text: `Trả lời\n\n🧵 session \`${SQUAD_SESSION}\`` },
  ];
  const click = (action_id, overrides = {}) => ({
    type: 'block_actions',
    user: { id: 'UMATE' },
    channel: { id: 'CSQUAD' },
    message: { ts: '2000.000002', thread_ts: THREAD },
    response_url: 'https://hooks.slack.com/actions/T000/123/abc',
    actions: [{ action_id, value: 'x' }],
    ...overrides,
  });

  beforeEach(() => {
    fetchThreadMessages.mockResolvedValue(thread);
    postToChannel.mockResolvedValue('2000.000050');
    runSquadExport.mockResolvedValue({ ok: true, markdown: '# Doc\nbody' });
    saveSquadExport.mockReturnValue({ ok: true, relPath: EXPORT_PATH, absPath: `/x/${EXPORT_PATH}`, bytes: 4096 });
    uploadFileToThread.mockResolvedValue({ ok: true });
    deleteThread.mockResolvedValue({ deleted: 3, failed: 0 });
    deleteSquadExport.mockReturnValue({ ok: true });
    delete process.env.SQUAD_MODEL;
    delete process.env.SQUAD_ENABLED;
  });

  describe('📄 Export markdown', () => {
    test('while the feature is off the click gets the notice ephemerally and nothing runs', async () => {
      process.env.SQUAD_ENABLED = 'false';
      await postInteraction(click('squad_export'));
      await waitUntil(() => respondEphemeral.mock.calls.length === 1);
      expect(respondEphemeral.mock.calls[0][1]).toContain('gần chạm giới hạn');
      expect(runSquadExport).not.toHaveBeenCalled();

      await postInteraction(click('squad_export', { user: { id: 'U093ZDNQJF3' } }));
      await waitUntil(() => respondEphemeral.mock.calls.length === 2);
      expect(respondEphemeral.mock.calls[1][1]).toContain('SQUAD_ENABLED=false');
      delete process.env.SQUAD_ENABLED;
    });

    test('exports the thread\'s session, saves the file, uploads it and posts its path', async () => {
      await postInteraction(click('squad_export'));
      await waitUntil(() => postToChannel.mock.calls.length === 2);

      expect(runSquadExport).toHaveBeenCalledWith(SQUAD_SESSION, { model: 'claude-sonnet-5-5' });
      expect(saveSquadExport).toHaveBeenCalledWith('# Doc\nbody', { question: 'completed_day nghĩa là gì?', sessionId: SQUAD_SESSION });
      expect(uploadFileToThread).toHaveBeenCalledWith('CSQUAD', THREAD, {
        filename: '2026-11-04-completed-day-7d3c1f0e.md',
        content: '# Doc\nbody',
      });
      expect(postToChannel.mock.calls[0]).toEqual(['CSQUAD', 'Đang xuất file markdown chi tiết… (có thể mất vài phút)', { threadTs: THREAD }]);
      expect(deleteMessage).toHaveBeenCalledWith('CSQUAD', '2000.000050', { ignoreDryRun: true });
      expect(postToChannel.mock.calls[1]).toEqual([
        'CSQUAD',
        `📄 *Đã xuất file markdown* (4 KB) — \`${EXPORT_PATH}\`\n_Đã lưu trong repo everfit-api, viết cho AI agent đọc._`,
        { threadTs: THREAD },
      ]);
    });

    test('when the upload fails the path is still posted, with the Slack error', async () => {
      uploadFileToThread.mockResolvedValue({ ok: false, error: 'missing_scope' });
      await postInteraction(click('squad_export'));
      await waitUntil(() => postToChannel.mock.calls.length === 2);

      expect(postToChannel.mock.calls[1][1]).toContain(`\`${EXPORT_PATH}\``);
      expect(postToChannel.mock.calls[1][1]).toContain('⚠️ Không upload được lên Slack (`missing_scope`) — lấy file trong repo.');
    });

    test('a tiny file is reported as at least 1 KB', async () => {
      saveSquadExport.mockReturnValue({ ok: true, relPath: EXPORT_PATH, bytes: 10 });
      await postInteraction(click('squad_export'));
      await waitUntil(() => postToChannel.mock.calls.length === 2);
      expect(postToChannel.mock.calls[1][1]).toContain('(1 KB)');
    });

    test('a failed export run is reported and nothing is saved', async () => {
      runSquadExport.mockResolvedValue({ ok: false, error: 'claude exited 1: boom' });
      await postInteraction(click('squad_export'));
      await waitUntil(() => postToChannel.mock.calls.length === 2);

      expect(postToChannel.mock.calls[1][1]).toBe('⚠️ *Xuất file thất bại*\n`claude exited 1: boom`');
      expect(saveSquadExport).not.toHaveBeenCalled();
      expect(uploadFileToThread).not.toHaveBeenCalled();
    });

    test('a file that cannot be saved is reported and not uploaded', async () => {
      saveSquadExport.mockReturnValue({ ok: false, error: 'EACCES' });
      await postInteraction(click('squad_export'));
      await waitUntil(() => postToChannel.mock.calls.length === 2);

      expect(postToChannel.mock.calls[1][1]).toBe('⚠️ *Xuất file thất bại*\n`couldn\'t save the file: EACCES`');
      expect(uploadFileToThread).not.toHaveBeenCalled();
    });

    test('a thread without a session is refused ephemerally', async () => {
      fetchThreadMessages.mockResolvedValue([thread[0]]);
      await postInteraction(click('squad_export'));
      await waitUntil(() => respondEphemeral.mock.calls.length === 1);

      expect(respondEphemeral.mock.calls[0][1]).toContain('Không tìm thấy session');
      expect(runSquadExport).not.toHaveBeenCalled();
    });

    test('someone outside the squad is refused ephemerally', async () => {
      await postInteraction(click('squad_export', { user: { id: 'UOTHER' } }));
      await waitUntil(() => respondEphemeral.mock.calls.length === 1);

      expect(respondEphemeral).toHaveBeenCalledWith(expect.any(String), 'Only the squad can export a session.');
      expect(runSquadExport).not.toHaveBeenCalled();
    });

    test('a click outside the squad channel is ignored', async () => {
      await postInteraction(click('squad_export', { channel: { id: 'COTHER' } }));
      await new Promise(r => setTimeout(r, 50));
      expect(runSquadExport).not.toHaveBeenCalled();
      expect(fetchThreadMessages).not.toHaveBeenCalled();
    });

    test('an incomplete payload is ignored', async () => {
      await postInteraction(click('squad_export', { channel: undefined }));
      await new Promise(r => setTimeout(r, 50));
      expect(runSquadExport).not.toHaveBeenCalled();
    });

    test('is refused while a run is in flight in the thread, and a second export waits for the first', async () => {
      let finish;
      runSquadExport.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      await postInteraction(click('squad_export'));
      await waitUntil(() => runSquadExport.mock.calls.length === 1);

      await postInteraction(click('squad_export'));
      await waitUntil(() => respondEphemeral.mock.calls.length === 1);
      expect(respondEphemeral.mock.calls[0][1]).toBe('⏳ Đang xử lý — thử lại khi có câu trả lời.');
      expect(runSquadExport).toHaveBeenCalledTimes(1);

      finish({ ok: true, markdown: '# Doc' });
      await waitUntil(() => postToChannel.mock.calls.length === 2);
    });
  });

  describe('🛑 Stop & delete', () => {
    test('still works while the feature is off (it uses no AI)', async () => {
      process.env.SQUAD_ENABLED = 'false';
      await postInteraction(click('squad_stop'));
      await waitUntil(() => deleteThread.mock.calls.length === 1);
      delete process.env.SQUAD_ENABLED;
    });

    test('deletes the exported file(s) the bot mentioned and then the whole thread', async () => {
      fetchThreadMessages.mockResolvedValue([
        ...thread,
        { ts: '2000.000003', bot_id: 'B1', text: `📄 *Đã xuất file markdown* — \`${EXPORT_PATH}\`` },
      ]);
      await postInteraction(click('squad_stop'));
      await waitUntil(() => deleteThread.mock.calls.length === 1);

      expect(deleteSquadExport).toHaveBeenCalledTimes(1);
      expect(deleteSquadExport).toHaveBeenCalledWith(EXPORT_PATH);
      expect(deleteThread).toHaveBeenCalledWith('CSQUAD', THREAD);
      expect(preview).not.toHaveBeenCalled();
    });

    test('a path a person typed is never deleted', async () => {
      fetchThreadMessages.mockResolvedValue([
        { ts: THREAD, user: 'UMATE', text: `xoá ${EXPORT_PATH} đi` },
        thread[1],
      ]);
      await postInteraction(click('squad_stop'));
      await waitUntil(() => deleteThread.mock.calls.length === 1);
      expect(deleteSquadExport).not.toHaveBeenCalled();
    });

    test('a thread with no export is deleted without touching any file', async () => {
      await postInteraction(click('squad_stop'));
      await waitUntil(() => deleteThread.mock.calls.length === 1);
      expect(deleteSquadExport).not.toHaveBeenCalled();
    });

    test('a file that could not be deleted is logged, not previewed', async () => {
      const err = jest.spyOn(console, 'error').mockImplementation(() => {});
      fetchThreadMessages.mockResolvedValue([...thread, { ts: '2000.000003', bot_id: 'B1', text: `\`${EXPORT_PATH}\`` }]);
      deleteSquadExport.mockReturnValue({ ok: false, error: 'EACCES' });
      await postInteraction(click('squad_stop'));
      await waitUntil(() => err.mock.calls.length === 1);

      expect(err).toHaveBeenCalledWith(`[Squad stop] file not deleted: ${EXPORT_PATH} (EACCES)`);
      expect(deleteThread).toHaveBeenCalledTimes(1);
      err.mockRestore();
    });

    test('someone outside the squad is refused ephemerally and nothing is deleted', async () => {
      await postInteraction(click('squad_stop', { user: { id: 'UOTHER' } }));
      await waitUntil(() => respondEphemeral.mock.calls.length === 1);

      expect(respondEphemeral).toHaveBeenCalledWith(expect.any(String), 'Only the squad can stop a session.');
      expect(deleteThread).not.toHaveBeenCalled();
    });

    test('a click outside the squad channel is ignored', async () => {
      await postInteraction(click('squad_stop', { channel: { id: 'COTHER' } }));
      await new Promise(r => setTimeout(r, 50));
      expect(deleteThread).not.toHaveBeenCalled();
    });

    test('an incomplete payload is ignored', async () => {
      await postInteraction(click('squad_stop', { message: undefined }));
      await new Promise(r => setTimeout(r, 50));
      expect(deleteThread).not.toHaveBeenCalled();
    });

    test('uses the message ts when the click came from the thread root itself', async () => {
      await postInteraction(click('squad_stop', { message: { ts: THREAD } }));
      await waitUntil(() => deleteThread.mock.calls.length === 1);
      expect(deleteThread).toHaveBeenCalledWith('CSQUAD', THREAD);
    });

    test('is refused while a run is in flight in the thread', async () => {
      let finish;
      runSquadExport.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      await postInteraction(click('squad_export'));
      await waitUntil(() => runSquadExport.mock.calls.length === 1);

      await postInteraction(click('squad_stop'));
      await waitUntil(() => respondEphemeral.mock.calls.length === 1);
      expect(respondEphemeral.mock.calls[0][1]).toBe('⏳ Đang xử lý — thử lại khi có câu trả lời.');
      expect(deleteThread).not.toHaveBeenCalled();

      finish({ ok: true, markdown: '# Doc' });
      await waitUntil(() => postToChannel.mock.calls.length === 2);
    });
  });
});

// ─── :loading: follow-up (ship-pr) ────────────────────────────────────────────

describe('handleFollowUpReaction (:loading: on my PR message)', () => {
  const PR = 'https://github.com/Everfit-io/everfit-api/pull/21537';
  const TS = '1712345678.901234';
  const loading = (overrides = {}) => {
    const p = eyesPayload(overrides);
    p.event.reaction = 'loading';
    p.event.item_user = 'U093ZDNQJF3';
    return p;
  };

  beforeEach(() => {
    fetchMessage.mockResolvedValue({ ts: TS, user: 'U093ZDNQJF3', text: `<${PR}>` });
    fetchPrData.mockResolvedValue({ title: 'feat: UP-69726 thing', baseBranch: 'develop', merged: false, headRef: 'feat/UP-69726-thing' });
    followUpSkipReason.mockReturnValue(null);
    runPrFollowUp.mockResolvedValue({ ok: true, summary: '*Fixed:* null guard (abc1234)' });
    postToChannel.mockResolvedValueOnce('1800.000009').mockResolvedValue('1800.000010');
  });

  test('runs ship-pr on the PR branch, deletes the status and replies in the root thread with the summary', async () => {
    await request(app).post('/slack/events').send(loading());
    await waitUntil(() => postToChannel.mock.calls.length === 2);

    expect(runPrFollowUp).toHaveBeenCalledWith(PR, { headRef: 'feat/UP-69726-thing', ticket: 'UP-69726', model: 'claude-sonnet-5-5' });
    expect(postToChannel.mock.calls[0]).toEqual(['C05F65TBB9P', 'Following up on the review comments of PR #21537. Will post here when done.', { threadTs: TS }]);
    expect(deleteMessage).toHaveBeenCalledWith('C05F65TBB9P', '1800.000009', { ignoreDryRun: true });
    expect(postToChannel.mock.calls[1]).toEqual(['C05F65TBB9P', '🛠️ *PR #21537 — review comments handled*\n*Fixed:* null guard (abc1234)', { threadTs: TS }]);
  });

  test('falls back to a plain line when the run reported no summary', async () => {
    runPrFollowUp.mockResolvedValue({ ok: true, summary: null });
    await request(app).post('/slack/events').send(loading());
    await waitUntil(() => postToChannel.mock.calls.length === 2);
    expect(postToChannel.mock.calls[1][1]).toContain('reported no summary');
  });

  test('a failed run only previews the error — nothing more in the team thread', async () => {
    runPrFollowUp.mockResolvedValue({ ok: false, error: 'boom' });
    await request(app).post('/slack/events').send(loading());
    await waitUntil(() => preview.mock.calls.length === 1);

    expect(preview.mock.calls[0][0]).toContain('PR follow-up failed');
    expect(preview.mock.calls[0][0]).toContain('boom');
    expect(postToChannel).toHaveBeenCalledTimes(1); // just the status, deleted afterwards
    expect(deleteMessage).toHaveBeenCalled();
  });

  test('ignores a reaction from someone else', async () => {
    await request(app).post('/slack/events').send(loading({ user: 'USOMEONE' }));
    await new Promise(r => setTimeout(r, 50));
    expect(fetchMessage).not.toHaveBeenCalled();
  });

  test('ignores a channel that is not a review channel', async () => {
    const p = loading();
    p.event.item.channel = 'COTHER';
    await request(app).post('/slack/events').send(p);
    await new Promise(r => setTimeout(r, 50));
    expect(fetchMessage).not.toHaveBeenCalled();
  });

  test('skips a message a teammate wrote', async () => {
    fetchMessage.mockResolvedValue({ ts: TS, user: 'UTEAMMATE', text: `<${PR}>` });
    await request(app).post('/slack/events').send(loading());
    await new Promise(r => setTimeout(r, 50));
    expect(runPrFollowUp).not.toHaveBeenCalled();
  });

  test('skips a thread reply', async () => {
    fetchMessage.mockResolvedValue({ ts: '1.1', user: 'U093ZDNQJF3', text: `<${PR}>` });
    await request(app).post('/slack/events').send(loading());
    await new Promise(r => setTimeout(r, 50));
    expect(runPrFollowUp).not.toHaveBeenCalled();
  });

  test('skips a message without a PR link', async () => {
    fetchMessage.mockResolvedValue({ ts: TS, user: 'U093ZDNQJF3', text: 'no link' });
    await request(app).post('/slack/events').send(loading());
    await new Promise(r => setTimeout(r, 50));
    expect(runPrFollowUp).not.toHaveBeenCalled();
  });

  test('skips with a preview when the clone is missing', async () => {
    followUpSkipReason.mockReturnValue('no local clone');
    await request(app).post('/slack/events').send(loading());
    await waitUntil(() => preview.mock.calls.length === 1);
    expect(preview.mock.calls[0][0]).toContain('PR follow-up skipped');
    expect(runPrFollowUp).not.toHaveBeenCalled();
    expect(postToChannel).not.toHaveBeenCalled();
  });

  test('skips a merged PR', async () => {
    fetchPrData.mockResolvedValue({ title: 't', merged: true, headRef: 'x' });
    await request(app).post('/slack/events').send(loading());
    await waitUntil(() => preview.mock.calls.length === 1);
    expect(preview.mock.calls[0][0]).toContain('already merged');
    expect(runPrFollowUp).not.toHaveBeenCalled();
  });

  test('fails with a preview when GitHub gives no head branch', async () => {
    fetchPrData.mockResolvedValue(null);
    await request(app).post('/slack/events').send(loading());
    await waitUntil(() => preview.mock.calls.length === 1);
    expect(preview.mock.calls[0][0]).toContain('PR follow-up failed');
    expect(runPrFollowUp).not.toHaveBeenCalled();
  });

  test('a second :loading: while the first run is going starts nothing', async () => {
    let finish;
    runPrFollowUp.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await request(app).post('/slack/events').send(loading());
    await waitUntil(() => runPrFollowUp.mock.calls.length === 1);
    await request(app).post('/slack/events').send(loading());
    await new Promise(r => setTimeout(r, 50));
    expect(runPrFollowUp).toHaveBeenCalledTimes(1);
    finish({ ok: true, summary: 'x' });
    await waitUntil(() => postToChannel.mock.calls.length === 2);
  });
});
