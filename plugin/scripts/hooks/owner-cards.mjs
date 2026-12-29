#!/usr/bin/env node
/* global process */
// UserPromptSubmit hook (Slice 87). Shows the agent the owner's open Needs-you cards of this project, so it can see
// that the owner's message answers one, and says what to do then. Plain stdout on exit 0 is added to the context.
// The board stays one-way: the hook only reads (list_open). Fails open: no output on any error, no board address,
// an orchestrator session or an empty list. The list is cached per session and project for CACHE_MS, a failure for FAIL_CACHE_MS.
// Input (stdin JSON): session_id, cwd, prompt.
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { callTool, isOrchestrator, projectSlug, resolveConfig, safeId, sameCard, stateRoot } from '../report-progress.mjs';
import { OWNER_CARDS_SUFFIX, clip, parseInput, readGoal, readStdinText, sessionIdOf, writeJson } from './hook-input.mjs';

export const CARD_LINES_MAX = 12;
export const CACHE_MS = 2 * 60 * 1000; // short, so a card raised or closed mid-session shows soon
export const FAIL_CACHE_MS = 60 * 1000; // a failed read is not retried for a minute, so a slow board costs one slow prompt a minute
export const CALL_TIMEOUT_MS = 1500; // under the hook's 5 s timeout, with git's own 2 s capped by projectSlug
const CACHE_SUFFIX = OWNER_CARDS_SUFFIX;
export const STALE_AFTER_MS = 120 * 60 * 1000; // the board's default heartbeat expiry (DEFAULT_STALE_AFTER_MINUTES); the plugin cannot read the server's config
export const SESSION_STALE_AFTER_MS = 15 * 60 * 1000; // twin of SESSION_STALE_AFTER_MINUTES in src/domain/stale.ts: a session card (agent "session") expires sooner
const SESSION_AGENT = 'session';
const LINE_TITLE_MAX = 100;
const DONE_STATUS = 'done';
const STALE_STATUS = 'stale';
const OWNER_STEP_KEY = /\/slice-[^/]+\/(?:check-[^/]+|owner|waiting)$/; // a doc-synced owner line, the one owner card per slice (Slice 519), a parked slice's waiting card
const WAITING_TYPE = 'waiting_for_me';

export const RULE_LINES = [
  "When the owner's message answers one of these cards (\"I did X\", \"the answer is Y\"), in the same turn: a card that exists only to ask the owner (a doc-synced owner card or a waiting card) is closed with mark_done (note the owner's words), and its line in the plan is marked done with the owner's words and the date (text only; a docs change).",
  'Your own running task card (only yours; other sessions\' cards are not listed and never yours to change) whose question was answered is not closed: send report_progress with needs_you null and keep working.',
  'A card that groups several owner lines (one per slice): mark_done only when every line on it is answered; otherwise edit the answered line, merge, and run the repo\'s doc sync so the list shrinks.',
  'Do the next step the answer unblocks yourself, in the same turn; never leave it for a later run. A step that needs the owner\'s own ask (store submission, push to main) is asked for in that same reply.',
  'The board is one-way: never ask the owner to press, reply or answer on the board.',
];

// A twin of the board's ownerBlockedSteps (src/domain/stepTypes.ts): steps are a tree, so look into children.
export function hasOwnerBlockedStep(steps) {
  return (Array.isArray(steps) ? steps : []).some((step) => step && ((step.state === 'blocked' && step.waits_on === 'owner') || hasOwnerBlockedStep(step.children)));
}

// The board hides a stale card and one whose heartbeat expired (isLiveCard); a doc-synced owner line has no live session behind it.
function isExpired(item, now) {
  if (item.status === STALE_STATUS) return true;
  const beat = typeof item.heartbeat_at === 'string' ? Date.parse(item.heartbeat_at) : NaN;
  const limit = item.agent === SESSION_AGENT ? SESSION_STALE_AFTER_MS : STALE_AFTER_MS;
  return Number.isFinite(beat) && now - beat > limit;
}

function isOwnerLine(item) {
  return item.type === WAITING_TYPE && OWNER_STEP_KEY.test(item.key);
}

function waitsOnOwner(item, now) {
  if (!item || typeof item.key !== 'string' || item.status === DONE_STATUS || item.status === STALE_STATUS) return false;
  if (isOwnerLine(item)) return true;
  if (isExpired(item, now)) return false;
  if (typeof item.needs_you === 'string' && item.needs_you.trim()) return true;
  return hasOwnerBlockedStep(item.steps);
}

function firstLineOf(text) {
  return typeof text === 'string' ? text.split('\n').map((line) => line.trim()).find(Boolean) || '' : '';
}

// One line per card: key, kind (decides mark_done or needs_you null), title, and for a doc-synced owner line where its plan line is.
export function cardLine(item) {
  const title = clip(typeof item.title === 'string' ? item.title : '', LINE_TITLE_MAX);
  const kind = item.type === WAITING_TYPE ? 'asks the owner only' : 'running task';
  const docSynced = isOwnerLine(item) || item.source === 'doc-sync';
  const match = clip(firstLineOf(item.details_md) || (typeof item.title === 'string' ? item.title : ''), LINE_TITLE_MAX);
  const where = docSynced ? ` (plan line: an \`[owner] **You:**\` line under that slice in docs/plan/unverified.md or the slice file; match text: "${match}")` : '';
  return `- ${item.key} [${kind}]: ${title}${where}`;
}

// A running task card belongs to one session: another session's is never listed (its question is that session's to clear).
// Owner-only cards (doc-synced owner lines, waiting items) stay listed for every session.
function isForThisSession(item, ownKey) {
  if (item.type === WAITING_TYPE || isOwnerLine(item) || item.source === 'doc-sync') return true;
  return Boolean(ownKey) && sameCard(item.key, ownKey); // the board lower-cases a new key's project; the goal keeps it as typed
}

export function linesOf(items, now = Date.now(), ownKey = '') {
  return (Array.isArray(items) ? items : []).filter((item) => waitsOnOwner(item, now) && isForThisSession(item, ownKey)).map(cardLine);
}

export function textFor(lines) {
  if (lines.length === 0) return '';
  const shown = lines.slice(0, CARD_LINES_MAX);
  const more = lines.length > shown.length ? [`(and ${lines.length - shown.length} more)`] : [];
  return ['Open Needs-you cards for this project on the agent board:', ...shown, ...more, ...RULE_LINES].join('\n');
}

function cacheFile(id, root) {
  const safe = safeId(id);
  return safe ? join(root, `${safe}${CACHE_SUFFIX}`) : '';
}

function readCache(id, project, root, now) {
  try {
    const value = JSON.parse(readFileSync(cacheFile(id, root), 'utf8'));
    const ttl = value && value.failed ? FAIL_CACHE_MS : CACHE_MS;
    if (value && value.project === project && Number.isFinite(value.at) && now - value.at >= 0 && now - value.at < ttl && Array.isArray(value.lines)) return value.lines;
  } catch { /* no cache */ }
  return null;
}

// The text to print for this prompt, '' when none. Never throws.
export async function handle(input, env = process.env, options = {}) {
  try {
    const id = sessionIdOf(input);
    const config = resolveConfig(env);
    if (!id || !config) return '';
    const root = options.root || stateRoot(env);
    const now = options.now ?? Date.now();
    if (isOrchestrator(id, { root, now })) return '';
    const project = projectSlug(typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd(), env);
    if (!project) return '';
    let lines = readCache(id, project, root, now);
    if (!lines) {
      const reply = await callTool(config, 'list_open', { project }, { timeoutMs: CALL_TIMEOUT_MS, ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}) });
      if (!reply.ok) {
        writeJson(cacheFile(id, root), { at: now, project, lines: [], failed: true });
        return '';
      }
      const goal = readGoal(id, root, now);
      lines = linesOf(reply.data, now, goal ? goal.key : '');
      writeJson(cacheFile(id, root), { at: now, project, lines });
    }
    return textFor(lines);
  } catch {
    return '';
  }
}

const invokedDirectly = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  process.exitCode = 0;
  const input = parseInput(readStdinText());
  handle(input)
    .then((out) => { if (out) process.stdout.write(out); })
    .catch(() => {})
    .finally(() => { process.exitCode = 0; });
}
