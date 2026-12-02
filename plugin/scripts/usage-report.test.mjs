// Tests for usage-report.mjs on fixture session records written to a temp folder.
// Run: node --test skills/report-progress/usage-report.test.mjs
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { URL, fileURLToPath } from 'node:url';
import { MAIN_KIND, MAX_HINT_LINE_CHARS, boundedWords, MAX_HINT_PARSES, emptyFileState, labelOfState, listRecordFiles, maskSecrets, parseUsageLine, promptLabelOf, scanFile } from './usage-report.mjs';

const OPUS = 'claude-opus-test';
const SONNET = 'claude-sonnet-test';

export function recordLine(model, usage, at, cwd = '/work/demo', id = undefined) {
  const full = { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0, ...usage };
  return `${JSON.stringify({ type: 'assistant', timestamp: at, cwd, message: { id, model, usage: full } })}\n`;
}

function tempRoot() {
  return mkdtempSync(join(tmpdir(), 'usage-report-'));
}

describe('parseUsageLine', () => {
  test('reads model, time and usage of an assistant record', () => {
    const parsed = parseUsageLine(recordLine(OPUS, { input_tokens: 4 }, '2026-11-16T10:00:00Z'));
    assert.equal(parsed.model, OPUS);
    assert.equal(parsed.at, '2026-11-16T10:00:00Z');
    assert.equal(parsed.usage.input_tokens, 4);
  });

  test('ignores user records, broken JSON and synthetic models', () => {
    assert.equal(parseUsageLine('{"type":"user","message":{"content":"hi"}}'), null);
    assert.equal(parseUsageLine('{"type":"assistant","mess'), null);
    assert.equal(parseUsageLine(recordLine('<synthetic>', {}, '2026-11-16T10:00:00Z')), null);
  });
});

describe('what a session was (Slice 74)', () => {
  test("MAIN_KIND equals the board's LEGACY_MAIN_KIND (src/domain/usage.ts)", () => {
    const source = readFileSync(fileURLToPath(new URL('../../src/domain/usage.ts', import.meta.url)), 'utf8');
    assert.equal(/LEGACY_MAIN_KIND = "([^"]+)"/.exec(source)?.[1], MAIN_KIND);
  });

  const userLine = (content, extra = {}) => `${JSON.stringify({ type: 'user', message: { role: 'user', content }, ...extra })}\n`;

  test('a prompt is one line of at most 80 characters; a slash command keeps its name and arguments; injected records are no prompt', () => {
    assert.equal(promptLabelOf('  fix the\n  login   bug '), 'fix the login bug');
    assert.equal(promptLabelOf('word '.repeat(60)).length, 80);
    assert.equal(promptLabelOf('<command-message>a</command-message><command-name>/build-all</command-name><command-args>wave 6</command-args>'), '/build-all wave 6');
    assert.equal(promptLabelOf('<local-command-caveat>Caveat</local-command-caveat>'), '');
    assert.equal(promptLabelOf('<system-reminder>x</system-reminder>'), '');
    assert.equal(promptLabelOf('<command-name>/clear</command-name><command-args></command-args>'), '');
    assert.equal(promptLabelOf('<Foo> crashes on start'), '<Foo> crashes on start');
    assert.equal(promptLabelOf(`use key ${'a'.repeat(40)} now`), 'use key … now');
    assert.equal(promptLabelOf([{ type: 'text', text: 'from a block' }]), 'from a block');
  });

  test('scanFile keeps the entrypoint and the first real prompt; the hook title wins in the label', () => {
    const file = join(tempRoot(), 's1.jsonl');
    writeFileSync(
      file,
      `${JSON.stringify({ type: 'system', entrypoint: 'sdk-cli' })}\n${userLine('meta', { isMeta: true })}${userLine('<system-reminder>x</system-reminder>')}${userLine('first real prompt')}${userLine('second prompt')}`,
    );
    const state = scanFile(file);
    assert.deepEqual([state.entrypoint, state.prompt], ['sdk-cli', 'first real prompt']);
    assert.equal(labelOfState(state, ' Night  wave 6 '), 'Night wave 6');
    assert.equal(labelOfState(state), 'first real prompt');
    assert.equal(labelOfState(emptyFileState()), '');
  });

  test('credential-looking words never reach a label: short mixed tokens, key=value, bearer, URLs with credentials; the title too', () => {
    const fake = 'Ab12Cd34Ef56Gh78';
    assert.equal(promptLabelOf(`use ${fake} now`), 'use … now');
    assert.equal(promptLabelOf('try ab12+cd34/ef56=gh78 now'), 'try … now');
    assert.equal(promptLabelOf('set api_key=hunter2 and go'), 'set … and go');
    assert.equal(promptLabelOf('send Authorization: Bearer abc.def and go'), 'send … and go');
    assert.equal(promptLabelOf('clone https://user:pw@example.com/repo.git today'), 'clone … today');
    assert.equal(promptLabelOf('build-all-wave-7-fixes for slice 74 in src/domain/threads.ts'), 'build-all-wave-7-fixes for slice 74 in src/domain/threads.ts');
    assert.equal(labelOfState(emptyFileState(), `Night ${fake} run password=x`), 'Night … run …');
    assert.equal(maskSecrets('plain words'), 'plain words');
  });

  test('the mask is strict: a plain-word password and a dashed lowercase UUID are masked; a long prompt is bounded', () => {
    assert.equal(maskSecrets('password: swordfish'), '…');
    assert.equal(maskSecrets('deploy with 3f9a1c7e-5b2d-4e8a-9c01-7d6e2f4a8b13 now'), 'deploy with … now');
    assert.ok(promptLabelOf(`${'a-'.repeat(30000)} x`).length <= 80);
  });

  test('a key straddling the 1024-character cut leaves no fragment in the label', () => {
    const key = 'Zq7Xk2Lm9Pw4Rt8Vb3Nc6Hd1Jf5Sg0Ya2Ue7Io4';
    const bounded = boundedWords(`${'word '.repeat(200).slice(0, 1000)}${key}`);
    assert.ok(!bounded.includes(key.slice(0, 4)));
    assert.equal(boundedWords(`${'word '.repeat(300)}`).length <= 1024, true);
    assert.equal(boundedWords('short key'), 'short key');
  });

  test('a state saved before the hint fields existed gets them from the head of the file, once', () => {
    const file = join(tempRoot(), 's2.jsonl');
    writeFileSync(file, `${JSON.stringify({ type: 'system', entrypoint: 'sdk-cli' })}\n${userLine('old session prompt')}${recordLine(OPUS, { output_tokens: 4 }, '2026-11-16T10:00:00Z')}`);
    const first = scanFile(file);
    const old = { ...first };
    for (const field of ['entrypoint', 'prompt', 'hinted', 'hintParses']) delete old[field];
    appendFileSync(file, recordLine(OPUS, { output_tokens: 1 }, '2026-11-16T10:01:00Z'));
    const next = scanFile(file, old);
    assert.deepEqual([next.entrypoint, next.prompt, next.models[OPUS].output], ['sdk-cli', 'old session prompt', 5]);
    assert.equal(next.hinted, true);
  });

  test('hint parsing is bounded: a huge user line is skipped and a session with no prompt stops being parsed', () => {
    const file = join(tempRoot(), 's3.jsonl');
    const huge = userLine('x'.repeat(MAX_HINT_LINE_CHARS + 10));
    writeFileSync(file, huge + userLine('<system-reminder>y</system-reminder>').repeat(MAX_HINT_PARSES + 50) + userLine('late prompt'));
    const state = scanFile(file);
    assert.equal(state.prompt, '', 'the prompt past the cap is not looked for');
    assert.equal(state.hintParses, MAX_HINT_PARSES);
    const again = scanFile(file, state);
    assert.equal(again.hintParses, MAX_HINT_PARSES);
  });
});

describe('scanFile', () => {
  test('adds the four token kinds per model and keeps the newest record time', () => {
    const file = join(tempRoot(), 's1.jsonl');
    writeFileSync(file, recordLine(OPUS, { input_tokens: 4, cache_creation_input_tokens: 1025, cache_read_input_tokens: 94256, output_tokens: 56 }, '2026-11-16T10:00:00Z')
      + recordLine(OPUS, { input_tokens: 1, output_tokens: 10 }, '2026-11-16T10:05:00Z')
      + recordLine(SONNET, { output_tokens: 7 }, '2026-11-16T10:02:00Z'));
    const state = scanFile(file);
    assert.deepEqual([state.models[OPUS].input, state.models[OPUS].cacheWrite, state.models[OPUS].cacheRead, state.models[OPUS].output], [5, 1025, 94256, 66]);
    assert.equal(state.models[OPUS].recordAt, '2026-11-16T10:05:00Z');
    assert.equal(state.models[SONNET].output, 7);
    assert.equal(state.cwd, '/work/demo');
  });

  test('reads a large file in chunks, refreshes the lock between them and counts every line once', () => {
    const file = join(tempRoot(), 's1.jsonl');
    const line = recordLine(OPUS, { output_tokens: 1 }, '2026-11-16T10:00:00Z', '/work/' + 'x'.repeat(500));
    const lines = Math.ceil((3 * 1024 * 1024) / line.length);
    writeFileSync(file, line.repeat(lines) + '{"half');
    let touches = 0;
    const state = scanFile(file, undefined, { touch: () => { touches += 1; } });
    assert.equal(state.models[OPUS].output, lines);
    assert.equal(touches >= 3, true, `touched ${touches} times`);
    assert.equal(state.offset, line.length * lines, 'the half-written last line is left');
  });

  test('resumes from the byte offset and counts only new lines', () => {
    const file = join(tempRoot(), 's1.jsonl');
    writeFileSync(file, recordLine(OPUS, { output_tokens: 10 }, '2026-11-16T10:00:00Z'));
    const first = scanFile(file);
    appendFileSync(file, recordLine(OPUS, { output_tokens: 5 }, '2026-11-16T10:01:00Z'));
    const second = scanFile(file, first);
    assert.equal(second.models[OPUS].output, 15);
    assert.equal(first.models[OPUS].output, 10, 'the given state is not changed');
    assert.equal(scanFile(file, second).models[OPUS].output, 15, 'a rescan adds nothing');
  });

  test('leaves a half-written last line for the next scan', () => {
    const file = join(tempRoot(), 's1.jsonl');
    const second = recordLine(OPUS, { output_tokens: 5 }, '2026-11-16T10:01:00Z');
    writeFileSync(file, recordLine(OPUS, { output_tokens: 10 }, '2026-11-16T10:00:00Z') + second.slice(0, 30));
    const half = scanFile(file);
    assert.equal(half.models[OPUS].output, 10);
    appendFileSync(file, second.slice(30));
    assert.equal(scanFile(file, half).models[OPUS].output, 15);
  });

  test('a file that shrank is counted again from zero', () => {
    const file = join(tempRoot(), 's1.jsonl');
    writeFileSync(file, recordLine(OPUS, { output_tokens: 10 }, '2026-11-16T10:00:00Z') + recordLine(OPUS, { output_tokens: 10 }, '2026-11-16T10:01:00Z'));
    const before = scanFile(file);
    writeFileSync(file, recordLine(OPUS, { output_tokens: 3 }, '2026-11-16T11:00:00Z'));
    assert.equal(scanFile(file, before).models[OPUS].output, 3);
  });
});

describe('scanFile rewrite and first-seen rules', () => {
  test('a rewrite of the same length is found by the last 64 bytes and read from zero', () => {
    const file = join(tempRoot(), 's1.jsonl');
    writeFileSync(file, recordLine(OPUS, { output_tokens: 10 }, '2026-11-16T10:00:00Z'));
    const before = scanFile(file);
    writeFileSync(file, recordLine(OPUS, { output_tokens: 77 }, '2026-11-16T10:00:00Z'));
    const after = scanFile(file, before);
    assert.equal(after.models[OPUS].output, 77);
  });

  test('a file read from zero counts only lines after the since time', () => {
    const file = join(tempRoot(), 's1.jsonl');
    writeFileSync(file, recordLine(OPUS, { output_tokens: 10 }, '2026-11-16T09:00:00Z') + recordLine(OPUS, { output_tokens: 4 }, '2026-11-16T11:00:00Z'));
    const state = scanFile(file, undefined, { sinceMs: Date.parse('2026-11-16T10:00:00Z') });
    assert.equal(state.models[OPUS].output, 4);
  });

  test('a file already read ignores the since time for its new lines', () => {
    const file = join(tempRoot(), 's1.jsonl');
    writeFileSync(file, recordLine(OPUS, { output_tokens: 10 }, '2026-11-16T11:00:00Z'));
    const first = scanFile(file);
    appendFileSync(file, recordLine(OPUS, { output_tokens: 4 }, '2026-11-16T09:00:00Z'));
    assert.equal(scanFile(file, first, { sinceMs: Date.parse('2026-11-16T10:00:00Z') }).models[OPUS].output, 14);
  });
});

describe('scanFile with one message on several lines', () => {
  const at = '2026-11-16T10:00:00Z';
  const line = (id, usage) => recordLine(OPUS, usage, at, '/work/demo', id);
  const totalOf = (state) => [state.models[OPUS].input, state.models[OPUS].cacheWrite, state.models[OPUS].cacheRead, state.models[OPUS].output];

  test('counts a message once however many lines carry its id', () => {
    const file = join(tempRoot(), 's1.jsonl');
    const first = { input_tokens: 4, cache_creation_input_tokens: 10, cache_read_input_tokens: 100, output_tokens: 5 };
    writeFileSync(file, line('m1', first) + line('m1', first) + line('m1', first) + line('m2', first) + line('m2', first));
    assert.deepEqual(totalOf(scanFile(file)), [8, 20, 200, 10]);
  });

  test('a run that stops between two lines of one message does not double it', () => {
    const file = join(tempRoot(), 's1.jsonl');
    const usage = { input_tokens: 4, output_tokens: 5 };
    writeFileSync(file, line('m1', usage));
    const before = scanFile(file);
    appendFileSync(file, line('m1', usage) + line('m2', usage));
    assert.deepEqual(totalOf(scanFile(file, JSON.parse(JSON.stringify(before)))), [8, 0, 0, 10]);
  });

  test('the same id with different usage counts the larger numbers once', () => {
    const file = join(tempRoot(), 's1.jsonl');
    writeFileSync(file, line('m1', { input_tokens: 4, output_tokens: 9 }) + line('m1', { input_tokens: 6, output_tokens: 2 }));
    assert.deepEqual(totalOf(scanFile(file)), [6, 0, 0, 9]);
  });

  test('a line without an id still counts every time', () => {
    const file = join(tempRoot(), 's1.jsonl');
    writeFileSync(file, line(undefined, { output_tokens: 3 }) + line(undefined, { output_tokens: 3 }));
    assert.equal(scanFile(file).models[OPUS].output, 6);
  });

  test('keeps only the most recent ids and reads an old state without the list', () => {
    const file = join(tempRoot(), 's1.jsonl');
    writeFileSync(file, Array.from({ length: 60 }, (_, index) => line(`m${index}`, { output_tokens: 1 })).join(''));
    const state = scanFile(file);
    assert.equal(state.recent.length, 50);
    assert.equal(state.models[OPUS].output, 60);
    const { recent, ...old } = state; // eslint-disable-line @typescript-eslint/no-unused-vars
    assert.deepEqual(scanFile(file, old).recent, []);
  });
});

describe('listRecordFiles', () => {
  test('finds the main session and each helper with its kind', () => {
    const root = tempRoot();
    const helpers = join(root, 'proj', 's1', 'subagents');
    mkdirSync(helpers, { recursive: true });
    writeFileSync(join(root, 'proj', 's1.jsonl'), '');
    writeFileSync(join(helpers, 'agent-a1.jsonl'), '');
    writeFileSync(join(helpers, 'agent-a1.meta.json'), JSON.stringify({ agentType: 'code-review-pass' }));
    writeFileSync(join(helpers, 'agent-a2.jsonl'), '');
    const found = listRecordFiles(root).map((file) => [file.sessionId, file.helperId, file.kind]).sort();
    assert.deepEqual(found, [['s1', '', 'main'], ['s1', 'a1', 'code-review-pass'], ['s1', 'a2', 'agent']].sort());
  });

  test('a missing folder lists nothing', () => {
    assert.deepEqual(listRecordFiles(join(tempRoot(), 'nope')), []);
  });
});
