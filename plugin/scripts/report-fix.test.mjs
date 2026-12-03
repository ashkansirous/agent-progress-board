/* global process, URL */
// Tests for report-fix.mjs. A fake `gh` (a function) and a local fake HTTP board stand in for GitHub and the board.
// Run: node --test "plugin/**/*.test.mjs"
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fixKeyOf, main, pullOf, targetsOf } from './report-fix.mjs';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TIMEOUT_MS } from './report-progress.mjs';
import { TEST_TOKEN, callsOf, cleanUpAfterTests, envFor, runNode, startFakeBoard, trackedTemp } from './test-helpers.mjs';

cleanUpAfterTests();

const PR = 'https://github.com/demo-org/demo-app/pull/42';
const FINDING = 'demo-app/finding-over-budget-1a2b3c4d5e';

describe('fixKeyOf', () => {
  test('is made from the pull request address', () => {
    assert.equal(fixKeyOf(PR), 'demo-org/demo-app/pull-42');
    assert.equal(fixKeyOf(`${PR}/`), 'demo-org/demo-app/pull-42');
    assert.equal(fixKeyOf('https://github.com/demo-org/demo-app/issues/42'), null);
    assert.equal(fixKeyOf('not a url'), null);
  });
});

describe('targetsOf', () => {
  test('reads every Fix for line, comma lists too, in order and once', () => {
    const body = `Some text\n\nFix for: ${FINDING}\n- Fix for: slice/review, \`plan/sync\`\nfix for: slice/review\n`;
    assert.deepEqual(targetsOf(body), { targets: [{ finding_key: FINDING }, { process: 'slice/review' }, { process: 'plan/sync' }], skipped: [] });
  });

  test('reports a value that is neither a finding key nor a process key', () => {
    assert.deepEqual(targetsOf('Fix for: Not A Key'), { targets: [], skipped: ['Not A Key'] });
  });

  test('a bare word without a slash is no process key', () => {
    assert.deepEqual(targetsOf('Fix for: login, refactor'), { targets: [], skipped: ['login', 'refactor'] });
  });

  test('a placeholder such as none is skipped, not stored as a process', () => {
    assert.deepEqual(targetsOf('Fix for: none\nFix for: N/A, slice/review'), { targets: [{ process: 'slice/review' }], skipped: ['none', 'N/A'] });
  });

  test('a description with no such line has no target', () => {
    assert.deepEqual(targetsOf('This fixes for: nothing'), { targets: [], skipped: [] });
    assert.deepEqual(targetsOf(null), { targets: [], skipped: [] });
  });
});

describe('pullOf', () => {
  test('needs a merge time and a title', () => {
    assert.deepEqual(pullOf('{"mergedAt":"2026-12-01T10:00:00Z","title":"T","body":"b","url":"u"}'), { merged_at: '2026-12-01T10:00:00Z', title: 'T', link: 'u', body: 'b' });
    assert.equal(pullOf('{"mergedAt":null,"title":"T"}'), null);
    assert.equal(pullOf('not json'), null);
  });
});

describe('main', () => {
  let board;
  before(async () => { board = await startFakeBoard(); });
  after(() => board.server.close());
  const env = () => ({ AGENT_BOARD_URL: board.url, AGENT_BOARD_TOKEN: TEST_TOKEN });
  const gh = (reply) => async (args) => { gh.args = args; if (reply instanceof Error) throw reply; return reply; };

  test('sends GitHub\'s merge time, the title, the link and the targets once', async () => {
    board.requests.length = 0;
    const reply = JSON.stringify({ mergedAt: '2026-12-01T10:00:00Z', title: 'Stop pass 3', url: PR, body: `Fix for: ${FINDING}\nFix for: slice/review` });
    await main([PR], env(), { gh: gh(reply) });
    assert.deepEqual(callsOf(board), [{
      tool: 'report_fix',
      args: { key: 'demo-org/demo-app/pull-42', merged_at: '2026-12-01T10:00:00Z', link: PR, title: 'Stop pass 3', targets: [{ finding_key: FINDING }, { process: 'slice/review' }] },
    }]);
    assert.deepEqual(gh.args.slice(0, 3), ['pr', 'view', PR]);
  });

  test('clips a title over the board\'s label limit instead of dropping the fix', async () => {
    board.requests.length = 0;
    const reply = JSON.stringify({ mergedAt: '2026-12-01T10:00:00Z', title: 'x'.repeat(400), url: PR, body: 'Fix for: slice/review' });
    await main([PR], env(), { gh: gh(reply) });
    assert.equal(callsOf(board)[0].args.title.length, 300);
  });

  test('sends nothing without a Fix for line, for a PR that is not merged, or when gh fails', async () => {
    board.requests.length = 0;
    await main([PR], env(), { gh: gh(JSON.stringify({ mergedAt: '2026-12-01T10:00:00Z', title: 'T', body: 'no line' })) });
    await main([PR], env(), { gh: gh(JSON.stringify({ mergedAt: null, title: 'T', body: 'Fix for: slice/review' })) });
    await main([PR], env(), { gh: gh(new Error('gh missing')) });
    await main(['nonsense'], env(), { gh: gh('{}') });
    assert.equal(board.requests.length, 0);
  });

  test('sends nothing, and does not throw, without a board address and token', async () => {
    board.requests.length = 0;
    await main([PR], {}, { gh: gh(JSON.stringify({ mergedAt: '2026-12-01T10:00:00Z', title: 'T', body: 'Fix for: slice/review' })) });
    assert.equal(board.requests.length, 0);
  });
});

describe('command line (Slice 83)', () => {
  const script = fileURLToPath(new URL('./report-fix.mjs', import.meta.url));

  // `gh` is node itself, preloaded with a stub that answers `pr view` with a merged pull request; the script's own node run is left alone.
  function stubbedGh(url) {
    const folder = trackedTemp('report-fix-gh-');
    const stub = join(folder, 'gh-stub.cjs');
    const reply = JSON.stringify({ mergedAt: '2026-12-01T10:00:00Z', title: 'Stop pass 3', url: PR, body: 'Fix for: slice/review' });
    writeFileSync(stub, `if (require('node:path').basename(process.argv[1]) === 'pr') { process.stdout.write(${JSON.stringify(reply)}); process.exit(0); }\n`);
    return envFor(url, trackedTemp('report-fix-state-'), { AGENT_BOARD_GH: process.execPath, NODE_OPTIONS: `--require "${stub.replaceAll('\\', '/')}"` });
  }

  test('with a merged pull request it reaches the board, then the child ends with exit 0', async () => {
    const board = await startFakeBoard();
    const result = await runNode(script, [PR], stubbedGh(board.url));
    board.server.close();
    assert.equal(result.code, 0);
    assert.deepEqual(callsOf(board).map((call) => call.tool), ['report_fix']);
    assert.equal(`${result.stdout}${result.stderr}`.includes(TEST_TOKEN), false);
  });

  test('a board that never answers is cut off by the request timeout and the child still exits 0', async () => {
    const hung = await startFakeBoard(() => {});
    try {
      const result = await runNode(script, [PR], stubbedGh(hung.url));
      assert.equal(hung.requests.length, 1);
      assert.equal(result.code, 0);
      assert.ok(result.ms < TIMEOUT_MS + 3000, `took ${result.ms} ms`); // the script's request timeout plus start-up slack
    } finally {
      hung.server.closeAllConnections();
      hung.server.close();
    }
  });
});

describe('late throw (Slice 85)', () => {
  test('an exception thrown after the report settled still exits 0 (Slice 83)', async () => {
    const board = await startFakeBoard();
    const preload = join(trackedTemp('late-throw-'), 'late-throw.cjs');
    writeFileSync(preload, "setTimeout(() => { throw new Error('late socket error'); }, 500);\n"); // a ref'd timer keeps the loop open past the report
    const env = envFor(board.url, trackedTemp('fix-state-'), { NODE_OPTIONS: `--require "${preload.replaceAll('\\', '/')}"` });
    const result = await runNode(fileURLToPath(new URL('./report-fix.mjs', import.meta.url)), [PR], env);
    board.server.close();
    assert.equal(result.code, 0);
  });
});
