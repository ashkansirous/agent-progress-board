import { type CapCostFit, costedModels, costOf } from "./capCost";
import { ItemType } from "./item";
import type { ModelTokens } from "./stepTypes";
import type { TokenKind, UsageSample } from "./usage";
import { zeroTotals } from "./usage";

/** What a fix targets: a finding card (its stored process is the kind of step) or a process key named directly (Slice 69, Decision 1). */
export type FixTarget = { finding_key: string } | { process: string };

/** A shipped fix as stored (`fixes`): the PR's own merge time, nothing derived. */
export interface Fix {
  key: string;
  /** GitHub's `mergedAt`, as UTC ISO; never the time the report arrived. */
  merged_at: string;
  link: string;
  title: string;
  targets: FixTarget[];
  reported_at: string;
}

/** Targets one fix may name; a PR with more `Fix for:` lines is cut at the front (the first ones win). */
export const MAX_FIX_TARGETS = 10;

const MS_PER_HOUR = 3_600_000;
const HOURS_PER_DAY = 24;
/** "Before" is the 7 days before the merge (less when the board has less data). */
export const IMPACT_BEFORE_DAYS = 7;
const BEFORE_MS = IMPACT_BEFORE_DAYS * HOURS_PER_DAY * MS_PER_HOUR;
/** The tile shows once this many hours have passed since the merge. */
export const MIN_IMPACT_HOURS = 1;
/** Under this many hours of data the read is "early". */
export const EARLY_READ_HOURS = 24;
/** Only a card of this type is marked applied. */
export const APPLIED_CARD_TYPE = ItemType.Finding;

const PROCESS_IN_DETAILS = /\*\*Process:\*\*\s+([^\s·]+)/;

/** The process key the optimiser wrote on a finding card (its details line `**Process:** <key>`); null when the card has none (Decision 7). */
export function findingProcessOf(details: string | null | undefined): string | null {
  return details?.match(PROCESS_IN_DETAILS)?.[1] ?? null;
}

export const isFindingTarget = (target: FixTarget): target is { finding_key: string } => "finding_key" in target;

/** The latest merge time of a stored fix that names the finding: the one "applied" rule (Decision 6); null when none does. */
export function appliedAtOf(fixes: readonly Fix[], findingKey: string): string | null {
  const times = fixes.filter((fix) => fix.targets.some((target) => isFindingTarget(target) && target.finding_key === findingKey)).map((fix) => fix.merged_at);
  return times.length === 0 ? null : times.reduce((latest, at) => (at > latest ? at : latest));
}

/** Tokens of one model by kind: the one shape both a step run's models and a suggestion's `by_model` are converted to before they are priced. */
export interface ModelUse {
  model: string;
  used: Record<TokenKind, number>;
}

/**
 * The one conversion of tokens to points of the cap (Slice 72 Decision 8), used for a suggestion's prediction and for the
 * measured runs, so the two compare like with like: `costOf` (weights times the base environment's multiplier). `as` prices
 * every model as another one (a big-model finding's cheaper model). Null when no estimate is ready or a model has no fitted
 * weight (never 0, never a partial sum).
 */
export function pointsOfUse(uses: readonly ModelUse[], fit: CapCostFit | null, base: string | null, as: (model: string) => string = (model) => model): number | null {
  if (fit === null) return null;
  const fitted = costedModels(fit);
  let total = 0;
  for (const entry of uses) {
    const model = as(entry.model);
    if (!fitted.has(model)) return null;
    const sample: UsageSample = { agentKey: "", model, environment: null, recordAt: "", totals: zeroTotals(), taskKey: null, agentKind: null, step: null };
    total += costOf({ sample, used: entry.used, restart: false }, fit, base);
  }
  return total;
}

/** The points of the cap one step run's models cost, by `pointsOfUse`; null when a model has no fitted weight (never 0) or no estimate is ready. */
export function pointsOfModels(models: readonly ModelTokens[], fit: CapCostFit | null, base: string | null = null): number | null {
  return pointsOfUse(
    models.map((used) => ({ model: used.model, used: { input: used.input_tokens, cache_write: used.cache_write_tokens, cache_read: used.cache_read_tokens, output: used.output_tokens } })),
    fit,
    base,
  );
}

export const tokensOfModels = (models: readonly ModelTokens[]): number =>
  models.reduce((sum, used) => sum + used.input_tokens + used.cache_read_tokens + used.cache_write_tokens + used.output_tokens, 0);

/** One finished step of the targeted process, as the impact reads it. */
export interface ImpactRun {
  item_key: string;
  ended_at: string;
  tokens: number;
  /** Points of the cap; null when not known. */
  points: number | null;
  /** Seconds the step took (`started_at` to `ended_at`); null when not known (Slice 72, the time prediction of an applied suggestion). */
  seconds: number | null;
}

const MS_PER_SECOND = 1000;

/** The seconds from a step's start to its end; null when either time does not parse, 0 when the end is before the start. */
export function secondsOfRun(startedAt: string, endedAt: string): number | null {
  const seconds = (Date.parse(endedAt) - Date.parse(startedAt)) / MS_PER_SECOND;
  return Number.isNaN(seconds) ? null : Math.max(0, seconds);
}

export interface ImpactInput {
  merged_at: string;
  now: string;
  /** When the board's step data starts (its earliest run of any process); null when it has none. "Before" never reaches earlier than this. */
  data_start: string | null;
  /** Runs of the one process, from the "before" start to now. */
  runs: readonly ImpactRun[];
  /** When the read of the runs since the merge was cut (its oldest rows left out), the end time of the oldest row it kept: "since" then covers only the hours from there. Null: the read was whole. */
  since_start?: string | null;
}

/** A rate per hour before and since, and the change as a fraction (-0.74 is down 74%); each null where it cannot be told. */
export interface Rates {
  before: number | null;
  since: number | null;
  change: number | null;
}

/** The "before" rate per hour of each unit; null where it cannot be told. */
export interface BeforeRates {
  /** The process had a run before the merge inside the "before" window; false: there is nothing to compare with. */
  has_earlier_runs: boolean;
  tokens: number | null;
  points: number | null;
  seconds: number | null;
}

export interface Impact {
  hours_of_data: number;
  early_read: boolean;
  /** The process had a run before the merge to compare with. */
  has_earlier_runs: boolean;
  /** The process had a run since the merge; false: "no runs since the fix" (the rates since are unknown, never 0). */
  has_runs_since: boolean;
  tokens: Rates;
  points: Rates;
  /** Seconds of step time per hour (Slice 72): the process's busy time, before and since. */
  seconds: Rates;
  /** The item (thread) whose runs of the process used the most tokens, before and since together. */
  top_item_key: string | null;
}

/** The start of the "before" window: 7 days before the merge, or the board's first data when that is later. */
export function beforeStartOf(mergedAt: string, dataStart: string | null): number {
  const week = Date.parse(mergedAt) - BEFORE_MS;
  return dataStart === null ? week : Math.max(week, Date.parse(dataStart));
}

function rateOf(values: readonly (number | null)[], hours: number): number | null {
  if (hours <= 0 || values.some((value) => value === null)) return null;
  return values.reduce<number>((sum, value) => sum + (value ?? 0), 0) / hours;
}

function ratesOf(before: readonly (number | null)[], beforeHours: number, since: readonly (number | null)[], sinceHours: number): Rates {
  const was = before.length === 0 ? null : rateOf(before, beforeHours);
  const now = since.length === 0 ? null : rateOf(since, sinceHours);
  const change = was === null || now === null || was === 0 ? null : (now - was) / was;
  return { before: was, since: now, change };
}

function topItemOf(runs: readonly ImpactRun[]): string | null {
  const byItem = new Map<string, number>();
  for (const run of runs) byItem.set(run.item_key, (byItem.get(run.item_key) ?? 0) + run.tokens);
  const ranked = [...byItem.entries()].sort(([keyA, a], [keyB, b]) => b - a || keyA.localeCompare(keyB));
  return ranked[0]?.[0] ?? null;
}

/** The runs of the "before" window and its length in hours; the one place the window is cut, for `impactOf` and `beforeRatesOf`. */
function beforeWindowOf(input: Pick<ImpactInput, "merged_at" | "data_start" | "runs">): { runs: ImpactRun[]; hours: number } {
  const merged = Date.parse(input.merged_at);
  const start = beforeStartOf(input.merged_at, input.data_start);
  const runs = input.runs.filter((run) => Date.parse(run.ended_at) >= start && Date.parse(run.ended_at) < merged);
  return { runs, hours: (merged - start) / MS_PER_HOUR };
}

/**
 * The "before" rates of a merge (Slice 72 Decision 8): the same window and the same arithmetic as `impactOf`'s "before",
 * but with no "now", so the prediction of an applied suggestion has its denominator inside the first hour too.
 */
export function beforeRatesOf(input: Pick<ImpactInput, "merged_at" | "data_start" | "runs">): BeforeRates {
  const { runs, hours } = beforeWindowOf(input);
  const rate = (values: (number | null)[]): number | null => (runs.length === 0 ? null : rateOf(values, hours));
  return {
    has_earlier_runs: runs.length > 0 && hours > 0,
    tokens: rate(runs.map((run) => run.tokens)),
    points: rate(runs.map((run) => run.points)),
    seconds: rate(runs.map((run) => run.seconds)),
  };
}

/**
 * The one impact rule (Slice 69, Decision 4): the cost per hour of the targeted kind of step across all threads, in the 7
 * days before the merge (less when the board has less data) against the merge to now. Null until `MIN_IMPACT_HOURS` have
 * passed since the merge. A rate is null where a run has no known cost; the change is null without both rates or when
 * the earlier rate is 0.
 */
export function impactOf(input: ImpactInput): Impact | null {
  const merged = Date.parse(input.merged_at);
  const now = Date.parse(input.now);
  const sinceHours = (now - merged) / MS_PER_HOUR;
  if (!(sinceHours >= MIN_IMPACT_HOURS)) return null;
  const { runs: before, hours: beforeHours } = beforeWindowOf(input);
  const since = input.runs.filter((run) => Date.parse(run.ended_at) >= merged && Date.parse(run.ended_at) <= now);
  // A cut read of "since" covers only the hours from its oldest kept row, so the rate is never divided by hours it did not read.
  const rateSinceHours = input.since_start == null ? sinceHours : (now - Math.max(merged, Date.parse(input.since_start))) / MS_PER_HOUR;
  return {
    hours_of_data: sinceHours,
    // One flag for two causes: little time since the merge, or a short before window (the board held less than EARLY_READ_HOURS
    // of earlier runs). The page copy stays "an early read", as the mock has it (Slice 77 item 6).
    early_read: sinceHours < EARLY_READ_HOURS || (before.length > 0 && beforeHours < EARLY_READ_HOURS),
    has_earlier_runs: before.length > 0 && beforeHours > 0,
    has_runs_since: since.length > 0,
    tokens: ratesOf(before.map((run) => run.tokens), beforeHours, since.map((run) => run.tokens), rateSinceHours),
    points: ratesOf(before.map((run) => run.points), beforeHours, since.map((run) => run.points), rateSinceHours),
    seconds: ratesOf(before.map((run) => run.seconds), beforeHours, since.map((run) => run.seconds), rateSinceHours),
    top_item_key: topItemOf([...before, ...since]),
  };
}
