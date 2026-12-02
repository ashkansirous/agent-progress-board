// The optimiser's text (Slice 57): the weekly report card, one finding card, and their keys. Pure, no network.
import { createHash } from 'node:crypto';

export const REPORT_KEY_PART = 'optimiser-report';
export const FINDING_KEY_PART = 'finding';
export const MAX_DETAILS = 19_000; // the board's text limit is 20,000 characters
// The line the script writes into a finding card's details when it closes the card itself (Decision 14); read back on the next run.
export const CLOSE_MARKER = 'Closed by the weekly optimiser run: it no longer found this.';
export const hasCloseMarker = (details) => typeof details === 'string' && details.split('\n').some((line) => line.trim() === CLOSE_MARKER);
export const withCloseMarker = (details) => `${String(details || '').split('\n').filter((line) => line.trim() !== CLOSE_MARKER).join('\n').trimEnd()}\n\n${CLOSE_MARKER}`;
const MAX_TITLE = 300;
const FINGERPRINT_LENGTH = 10;
const MS_PER_DAY = 86_400_000;
const DAYS_PER_WEEK = 7;
const THURSDAY = 4;
const SECONDS_PER_MINUTE = 60;

// "2026-W48": the ISO week the date falls in (weeks start on Monday; the week belongs to the year of its Thursday).
export function isoWeek(date) {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const weekday = day.getUTCDay() || DAYS_PER_WEEK;
  day.setUTCDate(day.getUTCDate() + THURSDAY - weekday);
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((day.getTime() - yearStart) / MS_PER_DAY + 1) / DAYS_PER_WEEK);
  return `${day.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export const reportKey = (project, week) => `${project}/${REPORT_KEY_PART}-${week}`;

// A finding's key is stable across weeks: the same detector on the same process in the same project is the same card.
export function findingKey(project, item) {
  const digest = createHash('sha256').update(`${item.detector}\u0000${item.process}`).digest('hex').slice(0, FINGERPRINT_LENGTH);
  return `${project}/${FINDING_KEY_PART}-${item.detector}-${digest}`;
}

export function durationText(seconds) {
  if (seconds === null || seconds === undefined) return 'not known';
  if (seconds < SECONDS_PER_MINUTE) return `${seconds} s`;
  const minutes = Math.round(seconds / SECONDS_PER_MINUTE);
  return minutes < SECONDS_PER_MINUTE ? `${minutes} min` : `${Math.floor(minutes / SECONDS_PER_MINUTE)} h ${minutes % SECONDS_PER_MINUTE} min`;
}

const tokensText = (tokens) => (tokens === null || tokens === undefined ? 'not known' : tokens.toLocaleString('en-US'));

export function savingText(saving) {
  return `time ${durationText(saving.seconds)}, tokens ${tokensText(saving.tokens)}`;
}

function evidenceLine(row) {
  const parts = [`\`${row.item_key}\``, row.label];
  if (row.seconds !== null) parts.push(durationText(row.seconds));
  if (row.tokens !== null) parts.push(`${tokensText(row.tokens)} tokens`);
  return `- ${parts.join(' · ')}`;
}

export function clip(text, limit) {
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}

export const findingTitle = (item) => clip(item.title, MAX_TITLE);

// ---- the structured suggestions (Slice 70) ------------------------------------------------------------------

export const SUGGESTIONS_FENCE = 'suggestions-json';
const SUGGESTIONS_VERSION = 1;
const MAX_BODY = 11_000; // the report's own lines; the rest of MAX_DETAILS is left for the suggestions block
const BLOCK_SEPARATOR = '\n\n';
const MIN_TEXT = 1_000; // the text a finding card keeps before its block; MAX_DETAILS is 1,000 under the board's limit, which leaves room for the close line

// One finding as the board reads it: the finding's estimate (`estimateOf`) plus what the page shows about it. The plugin sends tokens, never points.
export function suggestionOf(item) {
  return {
    detector: item.detector,
    process: item.process,
    title: item.title,
    runs: item.runs,
    evidence: item.evidence.map(({ item_key, label, seconds, tokens }) => ({ item_key, label, seconds, tokens })),
    finding_key: findingKey(item.project, item),
    ...item.estimate,
    proposal: item.proposal,
  };
}

// The fenced block. A backtick inside the JSON is written as `, so no text of a title can end the fence early.
export function suggestionsBlock(suggestions, dropped = 0) {
  const json = JSON.stringify({ version: SUGGESTIONS_VERSION, dropped, suggestions }).replace(/`/g, '\\u0060');
  return `\`\`\`${SUGGESTIONS_FENCE}\n${json}\n\`\`\``;
}

const weekly = (item) => [item.estimate.tokens_per_week ?? 0, item.estimate.seconds_per_week ?? 0];

// The block for these findings within `room` characters: when over, the lowest weekly savings are dropped first and `dropped` says how many.
export function fittedSuggestionsBlock(findings, room) {
  const ranked = [...findings].sort((a, b) => weekly(b)[0] - weekly(a)[0] || weekly(b)[1] - weekly(a)[1]);
  for (let keep = ranked.length; keep >= 0; keep -= 1) {
    const block = suggestionsBlock(ranked.slice(0, keep).map(suggestionOf), ranked.length - keep);
    if (block.length <= room || keep === 0) return block;
  }
  return '';
}

// The card's details: the numbers, the evidence runs and the proposed change.
export function findingDetails(item) {
  const numbers = Object.entries(item.numbers).map(([name, value]) => `- ${name.replace(/_/g, ' ')}: ${Array.isArray(value) ? value.join(', ') : value ?? 'not known'}`);
  const hidden = item.runs - item.evidence.length;
  const lines = [
    `**Detector:** ${item.detector} · **Process:** ${item.process} · **Runs:** ${item.runs}`,
    `**Estimated saving:** ${savingText(item.saving)}`,
    '',
    '**Numbers**',
    ...numbers,
    '',
    '**Evidence runs**',
    ...item.evidence.map(evidenceLine),
    ...(hidden > 0 ? [`- and ${hidden} more`] : []),
    '',
    `**Proposed change:** ${item.proposal}`,
    '',
    'The board edits no repo: approve the change in your own repository.',
  ];
  // The same structured block a report carries: the board reads a finding card with `suggestionsOf` too.
  // The block is fitted into what the text leaves (an oversized one drops its entry, `dropped` 1); the text keeps a floor.
  const block = fittedSuggestionsBlock([item], MAX_DETAILS - MIN_TEXT - BLOCK_SEPARATOR.length);
  return `${clip(lines.join('\n'), Math.max(0, MAX_DETAILS - block.length - BLOCK_SEPARATOR.length))}${BLOCK_SEPARATOR}${block}`;
}

// The weekly report: `notes` after the first line, the dry-run note, a partial-read note when the board cut the rows, then one line per finding. The suggestions block is added by `reportWithSuggestions`.
export function reportDetails({ week, findings, runCount, dryRun, notice = '', notes = [] }) {
  const lines = [
    `**Week:** ${week} · **Runs read:** ${runCount} · **Findings:** ${findings.length}`,
    ...notes,
    dryRun ? '**Dry run:** no finding cards were filed; this report is the only output.' : '**Finding cards:** one is filed or updated per finding below, except one the owner already decided (done or archived) or one the board did not answer for.',
  ];
  if (notice) lines.push(`**Partial read:** ${notice}`);
  lines.push('');
  // The notes (skipped runs, partial read) stay whole: only the finding lines are clipped, into what the notes leave.
  const head = lines.join('\n');
  const rows = [];
  if (findings.length === 0) rows.push('No finding this week.');
  for (const item of findings) rows.push(`- **${item.title}** (${item.detector}) · saving ${savingText(item.saving)}`, `  - ${item.proposal}`);
  return `${head}\n${clip(rows.join('\n'), Math.max(0, MAX_BODY - head.length - 1))}`;
}

// The report's text with its suggestions block at the very end, inside the card's limit (the lowest savings dropped first).
export function reportWithSuggestions(body, findings) {
  // The notes added after `reportDetails` can push the body past MAX_BODY: clip again so the block always has its room.
  const kept = clip(body, MAX_BODY);
  return `${kept}${BLOCK_SEPARATOR}${fittedSuggestionsBlock(findings, MAX_DETAILS - kept.length - BLOCK_SEPARATOR.length)}`;
}

export const reportTitle = (week) => `Process report ${week}`;
export const reportOutcome = (findings, dryRun) => `${findings} finding${findings === 1 ? '' : 's'}${dryRun ? ' (dry run, none filed)' : ''}`;
