#!/usr/bin/env node
/* global process, setTimeout, clearTimeout */
// Send token usage to the Agent Progress Board: one `report_usage` per agent and model, as running totals, read from
// Claude Code's own session records (usage-report.mjs). Slice 99: a session reports only itself and its own helpers;
// no run ever lists or reads the projects folder.
//
// Called by a hook, this script reads the hook's input (stdin JSON: session_id, transcript_path, agent_id,
// agent_transcript_path, hook_event_name; never waits for input that does not come), decides from tiny time stamp
// files which jobs are due, and starts itself again detached in the background (`--run`, the input and jobs passed in
// the environment, no output, not waited for). The hook call loads no heavy module.
//
// Jobs of a run (`planJobs`): `register` (put the session's record files on the open list), `helper-stop` (SubagentStop:
// read that helper, send, mark it finished), `main` (a main session read from its saved offset at most once an hour),
// `end` (SessionEnd: one last read of the main file), `beat` (task heartbeat and identity file, at most every 5 minutes
// per session), `catchup` (at most once an hour per account: the open list only), `cap` (the plan cap reading, at most
// every 15 minutes per account, only with the option read_plan_cap). A call with no input does only `catchup` and `cap`.
//
// The open list is one small state file per record file under the state folder: `usage-open/<session id>/main.json`
// and `usage-open/<session id>/<agent id>.json`, each written to a temp file and renamed. There is no lock and no shared
// state: two runs on one file may race, each saved state is complete in itself and the board's totals are running
// totals, so the last writer winning loses nothing. A lost or removed state is read once from zero and gives the same or
// a larger total; a total is never sent lower than one already sent (`foldPrevious`). History copied into a new record
// file is left out by the file's own creation time (`birthFloorOf`).
//
// Fails open: no token, no records, a timeout or any error is at most one stderr line, exit 0.
// The token is never printed, logged or stored. Usage: node usage-tick.mjs [--run] (`--force` is accepted and ignored).
// Env: the plugin's options (CLAUDE_PLUGIN_OPTION_BOARD_URL, _BOARD_TOKEN, _ENVIRONMENT, _REPORT_USAGE) or
//      AGENT_BOARD_URL, AGENT_BOARD_TOKEN, AGENT_BOARD_ENV (see report-progress.mjs),
//      AGENT_BOARD_CLAUDE_DIR (the Claude folder it READS; else CLAUDE_CONFIG_DIR; default ~/.claude),
//      AGENT_BOARD_USAGE=off, or the option report_usage = false (send no token or cap report; the task
//      heartbeat still goes). The cap reading runs only when the option read_plan_cap
//      (CLAUDE_PLUGIN_OPTION_READ_PLAN_CAP) is on as well; it is off by default.
// The open list, stamps and cap state are this plugin's own, kept in the state folder (CLAUDE_PLUGIN_DATA/state, see
// stateRoot in report-progress.mjs); nothing is written to the Claude folder.
import { randomBytes } from 'node:crypto';
import { accessSync, constants, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLUGIN_DATA_VARIABLE, STATE_ROOT_VARIABLE, TASK_MAX_AGE_MS, TASK_STATUS, callTool, sendCardReport, projectSlug, readPlanCapEnabled, reportUsageEnabled, resolveConfig, resolveEnvironment, stateRoot, taskFilePath } from './report-progress.mjs';

const RUN_FLAG = '--run';
export const LOG_FILE = 'usage-tick.log';
export const INPUT_VARIABLE = 'AGENT_BOARD_TICK_INPUT'; // the detached run has no stdin: input and jobs travel here
export const OPEN_FOLDER = 'usage-open';
export const STAMP_FOLDER = 'usage-stamps';
export const OFF_STAMP = 'usage-off';
export const OLD_STATE_FILES = ['usage-tick-state.json', 'usage-tick.gate', 'usage-tick.lock']; // Slice 99 item 5: removed when all are a day old

export const MAIN_GAP_MS = 60 * 60 * 1000; // a main session is read at most this often (and once more on SessionEnd)
export const CATCHUP_GAP_MS = 60 * 60 * 1000;
export const HEARTBEAT_GAP_MS = 5 * 60 * 1000;
export const CAP_GAP_MS = 15 * 60 * 1000;
export const OFF_NOTE_GAP_MS = 60 * 1000;
export const IDLE_REMOVE_MS = 24 * 60 * 60 * 1000; // an unfinished entry with no growth this long is taken off after its last send
export const GONE_GRACE_MS = 60 * 60 * 1000; // a record file missing this long after the entry's last growth is gone
export const OLD_STATE_MIN_AGE_MS = 24 * 60 * 60 * 1000;
export const BIRTH_SLACK_MS = 60 * 1000; // lines stamped earlier than a record file's creation less this are copied history
export const SEND_TIMEOUT_MS = 2000;
export const SEND_BATCH_SIZE = 5;
export const HOOK_INPUT_WAIT_MS = 1000;
const HOOK_INPUT_MAX_CHARS = 64 * 1024;
const CLAUDE_DIR_VARIABLE = 'AGENT_BOARD_CLAUDE_DIR';
const CLAUDE_CONFIG_VARIABLE = 'CLAUDE_CONFIG_DIR'; // Claude Code's own setting for its folder
export { TASK_MAX_AGE_MS }; // the task file's age limit, defined next to activeTaskCard in report-progress.mjs
export const HEARTBEAT_MIN_AGE_MS = 60 * 1000; // a task file written this recently was just reported by a step report
const USAGE_TOOL = 'report_usage';
const PROGRESS_TOOL = 'report_progress';
const SERIES_SPLIT_MS = 1;
const MAIN_ENTRY = 'main';
const INPUT_FIELDS = ['session_id', 'transcript_path', 'agent_id', 'agent_transcript_path', 'hook_event_name'];

export const JOB = { register: 'register', helperStop: 'helper-stop', main: 'main', end: 'end', beat: 'beat', catchup: 'catchup', cap: 'cap', offEnded: 'off-ended' };
const EVENT = { sessionStart: 'SessionStart', subagentStart: 'SubagentStart', subagentStop: 'SubagentStop', sessionEnd: 'SessionEnd' };

// The Claude folder this script reads (the cap reading's sign-in file): never written to.
export function claudeDirOf(env = process.env) {
  return env[CLAUDE_DIR_VARIABLE] || env[CLAUDE_CONFIG_VARIABLE] || join(homedir(), '.claude');
}

const ACCOUNT_OPTION_VARIABLE = 'CLAUDE_PLUGIN_OPTION_ACCOUNT'; // the plugin option `account` (Slice 86)
const DEFAULT_ACCOUNT = 'default';
const ACCOUNT_MAX_LENGTH = 100; // the board's limit (MAX_MODEL)
const CLAUDE_FOLDER_NAME = 'claude';
const CLAUDE_FOLDER_PREFIX = /^claude[-_.]+/;

// The Claude account these numbers belong to: the plugin option `account`, else the config folder's name
// (`.claude` is `default`, `.claude-b` is `b`). A short free-text label; never an email or an id.
export function accountOf(env = process.env) {
  const named = String(env[ACCOUNT_OPTION_VARIABLE] || '').trim().slice(0, ACCOUNT_MAX_LENGTH);
  if (named) return named;
  const folder = basename(claudeDirOf(env)).replace(/^\.+/, '');
  if (!folder || folder === CLAUDE_FOLDER_NAME) return DEFAULT_ACCOUNT;
  return (folder.replace(CLAUDE_FOLDER_PREFIX, '') || DEFAULT_ACCOUNT).slice(0, ACCOUNT_MAX_LENGTH);
}

// Debug-only: a device check reads these lines (the detached run has no other output).
function logDebug(text) {
  if (process.env.AGENT_BOARD_DEBUG) process.stderr.write(`usage-tick: ${text}\n`);
}

function safeName(id) {
  return String(id || '').trim().replace(/[^A-Za-z0-9_-]/g, '_');
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function removeQuietly(path) {
  try {
    unlinkSync(path);
  } catch { /* already gone */ }
}

function modifiedAt(path) {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return 0;
  }
}

// ---- The hook call: input, stamps, jobs, the detached start (no heavy module) ----

// The hook's stdin as a plain object, never waiting for input that does not come: a terminal, a closed stream, an
// error or HOOK_INPUT_WAIT_MS without an end all give what was read so far (an object, `{}` when nothing parses).
export function readHookInput(stream = process.stdin, waitMs = HOOK_INPUT_WAIT_MS) {
  return new Promise((resolve) => {
    if (!stream || stream.isTTY) {
      resolve({});
      return;
    }
    let text = '';
    let done = false;
    let timer = null;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        stream.pause();
        if (typeof stream.destroy === 'function') stream.destroy();
      } catch { /* fail open */ }
      resolve(parseHookInput(text));
    };
    timer = setTimeout(finish, waitMs);
    try {
      stream.setEncoding('utf8');
      stream.on('data', (chunk) => {
        text += chunk;
        if (text.length > HOOK_INPUT_MAX_CHARS) finish();
      });
      stream.on('end', finish);
      stream.on('error', finish);
    } catch {
      finish();
    }
  });
}

// Only the text fields the tick uses; anything else in the input is dropped.
export function parseHookInput(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return {};
  }
  return pickInputFields(value);
}

// Only the text fields the tick uses. A caller that already holds a parsed input (goal-reminder.mjs) passes it through
// here too (in requestTick), so a tool call's input and response never reach the detached run's environment.
export function pickInputFields(value) {
  const input = {};
  if (!isPlainObject(value)) return input;
  for (const name of INPUT_FIELDS) if (typeof value[name] === 'string' && value[name]) input[name] = value[name];
  return input;
}

function stampPath(stateDir, name) {
  return join(stateDir, STAMP_FOLDER, `${safeName(name)}.stamp`);
}

function stampIsDue(stateDir, name, gapMs, now) {
  const at = modifiedAt(stampPath(stateDir, name));
  return !at || now - at >= gapMs || at - now > gapMs; // a stamp from the future (clock set back) is due
}

function writeStamp(stateDir, name, now) {
  const path = stampPath(stateDir, name);
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, String(now));
    utimesSync(path, now / 1000, now / 1000);
  } catch { /* the next hook call simply asks again */ }
}

// The jobs a hook call owes, from the input and the stamps; every due stamp is written now (claimed), so a second hook call
// in the gap starts nothing. Reading only touches stamp files.
export function planJobs({ input = {}, env = process.env, now = Date.now() } = {}) {
  const stateDir = stateRoot(env);
  const event = input.hook_event_name || '';
  const session = input.session_id || '';
  const usageOn = reportUsageEnabled(env);
  const jobs = [];
  const claim = (job, name, gapMs) => {
    if (!stampIsDue(stateDir, name, gapMs, now)) return;
    writeStamp(stateDir, name, now);
    jobs.push(job);
  };
  if (!usageOn) noteUsageOff(stateDir, now);
  else if (offStampExists(stateDir)) jobs.push(JOB.offEnded);
  if (session) {
    if (event === EVENT.sessionStart || event === EVENT.subagentStart) jobs.push(JOB.register);
    else if (event === EVENT.subagentStop) jobs.push(JOB.register, JOB.helperStop);
    else if (event === EVENT.sessionEnd) jobs.push(JOB.register, JOB.end);
    else claim(JOB.main, `main-${session}`, MAIN_GAP_MS); // Stop, PostToolUse and any other event
    if (event !== EVENT.sessionEnd) claim(JOB.beat, `beat-${session}`, HEARTBEAT_GAP_MS);
  }
  claim(JOB.catchup, 'catchup', CATCHUP_GAP_MS);
  if (readPlanCapEnabled(env)) claim(JOB.cap, 'cap', CAP_GAP_MS);
  return normalizeJobs(jobs, usageOn);
}

// With the usage option off, only the open list's registration and the heartbeat remain; the main job turns into a
// registration (a session that is not on the list yet), so turning usage on never counts what came before.
function normalizeJobs(jobs, usageOn) {
  if (usageOn) return [...new Set(jobs)];
  const kept = new Set();
  for (const job of jobs) {
    if (job === JOB.main) kept.add(JOB.register);
    else if (job === JOB.register || job === JOB.beat) kept.add(job);
  }
  return [...kept];
}

function offStampExists(stateDir) {
  return modifiedAt(stampPath(stateDir, OFF_STAMP)) > 0;
}

// While the option is off a stamp holds the last time a hook saw it off; usage turned on again counts only later lines.
function noteUsageOff(stateDir, now) {
  const path = stampPath(stateDir, OFF_STAMP);
  const at = modifiedAt(path);
  if (at && now - at < OFF_NOTE_GAP_MS) return;
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, String(now));
  } catch { /* fail open */ }
}

function isFolder(path) {
  try {
    if (!path || !statSync(path).isDirectory()) return false;
    accessSync(path, constants.X_OK); // a folder that cannot be entered is no start folder
    return true;
  } catch {
    return false;
  }
}

// The folder the detached run starts in: never the calling session's folder (on Windows a running child holds its folder,
// so a finished worktree could not be removed). The home folder, else the system temp folder, else this script's own folder.
// The run needs no working folder of its own: the session's folders come in the payload's input and the entries.
export function runFolderOf(script = fileURLToPath(import.meta.url), home = homedir, temp = tmpdir) {
  const candidates = [() => home(), () => temp(), () => dirname(script)];
  for (const candidate of candidates) {
    try {
      const folder = candidate();
      if (isFolder(folder)) return folder;
    } catch { /* try the next one */ }
  }
  return dirname(script);
}

// The detached run starts in another folder, so a relative folder path in the environment is made absolute against this
// (the caller's) folder first.
export function withAbsolutePaths(env) {
  const out = { ...env };
  for (const name of [STATE_ROOT_VARIABLE, PLUGIN_DATA_VARIABLE, CLAUDE_DIR_VARIABLE, CLAUDE_CONFIG_VARIABLE]) {
    if (out[name] && !isAbsolute(out[name])) out[name] = resolve(out[name]);
  }
  return out;
}

function startBackgroundRun(env, spawnFn, payload) {
  const script = fileURLToPath(import.meta.url);
  const child = spawnFn(process.execPath, [script, RUN_FLAG], { cwd: runFolderOf(script), env: { ...withAbsolutePaths(env), [INPUT_VARIABLE]: JSON.stringify(payload) }, detached: true, stdio: 'ignore', windowsHide: true });
  if (child && typeof child.on === 'function') child.on('error', () => {});
  child.unref();
}

// What a hook calls: plan the jobs and, when there are any, start the background run with the input and jobs. Never
// walks a folder, never touches the network, never waits. Returns { skipped } or { started: true, jobs }.
export function requestTick({ input: given = {}, env = process.env, now = Date.now(), spawnFn = spawn } = {}) {
  const input = pickInputFields(given);
  let jobs;
  try {
    jobs = planJobs({ input, env, now });
  } catch {
    return { skipped: 'no plan' };
  }
  if (!jobs.length) {
    logDebug('nothing due, no run started');
    return { skipped: 'not due' };
  }
  try {
    startBackgroundRun(env, spawnFn, { input, jobs, now });
  } catch {
    return { skipped: 'no start' };
  }
  logDebug(`background run started (${jobs.join(',')})`);
  return { started: true, jobs };
}

function payloadFromEnv(env) {
  try {
    const value = JSON.parse(env[INPUT_VARIABLE] || '');
    return isPlainObject(value) ? { input: isPlainObject(value.input) ? value.input : {}, jobs: Array.isArray(value.jobs) ? value.jobs : [], now: Number(value.now) || Date.now() } : null;
  } catch {
    return null;
  }
}

// ---- The background run: modules the run needs are loaded when it starts ----

let sendCapReading;
let readGoal;
let readIdentity;
let touchIdentity;
let agentKindOf;
let emptyFileState;
let helperFileOf;
let labelOfState;
let metaDescriptionOf;
let metaKindOf;
let scanFile;
let subagentsFolderOf;
let modulesLoaded = false;

// Loads what only a run needs (Slice 30: the hook call never does). Safe to call again.
export async function loadRunModules() {
  if (modulesLoaded) return;
  ({ sendCapReading } = await import('./cap-reading.mjs'));
  ({ readGoal, readIdentity, touchIdentity } = await import('./hooks/hook-input.mjs'));
  ({ agentKindOf, emptyFileState, helperFileOf, labelOfState, metaDescriptionOf, metaKindOf, scanFile, subagentsFolderOf } = await import('./usage-report.mjs'));
  modulesLoaded = true;
}

function isTotalsShape(totals) {
  return isPlainObject(totals) && ['input', 'cacheWrite', 'cacheRead', 'output'].every((name) => Number.isFinite(totals[name]));
}

function isStringWhenPresent(value) {
  return value === undefined || typeof value === 'string';
}

function isEntryShape(entry) {
  return isPlainObject(entry) && typeof entry.path === 'string' && entry.path && typeof entry.sessionId === 'string' && Number.isFinite(entry.offset)
    && isPlainObject(entry.models) && Object.values(entry.models).every(isTotalsShape)
    && (entry.recent === undefined || Array.isArray(entry.recent))
    && ['cwd', 'folder', 'tail'].every((name) => isStringWhenPresent(entry[name]));
}

function readEntry(file) {
  try {
    const entry = JSON.parse(readFileSync(file, 'utf8'));
    return isEntryShape(entry) ? entry : null;
  } catch {
    return null;
  }
}

// Writes to a temp file and renames it over the state; when the rename fails the temp file is removed and the save has
// failed (no direct write: one killed half way could corrupt the state). False on failure.
function saveEntry(file, entry) {
  const temp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(temp, JSON.stringify(entry));
    renameSync(temp, file);
    return true;
  } catch {
    removeQuietly(temp);
  }
  process.stderr.write('usage-tick: state not saved, nothing sent\n');
  return false;
}

export function entryFileOf(stateDir, sessionId, helperId = '') {
  return join(stateDir, OPEN_FOLDER, safeName(sessionId), `${helperId ? safeName(helperId) : MAIN_ENTRY}.json`);
}

// The record file's creation time less a minute, or 0 when the file system has none (no cutoff then). A file
// copied from another session (a fork) holds lines older than its own creation: those are not this session's use.
export function birthFloorOf(path) {
  try {
    const { birthtimeMs } = statSync(path);
    return Number.isFinite(birthtimeMs) && birthtimeMs > 0 ? birthtimeMs - BIRTH_SLACK_MS : 0;
  } catch {
    return 0;
  }
}

function newEntry(file, minAtMs, now) {
  return { ...emptyFileState(), path: file.path, sessionId: file.sessionId, helperId: file.helperId, folder: file.folder, finished: false, floorMs: 0, minAtMs, lastGrowAt: now };
}

// The record files a hook input names: the main file, and (SubagentStart, SubagentStop) the helper's own file. Never
// a folder listing but the session's own `subagents` folder.
export function filesOfInput(input) {
  const session = input.session_id || '';
  const transcript = input.transcript_path || '';
  if (!session) return [];
  const folder = transcript ? basename(dirname(transcript)) : '';
  const files = [];
  if (transcript) files.push({ path: transcript, sessionId: session, helperId: '', folder });
  const helperId = input.agent_id || '';
  const helperPath = input.agent_transcript_path || helperFileOf(transcript, helperId);
  if (helperId && helperPath) files.push({ path: helperPath, sessionId: session, helperId, folder });
  return files;
}

// The helper files already in the session's own subagents folder (a session found while helpers run).
function helperFilesOf(input) {
  const dir = subagentsFolderOf(input.transcript_path);
  if (!dir) return [];
  let names = [];
  try {
    names = readdirSync(dir);
  } catch { /* none yet */ }
  const folder = basename(dirname(input.transcript_path));
  return names.filter((name) => /^agent-.+\.jsonl$/.test(name)).map((name) => ({ path: join(dir, name), sessionId: input.session_id, helperId: name.slice('agent-'.length, -'.jsonl'.length), folder }));
}

// Puts record files on the open list when they are not there yet; never touches one that is.
export function registerFiles(stateDir, files, { minAtMs = 0, now = Date.now() } = {}) {
  for (const file of files) {
    const entryFile = entryFileOf(stateDir, file.sessionId, file.helperId);
    if (readEntry(entryFile)) continue;
    saveEntry(entryFile, newEntry(file, minAtMs, now));
  }
}

// ---- Task, role and report building ----

// The task the session reported with report-progress.mjs, as { taskKey, step } (empty strings when none).
// The task file `{ key, step }` is written by report-progress.mjs (taskFilePath names it). Absent,
// unreadable or older than TASK_MAX_AGE_MS it means no task, so the use goes under the session key.
export function readTask(sessionId, taskRoot = undefined, now = Date.now()) {
  const task = readTaskFile(sessionId, taskRoot, now);
  return task ? { taskKey: task.key, step: task.step } : { taskKey: '', step: '' };
}

// The task file as { key, step, status, ageMs } or null (absent, unreadable, no key or too old).
// A file without `status` (written before Slice 13) counts as in_progress.
function readTaskFile(sessionId, taskRoot, now) {
  try {
    const file = taskFilePath(sessionId, taskRoot);
    const ageMs = now - statSync(file).mtimeMs;
    if (ageMs > TASK_MAX_AGE_MS) return null;
    const task = JSON.parse(readFileSync(file, 'utf8'));
    if (typeof task.key !== 'string' || !task.key) return null;
    return {
      key: task.key,
      step: typeof task.step === 'string' ? task.step : '',
      project: typeof task.project === 'string' ? task.project : '',
      status: typeof task.status === 'string' ? task.status : TASK_STATUS.inProgress,
      ageMs,
    };
  } catch {
    return null;
  }
}

// The kind is cached only once it was read from the helper's meta file; with no meta file yet the
// default is used for this run and the next run looks again.
function kindOf(file, known) {
  if (known && known.kindFromMeta) return { kind: known.kind, kindFromMeta: true };
  const fromMeta = metaKindOf(file);
  return fromMeta ? { kind: fromMeta, kindFromMeta: true } : { kind: agentKindOf(file), kindFromMeta: false };
}

// Slice 74: the role a main session reports as its agent kind. AGENT_BOARD_ROLE when set (a night driver names its
// session, cut to 40 characters), else "headless session" when the transcript's first record says "sdk-cli" (an
// undocumented hint, never required), else "chat". A helper keeps its agent type.
export const ROLE_HEADLESS = 'headless session';
export const ROLE_CHAT = 'chat';
const ENTRYPOINT_HEADLESS = 'sdk-cli';

// The role is the reporting session's own: `identity` is what that session's hook stored (session-identity.mjs).
export function roleOf(state, identity = null) {
  if (state.helperId) return state.kind;
  const named = ((identity && identity.role) || '').replace(/\s+/g, ' ').trim(); // already cut by readIdentity (hook-input.mjs ROLE_MAX_CHARS)
  if (named) return named;
  return state.entrypoint === ENTRYPOINT_HEADLESS ? ROLE_HEADLESS : ROLE_CHAT;
}

// What the thread was: a helper's description, a main session's custom title (from its hook) or first prompt; '' sends nothing.
function labelOf(state, identity = null) {
  return state.helperId ? state.description || '' : labelOfState(state, identity && identity.title);
}

function agentKeyOf(project, state) {
  const session = `${project}/session-${state.sessionId}`;
  return state.helperId ? `${session}/agent-${state.helperId}` : session;
}

function signatureOf(totals) {
  return [totals.input, totals.cacheWrite, totals.cacheRead, totals.output].join('|');
}

// The time sent with a series: the newest record time, moved one millisecond past the one last
// sent or attempted (a send that timed out may still have been stored) when the totals changed but
// no newer record time came (the board keeps one sample per time).
function recordAtToSend(totals) {
  const floor = Math.max(Date.parse(totals.sentRecordAt) || 0, Date.parse(totals.attemptedRecordAt) || 0);
  if (!floor || Date.parse(totals.recordAt) > floor) return totals.recordAt;
  return new Date(floor + SERIES_SPLIT_MS).toISOString();
}

// One report per model whose totals changed since the last send.
function reportsOfEntry(path, state, context) {
  const reports = [];
  const project = state.cwd ? context.projectOf(state.cwd) : null; // no cwd: skipped, never a name guessed from the folder (Slice 89)
  if (!project) return reports;
  const goal = state.sessionId ? readGoal(state.sessionId, context.taskRoot) : null;
  const sessionKey = (goal && goal.key) || `${project}/session-${state.sessionId}`; // the plugin's card key when the session reported one
  const task = readTask(state.sessionId, context.taskRoot);
  const identity = state.sessionId ? readIdentity(state.sessionId, context.taskRoot) : null;
  for (const [model, totals] of Object.entries(state.models)) {
    if (!totals.recordAt || signatureOf(totals) === totals.sentSignature) continue;
    const recordAt = recordAtToSend(totals);
    const args = {
      agent_key: agentKeyOf(project, state),
      model,
      record_at: recordAt,
      input_tokens: totals.input,
      cache_write_tokens: totals.cacheWrite,
      cache_read_tokens: totals.cacheRead,
      output_tokens: totals.output,
      task_key: task.taskKey || sessionKey,
      agent_kind: roleOf(state, identity),
    };
    const label = labelOf(state, identity);
    if (label) args.label = label;
    if (task.step) args.step = task.step;
    if (context.environment) args.environment = context.environment;
    args.account = accountOf(context.env);
    reports.push({ path, model, recordAt, signature: signatureOf(totals), args });
  }
  return reports;
}

// An entry that throws for any reason is dropped from `states` and the other entries go on: one entry never stops the run.
export function pendingReports(states, context) {
  const reports = [];
  for (const [path, state] of Object.entries(states)) {
    try {
      reports.push(...reportsOfEntry(path, state, context));
    } catch {
      delete states[path];
    }
  }
  return reports;
}

async function sendAll(config, reports, options) {
  const outcomes = await Promise.all(reports.map((report) => callTool(config, USAGE_TOOL, report.args, { timeoutMs: SEND_TIMEOUT_MS, ...options })));
  return outcomes.map((outcome, index) => ({ report: reports[index], outcome }));
}

// The board answers stored:false when it kept an earlier sample for that series and time.
function isStored(outcome) {
  return outcome.ok && !(outcome.data && typeof outcome.data === 'object' && outcome.data.stored === false);
}

function markAttempted(states, reports) {
  for (const report of reports) states[report.path].models[report.model].attemptedRecordAt = report.recordAt;
}

function markSent(states, results) {
  let failures = 0;
  for (const { report, outcome } of results) {
    if (!isStored(outcome)) {
      failures += 1;
      continue;
    }
    const totals = states[report.path].models[report.model];
    totals.sentRecordAt = report.recordAt;
    totals.sentSignature = report.signature;
  }
  return failures;
}

// Sends in small batches. Before each batch the record times about to be sent are saved as
// attempted, so a send that times out but was stored never pins the series to old totals.
async function sendInBatches({ config, reports, states, save, options }) {
  let sent = 0;
  let failed = 0;
  for (let from = 0; from < reports.length; from += SEND_BATCH_SIZE) {
    const batch = reports.slice(from, from + SEND_BATCH_SIZE);
    markAttempted(states, batch);
    if (!save()) return { sent, failed: failed + reports.length - from };
    const bad = markSent(states, await sendAll(config, batch, options));
    failed += bad;
    sent += batch.length - bad;
  }
  return { sent, failed };
}

function projectResolver(env) {
  const cache = new Map();
  return (cwd) => {
    if (!cache.has(cwd)) cache.set(cwd, projectSlug(cwd, env)); // the git lookup runs once per folder
    return cache.get(cwd);
  };
}

// ---- Reading one record file ----

// The larger of each count wins, so a total is never sent lower than one already sent (a rewritten file read from zero
// may come out lower; the board counts a lower total as a restart and would count the use twice). The sent marks of the
// previous state stay with their model.
function foldPrevious(previous, next) {
  for (const [model, before] of Object.entries(previous.models || {})) {
    const now = next.models[model] || { ...before, input: 0, cacheWrite: 0, cacheRead: 0, output: 0, recordAt: '' };
    for (const name of ['input', 'cacheWrite', 'cacheRead', 'output']) now[name] = Math.max(now[name], before[name]);
    if (before.recordAt > now.recordAt) now.recordAt = before.recordAt;
    for (const name of ['sentRecordAt', 'attemptedRecordAt', 'sentSignature']) now[name] = before[name] || now[name] || '';
    next.models[model] = now;
  }
  return next;
}

function hasUnsent(entry) {
  return Object.values(entry.models).some((totals) => totals.recordAt && signatureOf(totals) !== totals.sentSignature);
}

// Reads the file's new lines into the entry (never throws for a missing file: nothing new). Returns the new entry.
function readNewLines(entry, now) {
  let size;
  try {
    size = statSync(entry.path).size;
  } catch {
    return entry; // gone, or not written yet (normal at SessionStart)
  }
  const floorMs = entry.floorMs || birthFloorOf(entry.path);
  const minAtMs = Math.max(floorMs, entry.minAtMs || 0);
  const scanned = scanFile(entry.path, entry, { sinceMs: floorMs, minAtMs });
  const next = foldPrevious(entry, { ...entry, ...scanned, floorMs, ...kindOf({ path: entry.path, helperId: entry.helperId }, entry), description: metaDescriptionOf({ path: entry.path, helperId: entry.helperId }) });
  next.lastGrowAt = scanned.offset > entry.offset || size > entry.offset ? now : entry.lastGrowAt || now;
  return next;
}

// Reads one open-list entry, saves it, sends what changed, saves the sent marks. { sent, failed } or { skipped }.
async function refreshEntry(ctx, entryFile, entry, { finish = false } = {}) {
  let next;
  try {
    next = readNewLines(entry, ctx.now);
  } catch {
    next = entry; // a read error: the entry stays as it was, the catch-up tries again
  }
  if (finish) next.finished = true;
  if (!saveEntry(entryFile, next)) return { skipped: 'state not saved' };
  if (next.helperId === '' && next.offset > entry.offset) touchIdentity(next.sessionId, ctx.taskRoot); // new bytes: the session is live, so its identity file's age restarts
  const states = { [next.path]: next };
  const reports = pendingReports(states, ctx.context);
  const tally = await sendInBatches({ config: ctx.config, reports, states, save: () => saveEntry(entryFile, next), options: ctx.options });
  saveEntry(entryFile, next);
  if (tally.failed) process.stderr.write(`usage-tick: ${tally.failed} report(s) skipped\n`);
  return { ...tally, entry: next };
}

// ---- Jobs ----

async function readFile(ctx, file, options) {
  const entryFile = entryFileOf(ctx.stateDir, file.sessionId, file.helperId);
  const entry = readEntry(entryFile) || newEntry(file, ctx.minAtMs || 0, ctx.now);
  return refreshEntry(ctx, entryFile, entry, options);
}

function addTallies(total, part) {
  total.sent += part.sent || 0;
  total.failed += part.failed || 0;
}

function removeIfEmpty(folder) {
  try {
    rmdirSync(folder);
  } catch { /* not empty */ }
}

function listEntries(stateDir) {
  const root = join(stateDir, OPEN_FOLDER);
  const found = [];
  let sessions = [];
  try {
    sessions = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  } catch { /* no open list yet */ }
  for (const session of sessions) {
    const folder = join(root, session.name);
    let names = [];
    try {
      names = readdirSync(folder).filter((name) => name.endsWith('.json'));
    } catch { /* gone */ }
    for (const name of names) found.push({ folder, file: join(folder, name) });
  }
  return found;
}

// An entry that is done: finished or gone with nothing unsent, or unfinished with no growth for a day and nothing unsent.
function isDone(entry, now) {
  if (hasUnsent(entry)) return false;
  const fileTime = modifiedAt(entry.path);
  if (entry.finished) return true;
  // A record file that does not exist yet is normal at SessionStart (probe, Slice 99 item 1): gone only after a grace.
  if (!fileTime) return now - (entry.lastGrowAt || 0) > GONE_GRACE_MS;
  return now - Math.max(fileTime, entry.lastGrowAt || 0) > IDLE_REMOVE_MS;
}

function hasGrown(entry) {
  try {
    return statSync(entry.path).size !== entry.offset;
  } catch {
    return false;
  }
}

// Slice 99 item 3: at most once an hour per account, any hook's run goes over the open list only (never the projects folder).
export async function catchUp(ctx) {
  const tally = { sent: 0, failed: 0, removed: 0 };
  for (const { folder, file } of listEntries(ctx.stateDir)) {
    const entry = readEntry(file);
    if (!entry) {
      removeQuietly(file);
      removeIfEmpty(folder);
      continue;
    }
    let current = entry;
    if (hasGrown(entry) || hasUnsent(entry)) {
      const outcome = await refreshEntry(ctx, file, entry);
      addTallies(tally, outcome);
      if (outcome.entry) current = outcome.entry;
    }
    if (isDone(current, ctx.now)) {
      removeQuietly(file);
      removeIfEmpty(folder);
      tally.removed += 1;
    }
  }
  removeOldState(ctx.stateDir, ctx.now);
  removeOldStamps(ctx.stateDir, ctx.now);
  return tally;
}

// Slice 99 item 5: the older version's state, gate and lock go only when none of them changed for a day (a session still on
// the older plugin version uses them, and losing its state would make it send lower totals).
export function removeOldState(stateDir, now) {
  const paths = OLD_STATE_FILES.map((name) => join(stateDir, name)).filter((path) => modifiedAt(path));
  if (!paths.length || paths.some((path) => now - modifiedAt(path) < OLD_STATE_MIN_AGE_MS)) return false;
  for (const path of paths) rmSync(path, { force: true });
  return true;
}

function removeOldStamps(stateDir, now) {
  const folder = join(stateDir, STAMP_FOLDER);
  let names = [];
  try {
    names = readdirSync(folder);
  } catch { /* none */ }
  for (const name of names) {
    if (name === `${OFF_STAMP}.stamp`) continue;
    const path = join(folder, name);
    if (now - modifiedAt(path) > IDLE_REMOVE_MS) removeQuietly(path);
  }
}

// Usage turned on again: every open entry counts only lines newer than the last time a hook saw the option off.
function applyOffEnded(ctx) {
  const path = stampPath(ctx.stateDir, OFF_STAMP);
  let at = 0;
  try {
    at = Number(readFileSync(path, 'utf8').trim()) || modifiedAt(path);
  } catch { /* no stamp */ }
  if (!at) return;
  ctx.minAtMs = at;
  for (const { file } of listEntries(ctx.stateDir)) {
    const entry = readEntry(file);
    if (entry && saveEntry(file, { ...entry, minAtMs: Math.max(entry.minAtMs || 0, at) }) === false) return;
  }
  removeQuietly(path);
}

// The task heartbeat (Slice 13): one report_progress per task still being worked on, with only the
// key, the project and status in_progress, so the board moves heartbeat_at and keeps every other
// field. Nothing is sent for a task file that is gone, older than 24 hours, written in the last minute
// (a step report just went out) or not in_progress (waiting or blocked).
export function heartbeatArgs(activeSessions, taskRoot, now) {
  const byKey = new Map();
  for (const sessionId of activeSessions) {
    const task = readTaskFile(sessionId, taskRoot, now);
    if (!task || task.status !== TASK_STATUS.inProgress || task.ageMs < HEARTBEAT_MIN_AGE_MS) continue;
    // The project the report used; only a file written before it was stored falls back to the key prefix.
    const project = task.project || (task.key.includes('/') ? task.key.split('/')[0] : '');
    // The session id rides along unsent (not enumerable) so the sender log names the session, not a key tail.
    if (project) byKey.set(task.key, Object.defineProperty({ key: task.key, project }, 'sessionId', { value: sessionId }));
  }
  return [...byKey.values()];
}

// A sent heartbeat is a report, so the task file's age restarts: an active task never ages past 24 hours.
function refreshTaskFiles(activeSessions, taskRoot, sentKeys, now) {
  for (const sessionId of activeSessions) {
    const task = readTaskFile(sessionId, taskRoot, now);
    if (!task || !sentKeys.has(task.key)) continue;
    try {
      utimesSync(taskFilePath(sessionId, taskRoot), now / 1000, now / 1000);
    } catch { /* fail open */ }
  }
}

async function runHeartbeats({ config, activeSessions, taskRoot, now, options }) {
  try {
    const beats = heartbeatArgs(activeSessions, taskRoot, now);
    const outcomes = await Promise.all(beats.map((args) => sendCardReport(taskRoot, 'usage-tick', args.sessionId, config, PROGRESS_TOOL, args, { timeoutMs: SEND_TIMEOUT_MS, ...options })));
    const sentKeys = new Set(beats.filter((_, i) => outcomes[i].ok).map((args) => args.key));
    refreshTaskFiles(activeSessions, taskRoot, sentKeys, now);
    if (beats.length) process.stderr.write(`usage-tick: heartbeat ${sentKeys.size} of ${beats.length} task(s) sent\n`);
  } catch (error) {
    process.stderr.write(`usage-tick: heartbeat skipped (${error && error.name})\n`);
  }
}

// The cap reading (Slice 11 part B). Its failure never stops the other jobs.
async function runCapReading({ config, claudeDir, stateDir, clock, options, account }) {
  try {
    const outcome = await sendCapReading({ config, claudeDir, stateDir, clock, options, account });
    logDebug(outcome.sent ? `cap reading sent (${outcome.source})` : `cap reading skipped (${outcome.skipped})`);
  } catch (error) {
    process.stderr.write(`usage-tick: cap reading skipped (${error && error.name})\n`);
  }
}

async function guarded(job, work) {
  try {
    return await work();
  } catch (error) {
    process.stderr.write(`usage-tick: ${job} skipped (${error && error.name}: ${error && error.message})\n`);
    logDebug(`${job} error: ${error && (error.stack || error.message)}`);
    return { skipped: 'error' };
  }
}

// One job of a run; the token jobs (`helper-stop`, `main`, `end`, `catchup`, `cap`) need the usage option on.
async function runJob(job, ctx) {
  const { input } = ctx;
  if (job === JOB.register) registerFiles(ctx.stateDir, [...filesOfInput(input), ...helperFilesOf(input)], { minAtMs: ctx.minAtMs, now: ctx.now });
  else if (job === JOB.helperStop) addTallies(ctx.tally, await readOwn(ctx, (file) => file.helperId, { finish: true }));
  else if (job === JOB.main) addTallies(ctx.tally, await readOwn(ctx, (file) => !file.helperId));
  else if (job === JOB.end) addTallies(ctx.tally, await readOwn(ctx, (file) => !file.helperId, { finish: true }));
  else if (job === JOB.catchup) addTallies(ctx.tally, await catchUp(ctx));
  else if (job === JOB.cap) await runCapReading({ config: ctx.config, claudeDir: claudeDirOf(ctx.env), stateDir: ctx.stateDir, clock: ctx.capClock, options: ctx.options, account: accountOf(ctx.env) });
  else if (job === JOB.beat) await beat(ctx);
}

async function readOwn(ctx, wanted, options = {}) {
  const total = { sent: 0, failed: 0 };
  for (const file of filesOfInput(ctx.input).filter(wanted)) addTallies(total, await readFile(ctx, file, options));
  return total;
}

// The task heartbeat and the identity file's age for the hook's own session.
async function beat(ctx) {
  const session = ctx.input.session_id;
  if (!session) return;
  touchIdentity(session, ctx.taskRoot, ctx.now);
  await runHeartbeats({ config: ctx.config, activeSessions: new Set([session]), taskRoot: ctx.taskRoot, now: ctx.now, options: ctx.options });
}

const TOKEN_JOBS = new Set([JOB.helperStop, JOB.main, JOB.end, JOB.catchup, JOB.cap]);

// The background run (`--run`): `input` is the hook's input, `jobs` what planJobs owed. Returns { skipped } or { sent, failed }.
export async function runTick({ env = process.env, now = Date.now(), taskRoot = stateRoot(env), options = {}, capClock = Date.now, input = {}, jobs = planJobs({ input, env, now }) } = {}) {
  const config = resolveConfig(env);
  if (!config) return { skipped: 'no token' };
  await loadRunModules();
  const usageOn = reportUsageEnabled(env);
  const stateDir = stateRoot(env);
  const ctx = { config, env, now, taskRoot, options, input, stateDir, capClock, tally: { sent: 0, failed: 0 }, minAtMs: 0 };
  ctx.context = { projectOf: projectResolver(env), taskRoot, environment: resolveEnvironment(env), env };
  if (!usageOn) logDebug('usage off, heartbeat only');
  if (usageOn && jobs.includes(JOB.offEnded)) applyOffEnded(ctx);
  const order = [JOB.register, JOB.helperStop, JOB.main, JOB.end, JOB.beat, JOB.catchup, JOB.cap];
  for (const job of order.filter((name) => jobs.includes(name))) {
    if (TOKEN_JOBS.has(job) && !usageOn) continue;
    await guarded(job, () => runJob(job, ctx));
  }
  return usageOn ? ctx.tally : { ...ctx.tally, heartbeatOnly: true };
}

// The reason a run was skipped: the error's name on stderr, and (the background run's stderr goes nowhere) the name and
// the first line of its message in `usage-tick.log` in the state folder, the last one only. Never throws.
function logSkipped(error) {
  process.stderr.write(`usage-tick: skipped (${error && error.name})\n`);
  try {
    const root = stateRoot();
    mkdirSync(root, { recursive: true });
    const message = String((error && error.message) || '').split('\n')[0].slice(0, 200);
    writeFileSync(join(root, LOG_FILE), `${new Date().toISOString()} ${error && error.name}: ${message}\n`);
  } catch { /* fails open */ }
}

// A script path that cannot be resolved counts as not invoked directly: the import must never throw.
function isInvokedDirectly() {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

async function main() {
  if (process.argv.includes(RUN_FLAG)) {
    const payload = payloadFromEnv(process.env);
    if (payload) await runTick({ input: payload.input, jobs: payload.jobs, now: payload.now });
    return;
  }
  requestTick({ input: await readHookInput() });
}

if (isInvokedDirectly()) {
  for (const event of ['uncaughtException', 'unhandledRejection']) process.on(event, () => { process.exitCode = 0; }); // fail open: a late socket error must not turn the exit code non-zero (Slice 83)
  main()
    .catch(logSkipped)
    .finally(() => {
      process.exitCode = 0; // Slice 83: no process.exit after a fetch (libuv assertion under load on Windows); let the loop drain
    });
}
