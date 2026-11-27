'use strict';

const { EventEmitter } = require('events');

jest.mock('child_process', () => ({ spawn: jest.fn(), execFile: jest.fn() }));
jest.mock('fs', () => ({
  existsSync: jest.fn(),
  mkdirSync: jest.fn(),
  rmSync: jest.fn(),
  symlinkSync: jest.fn(),
  cpSync: jest.fn(),
}));
jest.mock('../src/review', () => ({
  parsePrUrl: jest.requireActual('../src/review').parsePrUrl,
  resolveRepoPath: jest.fn(),
}));

const { spawn, execFile } = require('child_process');
const fs = require('fs');
const { resolveRepoPath } = require('../src/review');
const { runPrFollowUp, followUpSkipReason, extractFollowUpSummary, HEADLESS_POLICY } = require('../src/prFollowUp');

const PR_URL = 'https://github.com/Everfit-io/everfit-api/pull/21537';

function fakeChild() {
  const c = new EventEmitter();
  c.stdout = new EventEmitter();
  c.stderr = new EventEmitter();
  c.kill = jest.fn();
  return c;
}

let gitCalls;
beforeEach(() => {
  jest.clearAllMocks();
  gitCalls = [];
  delete process.env.CLAUDE_BIN;
  delete process.env.REVIEW_CLAUDE_MODEL;
  resolveRepoPath.mockReturnValue('/repos/everfit-api');
  fs.existsSync.mockImplementation(p => !String(p).includes('pr-followup/everfit-api-21537') || String(p).endsWith('SKILL.md'));
  execFile.mockImplementation((cmd, args, opts, cb) => {
    gitCalls.push(args);
    cb(null, { stdout: '', stderr: '' });
  });
});

describe('extractFollowUpSummary', () => {
  test('returns the text between the markers', () => {
    expect(extractFollowUpSummary('noise\nFOLLOWUP_SUMMARY_START\n*Fixed:* a\nFOLLOWUP_SUMMARY_END')).toBe('*Fixed:* a');
  });
  test('null without markers or with an empty block', () => {
    expect(extractFollowUpSummary('nothing')).toBeNull();
    expect(extractFollowUpSummary('FOLLOWUP_SUMMARY_START\n\nFOLLOWUP_SUMMARY_END')).toBeNull();
    expect(extractFollowUpSummary(undefined)).toBeNull();
  });
  test('truncates a runaway summary', () => {
    const out = extractFollowUpSummary(`FOLLOWUP_SUMMARY_START\n${'x'.repeat(5000)}\nFOLLOWUP_SUMMARY_END`);
    expect(out.length).toBeLessThan(2900);
    expect(out).toContain('_…truncated_');
  });
});

describe('followUpSkipReason', () => {
  test('null when the clone exists', () => expect(followUpSkipReason(PR_URL)).toBeNull());
  test('reports a non-PR URL', () => expect(followUpSkipReason('https://example.com')).toMatch(/not a GitHub PR URL/));
  test('reports a missing clone', () => {
    resolveRepoPath.mockReturnValue(null);
    expect(followUpSkipReason(PR_URL)).toMatch(/no local clone for "everfit-api"/);
  });
});

describe('runPrFollowUp', () => {
  const run = (extra = {}) => runPrFollowUp(PR_URL, { headRef: 'feat/UP-1-x', ticket: 'UP-1', model: 'claude-sonnet-5-5', ...extra });

  test('refuses without a head branch', async () => {
    expect(await run({ headRef: null })).toEqual({ ok: false, error: expect.stringContaining('head branch') });
    expect(spawn).not.toHaveBeenCalled();
  });

  test('refuses when the repo cannot run it', async () => {
    resolveRepoPath.mockReturnValue(null);
    expect((await run()).ok).toBe(false);
    expect(execFile).not.toHaveBeenCalled();
  });

  test('checks the branch out in a worktree, runs ship-pr there, and removes the worktree', async () => {
    const child = fakeChild();
    spawn.mockReturnValue(child);
    const p = run();
    await new Promise(r => setImmediate(r));
    await new Promise(r => setImmediate(r));

    const [bin, args, opts] = spawn.mock.calls[0];
    expect(bin).toBe('claude');
    expect(args.slice(0, 2)).toEqual(['-p', '/ship-pr UP-1 follow-up']);
    expect(args).toContain('--append-system-prompt');
    expect(args[args.indexOf('--append-system-prompt') + 1]).toBe(HEADLESS_POLICY);
    expect(args.slice(args.indexOf('--model'))).toEqual(['--model', 'claude-sonnet-5-5']);
    expect(opts.cwd).toMatch(/pr-followup\/everfit-api-21537$/);

    child.stdout.emit('data', 'ok\nFOLLOWUP_SUMMARY_START\n*Fixed:* x\nFOLLOWUP_SUMMARY_END\n');
    child.emit('close', 0);
    const result = await p;

    expect(result).toEqual({ ok: true, summary: '*Fixed:* x', output: expect.any(String) });
    expect(gitCalls[0]).toEqual(['fetch', 'origin', 'feat/UP-1-x']);
    expect(gitCalls.find(a => a[0] === 'worktree' && a[1] === 'add')).toEqual(['worktree', 'add', '-B', 'feat/UP-1-x', expect.stringMatching(/everfit-api-21537$/), 'origin/feat/UP-1-x']);
    expect(gitCalls[gitCalls.length - 1].slice(0, 3)).toEqual(['worktree', 'remove', '--force']);
  });

  test('omits the ticket when none is known', async () => {
    const child = fakeChild();
    spawn.mockReturnValue(child);
    const p = run({ ticket: null });
    await new Promise(r => setImmediate(r));
    await new Promise(r => setImmediate(r));
    expect(spawn.mock.calls[0][1][1]).toBe('/ship-pr follow-up');
    child.emit('close', 0);
    await p;
  });

  test('reports a checkout failure and never spawns', async () => {
    execFile.mockImplementation((cmd, args, opts, cb) => {
      if (args[0] === 'worktree' && args[1] === 'add') return cb(Object.assign(new Error('x'), { stderr: "fatal: 'feat' is already checked out" }));
      cb(null, { stdout: '', stderr: '' });
    });
    const result = await run();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/couldn't check out feat\/UP-1-x: fatal: 'feat' is already checked out/);
    expect(spawn).not.toHaveBeenCalled();
  });

  test('copies the clone\'s ship-pr skill into the worktree when the branch predates it', async () => {
    fs.existsSync.mockImplementation(p => !String(p).includes('pr-followup'));
    const child = fakeChild();
    spawn.mockReturnValue(child);
    const p = run();
    await new Promise(r => setImmediate(r));
    await new Promise(r => setImmediate(r));
    expect(fs.cpSync).toHaveBeenCalledWith('/repos/everfit-api/.claude/skills/ship-pr', expect.stringMatching(/everfit-api-21537\/\.claude\/skills\/ship-pr$/), { recursive: true });
    expect(spawn).toHaveBeenCalled();
    child.emit('close', 0);
    await p;
  });

  test('fails (and still cleans up) when neither the branch nor the clone has the skill', async () => {
    fs.existsSync.mockReturnValue(false);
    const result = await run();
    expect(result.error).toMatch(/ship-pr skill not found/);
    expect(fs.cpSync).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
    expect(gitCalls[gitCalls.length - 1].slice(0, 2)).toEqual(['worktree', 'remove']);
  });

  test('a non-zero exit without a summary is a failure with the stderr tail', async () => {
    const child = fakeChild();
    spawn.mockReturnValue(child);
    const p = run();
    await new Promise(r => setImmediate(r));
    await new Promise(r => setImmediate(r));
    child.stderr.emit('data', 'login needed');
    child.emit('close', 1);
    expect(await p).toEqual({ ok: false, error: 'claude exited 1: login needed', output: '' });
  });

  test('a non-zero exit after the summary is still a success', async () => {
    const child = fakeChild();
    spawn.mockReturnValue(child);
    const p = run();
    await new Promise(r => setImmediate(r));
    await new Promise(r => setImmediate(r));
    child.stdout.emit('data', 'FOLLOWUP_SUMMARY_START\nx\nFOLLOWUP_SUMMARY_END');
    child.emit('close', 1);
    expect((await p).ok).toBe(true);
  });

  test('a spawn error resolves as a failure', async () => {
    const child = fakeChild();
    spawn.mockReturnValue(child);
    const p = run();
    await new Promise(r => setImmediate(r));
    await new Promise(r => setImmediate(r));
    child.emit('error', new Error('spawn claude EACCES'));
    expect(await p).toEqual({ ok: false, error: 'spawn claude EACCES' });
  });
});
