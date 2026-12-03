// The process optimiser's detectors (Slice 57): pure functions over `query_runs` rows and one config object, no network.
// A row is a finished step as the board's `query_runs` returns it: item_key, project, step_id, label, process, started_at,
// done_at, duration_seconds (null when no time of it was observed or reported), counts, cost (null when none).
// Rows carry no parent or sibling link: "siblings" are the rows of one item_key with the same process. A row's start and
// end are used only when both are set (a stamped-only row is skipped, never guessed). Every threshold, budget, process
// name and model name comes from the config; a detector whose config section is missing returns no findings.
// Config shape: see plugin/scripts/fixtures/optimiser/config.json and the skill's SKILL.md.

export const DETECTORS = {
  fanOut: 'fan-out',
  approval: 'approval',
  serial: 'serial',
  overBudget: 'over-budget',
  duplicate: 'duplicate',
  lowYield: 'low-yield',
  contextBloat: 'context-bloat',
  bigModel: 'big-model',
};

export const EVIDENCE_MAX = 8; // evidence rows kept per finding
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const TOKENS_PER_UNIT = 100_000; // the yield figure is per 100,000 tokens
const DEFAULT_FINDINGS_COUNT = 'findings'; // the counts names the reviewing steps send, unless the config names others
const DEFAULT_FIXES_COUNT = 'fixed';
const DEFAULT_MIN_PASS = 2;
const DEFAULT_MIN_REPEATS = 2;
const DEFAULT_MAX_GAP_MINUTES = 30;
const DAYS_PER_WEEK = 7;

// ---- reading a row -------------------------------------------------------------------------------------------

// { start, end } in ms when both times are set and in order, else null.
function boundsOf(row) {
  const start = Date.parse(row.started_at ?? '');
  const end = Date.parse(row.done_at ?? '');
  return Number.isFinite(start) && Number.isFinite(end) && end >= start ? { start, end } : null;
}

const timed = (row) => boundsOf(row) !== null;
const secondsOf = (row) => (Number.isFinite(row.duration_seconds) ? row.duration_seconds : null);
const tokensOf = (row) => (row.cost && Number.isFinite(row.cost.total_tokens) ? row.cost.total_tokens : null);
const sum = (values) => values.reduce((total, value) => total + value, 0);
const known = (values) => values.filter((value) => value !== null);
const sumOrNull = (values) => (values.length > 0 ? sum(values) : null);

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function groupBy(rows, keyOf) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return groups;
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const normalLabel = (label) => String(label ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

function evidenceOf(row) {
  return { item_key: row.item_key, step_id: row.step_id, label: row.label, process: row.process, started_at: row.started_at, done_at: row.done_at, seconds: secondsOf(row), tokens: tokensOf(row) };
}

// `units` is what one run (or chain) saves, for the weekly estimate (Slice 70): { seconds, tokens, models }; see `estimateOf`.
function finding(detector, project, process, title, rows, numbers, saving, proposal, units = [], cheaperModel = null) {
  return { detector, project, process, title, evidence: rows.slice(0, EVIDENCE_MAX).map(evidenceOf), runs: rows.length, numbers, saving, proposal, units, cheaperModel };
}

const saving = (seconds, tokens) => ({ seconds, tokens });
const roundOrNull = (value) => (value === null ? null : Math.round(value));
// Whole seconds, but a positive median under half a second keeps two decimals so it never collapses to 0 and hides its saving.
const typicalSeconds = (value) => (value === null ? null : Math.round(value) || Math.round(value * 100) / 100);

// ---- what one run saves (Slice 70) ---------------------------------------------------------------------------

const TOKEN_KINDS = ['input', 'cache_write', 'cache_read', 'output'];
const KIND_FIELDS = { input: 'input_tokens', cache_write: 'cache_write_tokens', cache_read: 'cache_read_tokens', output: 'output_tokens' };

const unit = (seconds, tokens, models) => ({ seconds, tokens, models });

// { model: { input, cache_write, cache_read, output } } of the cost entries given, or null when there are none.
function modelTotals(entries) {
  if (!Array.isArray(entries) || entries.length === 0) return null;
  const totals = {};
  for (const entry of entries) {
    const into = (totals[entry.model] ||= { input: 0, cache_write: 0, cache_read: 0, output: 0 });
    for (const kind of TOKEN_KINDS) into[kind] += Number.isFinite(entry[KIND_FIELDS[kind]]) ? entry[KIND_FIELDS[kind]] : 0;
  }
  return totals;
}

// A whole run as saved: its own seconds, its own tokens and its tokens by model and kind.
const runUnit = (row) => unit(secondsOf(row), tokensOf(row), row.cost ? modelTotals(row.cost.models) : null);

// ---- 1. repeated fan-out ---------------------------------------------------------------------------------------

// The rows of one item's labels that ran more than once, and how many such labels (siblings) there are.
function redoneSiblings(itemRows) {
  const labels = [...groupBy(itemRows, (row) => normalLabel(row.label)).values()].filter((group) => group.length >= 2);
  // `again`: the runs after each label's first one, the ones a keep-the-others change would not have to do.
  const again = labels.flatMap((group) => [...group].sort((a, b) => boundsOf(a).start - boundsOf(b).start).slice(1));
  return { siblings: labels.length, rows: labels.flat(), again };
}

/** The same step redone across N siblings of one item (rows of one item_key with one process and different labels). */
export function detectFanOut(rows, config, project = '') {
  const settings = config.fanOut;
  if (!isObject(settings) || !(settings.minSiblings >= 2)) return [];
  const found = [];
  const byProcess = groupBy(rows.filter(timed), (row) => row.process);
  for (const [process, processRows] of byProcess) {
    // Per item only the rows of a label that ran at least twice count: one-off siblings are ordinary work, not redone (Review 5).
    const worst = [...groupBy(processRows, (row) => row.item_key).values()]
      .map(redoneSiblings)
      .filter((group) => group.siblings >= settings.minSiblings)
      .sort((a, b) => b.rows.length - a.rows.length);
    if (worst.length === 0) continue;
    const all = worst.flatMap((group) => group.rows);
    const seconds = known(all.map(secondsOf));
    const typical = typicalSeconds(median(seconds)); // rounded once: the headline's median, each unit and the saving all use this value (Slice 77)
    const redone = sum(worst.map((group) => group.rows.length - group.siblings));
    found.push(
      finding(DETECTORS.fanOut, project, process, `${process}: the same step redone across ${worst[0].siblings} siblings`, all, {
        items: worst.length, largest_group: worst[0].siblings, redone_runs: redone, total_seconds: roundOrNull(sumOrNull(seconds)), median_seconds: typical,
      }, saving(typical === null ? null : Math.round(redone * typical * 100) / 100, null), // two decimals: no float noise like 0.8699999999999999 // two decimals: no float noise like 2.0300000000000002
      'Redo only the siblings a change touches; keep the others from the last run instead of rebuilding every one after each change.',
      worst.flatMap((group) => group.again).map(() => unit(typical, null, null))), // the same median as the headline, one value for both (Slice 75, 77)
    );
  }
  return found;
}

// ---- 2. work done before an approval step finished ---------------------------------------------------------

/** A gated step started before its approval step was done. Config: { approval: { "<approval key>": ["<gated key>", ...] } }. */
export function detectBeforeApproval(rows, config, project = '') {
  if (!isObject(config.approval)) return [];
  const found = [];
  const byItem = groupBy(rows.filter(timed), (row) => row.item_key);
  for (const [approvalKey, gatedKeys] of Object.entries(config.approval)) {
    for (const gatedKey of Array.isArray(gatedKeys) ? gatedKeys : []) {
      const early = [];
      for (const itemRows of byItem.values()) {
        const approvals = itemRows.filter((row) => row.process === approvalKey);
        if (approvals.length === 0) continue;
        // The first approval run of the key in this item: a later re-approval does not make earlier gated work "early" (Review 3).
        const approvedAt = boundsOf([...approvals].sort((a, b) => boundsOf(a).start - boundsOf(b).start)[0]).end;
        early.push(...itemRows.filter((row) => row.process === gatedKey && boundsOf(row).start < approvedAt));
      }
      if (early.length === 0) continue;
      const tokens = sumOrNull(known(early.map(tokensOf)));
      found.push(
        // The process names both steps: two approvals gating one process are two cards (Review 4).
        finding(DETECTORS.approval, project, `${approvalKey} -> ${gatedKey}`,`${gatedKey}: started before ${approvalKey} was done`, early, {
          approval: approvalKey, runs_before_approval: early.length, seconds_at_risk: roundOrNull(sumOrNull(known(early.map(secondsOf)))), tokens_at_risk: tokens,
        }, saving(null, tokens),
        `Start ${gatedKey} only after ${approvalKey} is done; work done before the approval is lost when the owner changes the text.`,
        early.map(runUnit)),
      );
    }
  }
  return found;
}

// ---- 3. independent steps run in series ----------------------------------------------------------------------

// The runs of two or more steps of one item, each of a different process from the one before it, that followed each other
// within maxGap. A step of a process already in the chain (a re-run) ends the chain; a chain counts once however long (Review 2).
function serialChains(itemRows, maxGap) {
  const ordered = [...itemRows].sort((a, b) => boundsOf(a).start - boundsOf(b).start);
  const chains = [];
  let chain = [];
  for (const row of ordered) {
    const last = chain[chain.length - 1];
    const follows = last && !chain.some((member) => member.process === row.process) && boundsOf(row).start >= boundsOf(last).end && boundsOf(row).start - boundsOf(last).end <= maxGap;
    if (follows) {
      chain.push(row);
      continue;
    }
    if (chain.length >= 2) chains.push(chain);
    chain = [row];
  }
  if (chain.length >= 2) chains.push(chain);
  return chains;
}

// The longest pause that still keeps two runs in one chain: maxGapMinutes, else maxGapSeconds, else the default; never unbounded (Slice 61).
function maxGapMs(settings) {
  const usable = (value) => Number.isFinite(value) && value > 0;
  if (usable(settings.maxGapMinutes)) return settings.maxGapMinutes * SECONDS_PER_MINUTE * MS_PER_SECOND;
  if (usable(settings.maxGapSeconds)) return settings.maxGapSeconds * MS_PER_SECOND;
  return DEFAULT_MAX_GAP_MINUTES * SECONDS_PER_MINUTE * MS_PER_SECOND;
}

// Run together, a chain takes as long as its longest step: the saving is the rest of its steps.
function chainSeconds(chain) {
  const lengths = chain.map((row) => boundsOf(row).end - boundsOf(row).start);
  return (sum(lengths) - Math.max(...lengths)) / MS_PER_SECOND;
}

const chainUnit = (chain) => unit(chainSeconds(chain), null, null);

/** Rows of one group of independent process keys that ran one after the other. Config: { serial: { independent: [[key, key], ...], maxGapMinutes? (default 30), maxGapSeconds? } }. */
export function detectSerial(rows, config, project = '') {
  const settings = config.serial;
  if (!isObject(settings) || !Array.isArray(settings.independent)) return [];
  const maxGap = maxGapMs(settings);
  const found = [];
  for (const keys of settings.independent.filter((group) => Array.isArray(group) && group.length >= 2)) {
    const inGroup = rows.filter((row) => timed(row) && keys.includes(row.process));
    const chains = [];
    for (const itemRows of groupBy(inGroup, (row) => row.item_key).values()) {
      chains.push(...serialChains(itemRows, maxGap));
    }
    if (chains.length === 0) continue;
    const saved = sum(chains.map(chainSeconds));
    found.push(
      finding(DETECTORS.serial, project, keys.join(' + '), `${keys.join(' + ')}: independent steps ran one after the other`, chains.flat(), {
        serial_chains: chains.length,
      }, saving(Math.round(saved), null),
      `Run ${keys.join(' and ')} at the same time (separate helpers); neither needs the other's result.`,
      chains.map(chainUnit)),
    );
  }
  return found;
}

// ---- 4. a process over its time budget -------------------------------------------------------------------------

/** Runs longer than the process's `minutes` in `config.budgets.processes` (the shape of the board's budgets). */
export function detectOverBudget(rows, config, project = '') {
  const budgets = isObject(config.budgets) && isObject(config.budgets.processes) ? config.budgets.processes : {};
  const found = [];
  for (const [process, processRows] of groupBy(rows, (row) => row.process)) {
    const minutes = budgets[process] && budgets[process].minutes;
    if (!(minutes > 0)) continue;
    const limit = minutes * SECONDS_PER_MINUTE;
    const withTime = processRows.filter((row) => secondsOf(row) !== null);
    const over = withTime.filter((row) => secondsOf(row) > limit).sort((a, b) => secondsOf(b) - secondsOf(a));
    if (over.length === 0) continue;
    found.push(
      finding(DETECTORS.overBudget, project, process, `${process}: ${over.length} of ${withTime.length} runs over the ${minutes}-minute budget`, over, {
        budget_seconds: limit, timed_runs: withTime.length, runs_over: over.length, longest_seconds: secondsOf(over[0]), median_seconds: roundOrNull(median(withTime.map(secondsOf))),
      }, saving(Math.round(sum(over.map((row) => secondsOf(row) - limit))), null),
      `Cut ${process} to its budget: run only the part a change affects, split it into parts that run at the same time, or raise the budget on purpose.`,
      over.map((row) => unit(secondsOf(row) - limit, null, null))),
    );
  }
  return found;
}

// ---- 5. duplicate work inside a run ----------------------------------------------------------------------------

// The runs of one step (same item, process and label) that repeat the run before them with no other process finishing a step
// of the item in between: a repeat after a fix ran is not flagged (Slice 61 Decision 2).
function backToBackRepeats(group, itemRows, process) {
  const ordered = [...group].sort((a, b) => String(a.done_at).localeCompare(String(b.done_at)));
  const fixDoneAt = itemRows.filter((row) => row.process !== process).map((row) => Date.parse(row.done_at ?? '')).filter(Number.isFinite);
  return ordered.slice(1).filter((row, index) => {
    const from = Date.parse(ordered[index].done_at ?? '');
    const to = Date.parse(row.done_at ?? '');
    if (!Number.isFinite(from) || !Number.isFinite(to)) return true; // no times: nothing shows a fix ran between
    return !fixDoneAt.some((at) => at > from && at < to);
  });
}

/** The same step (process and label) done more than once in one item. Config: { duplicate: { minRepeats? } }. */
export function detectDuplicates(rows, config, project = '') {
  const settings = config.duplicate;
  if (!isObject(settings)) return [];
  const minRepeats = settings.minRepeats >= 2 ? settings.minRepeats : DEFAULT_MIN_REPEATS;
  const found = [];
  const byItem = groupBy(rows, (row) => row.item_key);
  for (const [process, processRows] of groupBy(rows, (row) => row.process)) {
    const groups = [...groupBy(processRows, (row) => `${row.item_key}\u0000${normalLabel(row.label)}`).values()].filter((group) => group.length >= minRepeats);
    // minRepeats counts runs: a group counts only when its back-to-back repeats plus the first run reach it.
    const backToBack = groups.map((group) => backToBackRepeats(group, byItem.get(group[0].item_key), process)).map((repeated) => (repeated.length + 1 >= minRepeats ? repeated : []));
    const repeats = backToBack.flat();
    if (repeats.length === 0) continue;
    const flagged = groups.filter((group, index) => backToBack[index].length > 0);
    const seconds = sumOrNull(known(repeats.map(secondsOf)));
    const tokens = sumOrNull(known(repeats.map(tokensOf)));
    found.push(
      finding(DETECTORS.duplicate, project, process, `${process}: the same step done again ${repeats.length} time${repeats.length === 1 ? '' : 's'}`, flagged.flat(), {
        steps_repeated: flagged.length, extra_runs: repeats.length, extra_seconds: roundOrNull(seconds), extra_tokens: tokens,
      }, saving(roundOrNull(seconds), tokens),
      `Do ${process} once per run and reuse its result; a repeat should need a changed input.`,
      repeats.map(runUnit)),
    );
  }
  return found;
}

// ---- 6. low-yield reviews ------------------------------------------------------------------------------------

/** A later pass of a review process whose findings plus fixes per 100,000 tokens fall under the threshold. */
export function detectLowYield(rows, config, project = '') {
  const settings = config.reviews;
  if (!isObject(settings) || !Array.isArray(settings.processes) || !(settings.maxYieldPer100kTokens > 0)) return [];
  const findingsName = settings.findingsCount || DEFAULT_FINDINGS_COUNT;
  const fixesName = settings.fixesCount || DEFAULT_FIXES_COUNT;
  const firstLate = (settings.minPass >= 2 ? settings.minPass : DEFAULT_MIN_PASS) - 1; // index of the first pass that is judged
  const found = [];
  for (const process of settings.processes) {
    const weak = [];
    const reviews = rows.filter((row) => row.process === process && row.done_at);
    for (const itemRows of groupBy(reviews, (row) => row.item_key).values()) {
      const ordered = [...itemRows].sort((a, b) => String(a.done_at).localeCompare(String(b.done_at)));
      for (let index = firstLate; index < ordered.length; index += 1) {
        const passYield = yieldOf(ordered[index], findingsName, fixesName);
        if (passYield !== null && passYield < settings.maxYieldPer100kTokens) weak.push(ordered[index]);
      }
    }
    if (weak.length === 0) continue;
    const tokens = sum(weak.map(tokensOf));
    found.push(
      finding(DETECTORS.lowYield, project, process, `${process}: ${weak.length} later pass${weak.length === 1 ? '' : 'es'} found and fixed little for their tokens`, weak, {
        passes: weak.length, tokens, max_yield_per_100k_tokens: settings.maxYieldPer100kTokens,
        worst_yield_per_100k_tokens: Math.min(...weak.map((row) => yieldOf(row, findingsName, fixesName))),
      }, saving(roundOrNull(sumOrNull(known(weak.map(secondsOf)))), tokens),
      `Skip the later ${process} pass when the first one found little, or run it only on what the first pass's fixes changed.`,
      weak.map(runUnit)),
    );
  }
  return found;
}

// (findings + fixes) per 100,000 tokens, or null when the row has no cost or no count (an unknown figure is never zero).
function yieldOf(row, findingsName, fixesName) {
  const tokens = tokensOf(row);
  const counts = row.counts;
  if (!tokens || !isObject(counts) || !Number.isFinite(counts[findingsName])) return null;
  const fixes = Number.isFinite(counts[fixesName]) ? counts[fixesName] : 0;
  return ((counts[findingsName] + fixes) / tokens) * TOKENS_PER_UNIT;
}

// ---- 7. context bloat with no compact --------------------------------------------------------------------------

const bloatLimit = (process, settings, own) => (own[process] && own[process].peakContext > 0 ? own[process].peakContext : settings.peakContext);

/** How many runs passed the context limit with `compactions` not recorded: unknown, so detectContextBloat skips them (Slice 61 Decision 3). */
export function countUnknownCompactions(rows, config) {
  const settings = isObject(config) ? config.contextBloat : null;
  if (!isObject(settings) || !(settings.peakContext > 0)) return 0;
  const own = isObject(config.budgets) && isObject(config.budgets.processes) ? config.budgets.processes : {};
  return rows.filter((row) => row.cost && row.cost.peak_context > bloatLimit(row.process, settings, own) && !Number.isFinite(row.cost.compactions)).length;
}

const cacheReadOf = (row) => sum((Array.isArray(row.cost.models) ? row.cost.models : []).map((entry) => (Number.isFinite(entry.cache_read_tokens) ? entry.cache_read_tokens : 0)));

// The run's cache-read tokens above `typical`, split over its models by their share of the run's cache reads.
function bloatUnit(row, typical) {
  if (!Array.isArray(row.cost.models)) return unit(secondsOf(row), null, null);
  const read = cacheReadOf(row);
  const excess = Math.max(0, read - typical);
  const models = {};
  for (const entry of Array.isArray(row.cost.models) ? row.cost.models : []) {
    const own = Number.isFinite(entry.cache_read_tokens) ? entry.cache_read_tokens : 0;
    const into = (models[entry.model] ||= { input: 0, cache_write: 0, cache_read: 0, output: 0 });
    into.cache_read += read > 0 ? (excess * own) / read : 0;
  }
  return unit(secondsOf(row), excess, models);
}

/** A finished step whose largest request passed the limit with no compaction (`compactions` 0; a row that does not record it is unknown and skipped). Config: { contextBloat: { peakContext } }, per process from budgets.processes[..].peakContext. */
export function detectContextBloat(rows, config, project = '') {
  const settings = config.contextBloat;
  if (!isObject(settings) || !(settings.peakContext > 0)) return [];
  const own = isObject(config.budgets) && isObject(config.budgets.processes) ? config.budgets.processes : {};
  const found = [];
  for (const [process, processRows] of groupBy(rows, (row) => row.process)) {
    const limit = bloatLimit(process, settings, own);
    const bloated = processRows.filter((row) => row.cost && row.cost.peak_context > limit && row.cost.compactions === 0).sort((a, b) => b.cost.peak_context - a.cost.peak_context);
    if (bloated.length === 0) continue;
    // Saved per run: its cache-read tokens above the process's typical run (Slice 70 Decision 1). The typical run is the median of the
    // runs at or below the bloat limit, so bloated runs never raise their own baseline; with none left, the median of every run.
    const withModels = processRows.filter((row) => row.cost && Array.isArray(row.cost.models));
    const within = withModels.filter((row) => !(row.cost.peak_context > limit));
    const typical = median((within.length > 0 ? within : withModels).map(cacheReadOf)) ?? 0;
    // A run with no models list has no cache-read figure: its saving is unknown (null), never 0.
    const units = bloated.map((row) => bloatUnit(row, typical));
    found.push(
      finding(DETECTORS.contextBloat, project, process, `${process}: ${bloated.length} run${bloated.length === 1 ? '' : 's'} grew past ${limit} tokens of context with no compact`, bloated, {
        limit, runs: bloated.length, largest_peak_context: bloated[0].cost.peak_context, median_cache_read_tokens: roundOrNull(typical),
      }, saving(null, sumOrNull(known(units.map((each) => each.tokens)))),
      `Compact or split ${process} before its context passes ${limit} tokens; a long context is paid for again on every request.`,
      units),
    );
  }
  return found;
}

// ---- 8. a big model on a mechanical step ----------------------------------------------------------------------

// A big-model run: no token saving (the tokens stay, on a smaller model); `tokens` is what moves, `models` says by model and kind.
function bigUnit(row, isBig) {
  const models = modelTotals(row.cost.models.filter(isBig));
  return unit(secondsOf(row), sum(Object.values(models).map((totals) => sum(TOKEN_KINDS.map((kind) => totals[kind])))), models);
}

/** A mechanical process that used a big model. Config: { bigModel: { mechanical: [process key], models: [model name part] } }. */
export function detectBigModel(rows, config, project = '') {
  const settings = config.bigModel;
  if (!isObject(settings) || !Array.isArray(settings.mechanical) || !Array.isArray(settings.models)) return [];
  const big = settings.models.map((name) => String(name).toLowerCase());
  const isBig = (entry) => big.some((name) => String(entry.model).toLowerCase().includes(name));
  const found = [];
  for (const [process, processRows] of groupBy(rows, (row) => row.process)) {
    if (!settings.mechanical.includes(process)) continue;
    const used = processRows.filter((row) => row.cost && Array.isArray(row.cost.models) && row.cost.models.some(isBig));
    if (used.length === 0) continue;
    const tokens = sum(used.map((row) => sum(row.cost.models.filter(isBig).map((entry) => sum([entry.input_tokens, entry.cache_read_tokens, entry.cache_write_tokens, entry.output_tokens].map((n) => n || 0))))));
    const names = [...new Set(used.flatMap((row) => row.cost.models.filter(isBig).map((entry) => entry.model)))].sort();
    found.push(
      finding(DETECTORS.bigModel, project, process, `${process}: ${used.length} run${used.length === 1 ? '' : 's'} on a big model (${names.join(', ')})`, used, {
        runs: used.length, tokens_on_big_model: tokens, models: names,
      }, saving(null, null),
      `Run ${process} on a small model: it is mechanical and needs no judgment.`,
      used.map((row) => bigUnit(row, isBig)),
      typeof settings.cheaperModel === 'string' && settings.cheaperModel ? settings.cheaperModel : null),
    );
  }
  return found;
}

// ---- all of them ---------------------------------------------------------------------------------------------

const ALL = [detectFanOut, detectBeforeApproval, detectSerial, detectOverBudget, detectDuplicates, detectLowYield, detectContextBloat, detectBigModel];

export const RANKING_RULE = 'Ranked by estimated tokens wasted per week, most first; ties by seconds wasted per week; findings that save only seconds rank below any that save tokens. Every saving shown is the window scaled to one week.';

// ---- the weekly estimate, spread and how sure (Slice 70) -----------------------------------------------------

export const DEFAULT_FAIRLY_SURE_RUNS = 8;
export const DEFAULT_FAIRLY_SURE_SPREAD = 0.5;
const LOW_PERCENTILE = 0.1;
const HIGH_PERCENTILE = 0.9;
export const HOW_SURE = { fairly: 'fairly_sure', rough: 'rough_guess' };

// The value at fraction `p` (0 to 1) of the values, by linear steps between the sorted neighbours.
export function percentile(values, p) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = p * (sorted.length - 1);
  const below = Math.floor(at);
  const above = Math.ceil(at);
  return sorted[below] + (sorted[above] - sorted[below]) * (at - below);
}

const positiveOr = (value, fallback) => (Number.isFinite(value) && value > 0 ? value : fallback);

// The units' tokens by model and kind, scaled to a week, as the list the board prices; models sorted.
function modelsPerWeek(units, perWeek) {
  const totals = {};
  for (const each of units) {
    for (const [model, kinds] of Object.entries(each.models || {})) {
      if (TOKEN_KINDS.every((kind) => !(kinds[kind] > 0))) continue; // a model that saves nothing must not make the points a dash
      const into = (totals[model] ||= { input: 0, cache_write: 0, cache_read: 0, output: 0 });
      for (const kind of TOKEN_KINDS) into[kind] += kinds[kind];
    }
  }
  return Object.keys(totals).sort().map((model) => ({ model, ...Object.fromEntries(TOKEN_KINDS.map((kind) => [kind, Math.round(totals[model][kind] * perWeek)])) }));
}

/**
 * What one finding saves per week, from what each run (unit) saves: the mean per run times the runs per week over the window
 * (`perWeek` scales the window to 7 days); the spread is the 10th to 90th percentile across runs, scaled the same way; "how sure"
 * is "fairly_sure" with at least `savings.minRuns` runs (default 8) and a spread under `savings.spreadShare` of the mean (default
 * 0.5), else "rough_guess". The spread is in tokens when the runs have tokens, else in seconds; null when no run has either.
 * Points are never computed here (Decision 4): the board prices `by_model`.
 */
export function estimateOf(units, perWeek, settings = {}) {
  const tokenValues = known(units.map((each) => each.tokens));
  const useTokens = tokenValues.length > 0;
  const values = useTokens ? tokenValues : known(units.map((each) => each.seconds));
  // `by_model` covers the same runs as the spread and `tokens_per_week`: those with the figure the spread is in.
  const counted = useTokens ? units.filter((each) => each.tokens !== null) : units;
  // A run with tokens but no models list cannot be split by model: the whole split is then unknown (empty, a dash on the board), never a partial one that skews the points.
  const allSplit = counted.every((each) => isObject(each.models) && Object.keys(each.models).length > 0);
  const base = { by_model: allSplit ? modelsPerWeek(counted, perWeek) : [], spread: null, how_sure: HOW_SURE.rough };
  if (values.length === 0) return base;
  // The same base as `tokens_per_week` (the sum over the runs that know the figure): mean x known runs = that sum.
  const scale = values.length * perWeek;
  const mean = sum(values) / values.length;
  const [low, high] = [percentile(values, LOW_PERCENTILE), percentile(values, HIGH_PERCENTILE)];
  const sure = values.length >= positiveOr(settings.minRuns, DEFAULT_FAIRLY_SURE_RUNS) && high - low < positiveOr(settings.spreadShare, DEFAULT_FAIRLY_SURE_SPREAD) * mean;
  return {
    ...base,
    spread: { unit: useTokens ? 'tokens' : 'seconds', low: Math.round(low * scale), high: Math.round(high * scale), mean: Math.round(mean * scale) },
    how_sure: sure ? HOW_SURE.fairly : HOW_SURE.rough,
  };
}

/** Every detector over the rows of one project, ranked by estimated tokens wasted per week (the window's days scale it), ties by seconds, then title. No sum of the two units. The saving's shown figures are the per-week ones the sort uses; `estimate` is the structured weekly estimate (`estimateOf`). */
export function detectAll(rows, config, project = '', days = DAYS_PER_WEEK) {
  const settings = isObject(config) ? config : {};
  const perWeek = days > 0 ? DAYS_PER_WEEK / days : 1;
  const scaled = (value) => (value === null || value === undefined ? value : Math.round(value * perWeek));
  const withWeekly = ({ units, cheaperModel, ...item }) => {
    const weekly = { seconds: scaled(item.saving.seconds), tokens: scaled(item.saving.tokens), tokens_per_week: scaled(item.saving.tokens ?? 0) };
    const estimate = { ...estimateOf(units, perWeek, settings.savings), tokens_per_week: weekly.tokens, seconds_per_week: weekly.seconds, cheaper_model: cheaperModel };
    return { ...item, saving: weekly, estimate };
  };
  return ALL.flatMap((detect) => detect(rows, settings, project)).map(withWeekly)
    .sort((a, b) => b.saving.tokens_per_week - a.saving.tokens_per_week || (b.saving.seconds ?? 0) - (a.saving.seconds ?? 0) || a.title.localeCompare(b.title));
}
