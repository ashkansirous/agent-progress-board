// Tests for session-identity.mjs (Slice 74). Run: node --test plugin/scripts/hooks/session-identity.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { readIdentity, touchIdentity } from './hook-input.mjs';
import { run } from './session-identity.mjs';

let root;
before(() => {
  root = mkdtempSync(join(tmpdir(), 'session-identity-'));
});
after(() => rmSync(root, { recursive: true, force: true }));

describe('session-identity hook', () => {
  test("stores this session's own role and the hook's session_title; a later prompt without a title keeps it", () => {
    run({ session_id: 'a1', session_title: '  Night wave 6 ' }, { AGENT_BOARD_ROLE: 'night wave' }, root);
    assert.deepEqual(readIdentity('a1', root), { role: 'night wave', title: 'Night wave 6' });
    run({ session_id: 'a1' }, { AGENT_BOARD_ROLE: 'night wave' }, root);
    assert.deepEqual(readIdentity('a1', root), { role: 'night wave', title: 'Night wave 6' });
  });

  test('a read never refreshes the file time; touchIdentity (a live session) does, so only an ended session ages out after 24 h', () => {
    run({ session_id: 'c3', session_title: 'Long run' }, { AGENT_BOARD_ROLE: 'night wave' }, root);
    run({ session_id: 'c4', session_title: 'Ended run' }, {}, root);
    const day = 24 * 60 * 60 * 1000;
    const start = Date.now();
    assert.deepEqual(readIdentity('c3', root, start + day - 1000), { role: 'night wave', title: 'Long run' });
    touchIdentity('c3', root, start + day - 1000);
    assert.deepEqual(readIdentity('c3', root, start + 2 * day - 2000), { role: 'night wave', title: 'Long run' });
    assert.equal(readIdentity('c4', root, start + day + 1000), null);
  });

  test('another session keeps its own (empty) role; no session id writes nothing', () => {
    run({ session_id: 'b2' }, {}, root);
    assert.deepEqual(readIdentity('b2', root), { role: '', title: '' });
    run({}, { AGENT_BOARD_ROLE: 'x' }, root);
    assert.equal(readIdentity('', root), null);
  });
});
