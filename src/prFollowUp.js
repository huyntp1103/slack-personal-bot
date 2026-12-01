'use strict';

const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');
const { parsePrUrl, resolveRepoPath } = require('./review');

const execFileAsync = promisify(execFile);

const SKILL_PATH = path.join('.claude', 'skills', 'ship-pr', 'SKILL.md');
const SUMMARY_START = 'FOLLOWUP_SUMMARY_START';
const SUMMARY_END = 'FOLLOWUP_SUMMARY_END';
const MAX_ERROR_TAIL_CHARS = 2000;
const MAX_SUMMARY_CHARS = 2800;

// Running processes by PR URL, so the run can be killed if needed.
const activeRuns = new Map();

/**
 * The skill's follow-up mode has a confirm gate and expects an interactive user.
 * The reaction itself is my go-ahead, so the headless run skips the gate.
 */
const HEADLESS_POLICY = [
  'You are running non-interactively from a Slack bot. No human can answer questions or confirm anything — never stop to ask.',
  'Run the ship-pr skill in FOLLOW-UP mode on the open PR of the current branch: read the PR\'s new review comments, decide fix / not-fix / answer for each, code the fixes with unit tests, update the PR, and reply to every handled comment as the skill describes.',
  'The owner has already confirmed every Confirm gate in advance (triage table, commit message, amend, force-push with lease, replies): skip them, use your own best judgement, and proceed. Never merge, approve, resolve threads or react.',
  'Only the files you edit in this run belong in the commit. Stay within the PR\'s scope: a comment that would widen it is a not-fix with an offer to do it in a follow-up.',
  `End your final reply with a short summary for the team thread in English, Slack mrkdwn (*bold*, \`code\`, never markdown \`**\`), max ~8 lines, between a ${SUMMARY_START} line and a ${SUMMARY_END} line, nothing after it:`,
  '',
  SUMMARY_START,
  '*Fixed:* <one bullet per comment you fixed — what changed, with the commit sha>',
  '*Not changed:* <one bullet per comment you declined or answered — the reason in a few words>',
  '*Commit:* <short sha, or "none" when nothing changed>',
  SUMMARY_END,
  'If there were no new comments, put exactly `No new review comments.` between the markers.',
].join('\n');

/** The summary between the markers, truncated; null when absent. */
function extractFollowUpSummary(output) {
  const text = String(output || '');
  const start = text.lastIndexOf(SUMMARY_START);
  if (start === -1) return null;
  const from = start + SUMMARY_START.length;
  const end = text.indexOf(SUMMARY_END, from);
  const body = text.slice(from, end === -1 ? undefined : end).trim();
  if (!body) return null;
  return body.length > MAX_SUMMARY_CHARS ? `${body.slice(0, MAX_SUMMARY_CHARS).trimEnd()}\n_…truncated_` : body;
}

/** Why a follow-up can't run for this PR, or null. Checked before announcing anything. */
function followUpSkipReason(prUrl) {
  const pr = parsePrUrl(prUrl);
  if (!pr) return `not a GitHub PR URL: ${prUrl}`;
  if (!resolveRepoPath(pr.repo)) {
    return `no local clone for "${pr.repo}" (REVIEW_REPO_ROOT=${process.env.REVIEW_REPO_ROOT || 'unset'})`;
  }
  return null;
}

async function git(cwd, args) {
  return execFileAsync('git', args, { cwd, maxBuffer: 10 * 1024 * 1024 });
}

const errorText = err => (err.stderr || err.message || '').toString().trim().slice(-500);

/**
 * The checkout that already has `branch` checked out — the clone itself or one
 * of its worktrees — or null. git refuses a second checkout of the same branch.
 */
async function findCheckout(repoPath, branch) {
  const { stdout } = await git(repoPath, ['worktree', 'list', '--porcelain']);
  for (const entry of String(stdout || '').split(/\n\s*\n/)) {
    const lines = entry.split('\n').map(l => l.trim());
    const dir = lines.find(l => l.startsWith('worktree '))?.slice('worktree '.length);
    if (dir && lines.includes(`branch refs/heads/${branch}`)) return dir;
  }
  return null;
}

/**
 * Runs in a checkout I already have of the PR branch. Only when it is safe to:
 * no uncommitted tracked changes (they'd end up mixed with the fixes) and no
 * local commits missing from origin (the force-push would ship them). Then it is
 * fast-forwarded to origin so the run starts from what the PR shows.
 */
async function useExistingCheckout(dir, headRef) {
  const where = `${headRef} is checked out at ${dir}`;
  const { stdout: dirty } = await git(dir, ['status', '--porcelain', '--untracked-files=no']);
  if (String(dirty || '').trim()) {
    return { ok: false, error: `${where} with uncommitted changes — commit or stash them there, then react again` };
  }
  const { stdout: ahead } = await git(dir, ['rev-list', '--count', `origin/${headRef}..HEAD`]);
  const count = Number(String(ahead || '').trim()) || 0;
  if (count > 0) {
    return { ok: false, error: `${where} with ${count} commit(s) not on origin — push or drop them there, then react again` };
  }
  try {
    await git(dir, ['merge', '--ff-only', `origin/${headRef}`]);
  } catch (err) {
    return { ok: false, error: `couldn't fast-forward ${headRef} at ${dir} to origin/${headRef}: ${errorText(err)}` };
  }
  return { ok: true, dir, temporary: false };
}

/**
 * Gets a checkout of the PR branch to run in. Normally a temporary worktree, so
 * the clone I work in is never touched; when the branch is already checked out
 * (in the clone or in one of my worktrees) git won't check it out twice, so that
 * checkout is used instead. Resolves `{ ok, dir, temporary }` or `{ ok: false, error }`.
 */
async function prepareCheckout(repoPath, pr, headRef) {
  const dir = path.join(os.tmpdir(), 'pr-followup', `${pr.repo}-${pr.number}`);
  try {
    if (fs.existsSync(dir)) {
      await git(repoPath, ['worktree', 'remove', '--force', dir]).catch(() => fs.rmSync(dir, { recursive: true, force: true }));
    }
    // Forget worktrees whose folder is gone, so they don't count as "checked out".
    await git(repoPath, ['worktree', 'prune']).catch(() => {});
    await git(repoPath, ['fetch', 'origin', headRef]);

    const existing = await findCheckout(repoPath, headRef);
    if (existing) {
      console.log(`[FollowUp] ${headRef} is already checked out at ${existing} — running there`);
      return await useExistingCheckout(existing, headRef);
    }

    fs.mkdirSync(path.dirname(dir), { recursive: true });
    await git(repoPath, ['worktree', 'add', '-B', headRef, dir, `origin/${headRef}`]);
    await git(dir, ['branch', '--set-upstream-to', `origin/${headRef}`]).catch(() => {});
    const modules = path.join(repoPath, 'node_modules');
    if (fs.existsSync(modules)) fs.symlinkSync(modules, path.join(dir, 'node_modules'), 'dir');
    return { ok: true, dir, temporary: true };
  } catch (err) {
    return { ok: false, error: `couldn't check out ${headRef}: ${errorText(err)}` };
  }
}

async function removeWorktree(repoPath, dir) {
  try {
    await git(repoPath, ['worktree', 'remove', '--force', dir]);
  } catch (err) {
    console.log(`[FollowUp] couldn't remove worktree ${dir}: ${err.message}`);
  }
}

/**
 * Runs `claude -p "/ship-pr <ticket> follow-up"` on the PR's branch. Resolves
 * (never rejects) so the Slack handler can always report an outcome.
 *
 * @param {string} prUrl
 * @param {{headRef: string, ticket?: string|null, model?: string}} opts
 * @returns {Promise<{ok: boolean, summary?: string|null, output?: string, error?: string}>}
 */
async function runPrFollowUp(prUrl, { headRef, ticket, model } = {}) {
  const pr = parsePrUrl(prUrl);
  const skip = followUpSkipReason(prUrl);
  if (skip) return { ok: false, error: skip };
  if (!headRef) return { ok: false, error: 'could not read the PR head branch from GitHub' };

  const repoPath = resolveRepoPath(pr.repo);
  const wt = await prepareCheckout(repoPath, pr, headRef);
  if (!wt.ok) return wt;

  let borrowedSkill = null;
  try {
    if (!fs.existsSync(path.join(wt.dir, SKILL_PATH))) {
      // An older PR branch predates the skill — borrow the clone's copy. It stays
      // untracked (ship-pr only commits files it edited) and is removed afterwards.
      const skillDir = path.dirname(SKILL_PATH);
      const source = path.join(repoPath, skillDir);
      if (!fs.existsSync(path.join(repoPath, SKILL_PATH))) {
        return { ok: false, error: `ship-pr skill not found in ${pr.repo}@${headRef} or in the clone's checked-out branch (${SKILL_PATH})` };
      }
      borrowedSkill = path.join(wt.dir, skillDir);
      fs.cpSync(source, borrowedSkill, { recursive: true });
    }
    return await spawnClaude(prUrl, wt.dir, ticket, model);
  } finally {
    if (wt.temporary) {
      await removeWorktree(repoPath, wt.dir);
    } else if (borrowedSkill) {
      // My own checkout: take back the copy so it doesn't linger as untracked files.
      try { fs.rmSync(borrowedSkill, { recursive: true, force: true }); } catch (err) {
        console.log(`[FollowUp] couldn't remove borrowed skill ${borrowedSkill}: ${err.message}`);
      }
    }
  }
}

function spawnClaude(prUrl, cwd, ticket, model) {
  const bin = process.env.CLAUDE_BIN || 'claude';
  const args = [
    '-p', `/ship-pr ${ticket ? `${ticket} ` : ''}follow-up`,
    '--append-system-prompt', HEADLESS_POLICY,
    '--permission-mode', process.env.REVIEW_PERMISSION_MODE || 'bypassPermissions',
  ];
  const useModel = model || process.env.REVIEW_CLAUDE_MODEL;
  if (useModel) args.push('--model', useModel);

  const timeoutMinutes = Number(process.env.REVIEW_TIMEOUT_MINUTES ?? 30);
  console.log(`[FollowUp] running \`${bin} -p "${args[1]}"\` in ${cwd}`);

  return new Promise(resolve => {
    let child;
    try {
      child = spawn(bin, args, { cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      return resolve({ ok: false, error: err.message });
    }

    let stdout = '';
    let stderr = '';
    let timedOut = false;
    activeRuns.set(prUrl, child);
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMinutes * 60 * 1000);
    const release = () => { if (activeRuns.get(prUrl) === child) activeRuns.delete(prUrl); };

    child.stdout.on('data', c => { stdout += c; });
    child.stderr.on('data', c => { stderr += c; });
    child.on('error', err => { clearTimeout(timer); release(); resolve({ ok: false, error: err.message }); });
    child.on('close', code => {
      clearTimeout(timer);
      release();
      if (timedOut) return resolve({ ok: false, error: `follow-up timed out after ${timeoutMinutes} min`, output: stdout });
      // Non-zero after the summary came from session teardown — keep the real output.
      if (code !== 0 && !stdout.includes(SUMMARY_END)) {
        const tail = (stderr || stdout).trim().slice(-MAX_ERROR_TAIL_CHARS);
        return resolve({ ok: false, error: `claude exited ${code}: ${tail}`, output: stdout });
      }
      resolve({ ok: true, summary: extractFollowUpSummary(stdout), output: stdout });
    });
  });
}

module.exports = { runPrFollowUp, followUpSkipReason, extractFollowUpSummary, HEADLESS_POLICY, SKILL_PATH };
