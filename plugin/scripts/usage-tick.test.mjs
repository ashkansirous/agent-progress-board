/* global process, setTimeout, clearTimeout, URL */
// Tests for usage-tick.mjs (Slice 99): a fake board and temp folders; the real board, a real ~/.claude folder and the
// real token are never touched.
// Run: node --test plugin/scripts/usage-tick.test.mjs
import assert from 'node:assert/strict';
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import { spawn } from 'node:child_process';
import { after, before, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { stateRoot } from './report-progress.mjs';
import { writeGoal, writeIdentity } from './hooks/hook-input.mjs';
import { CAP_GAP_MS, CATCHUP_GAP_MS, HEARTBEAT_GAP_MS, INPUT_VARIABLE, JOB, MAIN_GAP_MS, OLD_STATE_FILES, OPEN_FOLDER, accountOf, birthFloorOf, claudeDirOf, entryFileOf, loadRunModules, parseHookInput, pendingReports, planJobs, readHookInput, registerFiles, removeOldState, requestTick, runFolderOf, runTick, withAbsolutePaths } from './usage-tick.mjs';

const SCRIPT = fileURLToPath(new URL('./usage-tick.mjs', import.meta.url));
const TEST_TOKEN = 'test-token-not-real';
const OPUS = 'claude-opus-test';
const SONNET = 'claude-sonnet-test';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const T0 = Date.now();

let server;
let reports;
let failing;
let claudeDir;
let stateDir;
let taskRoot;
let env;

function at(offsetMs) {
  return new Date(T0 + offsetMs).toISOString();
}

function recordLine(model, usage, when = at(-10_000), extra = {}) {
  const full = { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0, ...usage };
  return `${JSON.stringify({ type: 'assistant', timestamp: when, cwd: '/work/demo', message: { model, usage: full }, ...extra })}\n`;
}

function startBoard() {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const call = JSON.parse(body).params;
      if (failing && call.name === 'report_usage') {
        res.writeHead(500);
        res.end('no');
        return;
      }
      reports.push({ name: call.name, args: call.arguments });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: '{"stored":true}' }] } }));
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
}

function usageReports() {
  return reports.filter((report) => report.name === 'report_usage').map((report) => report.args);
}

function makeEnv(extra = {}) {
  return {
    AGENT_BOARD_URL: `http://127.0.0.1:${server.address().port}`,
    AGENT_BOARD_TOKEN: TEST_TOKEN,
    AGENT_BOARD_PROJECT: 'demo-app',
    AGENT_BOARD_CLAUDE_DIR: claudeDir,
    AGENT_BOARD_SESSION_ROOT: stateDir,
    CLAUDE_PLUGIN_OPTION_ACCOUNT: 'default',
    ...extra,
  };
}

function sessionPath(id) {
  const dir = join(claudeDir, 'projects', 'proj');
  mkdirSync(dir, { recursive: true });
  return join(dir, `${id}.jsonl`);
}

function writeSession(id, lines) {
  appendFileSync(sessionPath(id), lines);
  return sessionPath(id);
}

function helperPath(sessionId, helperId) {
  const dir = join(claudeDir, 'projects', 'proj', sessionId, 'subagents');
  mkdirSync(dir, { recursive: true });
  return join(dir, `agent-${helperId}.jsonl`);
}

function writeHelper(sessionId, helperId, agentType, lines, description = undefined) {
  const file = helperPath(sessionId, helperId);
  appendFileSync(file, lines);
  writeFileSync(file.replace(/\.jsonl$/, '.meta.json'), JSON.stringify({ agentType, description }));
  return file;
}

function inputOf(event, sessionId, extra = {}) {
  return { hook_event_name: event, session_id: sessionId, transcript_path: sessionPath(sessionId), ...extra };
}

function helperInput(event, sessionId, helperId) {
  return inputOf(event, sessionId, { agent_id: helperId, agent_transcript_path: helperPath(sessionId, helperId) });
}

// The detached run of a real hook call is a grandchild the test cannot wait on. A test that starts one waits for the
// run's last effect on the state folder, so no late report or state write lands in a later test.
const DETACHED_LIMIT_MS = 30_000;
const DETACHED_POLL_MS = 50;

async function detachedRunEnded(hasEnded) {
  const until = Date.now() + DETACHED_LIMIT_MS;
  while (!hasEnded()) {
    assert.equal(Date.now() < until, true, `the detached run did not end within ${DETACHED_LIMIT_MS} ms`);
    await new Promise((resolve) => setTimeout(resolve, DETACHED_POLL_MS));
  }
}

function isSent(sessionId) {
  try {
    const models = Object.values(JSON.parse(readEntryText(sessionId, '')).models);
    return models.length > 0 && models.every((totals) => totals.sentSignature);
  } catch {
    return false; // not written yet, or being renamed over
  }
}

// The catch-up is the run's last job only while the cap reading is off, whatever this machine's own options say.
function processEnv(extra = {}) {
  return { ...process.env, ...env, CLAUDE_PLUGIN_OPTION_READ_PLAN_CAP: '', ...extra };
}

function run(input, options = {}) {
  const now = options.now ?? T0;
  // The jobs the hook owes, without the hourly catch-up and the cap (a test asks for those by name).
  const planned = planJobs({ input, env: options.env || env, now }).filter((job) => job !== JOB.catchup && job !== JOB.cap);
  return runTick({ env: options.env || env, now, capClock: () => now, taskRoot, input, jobs: options.jobs || planned });
}

before(async () => {
  await startBoard();
  await loadRunModules();
});
after(() => server.close());

beforeEach(() => {
  reports = [];
  failing = false;
  claudeDir = mkdtempSync(join(tmpdir(), 'usage-tick-claude-'));
  stateDir = mkdtempSync(join(tmpdir(), 'usage-tick-state-'));
  taskRoot = mkdtempSync(join(tmpdir(), 'usage-tick-task-'));
  env = makeEnv();
});

describe('a helper reports itself at its stop', () => {
  test('SubagentStop sends that helper\'s totals once, with its kind, description and the session as task', async () => {
    writeSession('s1', recordLine(OPUS, { input_tokens: 4, output_tokens: 6 }));
    writeHelper('s1', 'h1', 'code-review-pass', recordLine(SONNET, { cache_read_input_tokens: 90 }), 'Review the diff');
    const input = helperInput('SubagentStop', 's1', 'h1');
    const outcome = await run(input);
    assert.equal(outcome.sent, 1);
    const [report] = usageReports();
    assert.deepEqual([report.agent_key, report.model, report.cache_read_tokens, report.agent_kind, report.label, report.task_key], ['demo-app/session-s1/agent-h1', SONNET, 90, 'code-review-pass', 'Review the diff', 'demo-app/session-s1']);
    assert.equal(report.account, 'default');
    await run(input, { jobs: [JOB.helperStop] });
    assert.equal(usageReports().length, 1, 'the same totals are not sent again');
  });

  test('a second stop of a resumed helper sends the larger total', async () => {
    const file = writeHelper('s1', 'h1', 'agent', recordLine(SONNET, { output_tokens: 5 }));
    const input = helperInput('SubagentStop', 's1', 'h1');
    await run(input);
    appendFileSync(file, recordLine(SONNET, { output_tokens: 7 }, at(-5000)));
    await run(input, { jobs: [JOB.helperStop] });
    assert.deepEqual(usageReports().map((report) => report.output_tokens), [5, 12]);
  });

  test('a stop whose helper file is missing sends nothing and does not fail', async () => {
    const outcome = await run(helperInput('SubagentStop', 's1', 'none'));
    assert.equal(outcome.sent, 0);
    assert.equal(usageReports().length, 0);
  });
});

describe('a main session is read from its own file only', () => {
  test('the projects folder is never listed: another session\'s file is not read, listed or sent', async () => {
    writeSession('s1', recordLine(OPUS, { output_tokens: 3 }));
    writeSession('other', recordLine(OPUS, { output_tokens: 99 }));
    writeHelper('other', 'oh', 'agent', recordLine(SONNET, { output_tokens: 98 }));
    await run(inputOf('SessionStart', 's1'));
    await run(inputOf('Stop', 's1'));
    await run(inputOf('SessionEnd', 's1'));
    assert.deepEqual(usageReports().map((report) => report.agent_key), ['demo-app/session-s1']);
    assert.deepEqual(readdirSync(join(stateDir, OPEN_FOLDER)), ['s1']);
  });

  test('a main session is read at most once an hour and once more on SessionEnd', async () => {
    const input = inputOf('Stop', 's1');
    writeSession('s1', recordLine(OPUS, { output_tokens: 1 }));
    assert.equal(planJobs({ input, env, now: T0 }).includes(JOB.main), true);
    assert.equal(planJobs({ input, env, now: T0 + 60_000 }).includes(JOB.main), false);
    assert.equal(planJobs({ input: inputOf('PostToolUse', 's1'), env, now: T0 + MAIN_GAP_MS - 1000 }).includes(JOB.main), false);
    assert.equal(planJobs({ input, env, now: T0 + MAIN_GAP_MS }).includes(JOB.main), true);
    const end = planJobs({ input: inputOf('SessionEnd', 's1'), env, now: T0 + MAIN_GAP_MS + 1000 });
    assert.equal(end.includes(JOB.end), true);
  });

  test('SessionEnd reads the last lines that came after the hourly read, and marks the entry finished', async () => {
    const file = writeSession('s1', recordLine(OPUS, { output_tokens: 2 }));
    await run(inputOf('Stop', 's1'));
    appendFileSync(file, recordLine(OPUS, { output_tokens: 3 }, at(-1000)));
    await run(inputOf('SessionEnd', 's1'), { now: T0 + 1000 });
    assert.deepEqual(usageReports().map((report) => report.output_tokens), [2, 5]);
    assert.equal(JSON.parse(readEntryText('s1', '')).finished, true);
  });

  test('a main session sends its first prompt as label and its role; a stored title and role win', async () => {
    const prompt = JSON.stringify({ type: 'user', message: { role: 'user', content: '<command-name>/build-all</command-name>\n<command-args>wave 6</command-args>' } });
    writeSession('s1', `${JSON.stringify({ type: 'system', entrypoint: 'sdk-cli' })}\n${prompt}\n${recordLine(OPUS, { output_tokens: 6 })}`);
    await run(inputOf('Stop', 's1'));
    assert.deepEqual([usageReports()[0].label, usageReports()[0].agent_kind], ['/build-all wave 6', 'headless session']);
    writeIdentity('s1', { role: 'Night wave', title: 'Wave 6 build' }, taskRoot);
    appendFileSync(sessionPath('s1'), recordLine(OPUS, { output_tokens: 1 }, at(-500)));
    await run(inputOf('SessionEnd', 's1'), { now: T0 + 1000 });
    assert.deepEqual([usageReports()[1].label, usageReports()[1].agent_kind], ['Wave 6 build', 'Night wave']);
  });

  test('the goal file\'s card key is the task key', async () => {
    writeSession('s1', recordLine(OPUS, { output_tokens: 6 }));
    writeGoal('s1', { key: 'demo-app/slice-9', at: T0 }, taskRoot);
    await run(inputOf('Stop', 's1'));
    assert.equal(usageReports()[0].task_key, 'demo-app/slice-9');
  });
});

describe('two accounts sharing one projects folder', () => {
  test('each account sends only the sessions its own hooks named, under its own label', async () => {
    const stateB = mkdtempSync(join(tmpdir(), 'usage-tick-state-b-'));
    const envB = makeEnv({ AGENT_BOARD_SESSION_ROOT: stateB, CLAUDE_PLUGIN_OPTION_ACCOUNT: 'b' });
    writeSession('sa', recordLine(OPUS, { output_tokens: 1 }));
    writeSession('sb', recordLine(OPUS, { output_tokens: 2 }));
    await run(inputOf('Stop', 'sa'));
    await run(inputOf('Stop', 'sb'), { env: envB });
    await run(inputOf('SessionEnd', 'sa'), { now: T0 + 1000 });
    await run(inputOf('SessionEnd', 'sb'), { env: envB, now: T0 + 1000 });
    const byAccount = Object.fromEntries(usageReports().map((report) => [`${report.account}:${report.agent_key}`, report.output_tokens]));
    assert.deepEqual(byAccount, { 'default:demo-app/session-sa': 1, 'b:demo-app/session-sb': 2 });
    assert.deepEqual(readdirSync(join(stateB, OPEN_FOLDER)), ['sb']);
    rmSync(stateB, { recursive: true, force: true });
  });
});

describe('the catch-up over the open list', () => {
  test('a killed session is sent by the hourly catch-up and leaves the list after a day without growth', async () => {
    const file = sessionPath('s1');
    await run(inputOf('SessionStart', 's1')); // the file does not exist yet: normal
    writeFileSync(file, recordLine(OPUS, { output_tokens: 8 }));
    assert.equal(usageReports().length, 0);
    const now = T0 + CATCHUP_GAP_MS + 1000;
    const outcome = await run({}, { now, jobs: [JOB.catchup] });
    assert.equal(outcome.sent, 1);
    assert.equal(usageReports()[0].output_tokens, 8);
    assert.equal(existsSync(entryFileOf(stateDir, 's1')), true, 'an unfinished entry stays while the file is recent');
    const later = T0 + 2 * DAY;
    const old = new Date(T0 - 2 * DAY);
    utimesSync(file, old, old);
    await run({}, { now: later, jobs: [JOB.catchup] });
    assert.equal(existsSync(entryFileOf(stateDir, 's1')), false);
    assert.equal(usageReports().length, 1, 'nothing is sent twice');
  });

  test('a finished entry with nothing left is taken off; a gone file with nothing left too', async () => {
    writeSession('s1', recordLine(OPUS, { output_tokens: 2 }));
    await run(inputOf('Stop', 's1'));
    await run(inputOf('SessionEnd', 's1'), { now: T0 + 1000 });
    writeHelper('s1', 'h1', 'agent', recordLine(SONNET, { output_tokens: 1 }));
    await run(helperInput('SubagentStop', 's1', 'h1'), { now: T0 + 1000 });
    rmSync(helperPath('s1', 'h1'));
    await run({}, { now: T0 + 2000, jobs: [JOB.catchup] });
    assert.equal(existsSync(join(stateDir, OPEN_FOLDER, 's1')), false);
  });

  test('a failed send stays on the list and is retried by the next catch-up', async () => {
    writeSession('s1', recordLine(OPUS, { output_tokens: 4 }));
    failing = true;
    const first = await run(inputOf('Stop', 's1'));
    assert.equal(first.failed, 1);
    assert.equal(usageReports().length, 0);
    failing = false;
    await run(inputOf('SessionEnd', 's1'), { now: T0 + 1000, jobs: [JOB.catchup] });
    assert.deepEqual(usageReports().map((report) => report.output_tokens), [4]);
    await run({}, { now: T0 + 2000, jobs: [JOB.catchup] });
    assert.equal(usageReports().length, 1);
  });

  test('a call with no input does only the catch-up and the cap reading, each behind its own stamp', () => {
    const capEnv = makeEnv({ CLAUDE_PLUGIN_OPTION_READ_PLAN_CAP: 'true' });
    assert.deepEqual(planJobs({ input: {}, env: capEnv, now: T0 }), [JOB.catchup, JOB.cap]);
    assert.deepEqual(planJobs({ input: {}, env: capEnv, now: T0 + 1000 }), []);
    assert.deepEqual(planJobs({ input: {}, env: capEnv, now: T0 + CAP_GAP_MS }), [JOB.cap]);
    assert.deepEqual(planJobs({ input: {}, env: capEnv, now: T0 + CATCHUP_GAP_MS }), [JOB.catchup, JOB.cap]);
  });
});

describe('what is counted', () => {
  test('copied history in a new record file is not counted', (t) => {
    const file = sessionPath('fork');
    writeFileSync(file, recordLine(OPUS, { output_tokens: 1000 }, at(-3 * DAY)) + recordLine(OPUS, { output_tokens: 7 }, at(-10_000)));
    if (birthFloorOf(file) === 0) {
      t.skip('this file system has no creation time: no cutoff applies');
      return;
    }
    return run(inputOf('SessionEnd', 'fork')).then(() => {
      assert.deepEqual(usageReports().map((report) => report.output_tokens), [7]);
    });
  });

  test('a total is never sent lower than one already sent, even when the file was rewritten shorter', async () => {
    const file = writeSession('s1', recordLine(OPUS, { output_tokens: 10 }) + recordLine(OPUS, { output_tokens: 10 }, at(-9000)));
    await run(inputOf('Stop', 's1'));
    writeFileSync(file, recordLine(OPUS, { output_tokens: 3 }, at(-5000)));
    await run(inputOf('SessionEnd', 's1'), { now: T0 + 1000 });
    const totals = usageReports().map((report) => report.output_tokens);
    assert.equal(Math.min(...totals) >= 20 || totals.length === 1, true, `sent ${totals.join(',')}`);
    assert.deepEqual(totals, [20]);
  });

  test('a lost state is read once from zero and gives the same total', async () => {
    writeSession('s1', recordLine(OPUS, { output_tokens: 5 }));
    await run(inputOf('Stop', 's1'));
    rmSync(join(stateDir, OPEN_FOLDER), { recursive: true, force: true });
    await run(inputOf('SessionEnd', 's1'), { now: T0 + 1000 });
    assert.deepEqual(usageReports().map((report) => report.output_tokens), [5, 5]);
  });

  test('usage off then on sends only lines written after the option was last seen off', async () => {
    const offEnv = makeEnv({ AGENT_BOARD_USAGE: 'off' });
    const file = writeSession('s1', recordLine(OPUS, { output_tokens: 100 }, at(-5000)));
    await run(inputOf('Stop', 's1'), { env: offEnv });
    assert.equal(usageReports().length, 0, 'nothing is sent or read while off');
    appendFileSync(file, recordLine(OPUS, { output_tokens: 1 }, at(2000)));
    const input = inputOf('Stop', 's1');
    const jobs = planJobs({ input, env, now: T0 + 3 * HOUR });
    assert.equal(jobs.includes(JOB.offEnded), true);
    await run(input, { now: T0 + 3 * HOUR, jobs: [...jobs, JOB.main] });
    assert.deepEqual(usageReports().map((report) => report.output_tokens), [1]);
  });
});

describe('heartbeat, identity and cap', () => {
  test('a heartbeat is due every 5 minutes per session; the cap every 15 minutes per account', () => {
    const capEnv = makeEnv({ CLAUDE_PLUGIN_OPTION_READ_PLAN_CAP: 'true' });
    const input = inputOf('PostToolUse', 's1');
    assert.equal(planJobs({ input, env: capEnv, now: T0 }).includes(JOB.beat), true);
    assert.equal(planJobs({ input, env: capEnv, now: T0 + HEARTBEAT_GAP_MS - 1000 }).includes(JOB.beat), false);
    assert.equal(planJobs({ input, env: capEnv, now: T0 + HEARTBEAT_GAP_MS }).includes(JOB.beat), true);
    assert.equal(planJobs({ input, env: capEnv, now: T0 + HEARTBEAT_GAP_MS }).includes(JOB.cap), false);
    assert.equal(planJobs({ input, env: capEnv, now: T0 + CAP_GAP_MS }).includes(JOB.cap), true);
    assert.equal(planJobs({ input: inputOf('PostToolUse', 's2'), env: capEnv, now: T0 + 1000 }).includes(JOB.beat), true, 'another session has its own stamp');
  });

  test('the beat sends a task heartbeat for the hook\'s own session and keeps its identity file fresh', async () => {
    writeFileSync(join(taskRoot, 's1.task.json'), JSON.stringify({ key: 'demo-app/task-a', step: '', status: 'in_progress', project: 'demo-app' }));
    const old = new Date(T0 - 10 * 60 * 1000);
    utimesSync(join(taskRoot, 's1.task.json'), old, old);
    await run(inputOf('PostToolUse', 's1'), { jobs: [JOB.beat] });
    const beats = reports.filter((report) => report.name === 'report_progress');
    assert.deepEqual(beats.map((beat) => beat.args.key), ['demo-app/task-a']);
  });

  test('usage off: the heartbeat still goes and no token or cap call is made', async () => {
    const offEnv = makeEnv({ AGENT_BOARD_USAGE: 'off', CLAUDE_PLUGIN_OPTION_READ_PLAN_CAP: 'true' });
    writeFileSync(join(taskRoot, 's1.task.json'), JSON.stringify({ key: 'demo-app/task-a', step: '', status: 'in_progress', project: 'demo-app' }));
    const old = new Date(T0 - 10 * 60 * 1000);
    utimesSync(join(taskRoot, 's1.task.json'), old, old);
    writeSession('s1', recordLine(OPUS, { output_tokens: 3 }));
    const input = inputOf('Stop', 's1');
    const jobs = planJobs({ input, env: offEnv, now: T0 });
    assert.equal(jobs.includes(JOB.cap) || jobs.includes(JOB.main) || jobs.includes(JOB.catchup), false);
    await run(input, { env: offEnv, jobs });
    assert.equal(usageReports().length, 0);
    assert.equal(reports.filter((report) => report.name === 'report_progress').length, 1);
  });
});

describe('old state files', () => {
  test('fresh old state is kept, a day-old set is removed', () => {
    for (const name of OLD_STATE_FILES) writeFileSync(join(stateDir, name), 'x');
    assert.equal(removeOldState(stateDir, T0), false);
    assert.equal(OLD_STATE_FILES.every((name) => existsSync(join(stateDir, name))), true);
    const old = new Date(T0 - 2 * DAY);
    utimesSync(join(stateDir, OLD_STATE_FILES[0]), old, old);
    assert.equal(removeOldState(stateDir, T0), false, 'one fresh file keeps all of them');
    for (const name of OLD_STATE_FILES) utimesSync(join(stateDir, name), old, old);
    assert.equal(removeOldState(stateDir, T0), true);
    assert.equal(OLD_STATE_FILES.some((name) => existsSync(join(stateDir, name))), false);
  });
});

describe('the hook call', () => {
  test('reading input never hangs: a stream that never ends gives {} after the wait', async () => {
    const stream = new PassThrough();
    const started = Date.now();
    assert.deepEqual(await readHookInput(stream, 50), {});
    assert.equal(Date.now() - started < 2000, true);
  });

  test('input is read when it comes, and only the known text fields are kept', async () => {
    const stream = new PassThrough();
    stream.end(JSON.stringify({ session_id: 's1', transcript_path: '/p/s1.jsonl', prompt: 'secret text', agent_id: 7 }));
    assert.deepEqual(await readHookInput(stream, 1000), { session_id: 's1', transcript_path: '/p/s1.jsonl' });
    assert.deepEqual(parseHookInput('not json'), {});
    assert.deepEqual(parseHookInput('[1]'), {});
  });

  test('the run is started detached with the input and jobs in its environment; nothing due starts nothing', () => {
    const started = [];
    const spawnFn = (command, args, options) => {
      started.push({ args, options });
      return { on() {}, unref() {} };
    };
    const input = inputOf('SubagentStop', 's1', { agent_id: 'h1' });
    const result = requestTick({ input, env, now: T0, spawnFn });
    assert.equal(result.started, true);
    assert.equal(started[0].options.detached, true);
    const payload = JSON.parse(started[0].options.env[INPUT_VARIABLE]);
    assert.equal(payload.input.agent_id, 'h1');
    assert.equal(payload.jobs.includes(JOB.helperStop), true);
    const big = { ...inputOf('PostToolUse', 's9'), tool_input: { command: 'x' }, tool_response: 'y'.repeat(300_000) };
    requestTick({ input: big, env, now: T0, spawnFn });
    const bigEnv = started[1].options.env[INPUT_VARIABLE];
    assert.equal(bigEnv.length < 2000, true, 'a tool call\'s input and response never travel to the run');
    assert.equal(bigEnv.includes('tool_response'), false);
    const none = requestTick({ input: {}, env, now: T0 + 1000, spawnFn });
    assert.equal(none.skipped, 'not due');
  });

  test('the detached run starts in the home folder, not the caller\'s folder', () => {
    const seen = [];
    const spawnFn = (command, args, options) => {
      seen.push(options);
      return { on() {}, unref() {} };
    };
    requestTick({ input: inputOf('SubagentStop', 's1', { agent_id: 'h1' }), env, now: T0, spawnFn });
    assert.equal(seen[0].cwd, runFolderOf()); // the home folder where it exists, else the fallback (a machine with no home still passes)
    assert.notEqual(seen[0].cwd, process.cwd());
  });

  test('the detached run gets the env folders as absolute paths, resolved against the caller\'s folder (Slice 616x)', () => {
    const seen = [];
    const spawnFn = (command, args, options) => {
      seen.push(options.env);
      return { on() {}, unref() {} };
    };
    const relative = { ...env, CLAUDE_PLUGIN_DATA: 'rel-data', CLAUDE_CONFIG_DIR: 'rel-config' };
    requestTick({ input: inputOf('SubagentStop', 's1', { agent_id: 'h1' }), env: relative, now: T0, spawnFn });
    assert.equal(seen[0].CLAUDE_PLUGIN_DATA, resolve('rel-data'));
    assert.equal(seen[0].CLAUDE_CONFIG_DIR, resolve('rel-config'));
    assert.deepEqual(withAbsolutePaths({ CLAUDE_PLUGIN_DATA: '', OTHER: 'rel' }), { CLAUDE_PLUGIN_DATA: '', OTHER: 'rel' }, 'empty and unrelated values stay');
  });

  test('a folder that cannot be entered is skipped for the next candidate (Slice 616x)', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => {
    const locked = mkdtempSync(join(tmpdir(), 'usage-tick-locked-'));
    chmodSync(locked, 0o600);
    try {
      assert.equal(runFolderOf(SCRIPT, () => locked, () => tmpdir()), tmpdir());
    } finally {
      chmodSync(locked, 0o700);
      rmSync(locked, { recursive: true, force: true });
    }
  });

  test('a home folder that is missing falls back to the temp folder, then the script folder, and never throws', () => {
    const missing = () => join(tmpdir(), 'usage-tick-no-such-folder');
    assert.equal(runFolderOf('/x/usage-tick.mjs', missing, () => tmpdir()), tmpdir());
    const broken = () => { throw new Error('no home'); };
    assert.equal(runFolderOf(SCRIPT, broken, missing), dirname(SCRIPT));
    assert.equal(runFolderOf(SCRIPT, () => '', () => ''), dirname(SCRIPT));
  });

  test('a real hook call started in a temp folder leaves that folder removable while its detached run lives', async () => {
    const callerDir = mkdtempSync(join(tmpdir(), 'usage-tick-caller-'));
    writeSession('s1', recordLine(OPUS, { output_tokens: 1 }));
    const child = spawn(process.execPath, [SCRIPT], { cwd: callerDir, env: processEnv(), stdio: ['pipe', 'ignore', 'ignore'] });
    child.stdin.end(JSON.stringify(inputOf('SessionStart', 's1')));
    await new Promise((resolve) => child.on('close', resolve));
    rmSync(callerDir, { recursive: true, force: false }); // throws on Windows only (a running child holds its folder there); on Linux this passes either way
    assert.equal(existsSync(callerDir), false);
    await detachedRunEnded(() => usageReports().length >= 1 && isSent('s1'));
  });

  test('the script run with a stdin that never closes and no input still exits (catch-up and cap only)', async () => {
    // A long gone record file with nothing to send: the detached catch-up takes it off the list, which shows it ran.
    registerFiles(stateDir, [{ path: sessionPath('gone'), sessionId: 'gone', helperId: '', folder: 'proj' }], { now: T0 - 2 * HOUR });
    const child = spawn(process.execPath, [SCRIPT, '--force'], { env: processEnv({ CLAUDE_PLUGIN_DATA: '' }), stdio: ['pipe', 'ignore', 'ignore'] });
    const code = await new Promise((resolve) => {
      const timer = setTimeout(() => { child.kill(); resolve('hung'); }, 8000);
      child.on('close', (value) => { clearTimeout(timer); resolve(value); });
    });
    assert.equal(code, 0);
    await detachedRunEnded(() => !existsSync(entryFileOf(stateDir, 'gone')));
  });

  test('a real hook call starts the detached run, which sends the helper\'s totals from the passed input', async () => {
    writeSession('s1', recordLine(OPUS, { output_tokens: 1 }));
    writeHelper('s1', 'h1', 'agent', recordLine(SONNET, { output_tokens: 11 }));
    const input = helperInput('SubagentStop', 's1', 'h1');
    const child = spawn(process.execPath, [SCRIPT], { env: processEnv(), stdio: ['pipe', 'ignore', 'ignore'] });
    child.stdin.end(JSON.stringify(input));
    await new Promise((resolve) => child.on('close', resolve));
    // The run's catch-up takes the finished helper off the list, then sends the main file and saves its sent mark.
    await detachedRunEnded(() => usageReports().length === 2 && !existsSync(entryFileOf(stateDir, 's1', 'h1')) && isSent('s1'));
    const sent = usageReports().map((report) => [report.agent_key, report.output_tokens]);
    assert.deepEqual(sent.filter(([key]) => key.endsWith('/agent-h1')), [['demo-app/session-s1/agent-h1', 11]]); // the first run's catch-up may send the main file too
  });
});

describe('pendingReports and names', () => {
  test('an entry with no working folder is skipped; the account comes from the option or the folder name', () => {
    assert.deepEqual(pendingReports({ '/x.jsonl': { sessionId: 's', helperId: '', cwd: '', models: { m: { input: 1, cacheWrite: 0, cacheRead: 0, output: 0, recordAt: at(0) } } } }, { projectOf: () => 'demo', taskRoot, env, environment: '' }), []);
    assert.equal(accountOf({ CLAUDE_CONFIG_DIR: join('home', '.claude-b') }), 'b');
    assert.equal(accountOf({ CLAUDE_PLUGIN_OPTION_ACCOUNT: 'x' }), 'x');
    assert.equal(accountOf({}), 'default');
    assert.equal(claudeDirOf({ AGENT_BOARD_CLAUDE_DIR: '/a', CLAUDE_CONFIG_DIR: '/b' }), '/a');
    assert.equal(stateRoot(env), stateDir);
  });

  test('the environment option labels every usage report', async () => {
    writeSession('s1', recordLine(OPUS, { output_tokens: 6 }));
    await run(inputOf('SessionEnd', 's1'), { env: makeEnv({ CLAUDE_PLUGIN_OPTION_ENVIRONMENT: 'desktop' }) });
    assert.equal(usageReports()[0].environment, 'desktop');
  });
});

function readEntryText(sessionId, helperId) {
  return readFileSync(entryFileOf(stateDir, sessionId, helperId), 'utf8');
}
