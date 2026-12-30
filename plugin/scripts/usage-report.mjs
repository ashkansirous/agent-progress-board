/* global structuredClone, Buffer */
// Running token totals per agent and model, read from Claude Code's own session records
// (Slice 11 part A). Pure file reading: no network, no board. usage-tick.mjs sends the totals.
//
// Layout under the projects folder:
//   <project>/<session>.jsonl                          the main session
//   <project>/<session>/subagents/agent-<id>.jsonl     a helper (+ agent-<id>.meta.json)
// Each assistant line holds message.model and message.usage with the four token kinds.
import { closeSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';

export const MAIN_KIND = 'main';
const DEFAULT_HELPER_KIND = 'agent';
const SUBAGENT_DIR = 'subagents';
const SESSION_EXT = '.jsonl';
const HELPER_PREFIX = 'agent-';
const META_EXT = '.meta.json';
const ASSISTANT_TYPE = 'assistant';
const NEWLINE = 0x0a;
const RECENT_IDS = 50;
const CHUNK_BYTES = 1024 * 1024; // one read of a record file; the lock is refreshed between reads
export const TAIL_BYTES = 64;

export function emptyTotals() {
  return { input: 0, cacheWrite: 0, cacheRead: 0, output: 0, recordAt: '', sentRecordAt: '', attemptedRecordAt: '', sentSignature: '' };
}

export function emptyFileState() {
  return { offset: 0, tail: '', cwd: '', entrypoint: '', prompt: '', hintParses: 0, hinted: false, models: {}, recent: [] };
}

// Slice 74: what a main session was, read from its own records. `entrypoint` is the first record's (an undocumented
// hint: "sdk-cli" is a headless run), `prompt` the start of the first real user prompt. The custom title is not read from
// the transcript: the session's own hook stores the documented `session_title` (hooks/session-identity.mjs).
export const LABEL_PROMPT_CHARS = 80;
export const MAX_LABEL_CHARS = 120;
const COMMAND_NAME = /<command-name>\s*([^<]*?)\s*<\/command-name>/;
const COMMAND_ARGS = /<command-args>([\s\S]*?)<\/command-args>/;

function oneLine(text) {
  return text.replace(/\s+/g, ' ').trim();
}

function promptText(content) {
  if (typeof content === 'string') return content;
  const block = Array.isArray(content) ? content.find((part) => part && part.type === 'text' && typeof part.text === 'string') : null;
  return block ? block.text : '';
}

// Records Claude Code injects as "user" text: they are never what the person asked. A prompt that merely starts with
// "<" (a person's own text) is kept. `/clear` carries no task, so it is no label either.
const INJECTED_PREFIXES = ['<system-reminder>', '<local-command-', '<command-message>', '<command-name>', '<command-args>'];
const NO_TASK_COMMANDS = new Set(['/clear']);
const SECRET_MASK = '…';
const URL_WITH_CREDENTIALS = /\b[a-z][a-z0-9+.-]*:\/\/[^\s/@]+@\S*/gi;
const KEY_VALUE_SECRET = /\b[\w-]*(?:key|token|secret|passw(?:or)?d|pwd|auth|credential|bearer)[\w-]*\s*[=:]\s*(?:bearer\s+)?\S+/gi;
const BEARER_SECRET = /\bbearer\s+\S+/gi;
const LONG_TOKEN_CHARS = 32;
const MIXED_TOKEN_CHARS = 16;
const SYMBOLS = /[+/=!@#$%^&*~]/;

// A word that looks like a credential: 32 or more token characters, or 16 or more mixing letters and digits with both
// letter cases or a symbol ("a1B2..." / "ab12+cd..."). A kebab-case word with digits ("build-all-wave-7-fixes") is not.
function looksLikeSecret(word) {
  const core = word.replace(/^[^\w+/=]+|[^\w+/=]+$/g, '');
  if (core.length >= LONG_TOKEN_CHARS && /^[\w+/=.-]+$/.test(core)) return true;
  if (core.length < MIXED_TOKEN_CHARS || !/\d/.test(core) || !/[A-Za-z]/.test(core)) return false;
  return (/[a-z]/.test(core) && /[A-Z]/.test(core)) || SYMBOLS.test(core);
}

// The one mask for text that leaves this machine as a label (a prompt, a session title, a helper's description):
// credentials in a URL, "key=value" secrets, bearer tokens and credential-looking words become "…".
export function maskSecrets(text) {
  const plain = String(text || '').replace(URL_WITH_CREDENTIALS, SECRET_MASK).replace(KEY_VALUE_SECRET, SECRET_MASK).replace(BEARER_SECRET, SECRET_MASK);
  return plain.split(/(\s+)/).map((part) => (looksLikeSecret(part) ? SECRET_MASK : part)).join('');
}

// The mask's regexes cost more on a long run, so the text is bounded first: cut to 1024 characters, masked, then cut
// to the label length.
const LABEL_MASK_INPUT_CHARS = 1024;
function maskedLine(text, max) {
  return oneLine(maskSecrets(boundedWords(String(text || '').trim()))).slice(0, max);
}

// The first 1024 characters; a word the cut lands inside is dropped whole, so no fragment of a token survives below the
// mask's length thresholds.
export function boundedWords(text) {
  const cut = text.slice(0, LABEL_MASK_INPUT_CHARS);
  return text.length > cut.length && !/\s/.test(text[cut.length]) ? cut.replace(/\S+$/, '') : cut;
}

function cleanLabel(text) {
  return maskedLine(text, LABEL_PROMPT_CHARS);
}

// A user prompt as one readable line: a slash command keeps its name and arguments ("/build-all wave 6"), a
// system-injected record is no prompt at all.
export function promptLabelOf(content) {
  const text = promptText(content);
  const name = COMMAND_NAME.exec(text);
  if (name) {
    if (NO_TASK_COMMANDS.has(name[1])) return '';
    const args = COMMAND_ARGS.exec(text);
    return cleanLabel(`${name[1]} ${args ? args[1] : ''}`);
  }
  const start = text.trimStart();
  if (INJECTED_PREFIXES.some((prefix) => start.startsWith(prefix))) return '';
  return cleanLabel(text);
}

// The hints are looked for in a bounded part of the file: at most MAX_HINT_PARSES lines parsed (`state.hintParses`), none
// longer than MAX_HINT_LINE_CHARS (a tool result is a "user" line and can be huge), so a session with no real prompt never
// re-parses its records on every tick.
export const MAX_HINT_PARSES = 200;
export const MAX_HINT_LINE_CHARS = 64 * 1024;
export const HEAD_BYTES = 256 * 1024;

function wantsHints(state, line) {
  if ((state.hintParses || 0) >= MAX_HINT_PARSES || line.length > MAX_HINT_LINE_CHARS) return false;
  return (!state.entrypoint && line.includes('"entrypoint"')) || (!state.prompt && line.includes('"type":"user"'));
}

function takeHints(state, line) {
  if (!wantsHints(state, line)) return;
  state.hintParses = (state.hintParses || 0) + 1;
  const record = safeParse(line);
  if (!record) return;
  if (!state.entrypoint && typeof record.entrypoint === 'string') state.entrypoint = record.entrypoint;
  if (!state.prompt && record.type === 'user' && !record.isMeta && !record.isSidechain) state.prompt = promptLabelOf(record.message?.content);
}

// A state saved before the hint fields existed has an offset but no hints: read the head of the file once (bounded) for them.
function takeHeadHints(path, state, size) {
  const length = Math.min(size, state.offset, HEAD_BYTES);
  const text = readFrom(path, 0, length).toString('utf8');
  const lines = text.split('\n');
  if (length < state.offset) lines.pop(); // the cut-off last line is partial
  for (const line of lines) if (line) takeHints(state, line);
}

function safeParse(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

// The label a main session reports: its custom title (the hook's `session_title`, passed in), else the start of its
// first prompt ('' when it has neither).
export function labelOfState(state, title = '') {
  return maskedLine(title, MAX_LABEL_CHARS) || state.prompt || '';
}

function count(value) {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

// One record line -> { model, at, cwd, usage } or null when it is not an assistant message with usage.
export function parseUsageLine(line) {
  let record;
  try {
    record = JSON.parse(line);
  } catch {
    return null;
  }
  const message = record && record.message;
  if (!record || record.type !== ASSISTANT_TYPE || !message || !message.usage) return null;
  if (typeof message.model !== 'string' || !message.model || message.model.startsWith('<')) return null;
  return {
    model: message.model,
    id: typeof message.id === 'string' ? message.id : '',
    at: typeof record.timestamp === 'string' ? record.timestamp : '',
    cwd: typeof record.cwd === 'string' ? record.cwd : '',
    usage: message.usage,
  };
}

function usageCounts(usage) {
  return [
    count(usage.input_tokens),
    count(usage.cache_creation_input_tokens),
    count(usage.cache_read_input_tokens),
    count(usage.output_tokens),
  ];
}

// Claude Code writes one message on several lines (one per content block), each with the same
// id and usage. The most recent ids are kept in the state so a message split across two scans is
// counted once; a repeat with larger numbers adds only the difference (the larger value counts).
function takeNewCounts(state, parsed) {
  const counts = usageCounts(parsed.usage);
  if (!parsed.id) return counts;
  const seen = state.recent.find((entry) => entry.id === parsed.id && entry.model === parsed.model);
  if (!seen) {
    state.recent.push({ id: parsed.id, model: parsed.model, counts });
    if (state.recent.length > RECENT_IDS) state.recent.shift();
    return counts;
  }
  const extra = counts.map((value, index) => Math.max(0, value - seen.counts[index]));
  seen.counts = seen.counts.map((value, index) => Math.max(value, counts[index]));
  return extra;
}

function addRecord(state, parsed) {
  const totals = state.models[parsed.model] || emptyTotals();
  const [input, cacheWrite, cacheRead, output] = takeNewCounts(state, parsed);
  totals.input += input;
  totals.cacheWrite += cacheWrite;
  totals.cacheRead += cacheRead;
  totals.output += output;
  if (parsed.at > totals.recordAt) totals.recordAt = parsed.at;
  state.models[parsed.model] = totals;
  if (!state.cwd && parsed.cwd) state.cwd = parsed.cwd;
}

function readFrom(path, offset, size) {
  const buffer = Buffer.alloc(size - offset);
  const handle = openSync(path, 'r');
  try {
    readSync(handle, buffer, 0, buffer.length, offset);
  } finally {
    closeSync(handle);
  }
  return buffer;
}

function tailHex(path, offset) {
  return readFrom(path, Math.max(0, offset - TAIL_BYTES), offset).toString('hex');
}

// True when the file still starts with what was read before: it is at least as long as the saved
// offset and the 64 bytes before that offset are unchanged. A file never read (offset 0) continues.
function continuesPrevious(path, previous, size) {
  if (previous.offset === 0) return true;
  if (size < previous.offset) return false;
  return tailHex(path, previous.offset) === previous.tail;
}

// Counts a line when no "since" time is set, or when the line's own time is after it.
function isCounted(parsed, sinceMs) {
  return !sinceMs || Date.parse(parsed.at) > sinceMs;
}

// The folder holding a session's helper files: next to its record file, in a folder of the same name ('' when the path
// is no record file). Slice 99: the one place the tick names it, so it never lists the projects folder.
export function subagentsFolderOf(transcriptPath) {
  const transcript = typeof transcriptPath === 'string' ? transcriptPath : '';
  return transcript.endsWith(SESSION_EXT) ? join(transcript.slice(0, -SESSION_EXT.length), SUBAGENT_DIR) : '';
}

// The helper's record file path from the session's record file and the helper's id ('' when either is missing).
export function helperFileOf(transcriptPath, helperId) {
  const dir = subagentsFolderOf(transcriptPath);
  return dir && helperId ? join(dir, `${HELPER_PREFIX}${helperId}${SESSION_EXT}`) : '';
}

// Reads only the new complete lines of one record file and returns the updated state (the given
// state is not changed). A half-written last line is left for the next scan. A file whose last 64
// bytes before the saved offset changed, or that got shorter, was rewritten and is read from zero.
// options.sinceMs: for a file read from zero (first seen or rewritten) only lines whose own time
// is after it count, so a copied history is never counted. Throws only on a file error.
export function scanFile(path, previous = emptyFileState(), options = {}) {
  const size = statSync(path).size;
  const state = continuesPrevious(path, previous, size) ? structuredClone(previous) : emptyFileState();
  state.recent = state.recent || [];
  if (!state.hinted) {
    if (state.offset > 0) takeHeadHints(path, state, size);
    state.hinted = true;
  }
  if (size === state.offset) return state;
  // Slice 99: `minAtMs` holds for every line of every read, not only a read from zero (usage turned on again counts only later lines).
  const sinceMs = Math.max(state.offset === 0 ? options.sinceMs || 0 : 0, options.minAtMs || 0);
  const touch = options.touch || (() => {});
  let chunkSize = CHUNK_BYTES;
  while (state.offset < size) {
    const buffer = readFrom(path, state.offset, Math.min(size, state.offset + chunkSize));
    const end = buffer.lastIndexOf(NEWLINE) + 1;
    if (end === 0) {
      if (state.offset + buffer.length >= size) break; // a half-written last line: left for the next scan
      chunkSize *= 2; // one line longer than the chunk: read more
      continue;
    }
    chunkSize = CHUNK_BYTES;
    for (const line of buffer.subarray(0, end).toString('utf8').split('\n')) {
      const parsed = line ? parseUsageLine(line) : null;
      if (parsed && isCounted(parsed, sinceMs)) addRecord(state, parsed);
      if (line) takeHints(state, line);
    }
    state.offset += end;
    touch();
  }
  state.tail = tailHex(path, state.offset);
  return state;
}

// The helper's agent type from its meta file, or '' when the meta file is missing or unreadable.
function readMetaType(helperPath) {
  try {
    const meta = JSON.parse(readFileSync(helperPath.slice(0, -SESSION_EXT.length) + META_EXT, 'utf8'));
    return typeof meta.agentType === 'string' && meta.agentType ? meta.agentType : DEFAULT_HELPER_KIND;
  } catch {
    return '';
  }
}

function readAgentType(helperPath) {
  return readMetaType(helperPath) || DEFAULT_HELPER_KIND;
}

// The helper's description from its meta file (what the parent asked it to do), cut to a label; '' when there is none.
export function metaDescriptionOf(file) {
  if (!file.helperId) return '';
  try {
    const meta = JSON.parse(readFileSync(file.path.slice(0, -SESSION_EXT.length) + META_EXT, 'utf8'));
    return typeof meta.description === 'string' ? oneLine(maskSecrets(meta.description)).slice(0, MAX_LABEL_CHARS) : '';
  } catch {
    return '';
  }
}

// The kind as read from the file's meta file ('' when there is none yet); a main file is always MAIN_KIND.
export function metaKindOf(file) {
  return file.helperId ? readMetaType(file.path) : MAIN_KIND;
}

function safeList(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

// The agent type of a helper file (its .meta.json), or MAIN_KIND for a main session file. Reads
// the meta file, so a caller asks only for files it will scan.
export function agentKindOf(file) {
  return file.helperId ? readAgentType(file.path) : MAIN_KIND;
}

function listHelpers(projectDir, sessionId, withKinds) {
  const dir = join(projectDir, sessionId, SUBAGENT_DIR);
  return safeList(dir)
    .filter((entry) => entry.isFile() && entry.name.startsWith(HELPER_PREFIX) && entry.name.endsWith(SESSION_EXT))
    .map((entry) => ({
      path: join(dir, entry.name),
      folder: basename(projectDir),
      sessionId,
      helperId: entry.name.slice(HELPER_PREFIX.length, -SESSION_EXT.length),
      kind: withKinds ? readAgentType(join(dir, entry.name)) : '',
    }));
}

function listProject(projectDir, withKinds) {
  const found = [];
  for (const entry of safeList(projectDir)) {
    if (!entry.isFile() || !entry.name.endsWith(SESSION_EXT)) continue;
    const sessionId = basename(entry.name, SESSION_EXT);
    found.push({ path: join(projectDir, entry.name), folder: basename(projectDir), sessionId, helperId: '', kind: MAIN_KIND });
    found.push(...listHelpers(projectDir, sessionId, withKinds));
  }
  return found;
}

// Every main-session and helper record file under a projects folder. withKinds false leaves a
// helper's kind empty (no meta file is read; use agentKindOf for the files that are scanned).
export function listRecordFiles(projectsDir, { withKinds = true } = {}) {
  const found = [];
  for (const entry of safeList(projectsDir)) {
    if (entry.isDirectory()) found.push(...listProject(join(projectsDir, entry.name), withKinds));
  }
  return found;
}
