/* global URL */
// Tests for the optimiser's detectors on the fixture runs (Slice 57). Run: node --test "plugin/**/*.test.mjs"
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FIXTURE_PROJECT, NEGATIVE, POSITIVE } from '../fixtures/optimiser/fixtures.mjs';
import {
  DETECTORS, countUnknownCompactions, detectAll, detectBeforeApproval, detectBigModel, detectContextBloat, detectDuplicates, detectFanOut, detectLowYield, detectOverBudget, detectSerial, RANKING_RULE,
} from './detectors.mjs';

const CONFIG = JSON.parse(readFileSync(fileURLToPath(new URL('../fixtures/optimiser/config.json', import.meta.url)), 'utf8'));
const BY_DETECTOR = {
  [DETECTORS.fanOut]: detectFanOut,
  [DETECTORS.approval]: detectBeforeApproval,
  [DETECTORS.serial]: detectSerial,
  [DETECTORS.overBudget]: detectOverBudget,
  [DETECTORS.duplicate]: detectDuplicates,
  [DETECTORS.lowYield]: detectLowYield,
  [DETECTORS.contextBloat]: detectContextBloat,
  [DETECTORS.bigModel]: detectBigModel,
};

describe('every detector flags its own pattern', () => {
  for (const [name, detect] of Object.entries(BY_DETECTOR)) {
    test(`${name}: positive fixture is flagged`, () => {
      const found = detect(POSITIVE[name], CONFIG, FIXTURE_PROJECT);
      assert.ok(found.length >= 1, `${name} found nothing`);
      assert.ok(found.every((item) => item.detector === name && item.project === FIXTURE_PROJECT));
      assert.ok(found[0].evidence.length >= 1 && found[0].proposal);
    });

    test(`${name}: no negative fixture is flagged`, () => {
      assert.deepEqual(detect(NEGATIVE, CONFIG, FIXTURE_PROJECT), []);
    });

    test(`${name}: no config section, no finding`, () => {
      assert.deepEqual(detect(POSITIVE[name], {}, FIXTURE_PROJECT), []);
    });
  }

  test('detectAll over every negative fixture is empty, and over every positive one has all eight detectors', () => {
    assert.deepEqual(detectAll(NEGATIVE, CONFIG, FIXTURE_PROJECT), []);
    const kinds = new Set(detectAll(Object.values(POSITIVE).flat(), CONFIG, FIXTURE_PROJECT).map((item) => item.detector));
    assert.deepEqual([...kinds].sort(), Object.values(DETECTORS).sort());
  });
});

describe('what each finding says', () => {
  test('fan-out counts the siblings and estimates the redone steps', () => {
    const [item] = detectFanOut(POSITIVE[DETECTORS.fanOut], CONFIG, FIXTURE_PROJECT);
    assert.equal(item.numbers.largest_group, 3);
    assert.equal(item.saving.seconds, 3 * 600);
  });

  test('fan-out: every spread unit holds the median the headline uses, one value for both (Slice 75)', () => {
    const [item] = detectFanOut(POSITIVE[DETECTORS.fanOut], CONFIG, FIXTURE_PROJECT);
    assert.equal(item.units.length, item.numbers.redone_runs);
    assert.deepEqual([...new Set(item.units.map((unit) => unit.seconds))], [item.numbers.median_seconds]);
    assert.equal(item.units.length * item.numbers.median_seconds, item.saving.seconds);
  });

  test('fan-out: a median that is a half second is rounded once, so headline, units and saving agree (Slice 77)', () => {
    const run = (label, seconds, at) => ({ item_key: 'p/x', project: 'p', step_id: `${label}${at}`, label, process: 'a/proc', started_at: `2026-11-16T10:0${at}:00.000Z`, done_at: new Date(Date.parse(`2026-11-16T10:0${at}:00.000Z`) + seconds * 1000).toISOString(), duration_seconds: seconds, counts: null, cost: null });
    const rows = [run('A', 10, 0), run('A', 11, 1), run('B', 10, 2), run('B', 11, 3)];
    const [item] = detectFanOut(rows, { fanOut: { minSiblings: 2 } }, 'p');
    assert.equal(item.numbers.median_seconds, 11);
    assert.deepEqual([...new Set(item.units.map((unit) => unit.seconds))], [11]);
    assert.equal(item.units.length * item.numbers.median_seconds, item.saving.seconds);
  });

  test('fan-out: a sub-second median keeps its saving instead of rounding to 0 (Slice 77)', () => {
    const run = (label, at) => ({ item_key: 'p/x', project: 'p', step_id: `${label}${at}`, label, process: 'a/proc', started_at: `2026-11-16T10:0${at}:00.000Z`, done_at: `2026-11-16T10:0${at}:01.000Z`, duration_seconds: 0.4, counts: null, cost: null });
    const rows = [run('A', 0), run('A', 1), run('B', 2), run('B', 3)];
    const [item] = detectFanOut(rows, { fanOut: { minSiblings: 2 } }, 'p');
    assert.equal(item.numbers.median_seconds, 0.4);
    assert.deepEqual([...new Set(item.units.map((unit) => unit.seconds))], [0.4]);
    assert.ok(item.saving.seconds > 0);
  });

  test('fan-out: the saving is rounded to two decimals, no float noise (Slice 77)', () => {
    const run = (label, at) => ({ item_key: 'p/x', project: 'p', step_id: `${label}${at}`, label, process: 'a/proc', started_at: `2026-11-16T10:0${at}:00.000Z`, done_at: `2026-11-16T10:0${at}:01.000Z`, duration_seconds: 0.29, counts: null, cost: null });
    const rows = [run('A', 0), run('A', 1), run('B', 2), run('B', 3), run('C', 4), run('C', 5)];
    const [item] = detectFanOut(rows, { fanOut: { minSiblings: 2 } }, 'p');
    assert.equal(item.numbers.redone_runs, 3); // 3 * 0.29 is 0.8699999999999999 in floats
    assert.equal(item.saving.seconds, 0.87);
  });

  test('serial: a re-run of one process is not a serial pair, and a chain of three counts once', () => {
    const rerun = NEGATIVE.filter((row) => row.item_key.endsWith('serial-rerun-negative'));
    assert.equal(rerun.length, 2);
    assert.deepEqual(detectSerial(rerun, CONFIG, FIXTURE_PROJECT), []);
    const config = { serial: { independent: [['a/one', 'b/two', 'c/three']], maxGapSeconds: 60 } };
    const step = (process, start, end) => ({ item_key: 'p/x', project: 'p', step_id: process, label: process, process, started_at: `2026-11-16T10:${start}:00.000Z`, done_at: `2026-11-16T10:${end}:00.000Z`, duration_seconds: 0, counts: null, cost: null });
    const [item] = detectSerial([step('a/one', '00', '10'), step('b/two', '10', '15'), step('c/three', '15', '20')], config, 'p');
    assert.equal(item.numbers.serial_chains, 1);
    assert.equal(item.saving.seconds, (10 + 5 + 5 - 10) * 60);
  });

  test('approval: two approvals gating one process are two findings with two keys', () => {
    const config = { approval: { 'text/read-a': ['translate/chapter'], 'text/read-b': ['translate/chapter'] } };
    const rows = [...POSITIVE[DETECTORS.approval], ...POSITIVE[DETECTORS.approval].map((row) => (row.process === 'text/owner-read' ? { ...row, process: 'text/read-b', step_id: 'b' } : row))]
      .map((row) => (row.process === 'text/owner-read' ? { ...row, process: 'text/read-a' } : row));
    const found = detectBeforeApproval(rows, config, FIXTURE_PROJECT);
    assert.equal(found.length, 2);
    assert.notEqual(found[0].process, found[1].process);
  });

  test('approval reports the work started before the approval and its tokens', () => {
    const [item] = detectBeforeApproval(POSITIVE[DETECTORS.approval], CONFIG, FIXTURE_PROJECT);
    assert.equal(item.process, 'text/owner-read -> translate/chapter');
    assert.equal(item.numbers.tokens_at_risk, 200_000);
    assert.equal(item.saving.seconds, null);
  });

  test('approval: a build started after the first approval is not early when the approval is re-run later', () => {
    const step = (process, start, end) => ({ item_key: 'p/x', project: 'p', step_id: `${process}${start}`, label: process, process, started_at: `2026-11-16T${start}:00.000Z`, done_at: `2026-11-16T${end}:00.000Z`, duration_seconds: 0, counts: null, cost: null });
    const config = { approval: { 'text/read': ['build/x'] } };
    const rows = [step('text/read', '09:50', '10:00'), step('build/x', '10:05', '10:20'), step('text/read', '10:50', '11:00')];
    assert.deepEqual(detectBeforeApproval(rows, config, 'p'), []);
    assert.equal(detectBeforeApproval([step('text/read', '09:50', '10:00'), step('build/x', '09:55', '10:20')], config, 'p').length, 1);
  });

  test('serial estimates the saving as the shorter step of each pair', () => {
    const [item] = detectSerial(POSITIVE[DETECTORS.serial], CONFIG, FIXTURE_PROJECT);
    assert.equal(item.saving.seconds, 20 * 60);
  });

  test('serial ignores steps further apart than maxGapSeconds', () => {
    const far = POSITIVE[DETECTORS.serial].map((row, index) => (index === 1 ? { ...row, started_at: '2026-11-16T11:00:00.000Z', done_at: '2026-11-16T11:20:00.000Z' } : row));
    assert.deepEqual(detectSerial(far, CONFIG, FIXTURE_PROJECT), []);
  });

  test('over budget reports the excess over the budget, from the config only', () => {
    const [item] = detectOverBudget(POSITIVE[DETECTORS.overBudget], CONFIG, FIXTURE_PROJECT);
    assert.equal(item.numbers.budget_seconds, 360);
    assert.equal(item.saving.seconds, 65 * 60 - 360);
    const noBudget = { ...CONFIG, budgets: { processes: {} } };
    assert.deepEqual(detectOverBudget(POSITIVE[DETECTORS.overBudget], noBudget, FIXTURE_PROJECT), []);
  });

  test('a run with no measured duration is never over a budget', () => {
    const rows = POSITIVE[DETECTORS.overBudget].map((row) => ({ ...row, duration_seconds: null }));
    assert.deepEqual(detectOverBudget(rows, CONFIG, FIXTURE_PROJECT), []);
  });

  test('duplicates count only the repeats, matching the label ignoring case', () => {
    const [item] = detectDuplicates(POSITIVE[DETECTORS.duplicate], CONFIG, FIXTURE_PROJECT);
    assert.equal(item.numbers.extra_runs, 1);
    assert.equal(item.saving.seconds, 240);
  });

  test('low yield judges only the later pass and reads the yield per 100,000 tokens', () => {
    const [item] = detectLowYield(POSITIVE[DETECTORS.lowYield], CONFIG, FIXTURE_PROJECT);
    assert.equal(item.runs, 1);
    assert.equal(item.evidence[0].label, 'Review pass 2');
    assert.equal(item.numbers.worst_yield_per_100k_tokens, 0.25);
    assert.equal(item.saving.tokens, 400_000);
  });

  test('context bloat takes a per-process limit from budgets over the general one', () => {
    const tight = { ...CONFIG, budgets: { processes: { 'research/read-docs': { peakContext: 250_000 } } } };
    assert.deepEqual(detectContextBloat(POSITIVE[DETECTORS.contextBloat], tight, FIXTURE_PROJECT), []);
  });

  test('big model counts the tokens on the big model only', () => {
    const [item] = detectBigModel(POSITIVE[DETECTORS.bigModel], CONFIG, FIXTURE_PROJECT);
    assert.equal(item.numbers.tokens_on_big_model, 80_000);
    assert.deepEqual(item.numbers.models, ['model-opus-x']);
  });
});

describe('Slice 61 follow-ups', () => {
  const step = (item, process, label, start, end, extra = {}) => ({ item_key: `p/${item}`, project: 'p', step_id: `${process}${start}`, label, process, started_at: `2026-11-16T${start}:00.000Z`, done_at: `2026-11-16T${end}:00.000Z`, duration_seconds: 60, counts: null, cost: null, ...extra });

  test('serial: with no maxGap set, runs 40 minutes apart are not one chain, 20 minutes apart are (default 30 minutes)', () => {
    const config = { serial: { independent: [['a/one', 'b/two']] } };
    assert.deepEqual(detectSerial([step('x', 'a/one', 'a', '08:00', '08:10'), step('x', 'b/two', 'b', '08:50', '09:00')], config, 'p'), []);
    assert.equal(detectSerial([step('x', 'a/one', 'a', '08:00', '08:10'), step('x', 'b/two', 'b', '08:30', '08:40')], config, 'p').length, 1);
  });

  test('serial: a process that repeats ends the chain (A, B, A is not one chain of three); an infinite maxGap falls back to 30 minutes', () => {
    const config = { serial: { independent: [['a/one', 'b/two']], maxGapMinutes: Infinity } };
    const rows = [step('x', 'a/one', 'a', '08:00', '08:10'), step('x', 'b/two', 'b', '08:12', '08:20'), step('x', 'a/one', 'a2', '08:25', '08:35')];
    const [item] = detectSerial(rows, config, 'p');
    assert.equal(item.runs, 2);
    assert.equal(item.numbers.serial_chains, 1);
    assert.deepEqual(detectSerial([rows[0], step('x', 'b/two', 'b', '09:00', '09:10')], config, 'p'), []);
  });

  test('duplicate: minRepeats applies to the back-to-back count (lint, fix, lint, lint is 3 runs, 1 repeat)', () => {
    const rows = [step('x', 'q/lint', 'lint', '08:00', '08:01'), step('x', 'q/fix', 'fix', '08:02', '08:03'), step('x', 'q/lint', 'lint', '08:04', '08:05'), step('x', 'q/lint', 'lint', '08:06', '08:07')];
    assert.equal(detectDuplicates(rows, { duplicate: { minRepeats: 2 } }, 'p').length, 1);
    assert.deepEqual(detectDuplicates(rows, { duplicate: { minRepeats: 3 } }, 'p'), []);
  });

  test('detectAll scales tokens to a week: the same finding saves 7 times more per week over 1 day than over 7, and 0.5 times over 14', () => {
    const rows = Object.values(POSITIVE).flat();
    const weekly = (days) => detectAll(rows, CONFIG, FIXTURE_PROJECT, days)[0].saving.tokens_per_week;
    const base = weekly(7);
    assert.ok(base > 0);
    assert.equal(weekly(1), base * 7);
    assert.ok(Math.abs(weekly(14) - base / 2) <= 1);
    assert.match(RANKING_RULE, /only seconds rank below/);
  });

  test('detectAll shows the per-week figures its sort uses: saving.tokens equals tokens_per_week and seconds are scaled the same way', () => {
    const rows = Object.values(POSITIVE).flat();
    const [week] = detectAll(rows, CONFIG, FIXTURE_PROJECT, 7);
    const [day] = detectAll(rows, CONFIG, FIXTURE_PROJECT, 1);
    for (const item of [week, day]) assert.equal(item.saving.tokens, item.saving.tokens_per_week);
    assert.match(RANKING_RULE, /tokens wasted per week/);
    const sameTitle = detectAll(rows, CONFIG, FIXTURE_PROJECT, 1).find((item) => item.title === week.title);
    assert.equal(sameTitle.saving.tokens, week.saving.tokens * 7);
  });

  test('serial: maxGapMinutes from the config wins over the default', () => {
    const config = { serial: { independent: [['a/one', 'b/two']], maxGapMinutes: 60 } };
    assert.equal(detectSerial([step('x', 'a/one', 'a', '08:00', '08:10'), step('x', 'b/two', 'b', '08:50', '09:00')], config, 'p').length, 1);
  });

  test('duplicate: a repeat after a different process finished a step on the card is not flagged; a back-to-back one is', () => {
    const config = { duplicate: {} };
    const lint = (start, end) => step('x', 'lint/run', 'Lint', start, end);
    const fix = step('x', 'fix/apply', 'Fix', '08:10', '08:20');
    assert.deepEqual(detectDuplicates([lint('08:00', '08:05'), fix, lint('08:30', '08:35')], config, 'p'), []);
    assert.equal(detectDuplicates([lint('08:00', '08:05'), lint('08:30', '08:35')], config, 'p')[0].numbers.extra_runs, 1);
    assert.equal(detectDuplicates([lint('08:00', '08:05'), fix, lint('08:30', '08:35'), lint('08:40', '08:45')], config, 'p')[0].numbers.extra_runs, 1);
  });

  test('context bloat: a row with no compactions is skipped and counted; 0 still flags', () => {
    const config = { contextBloat: { peakContext: 100 } };
    const row = (compactions) => step('x', 'r/read', 'Read', '08:00', '08:10', { cost: { total_tokens: 1, peak_context: 500, ...(compactions === undefined ? {} : { compactions }) } });
    assert.deepEqual(detectContextBloat([row(undefined)], config, 'p'), []);
    assert.equal(detectContextBloat([row(0)], config, 'p').length, 1);
    assert.equal(countUnknownCompactions([row(undefined), row(undefined), row(0), row(2)], config), 2);
    assert.equal(countUnknownCompactions([row(undefined)], {}), 0);
  });

  test('detectAll ranks by tokens per week, ties by seconds, and never mixes the two units', () => {
    const found = detectAll(Object.values(POSITIVE).flat(), CONFIG, FIXTURE_PROJECT);
    const tokens = found.map((item) => item.saving.tokens ?? 0);
    assert.deepEqual(tokens, [...tokens].sort((x, y) => y - x));
    for (let index = 1; index < found.length; index += 1) {
      if (tokens[index] === tokens[index - 1]) assert.ok((found[index - 1].saving.seconds ?? 0) >= (found[index].saving.seconds ?? 0));
    }
  });
});

describe('detectAll', () => {
  test('orders the findings by their saving and survives a bad config', () => {
    const found = detectAll(Object.values(POSITIVE).flat(), CONFIG, FIXTURE_PROJECT);
    assert.ok(found.length >= 8);
    assert.deepEqual(detectAll(Object.values(POSITIVE).flat(), null, FIXTURE_PROJECT), []);
    assert.deepEqual(detectAll([], CONFIG, FIXTURE_PROJECT), []);
  });
});
