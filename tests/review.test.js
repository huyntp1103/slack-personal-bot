'use strict';

const path = require('path');
const { EventEmitter } = require('events');

jest.mock('child_process', () => ({ spawn: jest.fn() }));
jest.mock('fs', () => ({ existsSync: jest.fn() }));

const { spawn } = require('child_process');
const fs = require('fs');
const {
  runPrReview,
  cancelReview,
  parsePrUrl,
  resolveRepoPath,
  resolveSkillWorkdir,
  isRepoAllowed,
  reviewSkipReason,
  extractCommentUrl,
  extractCounts,
  extractSummary,
  extractVerdict,
  HEADLESS_POLICY,
  designDocPolicy,
  repoReviewPolicy,
  buildSystemPrompt,
} = require('../src/review');

const PR_URL = 'https://github.com/Everfit-io/everfit-api/pull/18647';
const REPO_ROOT = '/Users/me/Everfit';

/** Minimal stand-in for a spawned child process. */
function fakeChild() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = jest.fn();
  return child;
}

beforeEach(() => {
  jest.clearAllMocks();
  process.env.REVIEW_REPO_ROOT = REPO_ROOT;
  delete process.env.REVIEW_CLAUDE_MODEL;
  delete process.env.REVIEW_PERMISSION_MODE;
  delete process.env.CLAUDE_BIN;
  delete process.env.REVIEW_ALLOWED_REPOS;
  fs.existsSync.mockReturnValue(true);
});

// ─── parsePrUrl ───────────────────────────────────────────────────────────────

describe('parsePrUrl', () => {
  test('extracts owner, repo and number', () => {
    expect(parsePrUrl(PR_URL)).toEqual({
      owner: 'Everfit-io',
      repo: 'everfit-api',
      number: '18647',
    });
  });

  test('returns null for non-PR input', () => {
    expect(parsePrUrl('https://github.com/Everfit-io/everfit-api/issues/12')).toBeNull();
    expect(parsePrUrl('')).toBeNull();
    expect(parsePrUrl(undefined)).toBeNull();
  });
});

// ─── resolveRepoPath ──────────────────────────────────────────────────────────

describe('resolveRepoPath', () => {
  test('returns REVIEW_REPO_ROOT/<repo> when it is a git repo', () => {
    expect(resolveRepoPath('everfit-api')).toBe(path.join(REPO_ROOT, 'everfit-api'));
    expect(fs.existsSync).toHaveBeenCalledWith(path.join(REPO_ROOT, 'everfit-api', '.git'));
  });

  test('returns null when the directory is not a git repo', () => {
    fs.existsSync.mockReturnValue(false);
    expect(resolveRepoPath('unknown-repo')).toBeNull();
  });

  test('returns null when REVIEW_REPO_ROOT is unset', () => {
    delete process.env.REVIEW_REPO_ROOT;
    expect(resolveRepoPath('everfit-api')).toBeNull();
  });

  test('checks comma-separated roots in order and returns the first that has the repo', () => {
    const foundry = '/Users/me/Everfit/everfit-core-foundry/repos';
    process.env.REVIEW_REPO_ROOT = ` ${foundry} , ${REPO_ROOT},`;
    fs.existsSync.mockImplementation((p) => p === path.join(REPO_ROOT, 'module-queue', '.git')
      || p === path.join(foundry, 'everfit-api', '.git')
      || p === path.join(REPO_ROOT, 'everfit-api', '.git'));
    expect(resolveRepoPath('everfit-api')).toBe(path.join(foundry, 'everfit-api'));
    expect(resolveRepoPath('module-queue')).toBe(path.join(REPO_ROOT, 'module-queue'));
    expect(resolveRepoPath('missing')).toBeNull();
  });

  test('returns null for an empty repo name', () => {
    expect(resolveRepoPath('')).toBeNull();
  });
});

// ─── isRepoAllowed / reviewSkipReason ─────────────────────────────────────────

describe('isRepoAllowed', () => {
  test('allows any repo when REVIEW_ALLOWED_REPOS is unset', () => {
    expect(isRepoAllowed('everfit-api')).toBe(true);
    expect(isRepoAllowed('some-random-repo')).toBe(true);
  });

  test('restricts to the comma-separated allowlist when set', () => {
    process.env.REVIEW_ALLOWED_REPOS = 'everfit-api, file-service';
    expect(isRepoAllowed('everfit-api')).toBe(true);
    expect(isRepoAllowed('file-service')).toBe(true);
    expect(isRepoAllowed('everfit-cms-api')).toBe(false);
  });
});

describe('reviewSkipReason', () => {
  test('null when the PR is reviewable', () => {
    expect(reviewSkipReason(PR_URL)).toBeNull();
  });

  test('flags a non-PR URL', () => {
    expect(reviewSkipReason('https://github.com/Everfit-io/everfit-api')).toMatch(/not a GitHub PR URL/);
  });

  test('flags a repo outside REVIEW_ALLOWED_REPOS before checking for a clone', () => {
    process.env.REVIEW_ALLOWED_REPOS = 'file-service';
    expect(reviewSkipReason(PR_URL)).toMatch(/"everfit-api" is not in REVIEW_ALLOWED_REPOS/);
    expect(fs.existsSync).not.toHaveBeenCalled();
  });

  test('flags a missing local clone when the repo is allowed', () => {
    fs.existsSync.mockReturnValue(false);
    expect(reviewSkipReason(PR_URL)).toMatch(/no local clone for "everfit-api"/);
  });
});

// ─── extractCommentUrl ────────────────────────────────────────────────────────

describe('extractCommentUrl', () => {
  test('reads the REVIEW_RESULT marker', () => {
    const out = `review text\nREVIEW_RESULT=${PR_URL}#issuecomment-5350479923\n`;
    expect(extractCommentUrl(out)).toBe(`${PR_URL}#issuecomment-5350479923`);
  });

  test('uses the last marker when several appear', () => {
    const out = `REVIEW_RESULT=NONE\nposted after all\nREVIEW_RESULT=${PR_URL}#issuecomment-2`;
    expect(extractCommentUrl(out)).toBe(`${PR_URL}#issuecomment-2`);
  });

  test('returns null for REVIEW_RESULT=NONE', () => {
    expect(extractCommentUrl('no findings\nREVIEW_RESULT=NONE')).toBeNull();
  });

  test('strips trailing punctuation and markdown', () => {
    expect(extractCommentUrl(`REVIEW_RESULT=${PR_URL}#issuecomment-9\`.`))
      .toBe(`${PR_URL}#issuecomment-9`);
  });

  test('falls back to a GitHub comment anchor when the marker is missing', () => {
    const out = `Posted the review: ${PR_URL}#pullrequestreview-123456`;
    expect(extractCommentUrl(out)).toBe(`${PR_URL}#pullrequestreview-123456`);
  });

  test('returns null when there is nothing to find', () => {
    expect(extractCommentUrl('review printed, nothing posted')).toBeNull();
    expect(extractCommentUrl('')).toBeNull();
    expect(extractCommentUrl(undefined)).toBeNull();
  });
});

// ─── extractCounts ────────────────────────────────────────────────────────────

describe('extractCounts', () => {
  test('reads the REVIEW_COUNTS marker', () => {
    expect(extractCounts('REVIEW_COUNTS=high=2,medium=3,low=1'))
      .toEqual({ high: 2, medium: 3, low: 1 });
  });

  test('tolerates spacing and ordering', () => {
    expect(extractCounts('REVIEW_COUNTS= low = 4 , high= 0 , medium =2 '))
      .toEqual({ high: 0, medium: 2, low: 4 });
  });

  test('treats an omitted severity as zero', () => {
    expect(extractCounts('REVIEW_COUNTS=high=1')).toEqual({ high: 1, medium: 0, low: 0 });
  });

  test('uses the last marker when several appear', () => {
    expect(extractCounts('REVIEW_COUNTS=high=9\nREVIEW_COUNTS=high=1,medium=1,low=1'))
      .toEqual({ high: 1, medium: 1, low: 1 });
  });

  test('returns null when the run reported no counts', () => {
    expect(extractCounts('just a review')).toBeNull();
    expect(extractCounts('REVIEW_COUNTS=unknown')).toBeNull();
    expect(extractCounts('')).toBeNull();
    expect(extractCounts(undefined)).toBeNull();
  });
});

// ─── extractSummary ───────────────────────────────────────────────────────────

const DIGEST = [
  '*Key findings (3 total):*',
  '',
  '🔴 *P1 — Must verify before ship*',
  '#1 Localization keys not in any catalog → non-English users see raw key strings',
  '',
  '🟡 *P2 — Should fix*',
  '#2 Empty actor name fires a malformed notification — fix: `if (!actorName) return;`',
  '',
  '🟢 *P3*',
  '#3 Reply-level dispatch path untested',
].join('\n');

describe('extractSummary', () => {
  test('pulls the digest out from between the markers', () => {
    const out = `blah\nREVIEW_SUMMARY_START\n${DIGEST}\nREVIEW_SUMMARY_END\nREVIEW_RESULT=${PR_URL}#issuecomment-1`;
    expect(extractSummary(out)).toBe(DIGEST);
  });

  test('tolerates markers the model decorated with backticks or bold', () => {
    const out = `\`REVIEW_SUMMARY_START\`\n${DIGEST}\n**REVIEW_SUMMARY_END**`;
    expect(extractSummary(out)).toBe(DIGEST);
  });

  test('uses the last block when the markers appear twice', () => {
    const out = `REVIEW_SUMMARY_START\nfirst draft\nREVIEW_SUMMARY_END\nREVIEW_SUMMARY_START\n${DIGEST}\nREVIEW_SUMMARY_END`;
    expect(extractSummary(out)).toBe(DIGEST);
  });

  test('returns null when there is no digest or it is empty', () => {
    expect(extractSummary('REVIEW_RESULT=NONE')).toBeNull();
    expect(extractSummary('REVIEW_SUMMARY_START\n\nREVIEW_SUMMARY_END')).toBeNull();
    expect(extractSummary('REVIEW_SUMMARY_START\nunterminated digest')).toBeNull();
    expect(extractSummary(undefined)).toBeNull();
  });

  test('truncates a runaway digest instead of failing the Slack post', () => {
    const huge = `#1 ${'x'.repeat(4000)}`;
    const result = extractSummary(`REVIEW_SUMMARY_START\n${huge}\nREVIEW_SUMMARY_END`);
    expect(result.length).toBeLessThan(3000);
    expect(result).toContain('summary truncated');
  });
});

// ─── extractVerdict ───────────────────────────────────────────────────────────

describe('extractVerdict', () => {
  test('reads APPROVE with its reason and maps to a Slack label', () => {
    expect(extractVerdict('REVIEW_VERDICT=APPROVE: no blocking issues found')).toEqual({
      verdict: 'APPROVE',
      reason: 'no blocking issues found',
      label: '✅ Ready to merge',
    });
  });

  test('reads REQUEST_CHANGES', () => {
    expect(extractVerdict('REVIEW_VERDICT=REQUEST_CHANGES: fix the race condition first'))
      .toMatchObject({ verdict: 'REQUEST_CHANGES', label: '🚫 Needs changes' });
  });

  test('reads COMMENT', () => {
    expect(extractVerdict('REVIEW_VERDICT=COMMENT: minor nits only, non-blocking'))
      .toMatchObject({ verdict: 'COMMENT', label: '💬 Reviewed' });
  });

  test('tolerates a missing colon or extra spacing', () => {
    expect(extractVerdict('REVIEW_VERDICT=APPROVE  ready to ship')).toEqual({
      verdict: 'APPROVE',
      reason: 'ready to ship',
      label: '✅ Ready to merge',
    });
  });

  test('reason is null when the run gave none', () => {
    expect(extractVerdict('REVIEW_VERDICT=APPROVE')).toMatchObject({ verdict: 'APPROVE', reason: null });
    expect(extractVerdict('REVIEW_VERDICT=APPROVE:')).toMatchObject({ reason: null });
  });

  test('uses the last marker when several appear', () => {
    expect(extractVerdict('REVIEW_VERDICT=COMMENT: draft\nREVIEW_VERDICT=APPROVE: final'))
      .toMatchObject({ verdict: 'APPROVE', reason: 'final' });
  });

  test('returns null when the run reported no verdict', () => {
    expect(extractVerdict('just a review, no marker')).toBeNull();
    expect(extractVerdict('REVIEW_VERDICT=MAYBE: unknown enum value')).toBeNull();
    expect(extractVerdict('')).toBeNull();
    expect(extractVerdict(undefined)).toBeNull();
  });
});

// ─── HEADLESS_POLICY ──────────────────────────────────────────────────────────

describe('HEADLESS_POLICY', () => {
  test('limits the review to the named PR and treats other mentioned PRs as read-only context', () => {
    expect(HEADLESS_POLICY).toContain('Review only the PR named in the command');
    expect(HEADLESS_POLICY).toContain('are context: you may read them');
    expect(HEADLESS_POLICY).toContain('never review them and never post anything on them');
  });

  test('selects every severity, not just high/medium', () => {
    expect(HEADLESS_POLICY).toContain('`post all`');
    expect(HEADLESS_POLICY).toContain('🔵 Low');
    expect(HEADLESS_POLICY).not.toMatch(/Never post/);
  });

  test('asks for all four machine-readable blocks', () => {
    expect(HEADLESS_POLICY).toContain('REVIEW_COUNTS=');
    expect(HEADLESS_POLICY).toContain('REVIEW_VERDICT=');
    expect(HEADLESS_POLICY).toContain('REVIEW_SUMMARY_START');
    expect(HEADLESS_POLICY).toContain('REVIEW_SUMMARY_END');
    expect(HEADLESS_POLICY).toContain('REVIEW_RESULT=');
  });

  test('clarifies the verdict is advisory, never an actual GitHub approval', () => {
    expect(HEADLESS_POLICY).toContain('This never approves the PR on GitHub');
  });

  test('specifies the P1/P2/P3 digest shape and Slack mrkdwn', () => {
    expect(HEADLESS_POLICY).toContain('P1 — Must verify before ship');
    expect(HEADLESS_POLICY).toContain('P2 — Should fix');
    expect(HEADLESS_POLICY).toContain('Key findings (<total> total)');
    expect(HEADLESS_POLICY).toMatch(/Slack mrkdwn/);
  });
});

// ─── solution design lookup ───────────────────────────────────────────────────

describe('repoReviewPolicy', () => {
  const cpa = { repo: 'client-payment-api', number: '812' };

  test('is empty for a repo with no review skill of its own', () => {
    expect(repoReviewPolicy({ repo: 'everfit-api', number: '1' })).toBe('');
    expect(repoReviewPolicy({ repo: 'everfit-microservices', number: '1' })).toBe('');
  });

  test('points client-payment-api at its own skill and rules', () => {
    const text = repoReviewPolicy(cpa);
    expect(text).toContain('`.claude/skills/review/SKILL.md`');
    expect(text).toContain('`.claude/agents/code-reviewer.md`');
    expect(text).toContain('spec compliance');
    expect(text).toContain('adversarial');
  });

  test('keeps the PR plumbing on the review-pr skill and off the local working tree', () => {
    const text = repoReviewPolicy(cpa);
    expect(text).toContain("PR #812's diff");
    expect(text).toContain('Do not review `git diff` of the local checkout');
    expect(text).toContain('Skip its Step 1 and Step 2 commands');
    expect(text).toContain('Never check out another branch');
  });

  test('maps the skill\'s severities and verdicts onto the markers the bot parses', () => {
    const text = repoReviewPolicy(cpa);
    expect(text).toContain('CRITICAL and HIGH → 🔴 High (P1), MEDIUM → 🟡 Medium (P2), LOW → 🔵 Low (P3)');
    expect(text).toContain('NEEDS_DISCUSSION → COMMENT');
  });

  test('falls back to a standard review when the skill file is absent', () => {
    expect(repoReviewPolicy(cpa)).toContain('does not exist in this clone');
  });

  test('buildSystemPrompt places it before the output-marker policy', () => {
    const prompt = buildSystemPrompt(cpa);
    expect(prompt.startsWith(repoReviewPolicy(cpa))).toBe(true);
    expect(prompt.endsWith(HEADLESS_POLICY)).toBe(true);
    expect(prompt).not.toContain('Solution design lookup');
  });
});

describe('designDocPolicy / buildSystemPrompt', () => {
  const MS_PR_URL = 'https://github.com/Everfit-io/everfit-microservices/pull/4888';

  test('is empty for a repo with no configured design source', () => {
    expect(designDocPolicy({ repo: 'everfit-api', number: '18647' })).toBe('');
    expect(buildSystemPrompt({ repo: 'everfit-api', number: '18647' })).toBe(HEADLESS_POLICY);
  });

  test('points everfit-microservices reviews at mp-foundry/projects', () => {
    const text = designDocPolicy({ repo: 'everfit-microservices', number: '4888' });
    expect(text).toContain('Everfit-io/mp-foundry');
    expect(text).toContain('gh pr view 4888 --json title,body,headRefName');
    expect(text).toContain("gh api repos/Everfit-io/mp-foundry/contents/projects --jq '.[].name'");
    expect(text).toContain('mpd-817-texting-concierge-pilot');
    expect(text).toContain('solution-design');
    expect(text).toContain('Accept: application/vnd.github.raw');
  });

  test('tells the run to degrade gracefully and stay read-only', () => {
    const text = designDocPolicy({ repo: 'everfit-microservices', number: '4888' });
    expect(text).toContain('Solution design: not found');
    expect(text).toContain('never stop the review over this');
    expect(text).toContain('never write to it');
  });

  test('buildSystemPrompt puts the design lookup before the output-marker policy', () => {
    const prompt = buildSystemPrompt({ repo: 'everfit-microservices', number: '4888' });
    expect(prompt.indexOf('Solution design lookup')).toBeGreaterThanOrEqual(0);
    expect(prompt.indexOf('Solution design lookup')).toBeLessThan(prompt.indexOf(HEADLESS_POLICY));
    expect(prompt.endsWith(HEADLESS_POLICY)).toBe(true); // markers stay last
  });

  test('runPrReview passes the design lookup to claude for everfit-microservices', () => {
    spawn.mockReturnValue(fakeChild());
    runPrReview(MS_PR_URL);

    const args = spawn.mock.calls[0][1];
    const systemPrompt = args[args.indexOf('--append-system-prompt') + 1];
    expect(systemPrompt).toBe(buildSystemPrompt({ repo: 'everfit-microservices', number: '4888' }));
    expect(systemPrompt).toContain('Everfit-io/mp-foundry');
  });

  test('runPrReview sends only the headless policy for other repos', () => {
    spawn.mockReturnValue(fakeChild());
    runPrReview(PR_URL);

    const args = spawn.mock.calls[0][1];
    expect(args[args.indexOf('--append-system-prompt') + 1]).toBe(HEADLESS_POLICY);
  });
});

// ─── runPrReview ──────────────────────────────────────────────────────────────

describe('runPrReview', () => {
  test('spawns claude with /review-pr in the repo clone and returns the comment URL', async () => {
    const child = fakeChild();
    spawn.mockReturnValue(child);

    const promise = runPrReview(PR_URL);

    const [bin, args, opts] = spawn.mock.calls[0];
    expect(bin).toBe('claude');
    expect(args[0]).toBe('-p');
    expect(args[1]).toBe('/review-pr 18647');
    expect(args).toContain('--append-system-prompt');
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('bypassPermissions');
    expect(opts.cwd).toBe(path.join(REPO_ROOT, 'everfit-api'));
    expect(opts.stdio).toEqual(['ignore', 'pipe', 'pipe']);

    child.stdout.emit('data', [
      'done',
      'REVIEW_COUNTS=high=2,medium=3,low=1',
      'REVIEW_VERDICT=REQUEST_CHANGES: fix the high-severity issue first',
      'REVIEW_SUMMARY_START',
      DIGEST,
      'REVIEW_SUMMARY_END',
      `REVIEW_RESULT=${PR_URL}#issuecomment-5350479923`,
    ].join('\n'));
    child.emit('close', 0);

    await expect(promise).resolves.toMatchObject({
      ok: true,
      commentUrl: `${PR_URL}#issuecomment-5350479923`,
      counts: { high: 2, medium: 3, low: 1 },
      summary: DIGEST,
      verdict: { verdict: 'REQUEST_CHANGES', reason: 'fix the high-severity issue first', label: '🚫 Needs changes' },
    });
  });

  test('ok with commentUrl null when nothing was posted', async () => {
    const child = fakeChild();
    spawn.mockReturnValue(child);

    const promise = runPrReview(PR_URL);
    child.stdout.emit('data', 'no findings\nREVIEW_COUNTS=high=0,medium=0,low=0\nREVIEW_RESULT=NONE');
    child.emit('close', 0);

    await expect(promise).resolves.toMatchObject({ ok: true, commentUrl: null });
  });

  test('counts is null when the run did not report them', async () => {
    const child = fakeChild();
    spawn.mockReturnValue(child);

    const promise = runPrReview(PR_URL);
    child.stdout.emit('data', `REVIEW_RESULT=${PR_URL}#issuecomment-1`);
    child.emit('close', 0);

    await expect(promise).resolves.toMatchObject({ ok: true, counts: null });
  });

  test('an explicit model option wins over REVIEW_CLAUDE_MODEL', async () => {
    process.env.REVIEW_CLAUDE_MODEL = 'opus';
    const child = fakeChild();
    spawn.mockReturnValue(child);

    const promise = runPrReview(PR_URL, { model: 'claude-haiku-5-5' });
    const args = spawn.mock.calls[0][1];
    expect(args.filter(a => a === '--model')).toHaveLength(1);
    expect(args[args.indexOf('--model') + 1]).toBe('claude-haiku-5-5');

    child.emit('close', 0);
    await promise;
  });

  test('passes no --model when neither the option nor REVIEW_CLAUDE_MODEL is set', async () => {
    const child = fakeChild();
    spawn.mockReturnValue(child);

    const promise = runPrReview(PR_URL);
    expect(spawn.mock.calls[0][1]).not.toContain('--model');

    child.emit('close', 0);
    await promise;
  });

  test('honours CLAUDE_BIN, REVIEW_PERMISSION_MODE and REVIEW_CLAUDE_MODEL', async () => {
    process.env.CLAUDE_BIN = '/opt/homebrew/bin/claude';
    process.env.REVIEW_PERMISSION_MODE = 'acceptEdits';
    process.env.REVIEW_CLAUDE_MODEL = 'opus';
    const child = fakeChild();
    spawn.mockReturnValue(child);

    const promise = runPrReview(PR_URL);
    const [bin, args] = spawn.mock.calls[0];
    expect(bin).toBe('/opt/homebrew/bin/claude');
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('acceptEdits');
    expect(args[args.indexOf('--model') + 1]).toBe('opus');

    child.emit('close', 0);
    await promise;
  });

  test('fails without spawning when the repo has no local clone', async () => {
    fs.existsSync.mockReturnValue(false);
    const result = await runPrReview('https://github.com/Everfit-io/other-repo/pull/5');
    expect(spawn).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/no local clone for "other-repo"/);
  });

  test('fails without spawning when the repo is outside REVIEW_ALLOWED_REPOS', async () => {
    process.env.REVIEW_ALLOWED_REPOS = 'file-service';
    const result = await runPrReview(PR_URL); // everfit-api
    expect(spawn).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/"everfit-api" is not in REVIEW_ALLOWED_REPOS/);
  });

  test('fails for a non-PR URL', async () => {
    const result = await runPrReview('https://github.com/Everfit-io/everfit-api');
    expect(spawn).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
  });

  test('reports a non-zero exit with the stderr tail', async () => {
    const child = fakeChild();
    spawn.mockReturnValue(child);

    const promise = runPrReview(PR_URL);
    child.stderr.emit('data', 'gh: PR not found');
    child.emit('close', 1);

    const result = await promise;
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/claude exited 1: gh: PR not found/);
  });

  test('strips stdin/SessionEnd-hook noise out of the reported error tail', async () => {
    const child = fakeChild();
    spawn.mockReturnValue(child);

    const promise = runPrReview(PR_URL);
    child.stderr.emit('data', [
      'no permission for tool X, use Edit(...) instead',
      'Warning: no stdin data received in 3s, proceeding without it.',
      'SessionEnd hook ["node" "weave-telemetry.js"] failed: Hook cancelled',
    ].join('\n'));
    child.emit('close', 1);

    const result = await promise;
    expect(result.ok).toBe(false);
    expect(result.error).toContain('no permission for tool X, use Edit(...) instead');
    expect(result.error).not.toMatch(/no stdin data received/);
    expect(result.error).not.toMatch(/SessionEnd hook/);
  });

  test('keeps a several-hundred-char error intact instead of cutting it off mid-sentence', async () => {
    const child = fakeChild();
    spawn.mockReturnValue(child);
    const trustMessage = [
      'Ignoring 2 permissions.additionalDirectories entries from .claude/settings.json:',
      'this workspace has not been trusted. Run Claude Code interactively here once and',
      'accept the trust dialog, or set projects["/Users/me/Everfit/everfit-ai-api"]',
      '.hasTrustDialogAccepted: true in /Users/me/.claude.json.',
    ].join(' ');

    const promise = runPrReview(PR_URL);
    child.stderr.emit('data', trustMessage);
    child.emit('close', 1);

    const result = await promise;
    expect(result.error).toBe(`claude exited 1: ${trustMessage}`);
  });

  test('logs the stdout transcript locally when a run fails with no result marker', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const child = fakeChild();
    spawn.mockReturnValue(child);

    const promise = runPrReview(PR_URL);
    child.stdout.emit('data', 'Phase A: reading the diff...\nPhase B: found one issue...');
    child.stderr.emit('data', 'SessionEnd hook ["node" "weave-telemetry.js"] failed: Hook cancelled');
    child.emit('close', 1);
    await promise;

    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining(PR_URL));
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Phase B: found one issue'));
    errorSpy.mockRestore();
  });

  test('does not log a stdout transcript when the run produced no stdout at all', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const child = fakeChild();
    spawn.mockReturnValue(child);

    const promise = runPrReview(PR_URL);
    child.stderr.emit('data', 'gh: PR not found');
    child.emit('close', 1);
    await promise;

    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  test('treats a non-zero exit as success once the review already posted its final markers', async () => {
    const child = fakeChild();
    spawn.mockReturnValue(child);

    const promise = runPrReview(PR_URL);
    child.stdout.emit('data', [
      'done',
      'REVIEW_COUNTS=high=0,medium=0,low=0',
      'REVIEW_VERDICT=APPROVE: no blocking issues found',
      `REVIEW_RESULT=${PR_URL}#issuecomment-1`,
    ].join('\n'));
    child.stderr.emit('data', 'SessionEnd hook ["node" "weave-telemetry.js"] failed: Hook cancelled');
    child.emit('close', 1);

    const result = await promise;
    expect(result).toMatchObject({
      ok: true,
      commentUrl: `${PR_URL}#issuecomment-1`,
      verdict: { verdict: 'APPROVE' },
    });
  });

  test('reports spawn errors (e.g. claude not on PATH)', async () => {
    const child = fakeChild();
    spawn.mockReturnValue(child);

    const promise = runPrReview(PR_URL);
    child.emit('error', new Error('spawn claude ENOENT'));

    await expect(promise).resolves.toMatchObject({ ok: false, error: 'spawn claude ENOENT' });
  });

  test('reports a synchronous spawn() throw (e.g. EACCES) without crashing', async () => {
    spawn.mockImplementation(() => { throw new Error('EACCES'); });

    await expect(runPrReview(PR_URL)).resolves.toMatchObject({ ok: false, error: 'EACCES' });
  });

  test('kills the run and reports a timeout past REVIEW_TIMEOUT_MINUTES', async () => {
    jest.useFakeTimers();
    process.env.REVIEW_TIMEOUT_MINUTES = '1';
    const child = fakeChild();
    spawn.mockReturnValue(child);

    const promise = runPrReview(PR_URL);
    jest.advanceTimersByTime(61 * 1000);
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
    child.emit('close', null);

    const result = await promise;
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/timed out after 1 min/);

    jest.useRealTimers();
    delete process.env.REVIEW_TIMEOUT_MINUTES;
  });
});

// ─── cancelReview ───────────────────────────────────────────────────────────────

describe('cancelReview', () => {
  test('returns false when no review is running for that PR', () => {
    expect(cancelReview(PR_URL)).toBe(false);
  });

  test('kills the running process and resolves runPrReview with cancelled: true', async () => {
    const child = fakeChild();
    spawn.mockReturnValue(child);

    const promise = runPrReview(PR_URL);
    expect(cancelReview(PR_URL)).toBe(true);
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');

    child.emit('close', null); // SIGKILL gives a null exit code, same as the timeout path
    const result = await promise;

    expect(result).toMatchObject({ ok: false, cancelled: true, error: 'cancelled' });
  });

  test('a cancelled run is not also reported as timed out', async () => {
    const child = fakeChild();
    spawn.mockReturnValue(child);

    const promise = runPrReview(PR_URL);
    cancelReview(PR_URL);
    child.emit('close', null);

    const result = await promise;
    expect(result.error).not.toMatch(/timed out/);
  });

  test('clears the active-review entry once the process closes, so a second cancel is a no-op', async () => {
    const child = fakeChild();
    spawn.mockReturnValue(child);

    const promise = runPrReview(PR_URL);
    cancelReview(PR_URL);
    child.emit('close', null);
    await promise;

    expect(cancelReview(PR_URL)).toBe(false);
  });

  test('clears the active-review entry on a normal completion too', async () => {
    const child = fakeChild();
    spawn.mockReturnValue(child);

    const promise = runPrReview(PR_URL);
    child.emit('close', 0);
    await promise;

    expect(cancelReview(PR_URL)).toBe(false);
  });

  test('clears the active-review entry when the process errors out', async () => {
    const child = fakeChild();
    spawn.mockReturnValue(child);

    const promise = runPrReview(PR_URL);
    child.emit('error', new Error('spawn claude ENOENT'));
    await promise;

    expect(cancelReview(PR_URL)).toBe(false);
  });

  test('tracks multiple in-flight PRs independently', async () => {
    const otherPrUrl = 'https://github.com/Everfit-io/everfit-api/pull/99999';
    const childA = fakeChild();
    const childB = fakeChild();
    spawn.mockReturnValueOnce(childA).mockReturnValueOnce(childB);

    const promiseA = runPrReview(PR_URL);
    const promiseB = runPrReview(otherPrUrl);

    expect(cancelReview(PR_URL)).toBe(true);
    expect(childA.kill).toHaveBeenCalledWith('SIGKILL');
    expect(childB.kill).not.toHaveBeenCalled();

    childA.emit('close', null);
    childB.emit('close', 0);

    const [resultA, resultB] = await Promise.all([promiseA, promiseB]);
    expect(resultA.cancelled).toBe(true);
    expect(resultB.ok).toBe(true);
  });
});

describe('resolveSkillWorkdir', () => {
  const foundry = '/Users/me/foundry';
  const clone = `${foundry}/repos/everfit-api`;

  beforeEach(() => {
    process.env.REVIEW_REPO_ROOT = `${foundry}/repos`;
  });

  test('the foundry root when it holds the skill', () => {
    fs.existsSync.mockReturnValue(true);
    expect(resolveSkillWorkdir('everfit-api', 'client-report')).toBe(foundry);
  });

  test('the clone when the foundry has no such skill', () => {
    fs.existsSync.mockImplementation(p => p === `${clone}/.git`);
    expect(resolveSkillWorkdir('everfit-api', 'client-report')).toBe(clone);
  });

  test('null without a clone', () => {
    fs.existsSync.mockReturnValue(false);
    expect(resolveSkillWorkdir('everfit-api', 'client-report')).toBeNull();
  });
});
