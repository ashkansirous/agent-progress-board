// Tests for owner-cards.mjs (Slice 87). Run: node --test plugin/scripts/hooks/owner-cards.test.mjs
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { writeGoal } from './hook-input.mjs';
import { CACHE_MS, CALL_TIMEOUT_MS, CARD_LINES_MAX, FAIL_CACHE_MS, RULE_LINES, SESSION_STALE_AFTER_MS, STALE_AFTER_MS, handle } from './owner-cards.mjs';

let root;
before(() => {
  root = mkdtempSync(join(tmpdir(), 'owner-cards-'));
});
after(() => rmSync(root, { recursive: true, force: true }));

const ENV = { AGENT_BOARD_URL: 'http://127.0.0.1:1', AGENT_BOARD_TOKEN: 'test-token-not-real', AGENT_BOARD_PROJECT: 'demo-app' };

function fakeFetch(items, counter) {
  return async () => {
    counter.calls += 1;
    const body = { jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(items) }] } };
    return { ok: true, text: async () => JSON.stringify(body) };
  };
}

const ask = (key, extra = {}) => ({ key, title: `Title of ${key}`, status: 'waiting', type: 'unplanned', needs_you: 'Which one?', ...extra });
const OWN = 'demo-app/task-1'; // the card every test session has bound, unless it binds another
const bind = (id, key = OWN, now = Date.now()) => writeGoal(id, { key }, root, now);
const call = (id, items, counter, now = Date.now()) => {
  bind(id);
  return handle({ session_id: id, cwd: root }, ENV, { root, now, fetchImpl: fakeFetch(items, counter) });
};

describe('owner-cards hook', () => {
  test('prints the owner cards with where the plan line is and the rule, and skips cards that wait on no one', async () => {
    const counter = { calls: 0 };
    const out = await call('s1', [ask('demo-app/task-1'), { key: 'demo-app/task-2', title: 'Working', status: 'in_progress' }, ask('demo-app/slice-3/check-ab12', { needs_you: null, type: 'waiting_for_me', source: 'doc-sync', details_md: '\nSubmit the form\nmore' })], counter);
    assert.match(out, /- demo-app\/task-1 \[running task\]: Title of demo-app\/task-1/);
    assert.match(out, /slice-3\/check-ab12 \[asks the owner only\]: .*\[owner\] \*\*You:\*\*` line under that slice in docs\/plan\/unverified\.md.*match text: "Submit the form"/);
    assert.doesNotMatch(out, /source: doc-sync/);
    assert.doesNotMatch(out, /task-2/);
    for (const line of RULE_LINES) assert.ok(out.includes(line));
    assert.equal(counter.calls, 1);
  });

  test('an undone waiting_for_me item keyed /slice-N/owner is listed; a done one is not', async () => {
    const owner = (key, status) => ({ key, title: 'Owner card', status, type: 'waiting_for_me' });
    const out = await call('s1b', [owner('demo-app/slice-4/owner', 'open'), owner('demo-app/slice-5/owner', 'done')], { calls: 0 });
    assert.match(out, /slice-4\/owner/);
    assert.doesNotMatch(out, /slice-5\/owner/);
  });

  test('a /slice-N/waiting item of type waiting_for_me is listed', async () => {
    const out = await call('s1c', [{ key: 'demo-app/slice-6/waiting', title: 'Parked', status: 'open', type: 'waiting_for_me' }], { calls: 0 });
    assert.match(out, /slice-6\/waiting/);
  });

  test('a card with an owner-blocked child step several levels down is listed', async () => {
    const steps = [{ label: 'a', state: 'active', children: [{ label: 'b', state: 'active', children: [{ label: 'c', state: 'blocked', waits_on: 'owner', children: [] }] }] }];
    const work = [{ label: 'a', state: 'blocked', waits_on: 'work', children: [] }];
    const out = await call('s8', [{ key: OWN, title: 'Deep', status: 'in_progress', steps }, { key: 'demo-app/task-6', title: 'Work', status: 'in_progress', steps: work }], { calls: 0 });
    assert.match(out, /task-1/);
    assert.doesNotMatch(out, /task-6/);
  });

  test('the rule text closes only owner-only cards with mark_done; a running task gets needs_you null', () => {
    const text = RULE_LINES.join('\n');
    assert.match(text, /exists only to ask the owner/);
    assert.match(text, /Your own running task card \(only yours.*whose question was answered is not closed: send report_progress with needs_you null/);
    assert.match(text, /groups several owner lines/);
  });

  test('a stale card and a card with an old heartbeat are skipped; an old doc-synced owner line stays', async () => {
    const now = Date.now();
    const old = new Date(now - STALE_AFTER_MS - 60000).toISOString();
    const fresh = new Date(now - 60000).toISOString();
    const waiting = { type: 'waiting_for_me' };
    const out = await call('s9', [
      ask('demo-app/task-1', { ...waiting, status: 'stale', heartbeat_at: fresh }),
      ask('demo-app/task-2', { ...waiting, heartbeat_at: old }),
      ask('demo-app/task-3', { ...waiting, heartbeat_at: fresh }),
      { key: 'demo-app/slice-7/owner', title: 'Owner', status: 'open', type: 'waiting_for_me', heartbeat_at: old },
    ], { calls: 0 }, now);
    assert.doesNotMatch(out, /task-1|task-2/);
    assert.match(out, /task-3/);
    assert.match(out, /slice-7\/owner/);
  });

  test('a failed read is cached for a minute (no second call) and retried after it; the call timeout is capped', async () => {
    assert.ok(CALL_TIMEOUT_MS <= 1500);
    const now = Date.now();
    let calls = 0;
    const failing = async () => { calls += 1; throw new Error('down'); };
    bind('s10');
    const run = (at, fetchImpl) => handle({ session_id: 's10', cwd: root }, ENV, { root, now: at, fetchImpl });
    assert.equal(await run(now, failing), '');
    assert.equal(await run(now + FAIL_CACHE_MS - 1, failing), '');
    assert.equal(calls, 1);
    const counter = { calls: 0 };
    assert.notEqual(await run(now + FAIL_CACHE_MS + 1, fakeFetch([ask('demo-app/task-1')], counter)), '');
    assert.equal(counter.calls, 1);
  });

  test('a running task card of another session is not listed; the session\'s own card and owner-only cards are', async () => {
    const out = await call('s11', [ask('demo-app/task-other'), ask(OWN), { key: 'demo-app/waiting-x', title: 'Asks', status: 'open', type: 'waiting_for_me', needs_you: 'Which?' }], { calls: 0 });
    assert.doesNotMatch(out, /task-other/);
    assert.match(out, /demo-app\/task-1 \[running task\]/);
    assert.match(out, /waiting-x/);
    const none = await handle({ session_id: 's12', cwd: root }, ENV, { root, fetchImpl: fakeFetch([ask('demo-app/task-other')], { calls: 0 }) });
    assert.equal(none, '', 'a session with no bound card lists no running card');
    assert.doesNotMatch(RULE_LINES.join('\n'), /another session's card (is|may) be (changed|closed)/);
  });

  test('the session\'s own card is listed when the board holds its key with the project in lower case (Slice 85)', async () => {
    bind('s11b', 'Demo-App/task-1');
    const out = await handle({ session_id: 's11b', cwd: root }, ENV, { root, fetchImpl: fakeFetch([ask('demo-app/task-1')], { calls: 0 }) });
    assert.match(out, /demo-app\/task-1 \[running task\]/);
  });

  test('a session card expires after 15 minutes, any other card after the default', async () => {
    assert.equal(SESSION_STALE_AFTER_MS, 15 * 60 * 1000);
    const now = Date.now();
    const at = new Date(now - SESSION_STALE_AFTER_MS - 60000).toISOString();
    const out = await call('s13', [ask('demo-app/task-1', { agent: 'session', heartbeat_at: at }), ask('demo-app/waiting-y', { type: 'waiting_for_me', heartbeat_at: at })], { calls: 0 }, now);
    assert.doesNotMatch(out, /task-1/);
    assert.match(out, /waiting-y/);
  });

  test('an empty list prints nothing', async () => {
    assert.equal(await call('s2', [{ key: 'demo-app/task-9', title: 'x', status: 'done', needs_you: 'old' }], { calls: 0 }), '');
  });

  test('a network error prints nothing', async () => {
    const failing = async () => { throw new Error('down'); };
    const now = Date.now();
    assert.equal(await handle({ session_id: 's3', cwd: root }, ENV, { root, now, fetchImpl: failing }), '');
    const counter = { calls: 0 };
    assert.notEqual(await call('s3', [ask('demo-app/task-1')], counter, now + FAIL_CACHE_MS + 1), '');
    assert.equal(counter.calls, 1);
  });

  test('a cache hit makes no call; after the cache time the board is read again', async () => {
    const counter = { calls: 0 };
    const now = Date.now();
    await call('s4', [ask('demo-app/task-1')], counter, now);
    const again = await call('s4', [], counter, now + 1000);
    assert.match(again, /task-1/);
    assert.equal(counter.calls, 1);
    assert.equal(await call('s4', [], counter, now + CACHE_MS + 1), '');
    assert.equal(counter.calls, 2);
  });

  test('prints at most 12 cards and says how many more', async () => {
    const items = Array.from({ length: CARD_LINES_MAX + 3 }, (_, index) => ask(`demo-app/task-${index}`, { type: 'waiting_for_me' }));
    const out = await call('s5', items, { calls: 0 });
    assert.equal(out.split('\n').filter((line) => line.startsWith('- demo-app/')).length, CARD_LINES_MAX);
    assert.match(out, /\(and 3 more\)/);
  });

  test('an orchestrator session prints nothing and reads nothing', async () => {
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 's6.orchestrator.json'), '{}');
    const counter = { calls: 0 };
    assert.equal(await call('s6', [ask('demo-app/task-1')], counter), '');
    assert.equal(counter.calls, 0);
  });

  test('no board address or no session id prints nothing', async () => {
    const counter = { calls: 0 };
    assert.equal(await handle({ session_id: 's7' }, {}, { root, fetchImpl: fakeFetch([ask('a/b')], counter) }), '');
    assert.equal(await handle({}, ENV, { root, fetchImpl: fakeFetch([ask('a/b')], counter) }), '');
    assert.equal(counter.calls, 0);
  });
});
