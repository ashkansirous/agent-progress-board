#!/usr/bin/env node
/* global process */
// SessionStart and UserPromptSubmit hook (Slice 74). Local file only (no network, no git): stores what this session's
// own process knows about itself in `<id>.identity.json`: `role` from its own AGENT_BOARD_ROLE (the usage tick scans every
// session on the machine, so it must never use its own env for them) and `title` from the hook input's `session_title`
// (the session's custom title; present only when one is set). Fails open: the exit code is always 0.
// Input (stdin JSON): session_id, session_title (optional). Env: AGENT_BOARD_ROLE.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ROLE_MAX_CHARS, TITLE_MAX_CHARS, clip, parseInput, readIdentity, readStdinText, sessionIdOf, stateRoot, writeIdentity } from './hook-input.mjs';

export function run(input, env = process.env, root = stateRoot(env)) {
  const id = sessionIdOf(input);
  if (!id) return;
  const role = clip(env.AGENT_BOARD_ROLE, ROLE_MAX_CHARS);
  // A prompt hook without a title keeps the title an earlier hook saw (the field is optional).
  const title = typeof input.session_title === 'string' && input.session_title.trim() ? clip(input.session_title, TITLE_MAX_CHARS) : readIdentity(id, root)?.title || '';
  writeIdentity(id, { role, title }, root);
}

const invokedDirectly = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  try {
    run(parseInput(readStdinText()));
  } catch { /* fail open */ }
  process.exit(0);
}
