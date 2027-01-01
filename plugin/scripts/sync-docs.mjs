#!/usr/bin/env node
/* global process */
// Doc sync for the Agent Progress Board: read a repo's plan documents from origin/main, ask the board what it holds
// (`list_synced`: key, status and a hash per item), and send only the changes with `apply_batch`: adds and updates as
// upserts, items gone from the documents as closes, in calls of at most 200 items (Slice 50). Idempotent (same
// documents, nothing to send), fails open (no token, no status table, a timeout or any board error is one stderr line and
// exit 0) with one exception: run as a CLI, a plan.md that is missing or cannot be read is one stderr line and exit 1.
// Details: docs/setup/plan-sync.md.
//
// Usage: node sync-docs.mjs [--repo <dir>] [--ref origin/main] [--root <dir>] [--project <slug>]
//          [--parked <parked.md>] [--repo-url <https url>] [--dry-run]
// --root reads the documents from a folder instead of a git ref (tests, fixtures).
// --dry-run prints the snapshot items as JSON and sends nothing.
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { callTool, normaliseSliceNumber, parseArgs, projectSlug, resolveConfig, slugify } from './report-progress.mjs';

export const SYNC_TIMEOUT_MS = 5000;
export const MAX_BATCH_ITEMS = 200; // the board's limit of items per apply_batch call, parts and checks counted (src/domain/docSync.ts)
const LIVE_CARD_STATUSES = new Set(['in_progress', 'blocked']); // the board's EXPIRING_STATUSES (src/domain/stale.ts): a card in one of them is live until its heartbeat expires
const LIST_SYNCED_LIMIT = 200; // entries per list_synced page (the board's most)
const TITLE_LIMIT = 300;
const OWNER_TITLE_LIMIT = 80; // an owner step's title, "Slice N: <action>"
const DETAILS_LIMIT = 20000; // the board's longest details_md
const WHY_LIMIT = 2000;
const SLICES_DIR = 'docs/plan/slices';
const PLAN_PATH = 'plan.md';
const DONE_PATH = 'docs/plan/notes/slices-done.md';
// A check's leading `[tag] ` and trailing `(live check YYYY-MM-DD: ...)` marker change as the check is worked, never its key.
// Both match the writer's form (ClaudeSkills live-checks.mjs): one whitespace character of any kind after the tag (TAG_PATTERN
// `\s`), text after it, and a trailing marker whose reason may hold one level of `( )`, ending at the line's final `)`;
// a markdown link `[chat](url)` or `[phone]x` is not a tag. The tag list is copied from its TAGS.
const TAG_SOURCE = String.raw`\[(?:chrome|session|phone|cloud|chat|owner)\]\s(?=\s*\S)`;
const CHECK_TAG = new RegExp(`^${TAG_SOURCE}`);
const LIVE_CHECK_MARKER = /\s*\(live check \d{4}-\d{2}-\d{2}: (?:[^()]|\([^()]*\))*\)\s*$/;
const SLICE_NUMBER = /^\d+[a-z]*$/i;
const PARKED_STATUS = /^\s*parked\b|waiting on the user/i;
// A park reason that waits only on work, never on the person: another slice (also in another repo), an
// interactive session, a deploy or a merge. Anchored at both ends, so any other word keeps the waiting card.
// "parked" may be followed by a colon, dash, em dash, comma or an opening parenthesis (PARK_SEPARATORS).
const PARK_SEPARATORS = String.raw`[\s:,(\-–—]*`;
const PARK_LEAD = new RegExp(String.raw`^\s*parked\b(${PARK_SEPARATORS})`, 'i');
const WAIT_LEAD = String.raw`^\s*(?:parked\b${PARK_SEPARATORS})?(?:wait(?:s|ing)\s+(?:for|on)|behind)\s+`;
export const WAIT_TARGETS = [
  String.raw`slice\s+\d+[a-z]*`,
  String.raw`(?:another|other)\s+repo(?:'s|’s)?\s+slice`,
  String.raw`(?:an?|the)\s+interactive\s+session`,
  String.raw`(?:an?|the)\s+(?:[\w-]+\s+)?deploy(?:ment)?`,
  String.raw`(?:an?|the)\s+merge`,
  String.raw`(?:the\s+)?CI`,
  String.raw`(?:PR|pull\s+request)\s*#?\d+`,
];
// An allow-list: the whole reason must be work targets and the closed set of words that may follow one (where it
// is, whether it is built, "to finish"), joined by "and", "then", a comma or a semicolon. Any other word (a person's
// name, "your answer", "pick the store") keeps the card.
export const TARGET_SUFFIX_WORDS = [
  String.raw`(?:of|in)\s+(?:the\s+)?(?:other\s+repo|slice\s+\d+[a-z]*)`,
  String.raw`of\s+(?:the\s+)?(?:build|deploy(?:ment)?|merge|release|CI|PR|pull\s+request)`,
  String.raw`to\s+(?:finish|merge|land|build|complete|deploy|pass|go\s+green|be\s+(?:built|merged|deployed|done))`,
  String.raw`to\s+(?:main|master|trunk)`,
  String.raw`(?:which\s+)?(?:is|are)\s+(?:not\s+)?(?:built|merged|done|deployed|finished)(?:\s+yet)?`,
  String.raw`finish(?:es)?`,
  String.raw`lands?`,
];
// A word may follow a comma ("Slice 29, which is not built yet").
const TARGET_SUFFIX = String.raw`(?:,?\s+(?:${TARGET_SUFFIX_WORDS.join('|')}))*`;
const WORK_ITEM = `(?:${WAIT_TARGETS.join('|')})\\b${TARGET_SUFFIX}`;
const WORK_JOIN = String.raw`(?:\s*[,;]\s*(?:and\s+)?(?:then\s+)?|\s+and\s+(?:then\s+)?|\s+then\s+)`;
const WAITS_ON_WORK = new RegExp(`${WAIT_LEAD}${WORK_ITEM}(?:${WORK_JOIN}${WORK_ITEM})*[\\s.)]*$`, 'i');
const TRAILING_ATTRIBUTION = /\s*\(\s*(?:user|owner)\s*,\s*\d{4}-\d{2}-\d{2}\s*\)\s*\.?\s*$/i;
// A park note is an italic or bold line near the top of the slice file: `*Parked: ...*`, `**Parked** - ...`,
// `_Waiting on the user._`. Prose, history lines and code fences never count.
const PARK_NOTE = /^\s*(?:\*{1,3}|_{1,3})\s*(?:parked|waiting on the user)\b[^\n]*/i;
const PARKED_LINE = /^\s*[-*]\s*slice\s+(\d+[a-z]*)\s*:\s*(.+?)\s*$/gim;
const UNVERIFIED_HEADING = /^###\s+slice\s+(\d+[a-z]*)\s*:/i;
// A `## ` product section is parked when its first non-blank line starts "Parked" (after any `*`, `_` or `>` marks).
const PARKED_SECTION_LEAD = /^[\s*_>]*parked\b/i;
const HASH_LENGTH = 8;
const MAX_PARTS = 26; // the board's limit: one capital letter A to Z each
export const MAX_CHECKS = 100; // the board's limit of checks under one slice (src/domain/checks.ts)
const WORK_HEADING = /^(#{2,4})\s+work(?:\s+items)?\s*$/i;
const ANY_HEADING = /^(#{1,6})\s/;
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})\s*$/;
const PART_HEADING = /^\s*(?:[-*+]\s+)?\*\*([A-Z])\.\s+(.+?)\*\*/;
const CHECKBOX = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]/;

function flatten(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

// The index at or below `end` that does not fall between the two halves of a surrogate pair.
function codePointBoundary(text, end) {
  const code = text.charCodeAt(end - 1);
  return end > 0 && code >= 0xd800 && code <= 0xdbff ? end - 1 : end;
}

export function clip(text, limit) {
  const flat = flatten(text);
  return flat.length > limit ? `${flat.slice(0, codePointBoundary(flat, limit - 1))}…` : flat;
}

// The title of an item as its fields: the clipped title, and `details_md` with the rest of it when it was clipped,
// so the card still shows the whole text (the board stores it on a new key only).
export function titleFields(text) {
  const flat = flatten(text);
  const title = clip(flat, TITLE_LIMIT);
  const cut = codePointBoundary(flat, TITLE_LIMIT - 1);
  const rest = flat.length > TITLE_LIMIT ? flat.slice(cut).trim().slice(0, codePointBoundary(flat.slice(cut).trim(), DETAILS_LIMIT)) : '';
  return rest ? { title, details_md: rest } : { title };
}

const EMPHASIS_MARKS = /[*_`]+/g;
// A code span, single or double backticks: its text is group 1 (double) or group 2 (single). An unmatched backtick is no
// span and stays as written.
const CODE_SPAN = /``([^\n]+?)``|`([^`\n]+)`/g;
// Real emphasis (CommonMark): the mark touches text on its inner side and is not inside a word, so `AGENT_BOARD_URL`
// and `my_page` keep their underscores; `**` and `__` go first, then `*` and `_`.
// The text between the marks is capped at SPAN_CAP characters, so an unmatched opener scans a bounded window and a
// long line costs time in proportion to its length, not its square.
const SPAN_CAP = 1000;
// Strong emphasis opens and closes only at a word boundary too, so `my__private__fn` keeps its underscores.
const STRONG = new RegExp(String.raw`(?<![A-Za-z0-9])(\*\*|__)(?=\S)(.{1,${SPAN_CAP}}?)(?<=\S)\1(?![A-Za-z0-9])`, 'g');
const EM_STAR = new RegExp(String.raw`(?<![A-Za-z0-9*])\*(?=[^\s*])(.{1,${SPAN_CAP}}?)(?<=[^\s*])\*(?![A-Za-z0-9*])`, 'g');
const EM_UNDERSCORE = new RegExp(String.raw`(?<![A-Za-z0-9_])_(?=[^\s_])(.{1,${SPAN_CAP}}?)(?<=[^\s_])_(?![A-Za-z0-9_])`, 'g');
// One private-use character stands for a code span while emphasis is stripped.
const SPAN_MARK = '';
const SPAN_MARKS = //g;
// A `**` or `__` standing alone between spaces (an empty bold) holds no text, so it goes too.
const BARE_MARKS = /(^|\s)(?:\*\*|__)(?=\s|$)/g;
const NESTING_PASSES = 2;

function stripEmphasis(text) {
  let out = text;
  for (let pass = 0; pass < NESTING_PASSES; pass++) {
    out = out.replace(STRONG, '$2').replace(EM_STAR, '$1').replace(EM_UNDERSCORE, '$1');
  }
  return out.replace(BARE_MARKS, '$1');
}

// Markdown to plain text: links keep their label and real emphasis marks go; the text inside a code span stays as
// written (`AGENT_BOARD_URL` keeps its underscores), and so do intraword `_` and `*` and an unmatched backtick.
export function plain(text) {
  // A literal span mark in the line is dropped first, so the restore below cannot read it as a code span's place.
  const linked = String(text || '').replaceAll(SPAN_MARK, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  // Each code span becomes one placeholder character while emphasis goes, so bold around a span still matches.
  const spans = [];
  const masked = linked.replace(CODE_SPAN, (_whole, double, single) => {
    spans.push(double ?? single);
    return SPAN_MARK;
  });
  let next = 0;
  const restored = stripEmphasis(masked).replace(SPAN_MARKS, () => spans[next++] ?? '');
  return restored.replace(/\s+/g, ' ').trim();
}

// The earlier reading of a line (every mark stripped, code spans too): the check key hashes this, so keys already on
// the board stay the same when `plain` keeps code spans.
function hashText(text) {
  return String(text || '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(EMPHASIS_MARKS, '').replace(/\s+/g, ' ').trim();
}

export function checkHash(line) {
  const normal = hashText(line.replace(/^\s*[-*]\s+/, '').replace(CHECK_TAG, '').replace(LIVE_CHECK_MARKER, '')).toLowerCase().replace(/[.\s]+$/, '');
  return createHash('sha1').update(normal).digest('hex').slice(0, HASH_LENGTH);
}

// The reason after a "parked" lead (any PARK_SEPARATORS form); a "(" lead also loses its closing ")".
export function stripParkLead(text) {
  const match = PARK_LEAD.exec(text);
  if (!match) return text;
  const rest = text.slice(match[0].length);
  return match[1].includes('(') ? rest.replace(/\)\s*$/, '') : rest;
}

export function mapStatus(text) {
  const status = plain(text);
  if (PARKED_STATUS.test(status)) return { status: 'blocked', reason: stripParkLead(status) };
  if (/^in progress/i.test(status)) return { status: 'in_progress', reason: '' };
  if (/^(built|done|merged|verified|shipped)/i.test(status)) return { status: 'done', reason: '' };
  return { status: 'open', reason: '' };
}

function splitRow(line) {
  return line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
}

function columnMap(cells) {
  const names = cells.map((cell) => plain(cell).toLowerCase());
  const find = (pattern) => names.findIndex((name) => pattern.test(name));
  return { status: find(/^status$/), pr: find(/^pr$/), file: find(/^file$/) };
}

function linkTarget(cell) {
  const match = /\]\(([^)]+)\)/.exec(cell || '');
  return match ? match[1] : '';
}

const CONFLICT_MARKER = /^(?:<{7}|>{7})/m;

// The open slices in plan.md's `## Status` tables, with the `### <Product>` heading each sits under.
const isHeaderRow = (cells) => /^(#|slice)$/i.test(plain(cells[0])) && cells.some((cell) => /^status$/i.test(plain(cell)));

// One scan of plan.md: the rows, plus whether a recognised header was seen and any other table row
// (neither header nor separator) exists in a Status section.
function scanPlan(planText) {
  const rows = [];
  let inStatus = false;
  let product = '';
  let columns = null;
  let sawHeader = false;
  let sawOtherRow = false;
  for (const line of planText.split(/\r?\n/)) {
    if (/^##\s/.test(line)) { inStatus = /^##\s+status\b/i.test(line); product = ''; columns = null; continue; }
    if (!inStatus) continue;
    if (/^###\s/.test(line)) { product = plain(line.replace(/^###\s+/, '')); columns = null; continue; }
    if (!line.trim().startsWith('|')) continue;
    const cells = splitRow(line);
    if (isHeaderRow(cells)) { columns = columnMap(cells); sawHeader = true; continue; }
    if (!isSeparatorRow(line.trim())) sawOtherRow = true;
    if (!columns || !SLICE_NUMBER.test(plain(cells[0]))) continue;
    rows.push({
      number: normaliseSliceNumber(plain(cells[0])),
      title: plain(cells[1]),
      statusText: columns.status >= 0 ? cells[columns.status] || '' : '',
      pr: columns.pr >= 0 ? plain(cells[columns.pr]) : '',
      file: columns.file >= 0 ? linkTarget(cells[columns.file]) : '',
      product,
    });
  }
  return { rows, headerOnly: sawHeader && !sawOtherRow };
}

// A real separator row: 3+ dashes per cell, optional alignment colons. Blank or `| - |` rows are not one.
const isSeparatorRow = (line) => /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/.test(line);

export function parsePlanTable(planText) {
  return scanPlan(planText).rows;
}

// The rows of docs/plan/notes/slices-done.md (one flat table, no `## Status` heading). Its file links are
// relative to that folder ("../slices/NN-x.md"), so each row's `file` is rewritten to a repo path.
export function parseDoneRows(doneText) {
  const rows = [];
  let columns = null;
  for (const line of String(doneText || '').split(/\r?\n/)) {
    if (!line.trim().startsWith('|')) continue;
    const cells = splitRow(line);
    if (isHeaderRow(cells)) { columns = columnMap(cells); continue; }
    if (!columns || !SLICE_NUMBER.test(plain(cells[0]))) continue;
    const file = columns.file >= 0 ? linkTarget(cells[columns.file]) : '';
    rows.push({
      number: normaliseSliceNumber(plain(cells[0])), title: plain(cells[1]), statusText: columns.status >= 0 ? cells[columns.status] || '' : '',
      pr: columns.pr >= 0 ? plain(cells[columns.pr]) : '', file: file ? `${SLICES_DIR}/${file.split('/').pop()}` : '', product: '',
    });
  }
  return rows;
}

// Built slices (a slices-done.md row that is not an open row) that still have a block in unverified.md. The
// board has no place for a check without its slice item (a closed slice's checks fall into the project's loose
// checks), so each becomes a slice item that carries its `checks`. Its status is `done`, like any "built" row
// (mapStatus): the code is merged, only the device checks are open, and groupBoard (boardGroups.ts) lists a done
// slice with open checks under Built, not In progress. A done-file row with no block stays out and the board closes it.
export function builtWithChecks(doneText, unverifiedText, openRows) {
  const open = new Set(openRows.map((row) => row.number));
  // A parked block whose lines are all owner steps carries no check and (parked) no owner card: no empty Built item.
  const sendsSomething = (block) => !block.parked || block.lines.some((entry) => !isOwnerStep(entry));
  const withBlock = new Set(parseUnverified(unverifiedText || '').filter(sendsSomething).map((block) => block.number));
  return parseDoneRows(doneText).filter((row) => withBlock.has(row.number) && !open.has(row.number));
}

// True when `## Status` has a recognised header row and no data row at all (every slice built and moved out).
// A table with rows that carry no slice number is not empty: that is a mis-formatted table.
export function hasEmptyStatusTable(planText) {
  return scanPlan(planText).headerOnly;
}

function indentOf(line) {
  return /^\s*/.exec(line)[0].length;
}

// A bullet indented deeper than the check above it is part of that check, not a new one.
function addBullet(block, line) {
  const last = block.lines[block.lines.length - 1];
  if (last && indentOf(line) > indentOf(last.line)) last.nested.push(line.replace(/^\s*[-*]\s+/, ''));
  else block.lines.push({ line, nested: [] });
}

// `### Slice N: ...` blocks of docs/plan/unverified.md: each top-level bullet is one check
// ({ line, nested }); the hash covers the first line only.

export function parseUnverified(text) {
  const blocks = [];
  let current = null;
  let sectionParked = false;
  let awaitingLead = false; // true from a `## ` heading until its first non-blank line
  for (const line of text.split(/\r?\n/)) {
    if (awaitingLead && line.trim()) { sectionParked = PARKED_SECTION_LEAD.test(line); awaitingLead = false; }
    const heading = UNVERIFIED_HEADING.exec(line);
    if (heading) { current = { number: normaliseSliceNumber(heading[1]), lines: [], parked: sectionParked }; blocks.push(current); continue; }
    if (/^##\s/.test(line)) { sectionParked = false; awaitingLead = true; current = null; continue; }
    if (/^#{1,3}\s/.test(line)) { current = null; if (/^#\s/.test(line)) { sectionParked = false; awaitingLead = false; } continue; }
    if (current && /^\s*[-*]\s+\S/.test(line)) addBullet(current, line);
  }
  return blocks;
}

export function parseParked(text) {
  const found = [];
  for (const match of text.matchAll(PARKED_LINE)) found.push({ number: normaliseSliceNumber(match[1]), reason: plain(match[2]) });
  return found;
}

// The park note of a slice file: the first PARK_NOTE line in its header, which is everything above the second
// heading (the title is the first), outside code fences.
export function parkNote(sliceText) {
  let headings = 0;
  let fence = null;
  for (const line of String(sliceText || '').split(/\r?\n/)) {
    const marker = FENCE_OPEN.exec(line);
    if (fence) {
      if (FENCE_CLOSE.test(line) && line.trim()[0] === fence) fence = null;
      continue;
    }
    if (marker) { fence = marker[1][0]; continue; }
    if (ANY_HEADING.test(line) && (headings += 1) > 1) break;
    const match = PARK_NOTE.exec(line);
    if (match) return plain(match[0]);
  }
  return '';
}

function githubUrl(remote) {
  const match = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\s*$/.exec(remote);
  return match ? `https://github.com/${match[1]}` : '';
}

function sliceLinks(row, repoUrl) {
  const links = [];
  if (repoUrl && row.file) links.push({ label: 'Slice file', url: `${repoUrl}/blob/main/${row.file.replace(/^\.?\//, '')}` });
  const pr = /(\d+)/.exec(row.pr);
  if (repoUrl && pr) links.push({ label: `PR #${pr[1]}`, url: `${repoUrl}/pull/${pr[1]}` });
  return links;
}

// True when a park reason starts with a wait on work (another slice, an interactive session, a deploy, a merge,
// CI; a trailing "(user, date)" attribution is ignored) and has nothing else but work: nothing is for the person to
// do, so the slice stays blocked with its reason and gets no waiting card. Any other word keeps the waiting card.
export function waitsOnlyOnWork(reason) {
  return WAITS_ON_WORK.test(withoutAttribution(reason));
}

function withoutAttribution(reason) {
  return String(reason || '').replace(TRAILING_ATTRIBUTION, '');
}

// The lines under a slice file's "Open for the owner" heading (bullets, or the plain lines when there are none),
// joined: what the person must decide or do. '' when the file has no such section.
// A line that is exactly a placeholder ("None", "n/a", "TBD", "None, the owner has nothing to do."), never a
// sentence that only starts with one of those words ("Nothing is wired until you approve the DNS change.").
const NO_OWNER_ASK = /^[\s([]*(?:none|nothing(?:\s+(?:to do|needed|required|open|for the owner(?:\s+to do)?))?|no\s+(?:action|decisions?|questions?)(?:\s+(?:needed|required))?|n\/a|tbd|[-–—]+|(?:[-*_]\s*){3,})(?:[\s,.;:-]+(?:the )?owner has nothing to do)?[\s.!)\]]*$/i;
const OWNER_HEADING = /^#{1,6}\s+open for the owner\b/i;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/;

// The section's list items, wherever they sit in it (a blank line between items does not end the list); when it has
// no list item, its first paragraph. Code fences and placeholder lines are skipped, and the section ends at the next
// heading. Plain lines right under an item belong to it.
export function openForOwner(sliceText) {
  const items = [];
  const paragraph = [];
  let inside = false;
  let fence = null;
  let blank = false;
  for (const line of String(sliceText || '').split(/\r?\n/)) {
    if (fence) {
      if (FENCE_CLOSE.test(line) && line.trim()[0] === fence) fence = null;
      continue;
    }
    if (FENCE_OPEN.test(line)) { fence = FENCE_OPEN.exec(line)[1][0]; continue; }
    if (OWNER_HEADING.test(line)) { inside = true; continue; }
    if (!inside) continue;
    if (ANY_HEADING.test(line)) break;
    if (!line.trim()) { blank = true; continue; }
    const text = plain(line.replace(LIST_ITEM, ''));
    const startsItem = LIST_ITEM.test(line);
    if (!NO_OWNER_ASK.test(text)) {
      if (startsItem || (!blank && items.length > 0 && !paragraph.length)) items.push(text);
      else if (!items.length && (!blank || !paragraph.length)) paragraph.push(text);
    }
    blank = false;
  }
  return (items.length ? items : paragraph).join(' ');
}

// A parked slice's card says what the person must decide or do (the slice file's "Open for the owner" lines, else
// the park reason, else the slice's title), for which slice (`why`), with a link to its file.
function waitingItem(project, row, reason, parent, repoUrl, sliceText) {
  const links = sliceLinks(row, repoUrl);
  const title = openForOwner(sliceText) || withoutAttribution(reason).trim() || `Waiting on you: ${row.title}`;
  return {
    key: `${project}/slice-${row.number}/waiting`, project, type: 'waiting_for_me', status: 'open',
    ...titleFields(title), parent, why: clip(`Slice ${row.number}: ${row.title}`, WHY_LIMIT), ...(links.length ? { links } : {}),
  };
}

// A built row is `done` (only device checks are left) unless its slice file still has an unfinished part (an
// unticked part checkbox): then the code is not all merged and it stays `in_progress` (Slice 42, Decisions).
function statusOfRow(row, sliceText) {
  const mapped = row.built ? { status: 'done', reason: '' } : mapStatus(row.statusText);
  const isBuilt = row.built || /^built/i.test(plain(row.statusText));
  if (!isBuilt || mapped.status !== 'done') return mapped;
  const unfinished = parseParts(sliceText).some((part) => !part.done);
  return unfinished ? { status: 'in_progress', reason: '' } : mapped;
}

// The table row alone decides whether a slice waits on the user; a park note in the slice file
// only supplies the reason while the row is parked.
function sliceItems(project, row, notes, repoUrl, sliceText = '') {
  const mapped = statusOfRow(row, sliceText);
  const parent = row.product ? `Plan · ${row.product}` : 'Plan';
  const links = sliceLinks(row, repoUrl);
  const item = {
    key: `${project}/slice-${row.number}`, project, type: 'slice', status: mapped.status,
    ...titleFields(row.title), parent, ...(mapped.reason ? { why: clip(mapped.reason, WHY_LIMIT) } : {}),
    ...(links.length ? { links } : {}), ...partsField(sliceText),
  };
  if (mapped.status !== 'blocked') return [item];
  const reason = mapped.reason || stripParkLead(notes.get(row.number) || '');
  if (waitsOnlyOnWork(reason)) return [item];
  return [item, waitingItem(project, row, reason, parent, repoUrl, sliceText)];
}

// The slice file's Work section as lines (outside code fences), or null when it has none. The
// heading is `##` to `####` with the text "Work" or "Work items"; the first one wins. The section
// ends at the next heading of the same or a higher level; a deeper heading stays inside it, and a
// `#` line in a fenced code block is not a heading.
function workLines(sliceText) {
  let fence = null; // the open fence's character and length
  let level = 0;
  const lines = [];
  for (const line of String(sliceText || '').split(/\r?\n/)) {
    if (fence) {
      if (closesFence(line, fence)) fence = null;
      continue;
    }
    const opened = FENCE_OPEN.exec(line);
    if (opened) { fence = { char: opened[1][0], length: opened[1].length }; continue; }
    const heading = ANY_HEADING.exec(line);
    if (!level) {
      const work = WORK_HEADING.exec(line);
      if (work) level = work[1].length;
      continue;
    }
    if (heading && heading[1].length <= level) break;
    lines.push(line);
  }
  if (!level) return null;
  lines.unclosedFence = Boolean(fence);
  return lines;
}

function closesFence(line, fence) {
  const match = FENCE_CLOSE.exec(line);
  return Boolean(match) && match[1][0] === fence.char && match[1].length >= fence.length;
}

function groupLines(lines) {
  const parts = [];
  let current = null;
  for (const line of lines) {
    const heading = PART_HEADING.exec(line);
    if (heading) {
      const seen = parts.some((part) => part.letter === heading[1]);
      current = seen ? null : { letter: heading[1], title: clip(plain(heading[2]), TITLE_LIMIT), ticked: 0, open: 0 };
      if (current) parts.push(current);
      continue;
    }
    const box = CHECKBOX.exec(line);
    if (box && current) current[/x/i.test(box[1]) ? 'ticked' : 'open'] += 1;
  }
  return parts.slice(0, MAX_PARTS).map((part) => ({ letter: part.letter, title: part.title, done: part.ticked > 0 && part.open === 0 }));
}

// Lettered groups of a slice's work list: a bold "**A. Title**" heading line, with or without a
// bullet. A group is done when it has checkboxes and every one is ticked; a repeated letter keeps
// the first group and its checkboxes only. Pure; [] for no letters.
export function parseParts(sliceText) {
  return groupLines(workLines(sliceText) || []);
}

// `parts: [...]` when the slice file was read and has a Work section (an empty list closes parts
// that no longer exist); left out when the file could not be read or has no Work section, so the
// board keeps what it has.
function partsField(sliceText) {
  const lines = workLines(sliceText);
  if (!lines) return {};
  const parts = groupLines(lines);
  // An unclosed fence hides the rest of the file: with no part found before it, say nothing.
  if (lines.unclosedFence && !parts.length) return {};
  return { parts };
}

// The checks of one slice as the board's snapshot shape (agent-progress-board Slice 14: `checks: [{key, title}]`
// on the slice item, never items of their own). The key stays `<slice key>/check-<hash>`, the form the board needs.
const OWNER_STEP = /^\*\*you:\*\*/i; // a line "**You:** ..." is the owner's own step, not a check of the slice

// A leading tag naming an agent (`[session]`, `[cloud]`, `[chrome]`, `[phone]`, `[agent]`) says an agent does the step: the line is
// a check of its slice. `[owner]` and no tag stay owner steps (Slice 98).
const AGENT_TAG = /^\[(?:session|cloud|chrome|phone|agent)\]\s/i;

function isOwnerStep({ line }) {
  const bare = line.replace(/^\s*[-*]\s+/, '');
  if (AGENT_TAG.test(bare)) return false;
  return OWNER_STEP.test(bare.replace(CHECK_TAG, '')); // only a recognised leading tag (`[owner] `) is not part of the marker
}

function entryTitle({ line, nested }) {
  return clip(plain([line.replace(/^\s*[-*]\s+/, ''), ...nested].join(' ')), TITLE_LIMIT);
}

// An entry whose title is empty once markup is stripped would make the board refuse the whole snapshot
// (label min 1): it is skipped with a notice instead.
function withTitle(entries, where, notices) {
  return entries.filter((entry) => {
    if (entryTitle(entry)) return true;
    notices.push(`sync-docs: an empty entry in ${where} skipped\n`);
    return false;
  });
}

function checksOf(project, block, notices) {
  const checks = withTitle(block.lines.filter((entry) => !isOwnerStep(entry)), `unverified.md slice ${block.number}`, notices).map((entry) => ({
    key: `${project}/slice-${block.number}/check-${checkHash(entry.line)}`,
    title: entryTitle(entry),
  }));
  return dedupe(checks);
}

// The step without its `**You:**` prefix, and the "so that ..." the line gives for it ('' when it gives none).
const OWNER_PREFIX = new RegExp(`^\\s*(?:[-*]\\s+)?(?:${TAG_SOURCE}\\s*)?\\*\\*you:\\*\\*\\s*`, 'i');
// A "so that" clause runs to the end of its sentence: a period ends it only before a space and a capital or at the
// end ("v1.2", "e.g. the picker" stay inside), and it is read from the whole step, before the title is clipped.
const SO_THAT = /\b[Ss]o that\b.*?(?:[.!?](?=\s+[A-Z])|[.!?]?$)/;

function ownerStepRaw(entry) {
  return [entry.line.replace(OWNER_PREFIX, ''), ...entry.nested].join(' ');
}

function ownerStepFull(entry) {
  return plain(ownerStepRaw(entry));
}

// The index of the first " | " (a bar with a space before it or first on the line, and a space after it or last on the line)
// outside a code span, a link's label or address, and bold text, or -1.
const INLINE_LINK = /^\[[^\]]*\]\([^)]*\)/;

// The end of the code span whose opening run of backticks starts at `index`: it closes at the next run of exactly as many
// backticks (so ``a | b`` is one span and a lone ` inside it does not end it), or just past the opening run when none follows.
function codeSpanEnd(raw, index) {
  let width = 0;
  while (raw[index + width] === '`') width += 1;
  let at = index + width;
  while (at < raw.length) {
    if (raw[at] !== '`') { at += 1; continue; }
    let run = 0;
    while (raw[at + run] === '`') run += 1;
    if (run === width) return at + run;
    at += run;
  }
  return index + width; // no closing run: the backticks are plain characters
}

// The end of the code span, bold run or link that starts at `index`, or -1 when none starts there. An opener with no
// closer later in the line is a plain character, so a stray `[`, `**` or backtick never hides the bar after it.
function spanEnd(raw, index) {
  const char = raw[index];
  if (char === '`') return codeSpanEnd(raw, index);
  if (char === '*' && raw[index + 1] === '*') { const close = raw.indexOf('**', index + 2); return close < 0 ? -1 : close + 2; }
  if (char === '[') { const link = INLINE_LINK.exec(raw.slice(index)); return link ? index + link[0].length : -1; }
  return -1;
}

function isBarAt(raw, index) {
  return raw[index] === '|' && (index + 1 === raw.length || raw[index + 1] === ' ') && (index === 0 || raw[index - 1] === ' ');
}

function actionBar(raw) {
  let index = 0;
  while (index < raw.length) {
    const end = spanEnd(raw, index);
    if (end > 0) index = end;
    else if (isBarAt(raw, index)) return index;
    else index += 1;
  }
  return -1;
}


// Slice 98: an owner line makes a card only when the owner can act now. Three gates, pure, the day passed in; in doubt
// (an unreadable date, an unknown part, a slice in progress) the line is kept, so a real ask is never lost.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAY = 86400000;
const DATE_LEAD = /^(from|on|after)\s+(?:(\d{4})-(\d{2})-(\d{2})|(\d{1,2})\s+([A-Za-z]{3,9})(?:\s+(\d{4}))?)(?![\w-])/i;
const UNBLOCKS = /^(?:approve|allow|decide|choose|pick|answer|say|confirm|sign in|create|merge)\b/i;

// The day number (days since 1970, UTC) of a real calendar date, or null.
function dayNumber(year, month, day) {
  const time = Date.UTC(year, month, day);
  const date = new Date(time);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month && date.getUTCDate() === day ? Math.round(time / DAY) : null;
}

function monthIndex(name) {
  const lower = name.toLowerCase();
  const index = MONTHS.findIndex((month) => lower.startsWith(month));
  return index >= 0 && lower.length <= 9 && ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'][index].startsWith(lower) ? index : -1;
}

// The first day the owner can act, from a line's action text, or null when it starts with no readable date.
function startDay(action, today) {
  const match = DATE_LEAD.exec(action);
  if (!match) return null;
  let day;
  if (match[2]) {
    day = dayNumber(Number(match[2]), Number(match[3]) - 1, Number(match[4]));
  } else {
    const month = monthIndex(match[6]);
    if (month < 0) return null;
    if (match[7]) {
      day = dayNumber(Number(match[7]), month, Number(match[5]));
    } else {
      const year = new Date(today * DAY).getUTCFullYear();
      const candidates = [year - 1, year, year + 1].map((each) => dayNumber(each, month, Number(match[5]))).filter((each) => each !== null);
      day = candidates.length ? candidates.reduce((best, each) => (Math.abs(each - today) < Math.abs(best - today) ? each : best)) : null;
    }
  }
  if (day === null) return null;
  return match[1].toLowerCase() === 'after' ? day + 1 : day;
}

// Why an owner line is held (a short text), or null when the owner can act now. `action` is the line without its prefix.
export function heldReason(action, row, sliceText, today) {
  const start = startDay(action, today);
  if (start !== null && start > today) return `starts ${new Date(start * DAY).toISOString().slice(0, 10)}`;
  const rowStart = /starts after (\d{4})-(\d{2})-(\d{2})/i.exec(plain(row.statusText));
  const rowDay = rowStart ? dayNumber(Number(rowStart[1]), Number(rowStart[2]) - 1, Number(rowStart[3])) : null;
  if (rowDay !== null && rowDay + 1 > today) return `slice starts after ${rowStart[1]}-${rowStart[2]}-${rowStart[3]}`;
  const lead = /^(?:after|once)\s+part\s+([A-Za-z])\b/i.exec(action);
  if (lead) {
    const part = parseParts(sliceText).find((each) => each.letter === lead[1].toUpperCase());
    if (part && !part.done) return `part ${part.letter} is not done`;
  }
  const status = plain(row.statusText);
  if (!row.built && /^planned/i.test(status) && !/partly built/i.test(status) && !row.pr && !UNBLOCKS.test(action)) return 'the slice is not built';
  return null;
}

// The day number of a Date or ISO time in UTC.
function dayOf(clock) {
  return Math.floor(new Date(clock).getTime() / DAY);
}

// The owner's steps of a block stay items of their own, as before checks moved into the slice item. Each says what
// the step is (title), for which slice and what it unblocks (why), and links to the slice file.
function ownerItems(project, blocks, notices, rows, repoUrl, sliceTexts = {}, clock = new Date()) {
  const today = dayOf(clock);
  // Blocks that repeat a slice number are one card: their owner lines are gathered per number, an identical line once.
  const byNumber = new Map();
  for (const block of blocks) {
    if (block.parked) continue; // a parked product's owner lines stay in the file, no card
    const steps = withTitle(block.lines.filter(isOwnerStep), `unverified.md slice ${block.number}`, notices);
    if (!steps.length) continue;
    if (!byNumber.has(block.number)) byNumber.set(block.number, []);
    const gathered = byNumber.get(block.number);
    for (const step of steps) if (!gathered.some((seen) => seen.line === step.line)) gathered.push(step);
  }
  return [...byNumber].flatMap(([number, steps]) => {
    const row = rows.find((candidate) => candidate.number === number);
    if (!row) {
      notices.push(`sync-docs: slice ${number} has owner steps in unverified.md but no status row, not sent\n`);
      return [];
    }
    const open = steps.filter((step) => {
      const reason = heldReason(ownerStepFull(step), row, sliceTexts[number] || '', today);
      if (reason) notices.push(`sync-docs: slice ${number} owner line held, ${reason}: ${clip(ownerStepFull(step), 60)}\n`);
      return !reason;
    });
    return open.length ? [ownerItem(project, { number }, row, open, repoUrl)] : [];
  });
}

// "<short action> | <steps>" splits at the first " | " outside a code span; a line with no bar is all action. The title is
// "Slice N: <action>" cut at OWNER_TITLE_LIMIT; what the cut takes off goes in front of the steps, so `details_md` shows
// the whole text. An empty action makes the steps the action; no text at all gives null (the caller falls back to the
// entry's own title).
function ownerTitleFields(number, raw) {
  const parts = ownerParts(number, raw);
  if (!parts) return null;
  const { action, steps } = parts;
  const heading = `Slice ${number}: ${action}`;
  const cut = heading.length > OWNER_TITLE_LIMIT ? codePointBoundary(heading, OWNER_TITLE_LIMIT - 1) : heading.length;
  const title = cut < heading.length ? `${heading.slice(0, cut).trimEnd()}…` : heading;
  const description = [cut < heading.length ? `…${heading.slice(cut).trim()}` : '', steps].filter(Boolean).join(' ');
  // No steps sends an explicit null, so a line edited down to its action clears the steps text the card kept (Slice 45 #3).
  return { title, details_md: description ? description.slice(0, codePointBoundary(description, DETAILS_LIMIT)) : null };
}

// The action and the steps of one owner line, or null when it has no text.
function ownerParts(number, raw) {
  const bar = actionBar(raw);
  const before = flatten(plain(bar < 0 ? raw : raw.slice(0, bar)));
  const after = bar < 0 ? '' : flatten(plain(raw.slice(bar + 1)));
  // A line that already starts "Slice N:" with this slice's number keeps it once.
  // The prefix is dropped before the choice, so an action that was only "Slice N:" is empty and the steps take its place.
  const prefix = new RegExp(`^Slice\\s+${number}\\s*:\\s*`, 'i');
  const lead = before.replace(prefix, '');
  const action = lead || after.replace(prefix, '');
  const steps = lead ? after : '';
  return action ? { action, steps } : null;
}

// Several owner lines of one slice: "Slice N: <k> things for you: <action>, <action>" cut like a one-line title, and one
// Markdown bullet per line in file order, `- **<action>**: <steps>` (`- <action>` with no steps), cut at DETAILS_LIMIT.
function ownerGroupFields(number, parts) {
  const heading = `Slice ${number}: ${parts.length} things for you: ${parts.map((part) => part.action).join(', ')}`;
  const cut = heading.length > OWNER_TITLE_LIMIT ? codePointBoundary(heading, OWNER_TITLE_LIMIT - 1) : heading.length;
  const title = cut < heading.length ? `${heading.slice(0, cut).trimEnd()}…` : heading;
  const bullets = parts.map((part) => (part.steps ? `- **${part.action}**: ${part.steps}` : `- ${part.action}`)).join('\n');
  return { title, details_md: bullets.slice(0, codePointBoundary(bullets, DETAILS_LIMIT)) };
}

// All owner lines of one slice block are one card, key `<project>/slice-<N>/owner`; one line reads as it always did.
function ownerItem(project, block, row, allEntries, repoUrl) {
  // A line with no action text (`**You:** |`) adds nothing to a group; it counts only when no line has text.
  const withText = allEntries.filter((candidate) => ownerParts(block.number, ownerStepRaw(candidate)));
  const entries = withText.length ? withText : allEntries.slice(0, 1);
  const entry = entries[0];
  const full = ownerStepFull(entry);
  const rowTitle = clip(row.title, TITLE_LIMIT);
  const sliceName = rowTitle ? `Slice ${block.number}: ${rowTitle}` : `Slice ${block.number}`;
  const unblocks = entries.length === 1 ? SO_THAT.exec(full) : null;
  const links = sliceLinks(row, repoUrl);
  const fields = entries.length > 1
    ? ownerGroupFields(block.number, entries.map((each) => ownerParts(block.number, ownerStepRaw(each))))
    : (clip(full, TITLE_LIMIT) && ownerTitleFields(block.number, ownerStepRaw(entry))) || { title: entryTitle(entry), details_md: null };
  return {
    key: `${project}/slice-${block.number}/owner`, project,
    type: 'waiting_for_me', status: 'open',
    ...fields,
    why: clip(unblocks ? `${sliceName} — ${unblocks[0]}` : `Not yet verified for ${sliceName}`, WHY_LIMIT),
    parent: `Slice ${block.number} · Not yet verified`,
    ...(links.length ? { links } : {}),
  };
}

function dedupe(items) {
  const seen = new Set();
  return items.filter((item) => (seen.has(item.key) ? false : seen.add(item.key)));
}

// Puts each `unverified.md` block inside its slice's item. A block for a slice that is not an open row has no
// card to hold it (its lines stay in unverified.md); a slice over the board's per-slice cap keeps its first
// MAX_CHECKS. Both are named in `notices`. A slice with no block gets `checks: []` (the board closes checks verified
// since); with no unverified.md text at all (null: not read) nothing is sent, so the board keeps its checks.
function attachChecks(project, slices, blocks, notices) {
  if (blocks === null) return slices;
  const bySlice = new Map(blocks.map((block) => [block.number, checksOf(project, block, notices)]));
  for (const [number, checks] of bySlice) {
    if (checks.length && !slices.some((item) => item.key === `${project}/slice-${number}`)) notices.push(`sync-docs: slice ${number} has checks in unverified.md but no open row, not sent\n`);
  }
  return slices.map((item) => {
    const checks = bySlice.get(item.key.slice(`${project}/slice-`.length)); // a waiting child's key ends `/waiting`: no block has that number
    if (!checks) return item.type === 'slice' ? { ...item, checks: [] } : item;
    if (checks.length > MAX_CHECKS) notices.push(`sync-docs: ${item.key} has ${checks.length} checks, only the first ${MAX_CHECKS} sent\n`);
    return { ...item, checks: checks.slice(0, MAX_CHECKS) };
  });
}

// The items one apply_batch call counts for an item: the item, its parts and its checks (src/domain/docSync.ts, MAX_BATCH_ITEMS).
export function expandedCount(item) {
  return 1 + (item.parts ? item.parts.length : 0) + (item.checks ? item.checks.length : 0);
}

// Pure: documents in, snapshot out ({ items, count, expanded, notices }). The same documents give the same
// items for every caller; there is no size cap, the sync sends them in as many batches as it needs.
export function buildSnapshot({ project, planText, unverifiedText = null, doneText = '', sliceTexts = {}, repoUrl = '', today = new Date() }) {
  const open = parsePlanTable(planText);
  const notices = [];
  const allRows = [...open, ...builtWithChecks(doneText, unverifiedText, open).map((row) => ({ ...row, built: true }))];
  const rows = allRows.filter((row) => {
    if (clip(row.title, TITLE_LIMIT)) return true;
    notices.push(`sync-docs: slice ${row.number} has an empty title, skipped\n`);
    return false;
  });
  const notes = new Map();
  for (const row of rows) {
    const note = parkNote(sliceTexts[row.number]);
    if (note) notes.set(row.number, note);
  }
  const slices = dedupe(rows.flatMap((row) => sliceItems(project, row, notes, repoUrl, sliceTexts[row.number])));
  const blocks = unverifiedText === null ? null : parseUnverified(unverifiedText);
  const withChecks = attachChecks(project, slices, blocks, notices);
  const owner = blocks === null ? [] : ownerItems(project, blocks, notices, rows, repoUrl, sliceTexts, today);
  const items = [...withChecks, ...owner];
  return { items, count: items.length, expanded: items.reduce((sum, item) => sum + expandedCount(item), 0), notices };
}

// cyrb53, a 53-bit string hash: a copy of `hashText` in src/domain/docSync.ts (the board). It only tells whether the
// documents' words for an item changed. The same vectors are in test/docHash.test.ts and in this script's test, which hold both copies equal.
function cyrb53(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// What the documents say about one item, as the board hashes it (`docHash` in src/domain/docSync.ts): type, title, status,
// why, parent label, parent key, links, an owner step's details, and the parts and checks in letter and key order.
export function docHash(item) {
  const view = [
    item.type,
    item.title,
    item.status,
    item.why ?? null,
    item.parent ?? null,
    item.parent_key ?? null,
    (item.links ?? []).map((link) => [link.label, link.url]),
    item.type === 'waiting_for_me' ? (item.details_md ?? null) : null,
    [...(item.parts ?? [])].sort((a, b) => byText(a.letter, b.letter)).map((part) => [part.letter, part.title, part.done]),
    [...(item.checks ?? [])].sort((a, b) => byText(a.key, b.key)).map((check) => [check.key, check.title]),
  ];
  return cyrb53(JSON.stringify(view)).toString(16).padStart(14, '0');
}

// A close is planned only for a key of the shapes the sync makes: `<project>/slice-<N>` (N: digits and at most one letter),
// with `/waiting`, `/owner` or `/check-<hash>` below it. A hand-made key (`slice-9/notes`, `slice-9review`) is never closed here.
const SYNC_KEY_SHAPE = /\/slice-\d+[a-z]?(\/(waiting|owner|check-[0-9a-f]+))?$/i;

// What to send: an upsert for each item the board lacks or holds in other words, a close for each key of the sync's own
// shape the board holds that the documents no longer list. `remote` is the board's list_synced entries ({ key, status, hash }). Nothing relies on
// absence on the board's side, so any subset of these operations can be sent in any order and a partial run closes nothing wrongly.
export function planOperations(items, remote) {
  const held = new Map(remote.map((entry) => [entry.key, entry.hash]));
  const listed = new Set(items.map((item) => item.key));
  const unsynced = new Set(remote.filter((entry) => entry.unsynced).map((entry) => entry.key));
  // A card the sync did not create (`unsynced`, Slice 90) is never upserted over: it is closed or left alone, nothing else.
  const upserts = items.filter((item) => !unsynced.has(item.key) && held.get(item.key) !== docHash(item)).map((item) => ({ op: 'upsert', item }));
  // An archived entry is never closed or re-added for being archived: with an unchanged hash it stays archived (nothing is
  // sent), a changed hash is an upsert, which brings it back; one the documents dropped stays archived until the purge.
  // A card a session added by hand (`upsert_item`) is stored like a synced one, under a key the sync never makes (for example
  // `demo-app/slice-9-review-2030-01-03`): only a key of the sync's own shape is closed for leaving the plan.
  const gone = remote.filter((entry) => !entry.unsynced && !entry.archived && SYNC_KEY_SHAPE.test(entry.key) && !listed.has(entry.key));
  const orphans = orphanSliceCards(items, remote);
  const closes = [...gone, ...orphans].map((entry) => ({ op: 'close', key: entry.key }));
  return { operations: [...upserts, ...closes], unchanged: items.length - upserts.length };
}

const SLICE_KEY_NUMBER = /\/slice-(\d+[a-z]*)$/i;
const sliceNumberOf = (key) => SLICE_KEY_NUMBER.exec(key)?.[1]?.toLowerCase() ?? null;

// The board's live slice cards no sync created (`unsynced`) whose number the documents list no open row for (the number is in
// the done file or in neither): their slice left the plan, whoever made the card. A card whose number has an open row stays, and
// so does one already done or archived (Slice 90). A card a session works on (status in_progress or blocked) is never sent for
// closing, since this checkout's plan may lack a slice just planned elsewhere; it is skipped until its heartbeat has expired
// AND the board marked it stale, then a later sync closes it. The server refuses the close of a live card too (`WORKING_NOW` in d1Repository.ts).
function orphanSliceCards(items, remote) {
  const open = new Set(items.filter((item) => item.type === 'slice' && item.status !== 'done').map((item) => sliceNumberOf(item.key)));
  return remote.filter((entry) => {
    const number = sliceNumberOf(entry.key);
    return entry.unsynced && !entry.archived && entry.status !== 'done' && !LIVE_CARD_STATUSES.has(entry.status) && number !== null && !open.has(number);
  });
}

// The operations in calls of at most MAX_BATCH_ITEMS items counted the board's way (an upsert is the item with its parts and checks, a close is one).
export function chunkOperations(operations) {
  const chunks = [];
  let current = [];
  let used = 0;
  for (const operation of operations) {
    const cost = operation.op === 'upsert' ? expandedCount(operation.item) : 1;
    if (current.length > 0 && used + cost > MAX_BATCH_ITEMS) {
      chunks.push(current);
      current = [];
      used = 0;
    }
    current.push(operation);
    used += cost;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

// Everything the board holds for the project, page by page: each page starts after the last key of the one before; an empty page is the end.
// A failed page is `{ ok: false, error }` and nothing is sent: a partial list would close items that are only on a later page.
export async function readRemote(config, project, call = callTool) {
  const entries = [];
  let afterKey;
  for (;;) {
    const args = { project, limit: LIST_SYNCED_LIMIT, ...(afterKey ? { after_key: afterKey } : {}) };
    const outcome = await call(config, 'list_synced', args, { timeoutMs: SYNC_TIMEOUT_MS });
    if (!outcome.ok) return { ok: false, error: outcome.error };
    // A reply that is not a list (the board cut it at its size limit) is a failed read, never the end of the list.
    if (!Array.isArray(outcome.data)) return { ok: false, error: 'list_synced did not return a list (the page was cut at the size limit)' };
    const page = outcome.data;
    if (page.length === 0) return { ok: true, entries };
    entries.push(...page);
    afterKey = page[page.length - 1].key;
  }
}

const COUNTS = ['created', 'updated', 'closed', 'unchanged', 'archived', 'raced'];

// The board refuses a whole call for one bad operation and names only the first: `field operations: <key> is refused: <reason>`,
// `field operations: no item <key>`, `field items: <key> belongs to project ...` (src/application/board.ts, src/domain/docSync.ts),
// behind callTool's `tool error: `. A message about the call itself starts with another word, which is no key of the chunk.
const KEY_REFUSAL = /^tool error: field (?:operations|items): (?:no item )?(\S+)(?: is refused:)?\s*(.*)$/s;
const NO_REASON = 'the board holds no such item';

const operationKey = (operation) => operation.item?.key ?? operation.key;

// Every key an operation writes: its own, and an upserted slice's checks and parts, which the board refuses by their own key.
function keysWritten(operation) {
  const { checks = [], parts = [] } = operation.item ?? {};
  const own = operationKey(operation);
  return [own, ...checks.map((check) => check.key), ...parts.map((part) => `${own}/part-${part.letter}`)];
}

// The operation of the call a failure names by its exact key, with the reason; null for any other failure (network, busy, sign-in).
function refusalOf(error, operations) {
  const [, named, text] = KEY_REFUSAL.exec(error) ?? [];
  const operation = named && operations.find((candidate) => keysWritten(candidate).includes(named));
  if (!operation) return null;
  const key = operationKey(operation);
  const reason = text || NO_REASON;
  return { operation, key, reason: key === named ? reason : `${named}: ${reason}` };
}

// Holds back (and lists as refused) an item naming a refused key as its parent: sent without that parent in the call, the board
// would save it under a card it refused, which its own rule forbids (`topLevelProblem` in src/application/board.ts).
function withoutOrphans(operations, refused) {
  const kept = operations.filter((operation) => {
    const parent = operation.item?.parent_key;
    if (!parent || !refused.has(parent)) return true;
    refused.set(operationKey(operation), `its parent ${parent} was refused`);
    return false;
  });
  return kept.length === operations.length ? kept : withoutOrphans(kept, refused);
}

// Sends one chunk, again without each operation the board refuses (added to `refused`), so at most one call per operation.
// The last call's outcome, or null when nothing was left to send.
async function sendChunk(send, operations, refused) {
  let left = withoutOrphans(operations, refused);
  while (left.length > 0) {
    const outcome = await send(left);
    const refusal = outcome.ok ? null : refusalOf(outcome.error, left);
    if (!refusal) return outcome;
    refused.set(refusal.key, refusal.reason);
    left = withoutOrphans(left.filter((operation) => operation !== refusal.operation), refused);
  }
  return null;
}

// Sends the chunks one after the other. A refused operation is left out and listed in `refused` (key -> reason); any other
// failure stops the run. The next sync sends both again, since the board's hashes then still differ. The counts of the calls
// that went through are added up.
export async function sendChunks(config, project, chunks, call = callTool) {
  const totals = Object.fromEntries(COUNTS.map((name) => [name, 0]));
  const refused = new Map();
  const send = (operations) => call(config, 'apply_batch', { project, operations }, { timeoutMs: SYNC_TIMEOUT_MS });
  let sent = 0;
  for (const operations of chunks) {
    const outcome = await sendChunk(send, operations, refused);
    if (!outcome) continue;
    if (!outcome.ok) return { ok: false, error: outcome.error, sent, totals, refused };
    sent += 1;
    for (const name of COUNTS) if (outcome.data && Number.isFinite(outcome.data[name])) totals[name] += outcome.data[name];
  }
  return { ok: true, sent, totals, refused };
}

export function buildItems(documents) {
  return buildSnapshot(documents).items;
}

function folderSource(root) {
  return {
    read: (path) => {
      if (!existsSync(join(root, path))) return null;
      if (statSync(join(root, path)).isDirectory()) throw new SourceError(path, new NotAFileError('a folder'));
      return readFileSync(join(root, path), 'utf8');
    },
    list: (dir) => (existsSync(join(root, dir)) ? readdirSync(join(root, dir)) : []),
  };
}

// Each git call has its own timeout, and the whole read has a deadline: a slow repo costs at most GIT_DEADLINE_MS,
// not a timeout per file. When it passes, the next git call throws and the sync reads nothing more.
export const GIT_CALL_TIMEOUT_MS = 10000;
export const GIT_DEADLINE_MS = 30000;

function isCallTimeout(error) {
  return error && (error.code === 'ETIMEDOUT' || error.signal === 'SIGTERM');
}

// Which of the three it was, for the stderr line: the whole-read deadline, one call's timeout, or a git error.
export function failureReason(cause) {
  if (!cause) return 'unknown';
  if (/deadline passed/.test(cause.message || '')) return 'deadline';
  if (isCallTimeout(cause)) return 'call timeout';
  return `git error${cause.status != null ? ` status ${cause.status}` : ''}`;
}

// A spawn failure under load (no git status, a resource code) is worth the same one retry as a timeout.
const SPAWN_RETRY_CODES = new Set(['EAGAIN', 'EMFILE', 'ENFILE', 'ENOMEM']);
function isRetryable(error) {
  return isCallTimeout(error) || Boolean(error && error.status == null && SPAWN_RETRY_CODES.has(error.code));
}

const DETAIL_LIMIT = 120;
const ELLIPSIS = '...';
const NEWLINE_BYTE = 0x0a;

function firstLine(value) {
  return String(value || '').split(/\r?\n/).find((line) => line.trim())?.trim() || '';
}

// git prints `warning:` and `hint:` lines before the `fatal:` or `error:` one that names the cause: that line, else the first.
function fatalLine(value) {
  const lines = String(value || '').split(/\r?\n/).map((line) => line.trim());
  return lines.find((line) => /^(fatal|error):/.test(line)) || firstLine(value);
}

// The cause's own words for the stderr line (first line, bounded), so a failure is named, not only classed (Slice 515 item 12).
// git's own message (its stderr, e.g. "fatal: not a git repository") comes before the command line the error message starts with.
export function causeDetail(cause) {
  const text = cause ? fatalLine(cause.stderr) || firstLine(cause.code) || firstLine(cause.message) : '';
  return text.length > DETAIL_LIMIT ? `${text.slice(0, DETAIL_LIMIT - ELLIPSIS.length)}${ELLIPSIS}` : text;
}

// A path that names a folder (or another non-file) where a document was expected: one cell's fault, not the source's.
export class NotAFileError extends Error {
  constructor(what) {
    super(`git object is ${what}, not a file`);
  }
}

// One `git cat-file --batch` answer for one object name: null for `<name> missing`, else the blob's text. A tree or a
// submodule throws (it is not a file), and so does a short or malformed answer, so neither is read as "absent" or empty.
export function parseBatchBlob(output) {
  const buffer = Buffer.isBuffer(output) ? output : Buffer.from(String(output), 'utf8');
  const headerEnd = buffer.indexOf(NEWLINE_BYTE);
  if (headerEnd < 0) throw new Error('git cat-file gave no header');
  const header = buffer.subarray(0, headerEnd).toString('utf8').trim().split(' ');
  if (header[header.length - 1] === 'missing') return null;
  const [, type, size] = header;
  const length = Number(size);
  if (!type || !Number.isInteger(length)) throw new Error('git cat-file gave an unreadable header');
  if (type !== 'blob') throw new NotAFileError(`a ${type}`);
  if (buffer.length < headerEnd + 1 + length) throw new Error('git cat-file answer was cut short');
  return buffer.subarray(headerEnd + 1, headerEnd + 1 + length).toString('utf8');
}

export function gitSource(repo, ref, deadlineMs = GIT_DEADLINE_MS, exec = execFileSync) {
  const deadline = Date.now() + deadlineMs;
  const git = (args, extra = {}) => {
    const left = deadline - Date.now();
    if (left <= 0) throw new Error('git read deadline passed');
    const stdin = extra.input === undefined ? 'ignore' : 'pipe';
    const run = () => exec('git', ['-C', repo, '-c', 'core.quotepath=false', ...args], { encoding: 'utf8', stdio: [stdin, 'pipe', 'pipe'], timeout: Math.min(GIT_CALL_TIMEOUT_MS, Math.max(deadline - Date.now(), 1)), maxBuffer: 32 * 1024 * 1024, windowsHide: true, ...extra });
    try {
      return run();
    } catch (error) {
      // One retry for a call that timed out or was killed under host load (Slice 76 item 3); the deadline still bounds the total.
      if (!isRetryable(error) || deadline - Date.now() <= 0) throw error;
      return run();
    }
  };
  const tree = (path) => git(['ls-tree', '--name-only', ref, '--', path]).split(/\r?\n/).filter(Boolean);
  return {
    // null only when a successful listing shows no such entry; any failed git call throws.
    read: (path) => {
      try {
        // One call for a file that exists: `cat-file --batch` gives the blob (was ls-tree + show); an absent path costs a second call, the ls-tree below.
        const text = parseBatchBlob(git(['cat-file', '--batch'], { input: Buffer.from(`${ref}:${path}\n`, 'utf8'), encoding: undefined }));
        // "missing" is also what git says for a listed path whose blob is gone: only an absent tree entry means absent.
        if (text === null && tree(path).length) throw new Error(`git object for ${path} is missing`);
        return text;
      } catch (error) {
        throw new SourceError(path, error);
      }
    },
    list: (dir) => {
      try {
        return tree(`${dir}/`).map((entry) => entry.slice(dir.length + 1));
      } catch (error) {
        throw new SourceError(dir, error);
      }
    },
  };
}

export class SourceError extends Error {
  constructor(path, cause) {
    super(`could not read ${path}`, { cause });
    this.path = path;
  }
}

// The File cell's link as a repo path: no `#anchor`, URL escapes decoded; '' for an absolute path or one with `..`
// (never read outside the root), so the by-number file is used instead.
export function safeLinkPath(link) {
  let path = String(link || '').replace(/#.*$/, '').replace(/^\.\//, '');
  try { path = decodeURIComponent(path); } catch { return ''; }
  if (!path || /^(?:[\\/]|[a-z]:|[a-z][a-z0-9+.-]*:)/i.test(path)) return '';
  return path.split(/[\\/]+/).includes('..') ? '' : path;
}

const SLICE_FILE_NAME = /^(\d+[a-z]*)-.+\.md$/i;

// A real slice file: `NN-*.md` with a non-zero number, not a template (`00-template.md`).
function isSliceFileName(name) {
  const match = SLICE_FILE_NAME.exec(name);
  // A number above zero: `00-*.md` (and `00a-*.md`) is the template, so no name test is needed.
  return Boolean(match) && Number.parseInt(match[1], 10) > 0;
}

// The slice files named for one number: the whole number before the first dash, nothing else ("3-1-x.md" is slice 3).
export function filesForSlice(names, number) {
  return names.filter((name) => {
    const match = SLICE_FILE_NAME.exec(name);
    return match && normaliseSliceNumber(match[1]) === number;
  });
}

// One slice document: a path that names a folder is that row's own fault, so it gets a notice and no text; any other
// failed read still throws and aborts the sync (a snapshot built on a half read would close cards).
function readCell(source, path, number, notices) {
  try {
    return source.read(path);
  } catch (error) {
    if (!(error instanceof SourceError && error.cause instanceof NotAFileError)) throw error;
    notices.push(`sync-docs: slice ${number} names ${path}, which is not a file, not read\n`);
    return null;
  }
}

// { texts, notices }. The File cell's link wins; else the one file whose name starts with the slice's number. Two
// such files are ambiguous: neither is read and a notice names them.
function readSliceTexts(source, rows) {
  const names = source.list(SLICES_DIR);
  const texts = {};
  const notices = [];
  const seen = new Set();
  for (const row of rows) {
    if (seen.has(row.number)) continue;
    seen.add(row.number);
    const byLink = safeLinkPath(row.file);
    const linked = byLink ? readCell(source, byLink, row.number, notices) : null;
    if (linked) { texts[row.number] = linked; continue; }
    const named = filesForSlice(names, row.number);
    if (named.length > 1) { notices.push(`sync-docs: slice ${row.number} matches ${named.length} files (${named.join(', ')}), none read\n`); continue; }
    const text = named.length ? readCell(source, `${SLICES_DIR}/${named[0]}`, row.number, notices) : null;
    if (text) texts[row.number] = text;
  }
  return { texts, notices };
}

function remoteUrl(repo) {
  try {
    return githubUrl(execFileSync('git', ['-C', repo, 'remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000, windowsHide: true }));
  } catch {
    return '';
  }
}

function readParked(path) {
  try {
    return path ? readFileSync(path, 'utf8') : '';
  } catch {
    return '';
  }
}

// The optional --parked file never adds an item (it would make the snapshot differ by caller). It only names
// the slices a runner parked whose row on main is not parked yet.
export function unparkedNotices(parkedText, rows) {
  const blocked = new Set(rows.filter((row) => mapStatus(row.statusText).status === 'blocked').map((row) => row.number));
  return parseParked(parkedText).filter((entry) => !blocked.has(entry.number))
    .map((entry) => `sync-docs: slice ${entry.number} is parked in parked.md but its row on main is not parked yet, not sent\n`);
}

// '' when unverified.md is absent (nothing is unverified: the board closes the checks). A failed read throws a
// SourceError and aborts the sync like every other source: a snapshot without it would close its cards.
export function readUnverified(source) {
  const path = 'docs/plan/unverified.md';
  try {
    const text = source.read(path);
    return text === null ? '' : text;
  } catch (error) {
    throw error instanceof SourceError ? error : new SourceError(path, error);
  }
}

class NotFoundError extends Error {}

// plan.md is the one document the sync cannot do without: absent or unreadable, it throws a SourceError.
function readPlan(source, where) {
  let text;
  try {
    text = source.read(PLAN_PATH);
  } catch (error) {
    throw error instanceof SourceError ? error : new SourceError(PLAN_PATH, error);
  }
  if (text === null) throw new SourceError(PLAN_PATH, new NotFoundError(`not found at ${where}`));
  return text;
}

// With --root the documents are not a git checkout: the name is the folder's own, never an enclosing repo's.
function rootSlug(root, env) {
  return env.AGENT_BOARD_PROJECT ? slugify(env.AGENT_BOARD_PROJECT) : slugify(basename(resolve(root)));
}

export function collect(parsed, env = process.env) {
  const repo = parsed.repo || process.cwd();
  const ref = parsed.ref || 'origin/main';
  const source = parsed.root ? folderSource(parsed.root) : gitSource(repo, ref);
  const planText = readPlan(source, parsed.root || ref);
  const project = parsed.project || (parsed.root ? rootSlug(parsed.root, env) : projectSlug(repo, env));
  if (!project) {
    process.stderr.write('sync-docs: project not found (not a git repo, or git timed out), nothing sent\n');
    return null;
  }
  if (CONFLICT_MARKER.test(planText)) {
    process.stderr.write('sync-docs: plan.md holds git conflict markers, nothing sent\n');
    return null;
  }
  const { rows, headerOnly } = scanPlan(planText);
  if (!rows.length && !headerOnly) {
    process.stderr.write('sync-docs: plan.md has no recognised status table, nothing sent\n');
    return null;
  }
  const unverifiedText = readUnverified(source);
  const doneText = source.read(DONE_PATH) || '';
  const built = builtWithChecks(doneText, unverifiedText, rows);
  const slices = readSliceTexts(source, [...rows, ...built]);
  const hasSliceFiles = source.list(SLICES_DIR).some(isSliceFileName);
  const snapshot = buildSnapshot({
    project, planText, unverifiedText, doneText,
    sliceTexts: slices.texts,
    repoUrl: parsed['repo-url'] || (parsed.root ? '' : remoteUrl(repo)),
  });
  const notices = [...slices.notices, ...snapshot.notices, ...unparkedNotices(readParked(parsed.parked), rows)];
  // Slice 66 Decision 2: a zero-item snapshot beside slice files would close every doc-synced item the board holds, so
  // it is never sent; a snapshot holding anything is sent, empty table or not (wind-down must close finished cards).
  const skip = !snapshot.items.length && hasSliceFiles
    ? 'the snapshot holds no items and docs/plan/slices has slice files (sending would close the board\'s doc-synced items)'
    : null;
  if (!rows.length && !skip && !snapshot.items.length) notices.push('sync-docs: status table empty, sending an empty snapshot: the board closes the project\'s doc-synced items it holds (closed= counts them, 0 when it holds none)\n');
  return { project, ...snapshot, notices, skip };
}

function reportNotices(snapshot) {
  for (const notice of snapshot.notices) process.stderr.write(notice);
}

// The result line: `items=` is the top-level items sent; `rows=` (last) is the rows the board counts, a slice's parts and checks included (`expanded`), so created never exceeds it (Slice 59 item 9: the first sync printed items=10 created=18 because created counts the expanded rows). Each count the board gave, only when it is a number; a reply with none says so. `batches` is how many apply_batch calls went through; `refused=` shows only when the board refused some, so the line never reads as a full sync then.
export function syncLine(snapshot, data, batches, refused = 0) {
  const counts = data && typeof data === 'object' ? data : {};
  const given = ['created', 'updated', 'closed', 'unchanged'].filter((name) => Number.isFinite(counts[name])).map((name) => `${name}=${counts[name]}`);
  const sent = Number.isFinite(batches) ? ` batches=${batches}` : '';
  const rows = Number.isFinite(snapshot.expanded) ? ` rows=${snapshot.expanded}` : '';
  return `sync-docs: ${snapshot.project} items=${snapshot.items.length} ${given.length ? given.join(' ') : 'the board gave no counts'}${sent}${refused > 0 ? ` refused=${refused}` : ''}${rows}`;
}

// Reads the board's list, works out the changes and sends them; the counts are the calls' own plus the items that needed no call.
async function syncChanges(config, snapshot) {
  const remote = await readRemote(config, snapshot.project);
  if (!remote.ok) return process.stderr.write(`sync-docs: list_synced skipped (${remote.error}), nothing sent\n`);
  const { operations, unchanged } = planOperations(snapshot.items, remote.entries);
  const sent = await sendChunks(config, snapshot.project, chunkOperations(operations));
  const totals = { ...sent.totals, unchanged: sent.totals.unchanged + unchanged };
  if (sent.totals.raced > 0) process.stderr.write(`sync-docs: ${sent.totals.raced} row(s) moved while the batch was written and were left; the next sync sends them again\n`);
  for (const [key, reason] of sent.refused) process.stderr.write(`sync-docs: ${key} refused by the board, not applied (${reason}); the next sync tries it again\n`);
  if (!sent.ok) return process.stderr.write(`sync-docs: apply_batch skipped after ${sent.sent} call(s) (${sent.error}); the next sync sends the rest\n`);
  process.stdout.write(`${syncLine(snapshot, totals, sent.sent, sent.refused.size)}\n`);
  return { synced: true };
}

// The one stderr line for a document that could not be read.
function unreadableLine({ path, cause }) {
  const reason = cause instanceof NotFoundError ? cause.message : `${failureReason(cause)}: ${causeDetail(cause) || 'no detail'}`;
  return `sync-docs: could not read ${path} (${reason}), nothing sent\n`;
}

// Also called in-process by session hooks, so it never touches the process's exit code: a plan.md that is missing or
// unreadable comes back as `planUnreadable`, and only the CLI wrapper below turns that into exit 1.
export async function main(argv, env = process.env) {
  const parsed = parseArgs(argv.filter((arg) => arg !== '--dry-run'));
  let snapshot;
  try {
    snapshot = collect(parsed, env);
  } catch (error) {
    if (!(error instanceof SourceError)) throw error;
    process.stderr.write(unreadableLine(error));
    return error.path === PLAN_PATH ? { planUnreadable: true } : undefined;
  }
  if (!snapshot) return; // collect said why on stderr
  reportNotices(snapshot);
  if (snapshot.skip) return process.stderr.write(`sync-docs: skipped, ${snapshot.skip}, nothing sent\n`);
  if (argv.includes('--dry-run')) return process.stdout.write(`${JSON.stringify(snapshot.items, null, 2)}\n`);
  const config = resolveConfig(env);
  if (!config) return;
  return syncChanges(config, snapshot);
}

function isInvokedDirectly() {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}
const invokedDirectly = isInvokedDirectly();
if (invokedDirectly) {
  main(process.argv.slice(2))
    .then((result) => { process.exitCode = result?.planUnreadable ? 1 : 0; })
    .catch((error) => {
      process.exitCode = 0;
      process.stderr.write(`sync-docs: skipped (${error && error.name})\n`);
    });
}
