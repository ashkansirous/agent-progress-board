#!/usr/bin/env node
/* global process, fetch, AbortSignal */
// Report progress to an agent progress board (an MCP server; client guide: docs/clients.md in this repository).
// One plain HTTPS POST of a JSON-RPC `tools/call` per run.
//
// Fails open: a missing URL or token, a timeout, a refused connection, any HTTP or tool error
// is one stderr line and exit 0, so a board outage never blocks or fails the caller.
// The token is never printed, logged or written to a file.
//
// Usage: node report-progress.mjs [--tool report_progress|mark_done|ask_human]
//          (--key <key> | --slice <N>) [--project <slug>] [--type slice|problem|waiting_for_me|bug|unplanned]
//          [--status open|in_progress|blocked|done|stale] [--title ..] [--why ..] [--parent ..]
//          [--priority P0..P3] [--note ..] [--source hook|agent|human] [--link "Label|https://url"]...
//          [--details-file <path>] [--details "<text>"] [--parent-key <key>]
//          [--agent <kind>] [--model <name>] [--session <id>] [--outcome "<what the task delivers>"]
//          [--orchestrator]
//          [--steps "a|b|c" | --steps-file <path>] [--touches "<Touches line>"] [--touches-file <slice file>]
//          [--step-active "<label>" | --step-done "<label>"] [--step-skipped "<label>"]... [--under-step <id>]
//          [--started-at <ISO>] [--done-at <ISO>] [--step-process "<label>|<key>"]... [--counts "name=1,other=2"]
// Process keys and counts (Slice 55): a step in a steps file may carry `process` (lower-case words joined by "/", 80
// characters at most); an inline list gets keys from --step-process "<label>|<key>" (repeatable). --counts "findings=3,fixed=2"
// goes on the step --step-done names (else --step-active): up to 10 names /^[a-z][a-z0-9_]*$/ (40 characters), whole numbers
// 0 to 1,000,000. A bad key or count is dropped with one stderr line, as the board would drop it.
// --started-at / --done-at (Slice 32 C) send the real start / end of the step --step-active / --step-done names, for a
// late report; a real ISO date-time with a zone (an offset like +01:00 or +0100), not in the future (60 s of clock skew
// allowed), else one stderr line and the time is left out (the board then stamps its own). Routing: --done-at goes on the
// --step-done step only; --started-at goes on the --step-active step, or on the --step-done step when none is named.
// With --step-done and --done-at but no --started-at, the step that becomes active starts at that done time. A start after
// the end leaves both out. One call times only the steps it names: the other steps it flips to done keep the board's stamp,
// so a late correction is one call per step, oldest first. A list is needed too (--steps / --steps-file), else a stderr line.
// --under-step <id> sends the list as only that step's children (the board's `under_step`); a helper reports its own
// subtree with it. It is sent only together with a list.
// --orchestrator (Slice 41) sends nothing: it marks the session as an orchestrator (a wave runner, whose slices have
// their own cards) in `<state>/<session>.orchestrator.json`; from then on the hooks open no card for the session and
// send no reminder; a card the session reported earlier is closed at the next hook.
// Steps: --steps gives the labels inline (the first is active unless a step flag names one); --steps-file reads a
// JSON file `{ "agent": "..", "steps": [{ "label": "..", "note": "..", "needsTouch": [".."] }] }`.
// --touches (or --touches-file, which reads the slice file's Touches line) drops steps whose
// `needsTouch` words are not path segments or extensions in it. `steps` goes out only when a step
// flag names a step in the list (the whole list: before it done, it active, the rest pending); with
// --step-done the next step becomes active. Otherwise the field is left out and the board keeps its list.
// The task key and step are written to `<state>/<session>.task.json` (session: --session, else
// CLAUDE_CODE_SESSION_ID); the goal reminder hook reads it. The model comes from --model, else AGENT_BOARD_MODEL.
// --slice N --part B reports on the part's key `<project>/slice-N/part-B` as type
// `part` with `parent_key` the slice's key; the step flags work as for any task. mark_done with --part sends
// only the part's key (and source, note). A --part with no value, a letter that is not A to Z, no --slice, or
// --key / --waiting beside it sends nothing: one stderr line, exit 0 (never a report on the whole slice).
// --slice N builds the key `<project>/slice-N` (leading zeros stripped, see sliceKey);
// --slice N --waiting builds `<project>/slice-N/waiting`.
// <project> defaults to AGENT_BOARD_PROJECT, else the git repo's folder name (see projectSlug); outside a git repo nothing is sent.
// With --key <project>/... and no --project, the project sent is the key's part before the first `/` (slugified), with no git
// repo needed; the key itself is sent as typed. A key with no `/`, and --slice, still need the repo.
// Config: CLAUDE_PLUGIN_OPTION_BOARD_URL / CLAUDE_PLUGIN_OPTION_BOARD_TOKEN (set by the plugin), else
// AGENT_BOARD_URL / AGENT_BOARD_TOKEN. State lives under CLAUDE_PLUGIN_DATA (see stateRoot).

import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const URL_OPTION_VARIABLE = 'CLAUDE_PLUGIN_OPTION_BOARD_URL';
export const TOKEN_OPTION_VARIABLE = 'CLAUDE_PLUGIN_OPTION_BOARD_TOKEN';
export const URL_VARIABLE = 'AGENT_BOARD_URL';
export const TOKEN_VARIABLE = 'AGENT_BOARD_TOKEN';
export const ENVIRONMENT_VARIABLE = 'AGENT_BOARD_ENV';
export const ENVIRONMENT_OPTION_VARIABLE = 'CLAUDE_PLUGIN_OPTION_ENVIRONMENT';
export const USAGE_OPTION_VARIABLE = 'CLAUDE_PLUGIN_OPTION_REPORT_USAGE';
export const USAGE_SWITCH_VARIABLE = 'AGENT_BOARD_USAGE';
export const PLAN_CAP_OPTION_VARIABLE = 'CLAUDE_PLUGIN_OPTION_READ_PLAN_CAP';
const TRUE_TEXTS = new Set(['true', '1', 'yes', 'on']);
const USAGE_SWITCH_OFF = 'off';
export const ENVIRONMENT_MAX_LENGTH = 40; // the board's limit for the environment field
export const TIMEOUT_MS = 3000;
export const MODEL_VARIABLE = 'AGENT_BOARD_MODEL'; // the model comes from the caller at run time, never from a list here
export const SESSION_VARIABLE = 'CLAUDE_CODE_SESSION_ID';
export const STEP_STATE = { done: 'done', active: 'active', pending: 'pending' };
export const STEP_LABEL_MAX = 80; // the board's limits (docs/clients.md, Steps)
export const STEP_NOTE_MAX = 120;
export const STEPS_MAX = 200; // the board's whole-tree limit (src/mcp/schemas.ts, Slice 39)
export const STEP_ID_MAX = 80;
// Slice 55: a step's process key and counts, validated as the board does (src/domain/steps.ts); a bad one is dropped with a stderr line.
export const PROCESS_MAX = 80;
export const COUNTS_MAX = 10;
export const COUNT_NAME_MAX = 40;
export const COUNT_VALUE_MAX = 1_000_000;
const PROCESS_KEY = /^[a-z0-9]+(?:[-_][a-z0-9]+)*(?:\/[a-z0-9]+(?:[-_][a-z0-9]+)*)*$/;
const COUNT_NAME = /^[a-z][a-z0-9_]*$/;
const STEP_SEPARATOR = '|';
export const STATE_FOLDER = 'claude-board-hooks';
export const STATE_ROOT_VARIABLE = 'AGENT_BOARD_SESSION_ROOT'; // a test or a user override of the state folder
export const PLUGIN_DATA_VARIABLE = 'CLAUDE_PLUGIN_DATA';
export const TASK_SUFFIX = '.task.json';
export const TASK_STATUS = { inProgress: 'in_progress', blocked: 'blocked', waiting: 'waiting' };
const WAITING_SUFFIX = '/waiting';
export const TASK_MAX_AGE_MS = 24 * 60 * 60 * 1000; // an older task file belongs to a session that ended without a done report

const PART_LETTER = /^[A-Z]$/;
const PART_TYPE = 'part';
const WRITE_TOOLS = new Set(['report_progress', 'mark_done', 'ask_human']);
const FIELD_ARGS = ['project', 'type', 'status', 'title', 'why', 'parent', 'priority', 'note', 'source', 'agent', 'model', 'outcome'];
const REPEATABLE = new Set(['link', 'step-skipped', 'step-process']);
const SWITCHES = new Set(['waiting', 'orchestrator', 'clear-outcome']); // `--clear-outcome` sends `outcome: null` (Slice 47 6b)
export const ORCHESTRATOR_SUFFIX = '.orchestrator.json';

// Where the hooks and the CLI keep per-session files: the override variable, else the plugin's data folder
// (kept across plugin updates, never the plugin folder itself), else a temp folder for a run outside a plugin.
export function stateRoot(env = process.env) {
  if (env[STATE_ROOT_VARIABLE]) return env[STATE_ROOT_VARIABLE];
  if (env[PLUGIN_DATA_VARIABLE]) return join(env[PLUGIN_DATA_VARIABLE], 'state');
  return join(tmpdir(), STATE_FOLDER);
}

// Where the work runs ("laptop", "cloud-vm"): free text from the environment, never hard-coded;
// '' when it is not set (the field is then not sent).
export function resolveEnvironment(env = process.env) {
  return String(env[ENVIRONMENT_OPTION_VARIABLE] || env[ENVIRONMENT_VARIABLE] || '').trim().slice(0, ENVIRONMENT_MAX_LENGTH);
}

// One reading of a boolean plugin option (Claude Code exports it as the text true or false): unset or empty
// gives the option's default; a true word is on; any other text is off, so an unclear value never sends more.
function optionIsOn(value, defaultOn) {
  const text = String(value ?? '').trim().toLowerCase();
  if (!text) return defaultOn;
  return TRUE_TEXTS.has(text);
}

// False when the person turned usage reporting off: the plugin option `report_usage` set to false (the option
// reaches scripts as a text), or AGENT_BOARD_USAGE=off. Default on.
export function reportUsageEnabled(env = process.env) {
  if (String(env[USAGE_SWITCH_VARIABLE] || '').trim().toLowerCase() === USAGE_SWITCH_OFF) return false;
  return optionIsOn(env[USAGE_OPTION_VARIABLE], true);
}

// True only when the person turned the cap reading on (the plugin option `read_plan_cap`, default false) and
// usage reporting is on too. The cap reading reads Claude Code's sign-in file, so it never runs by default.
export function readPlanCapEnabled(env = process.env) {
  if (!reportUsageEnabled(env)) return false;
  return optionIsOn(env[PLAN_CAP_OPTION_VARIABLE], false);
}

// null when the address or the token is missing: the caller then does nothing. The plugin's options come
// first, then the plain environment variables; there is no built-in board address.
export function resolveConfig(env = process.env) {
  const token = String(env[TOKEN_OPTION_VARIABLE] || env[TOKEN_VARIABLE] || '').trim();
  const address = String(env[URL_OPTION_VARIABLE] || env[URL_VARIABLE] || '').trim();
  if (!token || !address) return null;
  if (!isAllowedAddress(address)) {
    process.stderr.write('report-progress: board address must start with https:// (http:// only for localhost or 127.0.0.1); nothing sent\n');
    return null;
  }
  const base = address.replace(/\/+$/, '').replace(/\/mcp$/, '');
  return { url: `${base}/mcp`, token };
}

// https always; http only for a local board, so the bearer token never crosses a network in clear text.
function isAllowedAddress(address) {
  if (/^https:\/\//i.test(address)) return true;
  return /^http:\/\/(localhost|127\.0\.0\.1)(?=[:/]|$)/i.test(address);
}

export function slugify(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

// Whether two keys name one card: the project (before the first `/`) in any case, the rest exactly. For comparing only:
// the plugin sends and stores a key as typed, and only the board rewrites one (`storedKey` in src/application/board.ts).
export function sameCard(one, other) {
  const folded = (key) => String(key ?? '').replace(/^[^/]*\//, (project) => project.toLowerCase());
  return folded(one) === folded(other);
}

// The repo's folder name (the main checkout's, also from inside a worktree), lower-cased with
// non-alphanumerics as `-`. AGENT_BOARD_PROJECT wins when set.
export const GIT_SLUG_TIMEOUT_MS = 2000; // a hook must not stall; a test under load passes a longer one (Slice 65 item 8)

// Read only by the CLI entry (main): a test on a loaded host sets it; no hook reads it, so a hook's wait never grows (Slice 76 item 1).
export function gitTimeoutOf(env = process.env) {
  const value = Number(env.AGENT_BOARD_GIT_TIMEOUT_MS);
  return Number.isFinite(value) && value > 0 ? value : GIT_SLUG_TIMEOUT_MS;
}

// One git call. A clean answer gives the slug; a timeout, git missing (ENOENT), not a repo or any other failure gives
// null: the caller skips the report rather than file it under a guessed folder name (Slice 65; Slice 89).
export function projectSlug(dir = process.cwd(), env = process.env, timeoutMs = GIT_SLUG_TIMEOUT_MS, git = execFileSync) {
  if (env.AGENT_BOARD_PROJECT) return slugify(env.AGENT_BOARD_PROJECT);
  try {
    const raw = git('git', ['-C', dir, 'rev-parse', '--git-common-dir'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: timeoutMs, windowsHide: true }).trim(); // windowsHide: a detached run has no console, so git would open a window each call
    const common = resolve(dir, raw); // relative to dir on old and new git alike
    return basename(common) === '.git' ? slugify(basename(dirname(common))) : null; // a bare repo, submodule or separate git dir: no guess
  } catch {
    return null; // a timeout, git missing or not a repo: never a guessed folder name (Slice 89)
  }
}

export function normaliseSliceNumber(number) {
  const text = String(number).trim().toLowerCase();
  return text.replace(/^0+(?=\d)/, '');
}

export function sliceKey(project, number) {
  return `${project}/slice-${normaliseSliceNumber(number)}`;
}

function decodeBody(text) {
  try {
    return JSON.parse(text);
  } catch {
    const lines = text.split(/\r?\n/).filter((line) => line.startsWith('data:'));
    return JSON.parse(lines.map((line) => line.slice(5).trim()).join(''));
  }
}

function toolResult(body) {
  const result = body && body.result;
  const text = result && result.content && result.content[0] ? String(result.content[0].text) : '';
  if (!result || result.isError) return { ok: false, error: `tool error: ${text || 'no result'}` };
  // A size-cut or partial reply carries its note as a second text block; it rides along as `notice` (only when present).
  const second = result.content[1] ? String(result.content[1].text) : '';
  const notice = second ? { notice: second } : {};
  try {
    return { ok: true, data: JSON.parse(text), ...notice };
  } catch {
    return { ok: true, data: text, ...notice };
  }
}

export function safeId(id) {
  return String(id || '').trim().replace(/[^A-Za-z0-9_-]/g, '_');
}

// Who sent a report for a session card (Slice 29, "find the title overwrite"): one line `time sender session key fields`
// appended to `senders.log` in the state folder (`sender` names the script and tool, the last column the field names of
// the report, so a `title` or `why` sent by a writer shows), the file cut to its last SENDER_LOG_LINES lines once it is
// past SENDER_LOG_TRIM_BYTES (about 80 KB) and holds more than twice that many lines: with real lines of 60 to 100 bytes
// it holds 800 to 1,300 lines before the cut, not 400. Never throws, never holds any text of the card.
const SENDER_LOG = 'senders.log';
export const SENDER_LOG_LINES = 200;
export function logSender(root, sender, id, key, fields = [], now = Date.now()) {
  try {
    if (!root) return;
    mkdirSync(root, { recursive: true });
    const file = join(root, SENDER_LOG);
    appendFileSync(file, `${new Date(now).toISOString()} ${sender} ${safeId(id)} ${key ?? '-'} ${fields.join(',')}\n`);
    if (statSync(file).size > SENDER_LOG_TRIM_BYTES) trimSenderLog(file);
  } catch { /* fails open */ }
}

// Only a file past SENDER_LOG_TRIM_BYTES is read at all, and the cut copy is written beside it and renamed over it, so a
// reader never sees a half-written log (a line appended during the cut can still be lost: it is a diagnostic log).
const SENDER_LOG_LINE_BYTES = 100; // a real line is about 100 bytes (time 25, sender, 36-character session id, key, fields)
const SENDER_LOG_TRIM_BYTES = SENDER_LOG_LINES * 2 * SENDER_LOG_LINE_BYTES * 2; // 2x margin: longer lines still hold over 2x lines at the threshold
const SENDER_TEMP_STALE_MS = 10 * 60 * 1000; // a cut copy this old belongs to a process killed between its write and its rename

// The cut copies (`senders.log.<pid>.tmp`) that a killed hook left behind, removed once they are old enough that no
// running trim can own them (Slice 47 8h). Fails open: one that cannot be read or removed is left for the next trim.
function sweepSenderTemps(file) {
  try {
    const prefix = `${basename(file)}.`;
    for (const name of readdirSync(dirname(file))) {
      if (!name.startsWith(prefix) || !name.endsWith('.tmp')) continue;
      const path = join(dirname(file), name);
      try {
        if (Date.now() - statSync(path).mtimeMs > SENDER_TEMP_STALE_MS) rmSync(path, { force: true });
      } catch { /* gone or held: the next trim retries */ }
    }
  } catch { /* the next trim retries */ }
}

function trimSenderLog(file) {
  sweepSenderTemps(file);
  const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
  if (lines.length <= SENDER_LOG_LINES * 2) return;
  const temp = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(temp, `${lines.slice(-SENDER_LOG_LINES).join('\n')}\n`);
    renameSync(temp, file);
  } catch (error) {
    rmSync(temp, { force: true }); // a failed rename (a reader holds the log) leaves no temp file behind
    throw error;
  }
}

// The one way a script sends a card report (report_progress or mark_done on a card's key): the sender is logged first,
// then the call is made. Every hook, the usage heartbeat and the CLI go through it, so an overwrite names its writer.
export async function sendCardReport(root, sender, id, config, name, args, options = {}) {
  logSender(root, `${sender}:${name}`, id, args.key, Object.keys(args).filter((field) => field !== 'key'));
  return callTool(config, name, args, options);
}

// One tools/call. Never throws: returns { ok, data } or { ok: false, error }.
export async function callTool(config, name, args, options = {}) {
  const { timeoutMs = TIMEOUT_MS, fetchImpl = fetch } = options;
  const payload = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } };
  try {
    const response = await fetchImpl(config.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return { ok: false, error: `HTTP ${response.status}` };
    return toolResult(decodeBody(await response.text()));
  } catch (error) {
    return { ok: false, error: error && error.name === 'TimeoutError' ? 'timeout' : `request failed (${error && error.name})` };
  }
}

export function parseArgs(argv) {
  const out = { link: [], 'step-skipped': [], 'step-process': [] };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (!flag.startsWith('--')) continue;
    const name = flag.slice(2);
    if (SWITCHES.has(name)) { out[name] = true; continue; }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) {
      if (name === 'part' || name === 'under-step' || name === 'started-at' || name === 'done-at') out[name] = ''; // given with no value: seen as given, never as absent
      continue;
    }
    index += 1;
    if (REPEATABLE.has(name)) out[name].push(value);
    else out[name] = value;
  }
  return out;
}

export function parseLinks(specs) {
  return specs
    .map((spec) => {
      const cut = spec.indexOf('|');
      return cut > 0 ? { label: spec.slice(0, cut).trim(), url: spec.slice(cut + 1).trim() } : null;
    })
    .filter(Boolean);
}

// "a|b|c" as unique, trimmed labels cut to the board's limits.
export function parseStepLabels(text) {
  const seen = new Set();
  return String(text || '')
    .split(STEP_SEPARATOR)
    .map((label) => label.trim().slice(0, STEP_LABEL_MAX))
    .filter((label) => label && !seen.has(label) && seen.add(label))
    .slice(0, STEPS_MAX);
}

// `--slice N` is the slice's key, `--slice N --waiting` its `/waiting` child.
function waitingKey(project, parsed) {
  if (!parsed.slice) return '';
  return parsed.waiting ? `${sliceKey(project, parsed.slice)}/waiting` : sliceKey(project, parsed.slice);
}

// `--slice N --part B` is the part's key `<project>/slice-N/part-B`; its slice is the `parent_key`.
// Null when the letter is not one capital A to Z or no slice is given.
export function partKey(project, number, letter) {
  const upper = String(letter || '').trim().toUpperCase();
  if (!number || !PART_LETTER.test(upper)) return null;
  return `${sliceKey(project, number)}/part-${upper}`;
}

// Why a `--part` report cannot be built, or '' when it can (or `--part` was not given). A given
// `--part` is never dropped back to a report on the whole slice, for any tool.
export function partProblem(project, parsed) {
  if (!('part' in parsed)) return '';
  if (parsed.key || parsed.waiting) return 'bad --part: it goes with --slice only, not --key or --waiting';
  if (!partKey(project, parsed.slice, parsed.part)) return 'bad --part: give --slice <N> and one letter A to Z';
  return '';
}

// Build the tool arguments from parsed CLI arguments. Returns null when no key can be built.
export function buildArguments(parsed, project, detailsText, environment = '', steps = null) {
  if (partProblem(project, parsed)) return null;
  const part = 'part' in parsed ? partKey(project, parsed.slice, parsed.part) : null;
  const key = part || parsed.key || waitingKey(project, parsed);
  if (!key) return null;
  const args = { key };
  if (environment) args.environment = environment;
  if (steps) args.steps = steps;
  if (steps && parsed['under-step']) args.under_step = String(parsed['under-step']).trim();
  const fields = { ...parsed, project: parsed.project || project };
  for (const field of FIELD_ARGS) {
    if (fields[field]) args[field] = fields[field];
  }
  if (parsed['clear-outcome']) args.outcome = null;
  if (parsed['parent-key']) args.parent_key = parsed['parent-key'];
  if (part) Object.assign(args, { type: PART_TYPE, parent_key: sliceKey(project, parsed.slice) });
  const links = parseLinks(parsed.link);
  if (links.length) args.links = links;
  if (detailsText) args.details_md = detailsText;
  else if (parsed.details) args.details_md = parsed.details;
  return args;
}

function toolArguments(tool, args) {
  if (tool === 'mark_done') return { key: args.key, ...(args.source ? { source: args.source } : {}), ...(args.note ? { note: args.note } : {}) };
  return args;
}

function readDetails(path) {
  if (!path) return '';
  try {
    return readFileSync(path, 'utf8').trim();
  } catch {
    process.stderr.write('report-progress: details file unreadable, skipped\n');
    return '';
  }
}

// A step with `needsTouch` stays only when one of its words is found in the slice's Touches line
// (`--touches`); with no Touches line given, nothing is dropped. Keeping a needed step beats
// dropping it, so the matching is generous (segmentMatches). A steps file's `sharedTouch` list names
// shared code (`.xaml`): when a Touches path matches one, no platform step is dropped.
export function keepStep(step, touches, sharedTouch = []) {
  const words = Array.isArray(step.needsTouch) ? step.needsTouch : [];
  const paths = touchPaths(touches);
  if (!words.length || !paths.length) return true;
  if (anyTouchMatches(paths, sharedTouch)) return true;
  return anyTouchMatches(paths, words);
}

function touchPaths(touches) {
  return String(touches || '').split(/[\s,;`'"()[\]]+/).map((path) => path.replace(/[.:;,]+$/, '')).filter(Boolean);
}

function anyTouchMatches(paths, words) {
  const list = Array.isArray(words) ? words : [];
  return list.some((word) => paths.some((path) => touchMatches(path, String(word).toLowerCase())));
}

function touchMatches(path, word) {
  return path.split(/[\\/]+/).filter(Boolean).some((segment) => segmentMatches(segment, word));
}

export const LONG_WORD_MIN = 5;

// A dotted word is an extension (`.kt` is not `.kts`; `Main.xaml.cs` has `.xaml`). A word of five
// letters or more matches inside a segment (`AndroidManifest.xml`, `MyApp.Windows`). A shorter word
// matches a whole token of the segment (split at non-alphanumerics and lower-to-upper changes) or the
// start of the segment when an upper-case letter or a non-letter follows (`iOSApp`), never inside
// `scenarios`. All case-insensitive.
function segmentMatches(segment, word) {
  const lower = segment.toLowerCase();
  if (word.startsWith('.')) return lower.endsWith(word) || lower.includes(`${word}.`);
  if (word.length >= LONG_WORD_MIN) return lower.includes(word);
  const tokens = segment.replace(/([a-z])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).map((token) => token.toLowerCase());
  return tokens.includes(word) || startsAsWord(segment, word);
}

function startsAsWord(segment, word) {
  if (segment.slice(0, word.length).toLowerCase() !== word) return false;
  const next = segment[word.length];
  return next === undefined || !/[A-Za-z]/.test(next) || next === next.toUpperCase();
}

// The Touches line of a slice file (and the lines after it up to a blank line, a heading or the
// next bold field), so the coordinator passes a path and no shell sees the backticks.
export function readTouchesFile(path) {
  if (!path) return '';
  try {
    const lines = readFileSync(path, 'utf8').split(/\r?\n/);
    const start = lines.findIndex((line) => /^\s*(?:[-*+]\s+)?\*\*Touches(?::\*\*|\*\*:?)/i.test(line));
    if (start < 0) return '';
    const rest = [];
    for (const line of lines.slice(start + 1)) {
      if (!line.trim() || /^\s*(#|\*\*|[-*+]\s+\*\*)/.test(line)) break;
      rest.push(line);
    }
    return [lines[start], ...rest].join(' ');
  } catch {
    process.stderr.write('report-progress: touches file unreadable, skipped\n');
    return '';
  }
}

// { agent, steps: [{ label, note? }] } from a steps file (a path), trimmed to the Touches line; null when
// the file is missing or unusable (the report then goes without a list).
export function loadStepList(value, touches = '') {
  if (!value) return null;
  try {
    const file = JSON.parse(readFileSync(resolve(value), 'utf8'));
    const seen = new Set();
    const steps = file.steps
      .filter((step) => step && typeof step.label === 'string' && step.label.trim() && keepStep(step, touches, file.sharedTouch))
      .map((step) => ({ ...step, label: step.label.trim() }))
      .filter((step) => !seen.has(step.label) && seen.add(step.label))
      .slice(0, STEPS_MAX);
    return { agent: typeof file.agent === 'string' ? file.agent : '', steps };
  } catch {
    process.stderr.write('report-progress: steps file unreadable, skipped\n');
    return null;
  }
}

// A process key that fits the board's rule, else '' (and one stderr line naming the step).
export function validProcess(value, label = '') {
  if (value === undefined || value === null || value === '') return '';
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length >= 1 && text.length <= PROCESS_MAX && PROCESS_KEY.test(text)) return text;
  process.stderr.write(`report-progress: process key of step "${label}" is not lower-case words joined by "/" (80 characters at most), left out\n`);
  return '';
}

// "findings=3,fixed=2" as { findings: 3, fixed: 2 }: up to 10 names, each valid, each value a whole number up to 1,000,000.
// A bad pair is dropped with one stderr line; null when nothing is left.
export function parseCounts(text) {
  const pairs = String(text || '').split(',').map((part) => part.trim()).filter(Boolean).map((pair) => {
    const cut = pair.indexOf('=');
    const raw = cut > 0 ? pair.slice(cut + 1).trim() : '';
    return [pair, cut > 0 ? pair.slice(0, cut).trim() : '', /^\d+$/.test(raw) ? Number(raw) : NaN];
  });
  return collectCounts(pairs);
}

// Each [label, name, value] entry checked on its own: a valid name, a whole number up to 1,000,000, at most 10 names.
// A bad entry is dropped with one stderr line; null when nothing is left.
function collectCounts(entries) {
  const counts = new Map(); // a Map, so a name like `constructor` or `__proto__` is an ordinary key
  for (const [label, name, value] of entries) {
    const fits = COUNT_NAME.test(name) && name.length <= COUNT_NAME_MAX && Number.isSafeInteger(value) && value >= 0 && value <= COUNT_VALUE_MAX;
    if (!fits || (!counts.has(name) && counts.size >= COUNTS_MAX)) {
      process.stderr.write(`report-progress: count "${String(label).slice(0, 60)}" is not name=whole-number (name a-z, 0-9, _; up to ${COUNTS_MAX} counts), left out\n`);
    } else counts.set(name, value);
  }
  return counts.size ? Object.fromEntries(counts) : null;
}

// A step's `counts` from a steps file: each entry checked directly (a name is never re-split, a value must be a number); anything but an object is ignored.
function fileCounts(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return collectCounts(Object.entries(value).map(([name, number]) => [`${name}=${number}`, name, typeof number === 'number' ? number : NaN]));
}

function stepEntry(step, state, times = {}) {
  const entry = { label: String(step.label).slice(0, STEP_LABEL_MAX), state };
  if (step.note) entry.note = String(step.note).slice(0, STEP_NOTE_MAX);
  const processKey = validProcess(step.process, entry.label);
  if (processKey) entry.process = processKey;
  const counts = fileCounts(step.counts);
  if (counts) entry.counts = counts;
  if (times.started_at && state !== STEP_STATE.pending) entry.started_at = times.started_at;
  if (times.done_at && state === STEP_STATE.done) entry.done_at = times.done_at;
  return entry;
}

// A reported time (--started-at / --done-at): an ISO date-time that is not in the future, as a normalised ISO string,
// or '' (one stderr line, the time is left out and the board stamps its own). Never throws.
const REPORTED_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;
const REPORTED_TIME_SKEW_MS = 60_000; // the server allows the same clock skew

// True when the fields name a real calendar date and clock time (Date.parse rolls 2026-11-31 over to December 1).
function realDateTime([, year, month, day, hour, minute, second = '0']) {
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  const sameDay = date.getUTCFullYear() === Number(year) && date.getUTCMonth() === Number(month) - 1 && date.getUTCDate() === Number(day);
  return sameDay && Number(hour) <= 23 && Number(minute) <= 59 && Number(second) <= 59;
}

export function parseReportedTime(value, flag, now = Date.now()) {
  if (value === undefined) return '';
  if (value === true || value === '') {
    process.stderr.write(`report-progress: ${flag} needs a value, left out\n`);
    return '';
  }
  const text = String(value).trim();
  const match = REPORTED_TIME_PATTERN.exec(text);
  const zoned = match ? text.replace(/([+-]\d{2})(\d{2})$/, '$1:$2') : '';
  const ms = match && realDateTime(match) ? Date.parse(zoned) : NaN;
  if (Number.isNaN(ms)) {
    process.stderr.write(`report-progress: ${flag} is not a real ISO date-time with a zone, left out\n`);
    return '';
  }
  if (ms > now + REPORTED_TIME_SKEW_MS) {
    process.stderr.write(`report-progress: ${flag} is in the future, left out\n`);
    return '';
  }
  return new Date(ms).toISOString();
}

// The times by step label: --started-at goes on the step --step-active names (or --step-done's when no active one is
// named), --done-at on the step --step-done names. Each needs its step flag, else one stderr line and it is left out.
function reportedTimes(parsed, activeLabel = '') {
  const times = Object.create(null); // a label such as `__proto__` is an ordinary key here
  const startLabel = String(activeLabel || parsed['step-done'] || '').trim();
  const doneLabel = String(parsed['step-done'] || '').trim();
  const started = parseReportedTime(parsed['started-at'], '--started-at');
  const done = parseReportedTime(parsed['done-at'], '--done-at');
  // Only times that land on the same step can be out of order; a late report of one step's end and the next step's
  // start in one call is normal.
  if (started && done && startLabel === doneLabel && Date.parse(started) > Date.parse(done)) {
    process.stderr.write('report-progress: --started-at is after --done-at, both left out\n');
    return times;
  }
  if (started && !startLabel) process.stderr.write('report-progress: --started-at needs --step-active or --step-done, left out\n');
  else if (started) times[startLabel] = { ...times[startLabel], started_at: started };
  if (done && !doneLabel) process.stderr.write('report-progress: --done-at needs --step-done, left out\n');
  else if (done) times[doneLabel] = { ...times[doneLabel], done_at: done };
  return times;
}

// The times for the step that becomes active: its own, else (after a --step-done with --done-at) the done step's end,
// since it started when that one finished.
function startedAfterDone(times, steps, done, index) {
  const own = times[steps[index].label] || {};
  const doneAt = done >= 0 && done < index ? (times[steps[done].label] || {}).done_at : '';
  return own.started_at || !doneAt ? own : { ...own, started_at: doneAt };
}

// The whole list with states from the moves named, or null (send no `steps` at all) when the list
// is empty or no flag names a step in it. `done` marks that step and all before it done and makes
// the next step active; `active` alone marks the steps before it done. With both, done wins up to
// its step and the active one counts only when it comes after.
// `skipped` labels name steps that never happened. The board's step states are done, active and pending only
// (src/domain/stepTypes.ts), so a skipped step is left out of the sent list, never shown
// as done. The active step is never left out.
export function stepStates(steps, activeLabel = '', doneLabel = '', skipped = [], times = {}) {
  const done = doneLabel ? steps.findIndex((step) => step.label === String(doneLabel).trim()) : -1;
  const active = activeLabel ? steps.findIndex((step) => step.label === String(activeLabel).trim()) : -1;
  if (!steps.length || (done < 0 && active < 0)) return null;
  const current = active > done ? active : (done >= 0 && done + 1 < steps.length ? done + 1 : -1);
  const doneUpTo = done >= 0 ? done : active - 1;
  const left = new Set(skipped.map((label) => String(label).trim()));
  const states = steps
    .map((step, index) => {
      if (index === current) return stepEntry(step, STEP_STATE.active, startedAfterDone(times, steps, done, index));
      if (left.has(step.label)) return null;
      return stepEntry(step, index <= doneUpTo ? STEP_STATE.done : STEP_STATE.pending, times[step.label]);
    })
    .filter(Boolean);
  return states.length ? states : null;
}

// Messages for a --step-skipped that cannot work: no move to send it with, or a label the list does not hold.
function skippedProblems(parsed, steps) {
  const skipped = parsed['step-skipped'] ?? [];
  if (!skipped.length) return [];
  if (!parsed['step-active'] && !parsed['step-done']) return ['--step-skipped needs --step-active or --step-done, nothing sent for it'];
  const known = new Set(steps.map((step) => step.label));
  return skipped.filter((label) => !known.has(String(label).trim())).map((label) => `--step-skipped "${label}" is not in the list`);
}

// The one place that names the task file.
export function taskFilePath(sessionId, root = stateRoot()) {
  const id = String(sessionId || '').trim().replace(/[^A-Za-z0-9_-]/g, '_');
  return id ? join(root, `${id}${TASK_SUFFIX}`) : '';
}

// The task file: `{ key, step, status, project }` named by the session id. `status` is what the task was
// last reported as (stored as given).
export function writeTaskFile(sessionId, key, step, status = TASK_STATUS.inProgress, project = '', root = stateRoot()) {
  const file = taskFilePath(sessionId, root);
  if (!file || !key) return;
  try {
    mkdirSync(root, { recursive: true });
    writeFileSync(file, JSON.stringify({ key, step: step || '', status, ...(project ? { project } : {}) }));
  } catch { /* fail open: the goal reminder then does not know the task */ }
}

export function readTaskFile(sessionId, root = stateRoot()) {
  try {
    const task = JSON.parse(readFileSync(taskFilePath(sessionId, root), 'utf8'));
    return task && typeof task.key === 'string' ? task : null;
  } catch {
    return null;
  }
}

// True when the session works on a task right now: a task file under the state root (default or the
// given override) with status in_progress, written within TASK_MAX_AGE_MS. Such a session reports under its
// task key, so it gets no goal reminder.
export function activeTaskCard(sessionId, { taskRoot, now = Date.now() } = {}) {
  const file = taskFilePath(sessionId, taskRoot);
  if (!file) return false;
  try {
    if (now - statSync(file).mtimeMs > TASK_MAX_AGE_MS) return false;
    const task = readTaskFile(sessionId, taskRoot);
    return Boolean(task) && (task.status || TASK_STATUS.inProgress) === TASK_STATUS.inProgress;
  } catch {
    return false;
  }
}

export function orchestratorFilePath(sessionId, root = stateRoot()) {
  const id = String(sessionId || '').trim().replace(/[^A-Za-z0-9_-]/g, '_');
  return id ? join(root, `${id}${ORCHESTRATOR_SUFFIX}`) : '';
}

// Marks the session as an orchestrator. Returns false when there is no session id or the file cannot be written.
export function markOrchestrator(sessionId, root = stateRoot()) {
  const file = orchestratorFilePath(sessionId, root);
  if (!file) return false;
  try {
    mkdirSync(root, { recursive: true });
    writeFileSync(file, JSON.stringify({ at: Date.now() }));
    return true;
  } catch {
    return false; // fail open: the hooks then treat the session as any other
  }
}

// True when the session was marked an orchestrator within TASK_MAX_AGE_MS.
export function isOrchestrator(sessionId, { root = stateRoot(), now = Date.now() } = {}) {
  const file = orchestratorFilePath(sessionId, root);
  if (!file) return false;
  try {
    return now - statSync(file).mtimeMs <= TASK_MAX_AGE_MS;
  } catch {
    return false;
  }
}

// Refreshes the mark's time (the hooks call it on every hook of a marked session), so it does not lapse after
// TASK_MAX_AGE_MS in a long wave session. Fails open.
export function touchOrchestrator(sessionId, { root = stateRoot(), now = Date.now() } = {}) {
  const file = orchestratorFilePath(sessionId, root);
  if (!file) return;
  try {
    utimesSync(file, new Date(now), new Date(now));
  } catch { /* fail open */ }
}

// The task status a report means: ask_human is waiting; report_progress carries its status as given
// (open, stale, parked, review, blocked, waiting ...) and no status means in_progress.
function taskStatusOf(tool, args, stored = '') {
  if (tool === 'ask_human') return TASK_STATUS.waiting;
  return args.status || stored || TASK_STATUS.inProgress; // no status: the board keeps its stored one, so does the file
}

// A report with no step list still moves the status of the session's task file when it is for that
// task (same key) or is the `/waiting` child of that task's key; step and key stay as they were.
function updateTaskStatus(sessionId, tool, args, root) {
  const task = readTaskFile(sessionId, root);
  if (!task) return;
  const isChild = args.key === `${task.key}${WAITING_SUFFIX}`;
  if (args.key !== task.key && !isChild) return;
  writeTaskFile(sessionId, task.key, task.step, isChild ? TASK_STATUS.waiting : taskStatusOf(tool, args, task.status), task.project, root);
}

// Resolving the task's `/waiting` child (mark_done, or status done) puts the task back to in_progress.
function resumeAfterWaiting(sessionId, args, root) {
  const task = readTaskFile(sessionId, root);
  if (!task || args.key !== `${task.key}${WAITING_SUFFIX}`) return;
  writeTaskFile(sessionId, task.key, task.step, TASK_STATUS.inProgress, task.project, root);
}

// A finished task's file goes. Only that task's file: a file holding another key (a coordinator running two
// slices) stays.
export function removeTaskFile(sessionId, key, root = stateRoot()) {
  const file = taskFilePath(sessionId, root);
  if (!file) return;
  try {
    if (JSON.parse(readFileSync(file, 'utf8')).key !== key) return;
    rmSync(file, { force: true });
  } catch { /* fail open */ }
}

// The step the task is in after a move: the active one, else the last one done.
function currentStep(states) {
  const active = states.find((step) => step.state === STEP_STATE.active);
  if (active) return active.label;
  const done = states.filter((step) => step.state === STEP_STATE.done);
  return done.length ? done[done.length - 1].label : '';
}

// The step list and the labels it came from: --steps gives them inline, else --steps-file reads them.
function stepListOf(parsed, touches) {
  const inline = parsed.steps ? parseStepLabels(parsed.steps) : [];
  if (inline.length) return { agent: '', steps: withProcesses(inline.map((label) => ({ label })), parsed['step-process']), inline: true };
  const loaded = loadStepList(parsed['steps-file'], touches);
  return loaded ? { ...loaded, steps: withProcesses(loaded.steps, parsed['step-process']) } : null;
}

// `--step-process "<label>|<key>"` (repeatable) gives a step its process key: an inline list's steps (an `--under-step` report sends labels
// inline) and, over the file's own key, a steps file's step; a later flag wins.
function withProcesses(steps, specs = []) {
  const keys = new Map(specs.map(parseLabelKey).filter(Boolean).filter(([label, key]) => Boolean(key) || (process.stderr.write(`report-progress: --step-process "${label}|" has no key, left out\n`), false)));
  return steps.map((step) => (keys.has(step.label) ? { ...step, process: keys.get(step.label) } : step));
}

function parseLabelKey(spec) {
  const cut = String(spec).lastIndexOf('|');
  return cut > 0 ? [spec.slice(0, cut).trim(), spec.slice(cut + 1).trim()] : null;
}

// `--counts "a=1,b=2"` goes on the step --step-done names, else the one --step-active names (the step that just produced them).
function withCounts(steps, parsed, activeLabel) {
  if (parsed.counts === undefined) return steps;
  const label = String(parsed['step-done'] || activeLabel || '').trim();
  const counts = parseCounts(parsed.counts);
  if (!counts || !steps.some((step) => step.label === label)) {
    if (counts) process.stderr.write('report-progress: --counts needs --step-done or --step-active naming a step in the list, left out\n');
    return steps;
  }
  return steps.map((step) => (step.label === label ? { ...step, counts } : step));
}

// agent, model and the step list for a report_progress call, as parsed-argument overrides.
function stepContext(parsed, env) {
  const touches = [parsed.touches, readTouchesFile(parsed['touches-file'])].filter(Boolean).join(' ');
  const list = stepListOf(parsed, touches);
  const named = parsed['step-active'] || parsed['step-done'];
  const active = parsed['step-active'] || (list && list.inline && !named ? list.steps[0].label : ''); // a new inline list starts at its first step
  const moved = Boolean(active || parsed['step-done']);
  const steps = list && moved ? stepStates(withCounts(list.steps, parsed, active), active, parsed['step-done'], parsed['step-skipped'], reportedTimes(parsed, active)) : null;
  if ((parsed['started-at'] !== undefined || parsed['done-at'] !== undefined) && !(list && moved)) {
    process.stderr.write('report-progress: --started-at/--done-at need a step list and --step-active or --step-done, left out\n');
  }
  if (list && moved && !steps) process.stderr.write('report-progress: step not in the list, list not sent\n');
  if (list) for (const problem of skippedProblems(parsed, list.steps)) process.stderr.write(`report-progress: ${problem}\n`);
  const agent = parsed.agent || (list && list.agent) || '';
  const model = parsed.model || env[MODEL_VARIABLE] || '';
  return { steps, fields: { ...parsed, ...(agent ? { agent } : {}), ...(model ? { model } : {}) } };
}

// A finished task (mark_done, or status done) drops the session's task file; a sent step list records it.
function trackTask(sessionId, tool, args, steps, env) {
  const root = stateRoot(env);
  if (tool === 'mark_done' || args.status === 'done') {
    removeTaskFile(sessionId, args.key, root);
    resumeAfterWaiting(sessionId, args, root);
  } else if (steps) {
    const stored = readTaskFile(sessionId, root);
    const sameKey = stored && stored.key === args.key ? stored.status : '';
    writeTaskFile(sessionId, args.key, currentStep(steps), taskStatusOf(tool, args, sameKey), args.project, root);
  } else updateTaskStatus(sessionId, tool, args, root);
}

const NOTHING_SENT = 'nothing sent';

// Why --under-step cannot work as given, or '': an id over the board's limit would be cut to another step's id, so
// nothing is sent; with no step list nothing is sent either (a whole-card report could overwrite the session card).
export function underStepProblem(parsed, steps) {
  if (!('under-step' in parsed)) return '';
  if (typeof parsed['under-step'] !== 'string' || !parsed['under-step'].trim()) return `--under-step needs a step id, ${NOTHING_SENT}`;
  const id = parsed['under-step'].trim();
  if (id.length > STEP_ID_MAX) return `--under-step id is over ${STEP_ID_MAX} characters, ${NOTHING_SENT}`;
  return steps ? '' : `--under-step needs a step list (--steps with --step-active or --step-done), ${NOTHING_SENT}`;
}

// `--project` as typed, else the project a `--key` names (slugified; a helper in another repo's worktree or outside any git
// repo reports on its caller's card, git is not asked), else the folder's. A project typed in a key is no guess (Slice 89 keeps
// the rule for the folder): null outside a git repo only when there is no `--project` and no key with a `/`.
function reportProject(parsed, env) {
  if (parsed.project) return parsed.project;
  const slash = String(parsed.key || '').indexOf('/');
  const named = slash > 0 ? slugify(parsed.key.slice(0, slash)) : '';
  return named || projectSlug(process.cwd(), env, gitTimeoutOf(env));
}

export async function main(argv, env = process.env) {
  const parsed = parseArgs(argv);
  const tool = parsed.tool || 'report_progress';
  if (!WRITE_TOOLS.has(tool)) return process.stderr.write(`report-progress: unknown tool ${tool}\n`);
  if (parsed.orchestrator) {
    const marked = markOrchestrator(parsed.session || env[SESSION_VARIABLE], stateRoot(env));
    return process.stderr.write(marked ? 'report-progress: orchestrator marked, nothing sent\n' : 'report-progress: orchestrator not marked (no session id), nothing sent\n');
  }
  const config = resolveConfig(env);
  if (!config) return;
  const project = reportProject(parsed, env);
  if (!project) return process.stderr.write('report-progress: project not found (not a git repo, or git timed out), nothing sent\n');
  const problem = partProblem(project, parsed);
  if (problem) return process.stderr.write(`report-progress: ${problem}, nothing sent\n`);
  // mark_done and ask_human take no environment, agent, model or steps; only report_progress carries them.
  const isProgress = tool === 'report_progress';
  const environment = isProgress ? resolveEnvironment(env) : '';
  const { agent, model, ...withoutAgent } = parsed; // eslint-disable-line @typescript-eslint/no-unused-vars
  const context = isProgress ? stepContext(parsed, env) : { steps: null, fields: withoutAgent };
  const underProblem = isProgress ? underStepProblem(parsed, context.steps) : '';
  if (underProblem) return process.stderr.write(`report-progress: ${underProblem}\n`);
  const args = buildArguments(context.fields, project, readDetails(parsed['details-file']), environment, context.steps);
  if (!args) return process.stderr.write('report-progress: no key (give --key or --slice)\n');
  // A helper's card (--parent-key) shares the caller's session id but is not the session's task: only
  // the caller's own reports write or remove the task file.
  // A subtree report (--under-step) is a helper's list of children, not the session's own steps: no task file for it.
  if (!parsed['parent-key'] && !args.under_step) trackTask(parsed.session || env[SESSION_VARIABLE], tool, args, context.steps, env);
  const outcome = await sendCardReport(stateRoot(env), 'cli', parsed.session || env[SESSION_VARIABLE], config, tool, toolArguments(tool, args));
  if (!outcome.ok) process.stderr.write(`report-progress: ${tool} skipped (${outcome.error})\n`);
}

const invokedDirectly = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  for (const event of ['uncaughtException', 'unhandledRejection']) process.on(event, () => { process.exitCode = 0; }); // fail open: a late socket error must not turn the exit code non-zero (Slice 83)
  main(process.argv.slice(2))
    .catch((error) => process.stderr.write(`report-progress: skipped (${error && error.name})\n`))
    .finally(() => {
      process.exitCode = 0; // Slice 83: no process.exit after a fetch (libuv assertion under load on Windows); let the loop drain
    });
}
