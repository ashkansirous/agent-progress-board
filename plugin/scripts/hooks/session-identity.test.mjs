// Tests for session-identity.mjs (Slice 74). Run: node --test plugin/scripts/hooks/session-identity.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { readIdentity } from './hook-input.mjs';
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

  test('another session keeps its own (empty) role; no session id writes nothing', () => {
    run({ session_id: 'b2' }, {}, root);
    assert.deepEqual(readIdentity('b2', root), { role: '', title: '' });
    run({}, { AGENT_BOARD_ROLE: 'x' }, root);
    assert.equal(readIdentity('', root), null);
  });
});
