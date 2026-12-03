#!/usr/bin/env node
/* global process */
// Report a merged fix to the agent progress board (Slice 69): the shipping step runs this after a merge.
//
// Usage: node report-fix.mjs <pull request url>
// Reads the PR with `gh pr view` (its mergedAt, title and description). A description line `Fix for: <value>[, <value>]`
// (one or more lines) makes it a fix; each value is a finding card key (`<project>/finding-<detector>-<hash>`) or a
// process key (`slice/review`). With no such line, or a PR that is not merged, nothing is sent and it exits 0.
// The fix time is GitHub's `mergedAt`, never the time this runs. The fix's key is made from the PR address
// (`<owner>/<repo>/pull-<number>`), so a second run reports the same fix.
//
// Fails open, like report-progress.mjs (same address and token, same 3 s timeout): any problem is one stderr line and exit 0.
// The `gh` command is `AGENT_BOARD_GH` when set, else `gh`.
import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { callTool, resolveConfig } from './report-progress.mjs';

export const GH_VARIABLE = 'AGENT_BOARD_GH';
export const GH_TIMEOUT_MS = 15_000;
export const TARGETS_MAX = 10; // the board's limit (src/domain/impact.ts MAX_FIX_TARGETS)
export const PROCESS_MAX = 80;
export const TITLE_MAX = 300; // the board's label limit (src/mcp/schemas.ts MAX_LABEL): a longer title would refuse the whole fix
const PR_ADDRESS = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)\/?$/;
const FIX_LINE = /^[ \t>*-]*Fix for:[ \t]*(.+?)[ \t]*$/gim;
const FINDING_KEY = /^[^/\s]+\/finding-[a-z0-9-]+$/;
const PROCESS_KEY = /^[a-z0-9]+(?:[-_][a-z0-9]+)*(?:\/[a-z0-9]+(?:[-_][a-z0-9]+)*)*$/;

// The fix's key from the PR address, or null when the address is not a GitHub pull request.
export function fixKeyOf(address) {
  const found = PR_ADDRESS.exec(String(address).trim());
  return found ? `${found[1]}/${found[2]}/pull-${found[3]}` : null;
}

// The targets named by the `Fix for:` lines of a description, in order, each once: { finding_key } or { process }.
// A value that is neither shape is returned in `skipped`, so the caller can say so.
export function targetsOf(description) {
  const targets = [];
  const skipped = [];
  const seen = new Set();
  for (const line of String(description || '').matchAll(FIX_LINE)) {
    for (const value of line[1].split(',').map((part) => part.trim().replace(/^`|`$/g, '')).filter(Boolean)) {
      const target = targetOf(value);
      if (!target) skipped.push(value);
      else if (!seen.has(value)) { seen.add(value); targets.push(target); }
    }
  }
  return { targets: targets.slice(0, TARGETS_MAX), skipped };
}

// A placeholder a description may carry ("Fix for: none") looks like a one-word process key but names no process.
const PLACEHOLDERS = new Set(['none', 'nil', 'null', 'na', 'tbd', 'todo', 'unknown', 'other']);

function targetOf(value) {
  if (PLACEHOLDERS.has(value.toLowerCase())) return null;
  if (FINDING_KEY.test(value)) return { finding_key: value };
  // A process key holds at least one "/" like the board's keys (slice/implement); a bare word such as `login` is no process.
  if (value.includes('/') && value.length <= PROCESS_MAX && PROCESS_KEY.test(value)) return { process: value };
  return null;
}

// What `gh pr view --json ...` printed, as { merged_at, title, link, body } or null when it is not a merged PR.
export function pullOf(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!data || typeof data.mergedAt !== 'string' || !data.mergedAt || typeof data.title !== 'string') return null;
  return { merged_at: data.mergedAt, title: data.title, link: typeof data.url === 'string' ? data.url : '', body: typeof data.body === 'string' ? data.body : '' };
}

// The real `gh`: resolves with its stdout, rejects with its error.
export function runGh(args, env = process.env) {
  return new Promise((resolve, reject) => {
    execFile(env[GH_VARIABLE] || 'gh', args, { timeout: GH_TIMEOUT_MS, windowsHide: true }, (error, stdout) => (error ? reject(error) : resolve(String(stdout))));
  });
}

async function readPull(address, gh, env) {
  try {
    return pullOf(await gh(['pr', 'view', address, '--json', 'mergedAt,title,body,url'], env));
  } catch (error) {
    process.stderr.write(`report-fix: could not read the pull request (${error && error.name}), nothing sent\n`);
    return null;
  }
}

export async function main(argv, env = process.env, deps = {}) {
  const address = String(argv[0] || '').trim();
  const key = fixKeyOf(address);
  if (!key) return process.stderr.write('report-fix: give the pull request address (https://github.com/<owner>/<repo>/pull/<n>), nothing sent\n');
  const config = resolveConfig(env);
  if (!config) return;
  const pull = await readPull(address, deps.gh || runGh, env);
  if (!pull) return process.stderr.write('report-fix: not a merged pull request, nothing sent\n');
  const { targets, skipped } = targetsOf(pull.body);
  for (const value of skipped) process.stderr.write(`report-fix: "${value}" is neither a finding key nor a process key, left out\n`);
  if (targets.length === 0) return process.stderr.write('report-fix: no "Fix for:" line in the description, nothing sent\n');
  const outcome = await callTool(config, 'report_fix', { key, merged_at: pull.merged_at, link: pull.link || address, title: pull.title.slice(0, TITLE_MAX), targets }, { fetchImpl: deps.fetchImpl });
  if (!outcome.ok) process.stderr.write(`report-fix: report_fix skipped (${outcome.error})\n`);
}

function isInvokedDirectly() {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isInvokedDirectly()) {
  for (const event of ['uncaughtException', 'unhandledRejection']) process.on(event, () => { process.exitCode = 0; }); // fail open: a late socket error must not turn the exit code non-zero (Slice 83)
  main(process.argv.slice(2))
    .catch((error) => process.stderr.write(`report-fix: skipped (${error && error.name})\n`))
    .finally(() => {
      process.exitCode = 0; // Slice 83: no process.exit after a fetch (libuv assertion under load on Windows); let the loop drain
    });
}
