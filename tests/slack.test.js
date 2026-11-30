'use strict';

const mockPostMessage = jest.fn();
const mockHistory = jest.fn();
const mockReplies = jest.fn();
const mockReactionsAdd = jest.fn();
const mockSearchMessages = jest.fn();
const mockChatDelete = jest.fn();
const mockUserChatDelete = jest.fn();
const mockAuthTest = jest.fn();
const mockUserConvs = jest.fn();
const mockApiCall = jest.fn();
const mockConvInfo = jest.fn();
const mockConvMark = jest.fn();
const mockFilesUploadV2 = jest.fn();
let mockClientCount = 0; // 1st WebClient is the bot's, 2nd the user-token one

jest.mock('@slack/web-api', () => ({
  WebClient: jest.fn().mockImplementation(() => ({
    chat: { postMessage: mockPostMessage, delete: ++mockClientCount === 2 ? mockUserChatDelete : mockChatDelete },
    apiCall: mockApiCall,
    users: { conversations: mockUserConvs },
    conversations: { history: mockHistory, replies: mockReplies, info: mockConvInfo, mark: mockConvMark },
    reactions: { add: mockReactionsAdd },
    search: { messages: mockSearchMessages },
    auth: { test: mockAuthTest },
    filesUploadV2: mockFilesUploadV2,
  })),
}));

const { replyToThread, preview, reactToMessage, deleteMessage, deleteStartingReviewMessages, clearChannelHistory, markAgentMessagesRead, markAgentThreadsRead, fetchMessage, fetchThreadReply, searchMyMessages, respondEphemeral, postToChannel, fetchThreadMessages, replaceOriginal, deleteThread, getBotUserId, uploadFileToThread } = require('../src/slack');

beforeEach(() => {
  jest.clearAllMocks();
  mockPostMessage.mockResolvedValue({ ts: '1778214715.999999' });
  mockReactionsAdd.mockResolvedValue({});
  mockChatDelete.mockResolvedValue({});
  mockUserChatDelete.mockResolvedValue({});
  mockReplies.mockResolvedValue({ messages: [] });
  process.env.SLACK_BOT_PRIVATE_CHANNEL_REVIEW_CODE = 'C_PREVIEW';
  delete process.env.DRY_RUN;
  delete process.env.SLACK_WORKSPACE;
  delete process.env.MY_SLACK_USER_ID;
});

describe('replyToThread — preview link', () => {
  test('includes clickable archive URL when SLACK_WORKSPACE is set', async () => {
    process.env.SLACK_WORKSPACE = 'everfit';
    process.env.DRY_RUN = 'true';

    await replyToThread('C0APHQYK456', '1778214715.118289', 'hello');

    // First call is the preview (DRY_RUN=true so no real reply call after)
    expect(mockPostMessage).toHaveBeenCalledTimes(1);
    const previewText = mockPostMessage.mock.calls[0][0].text;
    expect(previewText).toContain(
      'https://everfit.slack.com/archives/C0APHQYK456/p1778214715118289'
    );
    expect(previewText).toContain('hello');
  });

  test('falls back to channel/ts display when SLACK_WORKSPACE is unset', async () => {
    process.env.DRY_RUN = 'true';

    await replyToThread('C0APHQYK456', '1778214715.118289', 'hello');

    const previewText = mockPostMessage.mock.calls[0][0].text;
    expect(previewText).not.toContain('slack.com/archives');
    expect(previewText).toContain('C0APHQYK456');
    expect(previewText).toContain('1778214715.118289');
  });

  test('notify: false skips the "Replied in Slack" preview but still replies', async () => {
    await replyToThread('C0APHQYK456', '1778214715.118289', 'hello', { notify: false });

    expect(mockPostMessage).toHaveBeenCalledTimes(1);
    expect(mockPostMessage.mock.calls[0][0]).toEqual({
      channel: 'C0APHQYK456',
      thread_ts: '1778214715.118289',
      text: 'hello',
    });
  });

  test('notify: false still previews under DRY_RUN — it is the only output there', async () => {
    process.env.DRY_RUN = 'true';

    await replyToThread('C0APHQYK456', '1778214715.118289', 'hello', { notify: false });

    expect(mockPostMessage).toHaveBeenCalledTimes(1);
    expect(mockPostMessage.mock.calls[0][0].channel).toBe('C_PREVIEW');
    expect(mockPostMessage.mock.calls[0][0].text).toContain('hello');
  });

  test('still posts the real reply when DRY_RUN is not true', async () => {
    process.env.SLACK_WORKSPACE = 'everfit';

    await replyToThread('C0APHQYK456', '1778214715.118289', 'hello');

    // First: preview to SLACK_BOT_PRIVATE_CHANNEL_REVIEW_CODE. Second: actual thread reply.
    expect(mockPostMessage).toHaveBeenCalledTimes(2);
    expect(mockPostMessage.mock.calls[1][0]).toEqual({
      channel: 'C0APHQYK456',
      thread_ts: '1778214715.118289',
      text: 'hello',
    });
  });

});

describe('preview — owner tagging', () => {
  test('appends <@MY_SLACK_USER_ID> on a new line at the end', async () => {
    process.env.MY_SLACK_USER_ID = 'U093ZDNQJF3';

    await preview('🔄 *Jira transition*\nTicket: `UP-1`');

    const text = mockPostMessage.mock.calls[0][0].text;
    expect(text.endsWith('\n<@U093ZDNQJF3>')).toBe(true);
    expect(text).toContain('🔄 *Jira transition*');
  });

  test('skips tagging when opts.tag === false', async () => {
    process.env.MY_SLACK_USER_ID = 'U093ZDNQJF3';

    await preview('✅ *PR approved*', { tag: false });

    const text = mockPostMessage.mock.calls[0][0].text;
    expect(text).not.toContain('<@U093ZDNQJF3>');
    expect(text).toBe('✅ *PR approved*');
  });

  test('skips tagging when MY_SLACK_USER_ID is unset', async () => {
    await preview('🔄 *Jira transition*');
    const text = mockPostMessage.mock.calls[0][0].text;
    expect(text).not.toContain('<@');
  });
});

describe('reactToMessage', () => {
  test('adds the reaction for real when DRY_RUN is not true', async () => {
    const result = await reactToMessage('C0APHQYK456', '1778214715.118289', 'white_check_mark');

    expect(mockReactionsAdd).toHaveBeenCalledWith({
      channel: 'C0APHQYK456',
      timestamp: '1778214715.118289',
      name: 'white_check_mark',
    });
    expect(mockPostMessage).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true });
  });

  test('previews instead of reacting for real under DRY_RUN', async () => {
    process.env.DRY_RUN = 'true';

    const result = await reactToMessage('C0APHQYK456', '1778214715.118289', 'white_check_mark');

    expect(mockReactionsAdd).not.toHaveBeenCalled();
    expect(mockPostMessage).toHaveBeenCalledTimes(1);
    const previewText = mockPostMessage.mock.calls[0][0].text;
    expect(previewText).toContain('white_check_mark');
    expect(previewText).toContain('C0APHQYK456');
    expect(result).toEqual({ ok: true });
  });

  test('swallows already_reacted without treating it as a failure', async () => {
    const err = new Error('already_reacted');
    err.data = { error: 'already_reacted' };
    mockReactionsAdd.mockRejectedValue(err);

    await expect(
      reactToMessage('C0APHQYK456', '1778214715.118289', 'white_check_mark')
    ).resolves.toEqual({ ok: true });
  });

  test('reports the Slack error code on failure instead of throwing', async () => {
    const err = new Error('An API error occurred: missing_scope');
    err.data = { error: 'missing_scope' };
    mockReactionsAdd.mockRejectedValue(err);

    await expect(
      reactToMessage('C0APHQYK456', '1778214715.118289', 'white_check_mark')
    ).resolves.toEqual({ ok: false, error: 'missing_scope' });
  });

  test('falls back to the raw error message when the failure has no Slack error code', async () => {
    mockReactionsAdd.mockRejectedValue(new Error('network blip'));

    await expect(
      reactToMessage('C0APHQYK456', '1778214715.118289', 'white_check_mark')
    ).resolves.toEqual({ ok: false, error: 'network blip' });
  });
});

describe('deleteMessage', () => {
  test('deletes the message for real when DRY_RUN is not true', async () => {
    const result = await deleteMessage('C0APHQYK456', '1778214715.118289');

    expect(mockChatDelete).toHaveBeenCalledWith({
      channel: 'C0APHQYK456',
      ts: '1778214715.118289',
    });
    expect(mockPostMessage).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true });
  });

  test('previews instead of deleting for real under DRY_RUN', async () => {
    process.env.DRY_RUN = 'true';

    const result = await deleteMessage('C0APHQYK456', '1778214715.118289');

    expect(mockChatDelete).not.toHaveBeenCalled();
    expect(mockPostMessage).toHaveBeenCalledTimes(1);
    const previewText = mockPostMessage.mock.calls[0][0].text;
    expect(previewText).toContain('C0APHQYK456');
    expect(previewText).toContain('1778214715.118289');
    expect(result).toEqual({ ok: true });
  });

  test('ignoreDryRun deletes for real even under DRY_RUN, with no preview', async () => {
    process.env.DRY_RUN = 'true';

    const result = await deleteMessage('CPRIVATE', '1.5', { ignoreDryRun: true });

    expect(mockChatDelete).toHaveBeenCalledWith({ channel: 'CPRIVATE', ts: '1.5' });
    expect(mockPostMessage).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true });
  });

  test('reports the Slack error code on failure instead of throwing', async () => {
    const err = new Error('An API error occurred: message_not_found');
    err.data = { error: 'message_not_found' };
    mockChatDelete.mockRejectedValue(err);

    await expect(
      deleteMessage('C0APHQYK456', '1778214715.118289')
    ).resolves.toEqual({ ok: false, error: 'message_not_found' });
  });

  test('falls back to the raw error message when the failure has no Slack error code', async () => {
    mockChatDelete.mockRejectedValue(new Error('network blip'));

    await expect(
      deleteMessage('C0APHQYK456', '1778214715.118289')
    ).resolves.toEqual({ ok: false, error: 'network blip' });
  });
});

describe('deleteStartingReviewMessages', () => {
  const START_TEXT = 'Starting code review for PR #18647. Will post results here shortly.';

  test('deletes every matching "Starting..." message found in the thread', async () => {
    mockReplies.mockResolvedValue({
      messages: [
        { ts: '1712345678.901234', text: 'review giup em <https://github.com/x/y/pull/18647>' },
        { ts: '1712345679.000001', text: START_TEXT },
        { ts: '1712345680.000002', text: 'some unrelated reply' },
        { ts: '1712345681.000003', text: START_TEXT }, // e.g. a leftover from a prior "Review again" run
      ],
    });

    const deleted = await deleteStartingReviewMessages('C05F65TBB9P', '1712345678.901234', '18647');

    expect(mockReplies).toHaveBeenCalledWith({
      channel: 'C05F65TBB9P',
      ts: '1712345678.901234',
      limit: 1000,
    });
    expect(mockChatDelete).toHaveBeenCalledTimes(2);
    expect(mockChatDelete).toHaveBeenCalledWith({ channel: 'C05F65TBB9P', ts: '1712345679.000001' });
    expect(mockChatDelete).toHaveBeenCalledWith({ channel: 'C05F65TBB9P', ts: '1712345681.000003' });
    expect(deleted).toBe(2);
  });

  test('only matches the given PR number — another PR\'s starting message in the same thread is untouched', async () => {
    mockReplies.mockResolvedValue({
      messages: [
        { ts: '1712345679.000001', text: START_TEXT },
        { ts: '1712345679.000002', text: 'Starting code review for PR #99999. Will post results here shortly.' },
      ],
    });

    const deleted = await deleteStartingReviewMessages('C05F65TBB9P', '1712345678.901234', '18647');

    expect(mockChatDelete).toHaveBeenCalledTimes(1);
    expect(mockChatDelete).toHaveBeenCalledWith({ channel: 'C05F65TBB9P', ts: '1712345679.000001' });
    expect(deleted).toBe(1);
  });

  test('without a PR number, also sweeps "Review of PR #<n> cancelled by" notices', async () => {
    mockReplies.mockResolvedValue({
      messages: [
        { ts: '1712345679.000001', text: START_TEXT },
        { ts: '1712345679.000002', text: '❌ Review of PR #5185 cancelled by <@U093ZDNQJF3>.' },
        { ts: '1712345679.000004', text: ':x: Review of PR #5185 cancelled by <@U093ZDNQJF3|Nhat Huy (BE)>.' },
        { ts: '1712345679.000003', text: 'a person wrote ❌ Review of PR #5185 cancelled by <@U093ZDNQJF3>. in a longer reply' },
      ],
    });

    const deleted = await deleteStartingReviewMessages('C05F65TBB9P', '1712345678.901234');

    expect(mockChatDelete).toHaveBeenCalledTimes(3);
    expect(mockChatDelete).toHaveBeenCalledWith({ channel: 'C05F65TBB9P', ts: '1712345679.000001' });
    expect(mockChatDelete).toHaveBeenCalledWith({ channel: 'C05F65TBB9P', ts: '1712345679.000002' });
    expect(mockChatDelete).toHaveBeenCalledWith({ channel: 'C05F65TBB9P', ts: '1712345679.000004' });
    expect(deleted).toBe(3);
  });

  test('with a PR number, leaves cancellation notices alone', async () => {
    mockReplies.mockResolvedValue({
      messages: [{ ts: '1712345679.000002', text: '❌ Review of PR #18647 cancelled by <@U093ZDNQJF3>.' }],
    });

    const deleted = await deleteStartingReviewMessages('C05F65TBB9P', '1712345678.901234', '18647');

    expect(mockChatDelete).not.toHaveBeenCalled();
    expect(deleted).toBe(0);
  });

  test('does nothing when no starting message is found', async () => {
    mockReplies.mockResolvedValue({ messages: [{ ts: '1.1', text: 'unrelated' }] });

    const deleted = await deleteStartingReviewMessages('C05F65TBB9P', '1712345678.901234', '18647');

    expect(mockChatDelete).not.toHaveBeenCalled();
    expect(deleted).toBe(0);
  });

  test('logs but does not throw when fetching the thread replies fails', async () => {
    mockReplies.mockRejectedValue(new Error('channel_not_found'));

    await expect(
      deleteStartingReviewMessages('C05F65TBB9P', '1712345678.901234', '18647')
    ).resolves.toBe(0);
    expect(mockChatDelete).not.toHaveBeenCalled();
  });
});

describe('replyToThread — failure handling and blocks', () => {
  test('logs but does not throw when the real postMessage call rejects', async () => {
    // Call #1 is the "✅ Replied in Slack" preview (succeeds); call #2 is the
    // actual thread reply, which fails.
    mockPostMessage.mockResolvedValueOnce({});
    mockPostMessage.mockRejectedValueOnce(new Error('channel_not_found'));

    await expect(
      replyToThread('C0APHQYK456', '1778214715.118289', 'hello')
    ).resolves.toBeUndefined();
  });

  test('includes blocks in the real postMessage call when provided', async () => {
    const blocks = [{ type: 'section', text: { type: 'mrkdwn', text: 'hi' } }];

    await replyToThread('C0APHQYK456', '1778214715.118289', 'hello', { notify: false, blocks });

    expect(mockPostMessage).toHaveBeenCalledWith({
      channel: 'C0APHQYK456',
      thread_ts: '1778214715.118289',
      text: 'hello',
      blocks,
    });
  });

  test('omits the blocks key entirely when not provided', async () => {
    await replyToThread('C0APHQYK456', '1778214715.118289', 'hello', { notify: false });

    const call = mockPostMessage.mock.calls[0][0];
    expect(call).not.toHaveProperty('blocks');
  });
});

describe('preview — postMessage failure', () => {
  test('logs but does not throw when the preview post fails', async () => {
    process.env.SLACK_BOT_PRIVATE_CHANNEL_REVIEW_CODE = 'C_PREVIEW';
    mockPostMessage.mockRejectedValue(new Error('channel_not_found'));

    await expect(preview('hello')).resolves.toBeUndefined();
  });

  test('does nothing beyond logging when SLACK_BOT_PRIVATE_CHANNEL_REVIEW_CODE is unset', async () => {
    delete process.env.SLACK_BOT_PRIVATE_CHANNEL_REVIEW_CODE;

    await preview('hello');

    expect(mockPostMessage).not.toHaveBeenCalled();
  });
});

describe('fetchMessage', () => {
  test('returns the first message from conversations.history', async () => {
    mockHistory.mockResolvedValue({ messages: [{ ts: '123.456', text: 'hi' }] });

    const result = await fetchMessage('C0APHQYK456', '123.456');

    expect(mockHistory).toHaveBeenCalledWith({
      channel: 'C0APHQYK456',
      latest: '123.456',
      limit: 1,
      inclusive: true,
    });
    expect(result).toEqual({ ts: '123.456', text: 'hi' });
  });

  test('returns null when no message is found', async () => {
    mockHistory.mockResolvedValue({ messages: [] });
    const result = await fetchMessage('C0APHQYK456', '123.456');
    expect(result).toBeNull();
  });

  test('returns null and swallows the error on API failure', async () => {
    mockHistory.mockRejectedValue(new Error('channel_not_found'));
    const result = await fetchMessage('C0APHQYK456', '123.456');
    expect(result).toBeNull();
  });
});

describe('fetchThreadReply', () => {
  test('asks conversations.replies for the reply and returns the message with that ts', async () => {
    mockReplies.mockResolvedValue({ messages: [{ ts: '123.789', thread_ts: '123.456', bot_id: 'B1', text: 'done' }] });

    const result = await fetchThreadReply('C0APHQYK456', '123.789');

    expect(mockReplies).toHaveBeenCalledWith({ channel: 'C0APHQYK456', ts: '123.789', limit: 1000 });
    expect(result).toEqual({ ts: '123.789', thread_ts: '123.456', bot_id: 'B1', text: 'done' });
  });

  test('picks the reply out of a listing that also contains the thread root', async () => {
    mockReplies.mockResolvedValue({
      messages: [{ ts: '123.456', text: 'root' }, { ts: '123.789', text: 'the reply' }],
    });
    await expect(fetchThreadReply('C0APHQYK456', '123.789')).resolves.toEqual({ ts: '123.789', text: 'the reply' });
  });

  test('returns null when the listing does not contain the reply (never the root instead)', async () => {
    mockReplies.mockResolvedValue({ messages: [{ ts: '123.456', text: 'root' }] });
    await expect(fetchThreadReply('C0APHQYK456', '123.789')).resolves.toBeNull();
  });

  test('returns null when the response has no messages', async () => {
    mockReplies.mockResolvedValue({});
    await expect(fetchThreadReply('C0APHQYK456', '123.789')).resolves.toBeNull();
  });

  test('returns null and swallows the error on API failure', async () => {
    mockReplies.mockRejectedValue(new Error('thread_not_found'));
    await expect(fetchThreadReply('C0APHQYK456', '123.789')).resolves.toBeNull();
  });
});

describe('searchMyMessages', () => {
  test('returns matches from a single page', async () => {
    mockSearchMessages.mockResolvedValue({
      messages: { matches: [{ text: 'a' }, { text: 'b' }], paging: { pages: 1 } },
    });

    const result = await searchMyMessages('from:<@U1> on:2026-05-09');

    expect(mockSearchMessages).toHaveBeenCalledWith({
      query: 'from:<@U1> on:2026-05-09',
      count: 100,
      sort: 'timestamp',
      sort_dir: 'desc',
      page: 1,
    });
    expect(result).toEqual([{ text: 'a' }, { text: 'b' }]);
  });

  test('paginates across multiple pages and concatenates matches', async () => {
    mockSearchMessages
      .mockResolvedValueOnce({ messages: { matches: [{ text: 'page1' }], paging: { pages: 3 } } })
      .mockResolvedValueOnce({ messages: { matches: [{ text: 'page2' }], paging: { pages: 3 } } })
      .mockResolvedValueOnce({ messages: { matches: [{ text: 'page3' }], paging: { pages: 3 } } });

    const result = await searchMyMessages('query');

    expect(mockSearchMessages).toHaveBeenCalledTimes(3);
    expect(mockSearchMessages).toHaveBeenNthCalledWith(1, expect.objectContaining({ page: 1 }));
    expect(mockSearchMessages).toHaveBeenNthCalledWith(2, expect.objectContaining({ page: 2 }));
    expect(mockSearchMessages).toHaveBeenNthCalledWith(3, expect.objectContaining({ page: 3 }));
    expect(result).toEqual([{ text: 'page1' }, { text: 'page2' }, { text: 'page3' }]);
  });

  test('stops at the 50-page safety cap even if more pages are reported', async () => {
    mockSearchMessages.mockResolvedValue({
      messages: { matches: [{ text: 'x' }], paging: { pages: 9999 } },
    });

    await searchMyMessages('query');

    expect(mockSearchMessages).toHaveBeenCalledTimes(50);
  });

  test('returns an empty array and swallows the error on API failure', async () => {
    mockSearchMessages.mockRejectedValue(new Error('rate_limited'));
    const result = await searchMyMessages('query');
    expect(result).toEqual([]);
  });

  test('falls back to an empty page when matches/paging are missing from the response', async () => {
    mockSearchMessages.mockResolvedValue({ messages: {} });
    const result = await searchMyMessages('query');
    expect(result).toEqual([]);
    expect(mockSearchMessages).toHaveBeenCalledTimes(1); // paging.pages defaults to 1 — no extra pages fetched
  });

  test('returns whatever was collected before a mid-pagination failure', async () => {
    mockSearchMessages
      .mockResolvedValueOnce({ messages: { matches: [{ text: 'page1' }], paging: { pages: 3 } } })
      .mockRejectedValueOnce(new Error('rate_limited'));

    const result = await searchMyMessages('query');

    expect(result).toEqual([{ text: 'page1' }]);
  });
});

describe('respondEphemeral', () => {
  let fetchMock;

  beforeEach(() => {
    fetchMock = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchMock;
  });

  afterEach(() => {
    delete global.fetch;
  });

  test('posts an ephemeral, non-replacing response and returns true on success', async () => {
    const result = await respondEphemeral('https://hooks.slack.com/actions/x', 'hello');

    expect(fetchMock).toHaveBeenCalledWith('https://hooks.slack.com/actions/x', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ response_type: 'ephemeral', replace_original: false, text: 'hello' }),
    });
    expect(result).toBe(true);
  });

  test('returns false without throwing when responseUrl is falsy', async () => {
    const result = await respondEphemeral(undefined, 'hello');
    expect(result).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('returns false when Slack responds with a non-ok status', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404 });
    const result = await respondEphemeral('https://hooks.slack.com/actions/x', 'hello');
    expect(result).toBe(false);
  });

  test('returns false and swallows the error on a network failure', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));
    const result = await respondEphemeral('https://hooks.slack.com/actions/x', 'hello');
    expect(result).toBe(false);
  });
});

describe('replaceOriginal', () => {
  let fetchMock;

  beforeEach(() => {
    fetchMock = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchMock;
  });

  afterEach(() => {
    delete global.fetch;
  });

  test('posts a replace_original body with text only (no blocks) and returns true', async () => {
    const result = await replaceOriginal('https://hooks.slack.com/actions/x', 'done');

    expect(fetchMock).toHaveBeenCalledWith('https://hooks.slack.com/actions/x', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ replace_original: true, text: 'done' }),
    });
    expect(result).toBe(true);
  });

  test('includes blocks in the body when given, keeping rich formatting', async () => {
    const blocks = [{ type: 'section', text: { type: 'mrkdwn', text: 'line 1\nline 2' } }];
    await replaceOriginal('https://hooks.slack.com/actions/x', 'done', { blocks });

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ replace_original: true, text: 'done', blocks });
  });

  test('unfurl: false turns link and media previews off', async () => {
    await replaceOriginal('https://hooks.slack.com/actions/x', 'done', { unfurl: false });

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ replace_original: true, text: 'done', unfurl_links: false, unfurl_media: false });
  });

  test('returns false without throwing when responseUrl is falsy', async () => {
    expect(await replaceOriginal(undefined, 'done')).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('returns false when Slack responds with a non-ok status (expired response_url)', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404 });
    expect(await replaceOriginal('https://hooks.slack.com/actions/x', 'done')).toBe(false);
  });

  test('returns false and swallows the error on a network failure', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));
    expect(await replaceOriginal('https://hooks.slack.com/actions/x', 'done')).toBe(false);
  });
});

describe('markAgentMessagesRead', () => {
  const unreadInfo = () => ({ channel: { unread_count_display: 2, last_read: '100.0' } });
  const rl = retryAfter => Object.assign(new Error('rate limited'), { code: 'slack_webapi_rate_limited_error', retryAfter });

  beforeEach(() => {
    mockUserConvs.mockReset().mockResolvedValue({ channels: [{ id: 'D1' }], response_metadata: { next_cursor: '' } });
    mockConvInfo.mockReset().mockResolvedValue(unreadInfo());
    mockConvMark.mockReset().mockResolvedValue({});
    mockHistory.mockReset();
  });

  describe('with the browser session (client.counts)', () => {
    let saved;
    beforeEach(() => {
      mockApiCall.mockReset();
      saved = [process.env.SLACK_WEB_TOKEN, process.env.SLACK_WEB_COOKIE];
      process.env.SLACK_WEB_TOKEN = 'xoxc-1';
      process.env.SLACK_WEB_COOKIE = 'abc';
    });
    afterEach(() => {
      for (const [i, k] of ['SLACK_WEB_TOKEN', 'SLACK_WEB_COOKIE'].entries()) {
        if (saved[i] === undefined) delete process.env[k]; else process.env[k] = saved[i];
      }
    });

    test('one client.counts call replaces the per-conversation info calls', async () => {
      mockApiCall.mockResolvedValue({
        channels: [{ id: 'C1', last_read: '100.0', has_unreads: true }, { id: 'C2', last_read: '1.0', has_unreads: false }],
        mpims: [],
        ims: [{ id: 'D1', last_read: '0000000000.000000', has_unreads: true }, { id: 'D2', last_read: '5.0', mention_count: 1 }],
      });
      mockHistory
        .mockResolvedValueOnce({ messages: [{ user: 'W1', ts: '150.0' }] })
        .mockResolvedValueOnce({ messages: [{ user: 'U_OTHER', ts: '9.0' }] })
        .mockResolvedValueOnce({ messages: [{ user: 'W1', ts: '6.0' }] });
      const res = await markAgentMessagesRead(['W1']);
      expect(mockApiCall).toHaveBeenCalledWith('client.counts', {});
      expect(mockUserConvs).not.toHaveBeenCalled();
      expect(mockConvInfo).not.toHaveBeenCalled();
      expect(mockHistory.mock.calls.map(c => c[0].channel)).toEqual(['C1', 'D1', 'D2']);
      expect(mockHistory).toHaveBeenCalledWith({ channel: 'D1', oldest: '0000000000.000000', limit: 200 });
      expect(mockConvMark.mock.calls.map(c => c[0])).toEqual([{ channel: 'C1', ts: '150.0' }, { channel: 'D2', ts: '6.0' }]);
      expect(res).toEqual({ checked: 3, marked: 2, skipped: 1, failed: 0, rateLimited: 0 });
    });

    test('a client.counts failure falls back to conversations.info', async () => {
      mockApiCall.mockRejectedValue(Object.assign(new Error('x'), { data: { error: 'invalid_auth' } }));
      mockHistory.mockResolvedValue({ messages: [{ user: 'W1', ts: '300.0' }] });
      const res = await markAgentMessagesRead(['W1']);
      expect(mockUserConvs).toHaveBeenCalled();
      expect(mockConvInfo).toHaveBeenCalled();
      expect(res.marked).toBe(1);
    });

    test('an unexpected client.counts shape falls back too', async () => {
      mockApiCall.mockResolvedValue({ ok: true });
      mockHistory.mockResolvedValue({ messages: [{ user: 'W1', ts: '300.0' }] });
      await markAgentMessagesRead(['W1']);
      expect(mockConvInfo).toHaveBeenCalled();
    });
  });

  test('without the browser session it uses conversations.info', async () => {
    mockHistory.mockResolvedValue({ messages: [{ user: 'W1', ts: '300.0' }] });
    await markAgentMessagesRead(['W1']);
    expect(mockApiCall).not.toHaveBeenCalledWith('client.counts', expect.anything());
    expect(mockConvInfo).toHaveBeenCalled();
  });

  test('no ids → nothing scanned', async () => {
    expect(await markAgentMessagesRead([])).toEqual({ checked: 0, marked: 0, skipped: 0, failed: 0, rateLimited: 0 });
    expect(mockUserConvs).not.toHaveBeenCalled();
  });

  test('marks up to the newest message when an unread message comes from an agent (user, bot or app id)', async () => {
    mockHistory.mockResolvedValue({ messages: [{ user: 'W1', ts: '300.0' }, { bot_id: 'B9', app_id: 'A2', ts: '200.0' }] });
    const res = await markAgentMessagesRead(['W1', 'A2']);
    expect(mockHistory).toHaveBeenCalledWith({ channel: 'D1', oldest: '100.0', limit: 200 });
    expect(mockConvMark).toHaveBeenCalledWith({ channel: 'D1', ts: '300.0' });
    expect(res).toEqual({ checked: 1, marked: 1, skipped: 0, failed: 0, rateLimited: 0 });
  });

  test('other people\'s unread messages are marked read along with the agent\'s', async () => {
    mockHistory.mockResolvedValue({ messages: [{ user: 'U_OTHER', ts: '400.0' }, { user: 'W1', ts: '300.0' }], has_more: true });
    const res = await markAgentMessagesRead(['W1']);
    expect(mockConvMark).toHaveBeenCalledWith({ channel: 'D1', ts: '400.0' });
    expect(res.marked).toBe(1);
  });

  test('a conversation with no unread message from the ids is skipped', async () => {
    mockHistory.mockResolvedValue({ messages: [{ user: 'U_OTHER', ts: '4' }] });
    const res = await markAgentMessagesRead(['W1']);
    expect(mockConvMark).not.toHaveBeenCalled();
    expect(res.skipped).toBe(1);
  });

  test('conversations without unread messages are ignored; a missing last_read starts from 0', async () => {
    mockUserConvs.mockResolvedValue({ channels: [{ id: 'C1' }, { id: 'C2' }] });
    mockConvInfo
      .mockResolvedValueOnce({ channel: { unread_count_display: 0 } })
      .mockResolvedValueOnce({ channel: { unread_count_display: 1 } });
    mockHistory.mockResolvedValue({ messages: [{ user: 'W1', ts: '7' }] });
    const res = await markAgentMessagesRead(['W1']);
    expect(mockHistory).toHaveBeenCalledWith({ channel: 'C2', oldest: '0', limit: 200 });
    expect(res.checked).toBe(1);
    expect(res.marked).toBe(1);
  });

  test('a channel without unread_count_display is judged by the messages after last_read', async () => {
    mockUserConvs.mockResolvedValue({ channels: [{ id: 'C1' }, { id: 'C2' }, { id: 'C3' }, { id: 'C4' }] });
    mockConvInfo
      .mockResolvedValueOnce({ channel: { last_read: '100.0' } })
      .mockResolvedValueOnce({ channel: { last_read: '100.0' } })
      .mockResolvedValueOnce({ channel: { last_read: '0000000000.000000' } })
      .mockResolvedValueOnce({ channel: {} });
    mockHistory
      .mockResolvedValueOnce({ messages: [{ app_id: 'A2', ts: '150.0' }] })
      .mockResolvedValueOnce({ messages: [] });
    const res = await markAgentMessagesRead(['A2']);
    expect(mockHistory).toHaveBeenCalledTimes(2);
    expect(mockConvMark).toHaveBeenCalledTimes(1);
    expect(mockConvMark).toHaveBeenCalledWith({ channel: 'C1', ts: '150.0' });
    expect(res).toEqual({ checked: 1, marked: 1, skipped: 0, failed: 0, rateLimited: 0 });
  });

  test('channel_not_found (a closed DM) is not counted as a failure', async () => {
    mockConvInfo.mockRejectedValue(Object.assign(new Error('x'), { data: { error: 'channel_not_found' } }));
    expect((await markAgentMessagesRead(['W1'])).failed).toBe(0);
  });

  test('paginates the conversation list', async () => {
    mockUserConvs
      .mockResolvedValueOnce({ channels: [{ id: 'C1' }], response_metadata: { next_cursor: 'n' } })
      .mockResolvedValueOnce({ channels: [{ id: 'C2' }] });
    mockConvInfo.mockResolvedValue({ channel: { unread_count_display: 0 } });
    await markAgentMessagesRead(['W1']);
    expect(mockConvInfo).toHaveBeenCalledTimes(2);
  });

  test('a failing conversation counts as failed and the scan continues', async () => {
    mockUserConvs.mockResolvedValue({ channels: [{ id: 'C1' }, { id: 'C2' }] });
    mockConvInfo.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(unreadInfo());
    mockHistory.mockResolvedValue({ messages: [{ user: 'W1', ts: '7' }] });
    const res = await markAgentMessagesRead(['W1']);
    expect(res).toEqual({ checked: 1, marked: 1, skipped: 0, failed: 1, rateLimited: 0 });
  });

  test('a failing conversation list counts as one failure', async () => {
    mockUserConvs.mockRejectedValue(new Error('missing_scope'));
    expect((await markAgentMessagesRead(['W1'])).failed).toBe(1);
  });

  test('a rate-limited conversation list reports the retry-after', async () => {
    mockUserConvs.mockRejectedValue(rl(120));
    expect((await markAgentMessagesRead(['W1'])).rateLimited).toBe(120);
  });

  test('waits out a short rate limit and carries on', async () => {
    jest.useFakeTimers();
    try {
      mockConvInfo.mockRejectedValueOnce(rl(10)).mockResolvedValueOnce(unreadInfo());
      mockHistory.mockResolvedValue({ messages: [{ user: 'W1', ts: '300.0' }] });
      const pending = markAgentMessagesRead(['W1']);
      await jest.advanceTimersByTimeAsync(10000);
      expect(await pending).toEqual({ checked: 1, marked: 1, skipped: 0, failed: 0, rateLimited: 0 });
      expect(mockConvInfo).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  test('gives up after three waits and reports the retry-after', async () => {
    jest.useFakeTimers();
    try {
      mockConvInfo.mockRejectedValue(rl(10));
      const pending = markAgentMessagesRead(['W1']);
      await jest.advanceTimersByTimeAsync(30000);
      expect((await pending).rateLimited).toBe(10);
      expect(mockConvInfo).toHaveBeenCalledTimes(4);
    } finally {
      jest.useRealTimers();
    }
  });

  test('a retry-after longer than 30s is not waited out', async () => {
    mockConvInfo.mockRejectedValue(rl(60));
    expect((await markAgentMessagesRead(['W1'])).rateLimited).toBe(60);
    expect(mockConvInfo).toHaveBeenCalledTimes(1);
  });
});

describe('markAgentThreadsRead', () => {
  const thread = (ts, replies, root = {}) => ({ root_msg: { channel: 'C1', ts, ...root }, unread_replies: replies });

  let saved;
  beforeEach(() => {
    mockApiCall.mockReset();
    saved = [process.env.SLACK_WEB_TOKEN, process.env.SLACK_WEB_COOKIE];
    process.env.SLACK_WEB_TOKEN = 'xoxc-1';
    process.env.SLACK_WEB_COOKIE = 'abc';
  });
  afterEach(() => {
    for (const [i, k] of ['SLACK_WEB_TOKEN', 'SLACK_WEB_COOKIE'].entries()) {
      if (saved[i] === undefined) delete process.env[k]; else process.env[k] = saved[i];
    }
  });

  test('without the browser-session token and cookie nothing is called and the error says so', async () => {
    delete process.env.SLACK_WEB_COOKIE;
    expect(await markAgentThreadsRead(['W1'])).toEqual({ checked: 0, marked: 0, skipped: 0, failed: 0, error: 'SLACK_WEB_TOKEN / SLACK_WEB_COOKIE not set' });
    expect(mockApiCall).not.toHaveBeenCalled();
  });

  test('the client is built with the xoxc token and the d cookie', async () => {
    mockApiCall.mockResolvedValue({});
    let fresh;
    jest.isolateModules(() => { fresh = require('../src/slack'); }); // the session client is cached per module
    const { WebClient } = require('@slack/web-api');
    WebClient.mockClear();
    await fresh.markAgentThreadsRead(['W1']);
    expect(WebClient).toHaveBeenCalledWith('xoxc-1', { headers: { Cookie: 'd=abc' } });
  });

  test('no ids → nothing called', async () => {
    expect((await markAgentThreadsRead([])).checked).toBe(0);
    expect(mockApiCall).not.toHaveBeenCalled();
  });

  test('marks a thread read up to its newest unread reply when one is from an id', async () => {
    mockApiCall.mockImplementation(async method => (method === 'subscriptions.thread.getView'
      ? { threads: [thread('1.0', [{ user: 'W1', ts: '5.0' }, { user: 'U_OTHER', ts: '6.0' }])] }
      : { ok: true }));
    const res = await markAgentThreadsRead(['W1']);
    expect(mockApiCall).toHaveBeenCalledWith('subscriptions.thread.getView', { limit: 50 });
    expect(mockApiCall).toHaveBeenCalledWith('subscriptions.thread.mark', { channel: 'C1', thread_ts: '1.0', ts: '6.0' });
    expect(res).toEqual({ checked: 1, marked: 1, skipped: 0, failed: 0, error: null });
  });

  test('skips threads without matching replies, with no unread replies or without a channel', async () => {
    mockApiCall.mockResolvedValue({ threads: [
      thread('1.0', [{ user: 'U_OTHER', ts: '5.0' }]),
      thread('2.0', []),
      { root_msg: { ts: '3.0' }, unread_replies: [{ user: 'W1', ts: '4.0' }] },
    ] });
    const res = await markAgentThreadsRead(['W1']);
    expect(res).toEqual({ checked: 1, marked: 0, skipped: 1, failed: 0, error: null });
    expect(mockApiCall).toHaveBeenCalledTimes(1);
  });

  test('uses thread_ts from the root and bot/app ids from the replies', async () => {
    mockApiCall.mockImplementation(async method => (method === 'subscriptions.thread.getView'
      ? { threads: [thread('9.0', [{ bot_profile: { app_id: 'A2' }, ts: '10.0' }], { thread_ts: '8.0' })] }
      : {}));
    await markAgentThreadsRead(['A2']);
    expect(mockApiCall).toHaveBeenCalledWith('subscriptions.thread.mark', { channel: 'C1', thread_ts: '8.0', ts: '10.0' });
  });

  test('a getView failure is reported as an error', async () => {
    mockApiCall.mockRejectedValue(Object.assign(new Error('x'), { data: { error: 'not_allowed_token_type' } }));
    expect(await markAgentThreadsRead(['W1'])).toEqual({ checked: 0, marked: 0, skipped: 0, failed: 0, error: 'not_allowed_token_type' });
  });

  test('a failing mark counts as failed and the scan continues', async () => {
    mockApiCall.mockImplementation(async (method, args) => {
      if (method === 'subscriptions.thread.getView') {
        return { threads: [thread('1.0', [{ user: 'W1', ts: '5.0' }]), thread('2.0', [{ user: 'W1', ts: '6.0' }])] };
      }
      if (args.thread_ts === '1.0') throw new Error('boom');
      return {};
    });
    const res = await markAgentThreadsRead(['W1']);
    expect(res).toEqual({ checked: 2, marked: 1, skipped: 0, failed: 1, error: 'boom' });
  });

  test('pages with response_metadata.next_cursor until has_more is false', async () => {
    const getView = jest.fn()
      .mockResolvedValueOnce({ threads: [thread('1.0', [{ user: 'W1', ts: '5.0' }])], has_more: true, response_metadata: { next_cursor: 'c2' } })
      .mockResolvedValueOnce({ threads: [thread('2.0', [{ user: 'W1', ts: '6.0' }])], has_more: false, response_metadata: { next_cursor: '' } });
    mockApiCall.mockImplementation(async (method, args) => (method === 'subscriptions.thread.getView' ? getView(args) : {}));
    const res = await markAgentThreadsRead(['W1']);
    expect(getView).toHaveBeenNthCalledWith(1, { limit: 50 });
    expect(getView).toHaveBeenNthCalledWith(2, { limit: 50, cursor: 'c2' });
    expect(res.marked).toBe(2);
  });

  test('without a cursor it re-asks for the top page until nothing new comes', async () => {
    const getView = jest.fn()
      .mockResolvedValueOnce({ threads: [thread('1.0', [{ user: 'W1', ts: '5.0' }]), thread('2.0', [{ user: 'U_X', ts: '6.0' }])], has_more: true })
      .mockResolvedValueOnce({ threads: [thread('2.0', [{ user: 'U_X', ts: '6.0' }]), thread('3.0', [{ user: 'W1', ts: '7.0' }])], has_more: true })
      .mockResolvedValueOnce({ threads: [thread('2.0', [{ user: 'U_X', ts: '6.0' }])], has_more: true });
    mockApiCall.mockImplementation(async (method, args) => (method === 'subscriptions.thread.getView' ? getView(args) : {}));
    const res = await markAgentThreadsRead(['W1']);
    expect(getView).toHaveBeenCalledTimes(3);
    expect(getView).toHaveBeenNthCalledWith(2, { limit: 50 });
    expect(res).toEqual({ checked: 3, marked: 2, skipped: 1, failed: 0, error: null });
  });

  test('a cursor that does not move stops the scan', async () => {
    const getView = jest.fn()
      .mockResolvedValueOnce({ threads: [thread('1.0', [{ user: 'W1', ts: '5.0' }])], has_more: true, response_metadata: { next_cursor: 'c' } })
      .mockResolvedValueOnce({ threads: [thread('2.0', [{ user: 'W1', ts: '6.0' }])], has_more: true, response_metadata: { next_cursor: 'c' } });
    mockApiCall.mockImplementation(async (method, args) => (method === 'subscriptions.thread.getView' ? getView(args) : {}));
    await markAgentThreadsRead(['W1']);
    expect(getView).toHaveBeenCalledTimes(2);
  });

  test('stops when a page brings no new thread', async () => {
    let n = 0;
    const page = () => ({ threads: [thread('1.0', [{ user: 'W1', ts: '5.0' }])], has_more: true, response_metadata: { next_cursor: `c${++n}` } });
    const getView = jest.fn().mockImplementation(async () => page());
    mockApiCall.mockImplementation(async (method, args) => (method === 'subscriptions.thread.getView' ? getView(args) : {}));
    const res = await markAgentThreadsRead(['W1']);
    expect(getView).toHaveBeenCalledTimes(2); // 2nd page repeats the 1st → stop
    expect(res.marked).toBe(1);
  });

  test('a failure on a later page keeps what was already marked', async () => {
    const getView = jest.fn()
      .mockResolvedValueOnce({ threads: [thread('1.0', [{ user: 'W1', ts: '5.0' }])], has_more: true, response_metadata: { next_cursor: 'c2' } })
      .mockRejectedValueOnce(new Error('boom'));
    mockApiCall.mockImplementation(async (method, args) => (method === 'subscriptions.thread.getView' ? getView(args) : {}));
    expect(await markAgentThreadsRead(['W1'])).toEqual({ checked: 1, marked: 1, skipped: 0, failed: 0, error: 'boom' });
  });

  test('a response without threads is fine', async () => {
    mockApiCall.mockResolvedValue({});
    expect(await markAgentThreadsRead(['W1'])).toEqual({ checked: 0, marked: 0, skipped: 0, failed: 0, error: null });
  });
});

describe('clearChannelHistory', () => {
  test('deletes only bot messages, paginating, and counts failures', async () => {
    mockHistory
      .mockResolvedValueOnce({ messages: [{ ts: '1', bot_id: 'B1' }, { ts: '2', user: 'U1' }], response_metadata: { next_cursor: 'c2' } })
      .mockResolvedValueOnce({ messages: [{ ts: '3', bot_id: 'B1' }], response_metadata: { next_cursor: '' } });
    mockChatDelete.mockResolvedValueOnce({}).mockRejectedValueOnce(Object.assign(new Error('x'), { data: { error: 'cant_delete_message' } }));

    const res = await clearChannelHistory('C_PREVIEW', null);

    expect(res).toEqual({ deleted: 1, failed: 1 });
    expect(mockHistory).toHaveBeenNthCalledWith(1, { channel: 'C_PREVIEW', limit: 200, cursor: undefined });
    expect(mockHistory).toHaveBeenNthCalledWith(2, { channel: 'C_PREVIEW', limit: 200, cursor: 'c2' });
    expect(mockChatDelete).toHaveBeenCalledTimes(2);
  });

  test('also deletes bot thread replies, before their root, skipping people\'s replies', async () => {
    mockHistory.mockResolvedValue({ messages: [{ ts: '10', bot_id: 'B1', reply_count: 2 }] });
    mockReplies.mockResolvedValue({
      messages: [{ ts: '10', bot_id: 'B1' }, { ts: '11', bot_id: 'B1' }, { ts: '12', user: 'U1' }],
    });

    const res = await clearChannelHistory('C_PREVIEW', null);

    expect(res).toEqual({ deleted: 2, failed: 0 });
    expect(mockReplies).toHaveBeenCalledWith({ channel: 'C_PREVIEW', ts: '10', limit: 200, cursor: undefined });
    expect(mockChatDelete.mock.calls.map(c => c[0].ts)).toEqual(['11', '10']);
  });

  test('a replies failure still deletes the roots', async () => {
    mockHistory.mockResolvedValue({ messages: [{ ts: '10', bot_id: 'B1', reply_count: 1 }] });
    mockReplies.mockRejectedValue(new Error('boom'));
    expect(await clearChannelHistory('C_PREVIEW', null)).toEqual({ deleted: 1, failed: 0 });
  });

  test('a day bounds the history query to that day in Asia/Bangkok', async () => {
    mockHistory.mockResolvedValue({ messages: [] });
    await clearChannelHistory('C_PREVIEW', '2026-05-10');
    const arg = mockHistory.mock.calls[0][0];
    expect(arg.oldest).toBe(String(Date.parse('2026-05-09T17:00:00Z') / 1000));
    expect(arg.latest).toBe(String(Date.parse('2026-05-10T16:59:59.999Z') / 1000));
    expect(arg.inclusive).toBe(true);
  });

  test('a history failure deletes nothing', async () => {
    mockHistory.mockRejectedValue(new Error('boom'));
    expect(await clearChannelHistory('C_PREVIEW', null)).toEqual({ deleted: 0, failed: 0 });
  });
});

describe('postToChannel', () => {
  test('posts a real message (even under DRY_RUN) and returns its ts', async () => {
    process.env.DRY_RUN = 'true';
    mockPostMessage.mockResolvedValue({ ts: '1.5' });

    const ts = await postToChannel('C1', 'hello');

    expect(mockPostMessage).toHaveBeenCalledTimes(1);
    expect(mockPostMessage).toHaveBeenCalledWith({ channel: 'C1', text: 'hello' });
    expect(ts).toBe('1.5');
  });

  test('replies in a thread when threadTs is given', async () => {
    await postToChannel('C1', 'hi', { threadTs: '1.2' });
    expect(mockPostMessage).toHaveBeenCalledWith({ channel: 'C1', text: 'hi', thread_ts: '1.2' });
  });

  test('returns null when Slack answers without a ts', async () => {
    mockPostMessage.mockResolvedValue({});
    expect(await postToChannel('C1', 'hi')).toBeNull();
  });

  test('returns null without throwing when Slack rejects it', async () => {
    mockPostMessage.mockRejectedValue(new Error('channel_not_found'));
    await expect(postToChannel('C1', 'hi')).resolves.toBeNull();
  });
});

describe('fetchThreadMessages', () => {
  test('returns the thread, root first', async () => {
    mockReplies.mockResolvedValue({ messages: [{ ts: '1.0' }, { ts: '1.1' }] });

    expect(await fetchThreadMessages('C1', '1.0')).toEqual([{ ts: '1.0' }, { ts: '1.1' }]);
    expect(mockReplies).toHaveBeenCalledWith({ channel: 'C1', ts: '1.0', limit: 1000 });
  });

  test('empty when the response has no messages', async () => {
    mockReplies.mockResolvedValue({});
    expect(await fetchThreadMessages('C1', '1.0')).toEqual([]);
  });

  test('empty without throwing when the call fails', async () => {
    mockReplies.mockRejectedValue(new Error('thread_not_found'));
    await expect(fetchThreadMessages('C1', '1.0')).resolves.toEqual([]);
  });
});

describe('postToChannel — blocks', () => {
  test('passes Block Kit blocks through with the text as fallback', async () => {
    const blocks = [{ type: 'section', text: { type: 'mrkdwn', text: 'hi' } }];
    await postToChannel('CPRIVATE', 'hi', { threadTs: '1.1', blocks });
    expect(mockPostMessage).toHaveBeenCalledWith({ channel: 'CPRIVATE', text: 'hi', blocks, thread_ts: '1.1' });
  });
});

describe('postToChannel — unfurl', () => {
  test('unfurl: false sends unfurl_links and unfurl_media as false', async () => {
    await postToChannel('C1', 'hi', { unfurl: false });
    expect(mockPostMessage).toHaveBeenCalledWith({ channel: 'C1', text: 'hi', unfurl_links: false, unfurl_media: false });
  });

  test('by default Slack\'s own unfurling is left alone', async () => {
    await postToChannel('C1', 'hi');
    expect(mockPostMessage.mock.calls.at(-1)[0]).not.toHaveProperty('unfurl_links');
  });
});

describe('deleteThread', () => {
  const ROOT = '1800.000001';

  test('deletes replies first and the root last; the bot token for bot messages, the user token for mine', async () => {
    mockReplies.mockResolvedValue({ messages: [
      { ts: ROOT, bot_id: 'B1' },
      { ts: '1800.000002', bot_id: 'B1' },
      { ts: '1800.000010', user: 'U093ZDNQJF3' },
    ] });
    process.env.DRY_RUN = 'true'; // must not matter

    expect(await deleteThread('CPRIVATE', ROOT)).toEqual({ deleted: 3, failed: 0 });
    expect(mockChatDelete.mock.calls).toEqual([
      [{ channel: 'CPRIVATE', ts: '1800.000002' }],
      [{ channel: 'CPRIVATE', ts: ROOT }],
    ]);
    expect(mockUserChatDelete.mock.calls).toEqual([[{ channel: 'CPRIVATE', ts: '1800.000010' }]]);
  });

  test('counts a refused delete instead of throwing, and keeps going', async () => {
    mockReplies.mockResolvedValue({ messages: [
      { ts: ROOT, bot_id: 'B1' },
      { ts: '1800.000010', user: 'U093ZDNQJF3' },
    ] });
    mockUserChatDelete.mockRejectedValue(Object.assign(new Error('x'), { data: { error: 'cant_delete_message' } }));

    expect(await deleteThread('CPRIVATE', ROOT)).toEqual({ deleted: 1, failed: 1 });
    expect(mockChatDelete).toHaveBeenCalledWith({ channel: 'CPRIVATE', ts: ROOT });
  });

  test('still tries the root when the thread could not be fetched', async () => {
    mockReplies.mockRejectedValue(new Error('boom'));
    expect(await deleteThread('CPRIVATE', ROOT)).toEqual({ deleted: 1, failed: 0 });
    expect(mockChatDelete).toHaveBeenCalledWith({ channel: 'CPRIVATE', ts: ROOT });
  });
});


describe('getBotUserId', () => {
  afterEach(() => { delete process.env.SLACK_BOT_USER_ID; });

  test('SLACK_BOT_USER_ID wins and no API call is made', async () => {
    process.env.SLACK_BOT_USER_ID = ' UENV ';
    expect(await getBotUserId()).toBe('UENV');
    expect(mockAuthTest).not.toHaveBeenCalled();
  });

  test('a failed auth.test returns null and is retried next time', async () => {
    mockAuthTest.mockRejectedValueOnce(new Error('invalid_auth'));
    expect(await getBotUserId()).toBeNull();

    mockAuthTest.mockResolvedValueOnce({ user_id: 'UBOT' });
    expect(await getBotUserId()).toBe('UBOT');
    expect(mockAuthTest).toHaveBeenCalledTimes(2);
  });

  test('the id is remembered after the first successful lookup', async () => {
    expect(await getBotUserId()).toBe('UBOT');
    expect(mockAuthTest).not.toHaveBeenCalled();
  });
});

describe('uploadFileToThread', () => {
  test('uploads the text as a file into the thread', async () => {
    mockFilesUploadV2.mockResolvedValue({ ok: true });

    const result = await uploadFileToThread('C1', '1.2', { filename: 'a.md', content: '# héllo', comment: 'here' });

    expect(result).toEqual({ ok: true });
    const arg = mockFilesUploadV2.mock.calls[0][0];
    expect(arg).toMatchObject({ channel_id: 'C1', thread_ts: '1.2', filename: 'a.md', title: 'a.md', initial_comment: 'here' });
    expect(arg.file.toString('utf8')).toBe('# héllo');
  });

  test('uses the given title and omits the comment when there is none', async () => {
    mockFilesUploadV2.mockResolvedValue({ ok: true });
    await uploadFileToThread('C1', '1.2', { filename: 'a.md', content: 'x', title: 'My doc' });
    const arg = mockFilesUploadV2.mock.calls[0][0];
    expect(arg.title).toBe('My doc');
    expect(arg).not.toHaveProperty('initial_comment');
  });

  test('returns the Slack error code instead of throwing', async () => {
    mockFilesUploadV2.mockRejectedValue(Object.assign(new Error('boom'), { data: { error: 'missing_scope' } }));
    expect(await uploadFileToThread('C1', '1.2', { filename: 'a.md', content: 'x' })).toEqual({ ok: false, error: 'missing_scope' });
  });

  test('falls back to the error message when Slack gave no code', async () => {
    mockFilesUploadV2.mockRejectedValue(new Error('network down'));
    expect(await uploadFileToThread('C1', '1.2', { filename: 'a.md', content: 'x' })).toEqual({ ok: false, error: 'network down' });
  });
});
