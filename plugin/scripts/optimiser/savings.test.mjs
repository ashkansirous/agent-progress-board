/* global URL */
// Tests for the weekly savings estimate and the structured suggestions block (Slice 70). Run: node --test "plugin/**/*.test.mjs"
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FIXTURE_PROJECT, POSITIVE } from '../fixtures/optimiser/fixtures.mjs';
import { DETECTORS, detectAll, detectBigModel, detectContextBloat, detectDuplicates, detectFanOut, detectSerial, estimateOf, HOW_SURE, percentile } from './detectors.mjs';
import { findingDetails, fittedSuggestionsBlock, MAX_DETAILS, reportDetails, reportWithSuggestions, SUGGESTIONS_FENCE, suggestionOf } from './report.mjs';

const CONFIG = JSON.parse(readFileSync(fileURLToPath(new URL('../fixtures/optimiser/config.json', import.meta.url)), 'utf8'));
const BASE = Date.parse('2026-11-16T09:00:00.000Z');
const MINUTE = 60_000;
const at = (minutes) => new Date(BASE + minutes * MINUTE).toISOString();

function models(entries) {
  return entries.map(([model, input, cacheRead]) => ({ model, input_tokens: input, cache_read_tokens: cacheRead, cache_write_tokens: 0, output_tokens: 0 }));
}

let counter = 0;
function run(process, label, from, minutes, cost = null, item = 'p/x') {
  counter += 1;
  return {
    item_key: item, project: 'p', step_id: `s${counter}`, label, process, started_at: at(from), done_at: at(from + minutes),
    duration_seconds: minutes * 60, counts: null, cost,
  };
}
const cost = (entries, extra = {}) => ({ models: models(entries), total_tokens: entries.reduce((total, [, input, cacheRead]) => total + input + cacheRead, 0), peak_context: 20_000, compactions: 0, ...extra });
const blockOf = (text) => JSON.parse(text.match(new RegExp(`\`\`\`${SUGGESTIONS_FENCE}\\n([\\s\\S]*?)\\n\`\`\``))[1]);

describe('estimateOf', () => {
  test('percentile steps between sorted neighbours', () => {
    assert.equal(percentile([1, 2, 3, 4, 5], 0.5), 3);
    assert.equal(percentile([0, 10], 0.1), 1);
    assert.equal(percentile([], 0.5), null);
  });

  test('per week is the mean per run times the runs, scaled from the window to 7 days', () => {
    const units = [100, 200, 300].map((tokens) => ({ seconds: null, tokens, models: { m: { input: tokens, cache_write: 0, cache_read: 0, output: 0 } } }));
    const week = estimateOf(units, 1);
    assert.equal(week.spread.mean, 600);
    assert.equal(week.by_model[0].input, 600);
    assert.equal(estimateOf(units, 0.5).spread.mean, 300);
  });

  test('the spread and the weekly figure share one base: runs with no figure count in neither', () => {
    const units = Array.from({ length: 10 }, (_, index) => ({ seconds: null, tokens: index < 5 ? 1000 : null, models: null }));
    assert.equal(estimateOf(units, 1).spread.mean, 5000);
  });

  test('a model with no tokens is left out of by_model, so it cannot turn the points into a dash', () => {
    const entry = (input) => ({ input, cache_write: 0, cache_read: 0, output: 0 });
    const week = estimateOf([{ seconds: null, tokens: 500, models: { big: entry(500), helper: entry(0) } }], 1);
    assert.deepEqual(week.by_model.map((each) => each.model), ['big']);
  });

  test('fairly sure needs 8 runs and a spread under half the mean; fewer runs or a wide spread is a rough guess', () => {
    const steady = Array.from({ length: 8 }, () => ({ seconds: null, tokens: 100, models: null }));
    assert.equal(estimateOf(steady, 1).how_sure, HOW_SURE.fairly);
    assert.equal(estimateOf(steady.slice(0, 7), 1).how_sure, HOW_SURE.rough);
    const wide = Array.from({ length: 8 }, (_, index) => ({ seconds: null, tokens: index < 4 ? 10 : 200, models: null }));
    assert.equal(estimateOf(wide, 1).how_sure, HOW_SURE.rough);
    assert.equal(estimateOf(steady.slice(0, 3), 1, { minRuns: 3 }).how_sure, HOW_SURE.fairly);
  });

  test('time-only units give a seconds spread and no models; no figure at all gives no spread', () => {
    const timed = estimateOf([{ seconds: 60, tokens: null, models: null }, { seconds: 120, tokens: null, models: null }], 1);
    assert.equal(timed.spread.unit, 'seconds');
    assert.deepEqual(timed.by_model, []);
    assert.equal(estimateOf([{ seconds: null, tokens: null, models: null }], 1).spread, null);
  });
});

describe('tokens per run and per week for each detector', () => {
  test('duplicate: the repeats own tokens by model and kind, per week', () => {
    const rows = [run('lint/run', 'Lint', 0, 4, cost([['m-a', 100, 50]])), run('lint/run', 'Lint', 30, 4, cost([['m-a', 100, 50]]))];
    const [item] = detectAll(rows, { duplicate: {} }, 'p', 7);
    assert.equal(item.saving.tokens, 150);
    assert.deepEqual(item.estimate.by_model, [{ model: 'm-a', input: 100, cache_write: 0, cache_read: 50, output: 0 }]);
    assert.equal(item.estimate.tokens_per_week, 150);
    const [day] = detectAll(rows, { duplicate: {} }, 'p', 1);
    assert.equal(day.estimate.tokens_per_week, 1050);
  });

  test('context-bloat: the cache-read tokens above the process median, split over models', () => {
    const big = (cacheRead) => cost([['m-a', 0, cacheRead]], { peak_context: 200_000 });
    const rows = [run('r/docs', 'a', 0, 5, big(100)), run('r/docs', 'b', 10, 5, big(100)), run('r/docs', 'c', 20, 5, big(400))];
    const [item] = detectContextBloat(rows, { contextBloat: { peakContext: 150_000 } }, 'p');
    assert.equal(item.saving.tokens, 300);
    const [weekly] = detectAll(rows, { contextBloat: { peakContext: 150_000 } }, 'p', 7);
    assert.equal(weekly.estimate.by_model[0].cache_read, 300);
    assert.equal(weekly.estimate.by_model[0].input, 0);
  });

  test('context-bloat: many bloated runs do not raise their own baseline, so the saving does not shrink', () => {
    const small = (cacheRead) => cost([['m-a', 0, cacheRead]], { peak_context: 20_000 });
    const big = (cacheRead) => cost([['m-a', 0, cacheRead]], { peak_context: 200_000 });
    const rows = [
      run('r/docs', 'a', 0, 5, small(100)), run('r/docs', 'b', 10, 5, small(100)),
      ...[0, 1, 2, 3, 4, 5].map((index) => run('r/docs', `big${index}`, 20 + index * 10, 5, big(1000))),
    ];
    const [item] = detectContextBloat(rows, { contextBloat: { peakContext: 150_000 } }, 'p');
    assert.equal(item.numbers.median_cache_read_tokens, 100);
    assert.equal(item.saving.tokens, 6 * 900);
  });

  test('estimateOf: by_model covers only the runs that have tokens, like the spread', () => {
    const entry = (n) => ({ input: n, cache_write: 0, cache_read: 0, output: 0 });
    const units = [{ seconds: 1, tokens: 100, models: { m: entry(100) } }, { seconds: 1, tokens: null, models: { m: entry(900) } }];
    const week = estimateOf(units, 1);
    assert.equal(week.by_model[0].input, 100);
  });

  test('estimateOf: a run with tokens but no models makes the whole model split unknown (empty), never a partial one', () => {
    const entry = (n) => ({ input: n, cache_write: 0, cache_read: 0, output: 0 });
    const split = { seconds: 1, tokens: 100, models: { m: entry(100) } };
    const mixed = estimateOf([split, split, { seconds: 1, tokens: 100, models: null }], 1);
    assert.deepEqual(mixed.by_model, []);
    assert.equal(mixed.spread.mean, 300);
    assert.equal(estimateOf([split, split], 1).by_model[0].input, 200);
  });

  test('a long report keeps its notes: the finding lines are clipped, never the skipped-run note', () => {
    const [item] = detectAll(POSITIVE[DETECTORS.duplicate], CONFIG, FIXTURE_PROJECT, 7);
    const findings = Array.from({ length: 200 }, (_, index) => ({ ...item, title: `title ${index} ${'x'.repeat(60)}`, proposal: 'y'.repeat(80) }));
    const note = 'context-bloat: 3 runs skipped, compactions not recorded';
    const text = reportWithSuggestions(reportDetails({ week: '2026-W48', findings, runCount: 9, dryRun: true, notes: ['rank rule', note] }), findings);
    assert.ok(text.includes(note));
    assert.ok(text.length <= MAX_DETAILS);
    assert.equal(blockOf(text).version, 1);
  });

  test('context-bloat: a run with no models list has an unknown saving, never 0', () => {
    const rows = [run('r/docs', 'a', 0, 5, { total_tokens: 1, peak_context: 200_000, compactions: 0 })];
    const [item] = detectContextBloat(rows, { contextBloat: { peakContext: 150_000 } }, 'p');
    assert.equal(item.saving.tokens, null);
  });

  test('big-model: no token saving; the tokens by model and kind and the cheaper model are carried', () => {
    const [item] = detectAll(POSITIVE[DETECTORS.bigModel], CONFIG, FIXTURE_PROJECT, 7);
    assert.equal(item.saving.tokens, null);
    assert.equal(item.estimate.tokens_per_week, null);
    assert.equal(item.estimate.cheaper_model, 'model-small');
    assert.equal(item.estimate.by_model[0].model, 'model-opus-x');
    assert.equal(item.estimate.by_model[0].input, 80_000);
  });

  test('fan-out, serial and over-budget save time only: tokens null, no models, a seconds spread', () => {
    for (const name of [DETECTORS.fanOut, DETECTORS.serial, DETECTORS.overBudget]) {
      const [item] = detectAll(POSITIVE[name], CONFIG, FIXTURE_PROJECT, 7);
      assert.equal(item.estimate.tokens_per_week, null, name);
      assert.deepEqual(item.estimate.by_model, [], name);
      assert.ok(item.estimate.seconds_per_week > 0, name);
      assert.equal(item.estimate.spread.unit, 'seconds', name);
    }
  });

  test('a detector run alone still carries its units and the detectors keep their own saving', () => {
    assert.equal(detectFanOut(POSITIVE[DETECTORS.fanOut], CONFIG, FIXTURE_PROJECT)[0].units.length, 3);
    assert.equal(detectSerial(POSITIVE[DETECTORS.serial], CONFIG, FIXTURE_PROJECT)[0].units[0].seconds, 1200);
    assert.equal(detectDuplicates(POSITIVE[DETECTORS.duplicate], CONFIG, FIXTURE_PROJECT)[0].saving.seconds, 240);
    assert.equal(detectBigModel(POSITIVE[DETECTORS.bigModel], CONFIG, FIXTURE_PROJECT)[0].cheaperModel, 'model-small');
  });
});

describe('the suggestions block', () => {
  const found = () => detectAll(Object.values(POSITIVE).flat(), CONFIG, FIXTURE_PROJECT, 7);

  test('a suggestion carries the structured fields and never points', () => {
    const [item] = found();
    const suggestion = suggestionOf(item);
    for (const field of ['detector', 'process', 'title', 'runs', 'evidence', 'finding_key', 'tokens_per_week', 'by_model', 'seconds_per_week', 'spread', 'how_sure', 'proposal', 'cheaper_model']) {
      assert.ok(field in suggestion, field);
    }
    assert.ok(suggestion.evidence.length <= 8);
    assert.ok(!('points' in suggestion) && !('points_per_week' in suggestion));
  });

  test('the report card ends with the block and holds one suggestion per finding', () => {
    const findings = found();
    const text = reportWithSuggestions('body', findings);
    assert.ok(text.trimEnd().endsWith('```'));
    const block = blockOf(text);
    assert.equal(block.suggestions.length, findings.length);
    assert.equal(block.dropped, 0);
  });

  test('over the size limit the lowest weekly savings are dropped first and the count says how many', () => {
    const findings = found();
    const room = fittedSuggestionsBlock(findings, 100_000).length * 0.6;
    const block = blockOf(fittedSuggestionsBlock(findings, room));
    assert.ok(block.dropped >= 1);
    assert.equal(block.suggestions.length + block.dropped, findings.length);
    assert.equal(block.suggestions[0].finding_key, suggestionOf(findings[0]).finding_key);
    const whole = reportWithSuggestions('x'.repeat(10_000), Array.from({ length: 40 }, (_, index) => ({ ...findings[0], title: `t${index}`, process: `p${index}`, estimate: { ...findings[0].estimate, tokens_per_week: index } })));
    assert.ok(whole.length <= MAX_DETAILS);
  });

  test('a backtick in a title cannot end the fence; a finding card carries the same block', () => {
    const [item] = found();
    const tricky = { ...item, title: 'a ``` b' };
    const text = findingDetails(tricky);
    assert.equal(blockOf(text).suggestions[0].title, 'a ``` b');
    assert.ok(text.length <= MAX_DETAILS);
    assert.equal(blockOf(reportWithSuggestions('b', [tricky])).suggestions[0].title, 'a ``` b');
  });

  test('a body grown past its share by the notes is clipped again, and an oversized finding block drops its entry', () => {
    const findings = found();
    const text = reportWithSuggestions('y'.repeat(30_000), findings);
    assert.ok(text.length <= MAX_DETAILS);
    assert.equal(blockOf(text).suggestions.length + blockOf(text).dropped, findings.length);
    const huge = { ...findings[0], evidence: Array.from({ length: 8 }, (_, index) => ({ item_key: `p/${index}`, label: 'z'.repeat(5_000), seconds: 1, tokens: 1 })) };
    const details = findingDetails(huge);
    assert.ok(details.length <= MAX_DETAILS);
    assert.deepEqual(Object.keys(blockOf(details)), ['version', 'dropped', 'suggestions']);
  });

  test('a quiet week still writes an empty block', () => {
    assert.deepEqual(blockOf(reportWithSuggestions('b', [])), { version: 1, dropped: 0, suggestions: [] });
  });
});
