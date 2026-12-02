/**
 * The optimiser's suggestions as the board reads them (Slice 70). The plugin writes them as a fenced `suggestions-json`
 * block at the end of a report card's or finding card's `details_md`; this file is the one reader (`suggestionsOf`) and the one
 * place a suggestion becomes points of the cap (`pointsOfSuggestion`). The plugin never computes points.
 */
import type { CapCostFit } from "./capCost";
import { type BeforeRates, type Impact, pointsOfUse } from "./impact";
import { ItemStatus, ItemType } from "./item";
import { threadOf } from "./threads";
import { TOKEN_KINDS, type TokenKind, zeroTotals } from "./usage";

export const SUGGESTIONS_FENCE = "suggestions-json";
/** A report card's key holds this part (the plugin's `REPORT_KEY_PART`). */
export const REPORT_KEY_MARK ="/optimiser-report-";
/** The statuses of an open finding card; `SUGGESTION_CARDS` in the repository is built from this list, `test/suggestions.test.ts` holds them equal (a stale or done card supplies nothing). */
export const OPEN_FINDING_STATUSES: readonly ItemStatus[] = [ItemStatus.Open, ItemStatus.InProgress, ItemStatus.Blocked];
/** A report card older than this many days is not read (Slice 70 Decision 10); the one constant for the SQL cutoff and the domain filter. */
export const REPORT_MAX_AGE_DAYS = 14;
const MS_PER_DAY = 86_400_000;
const BLOCK = new RegExp("```" + SUGGESTIONS_FENCE + "\\r?\\n([\\s\\S]*?)\\r?\\n```", "g");

export enum SuggestionSure {
  Fairly = "fairly_sure",
  Rough = "rough_guess",
}

export enum SpreadUnit {
  Tokens = "tokens",
  Seconds = "seconds",
}

export type ModelTokens = { model: string } & Record<TokenKind, number>;

/** The range across runs (10th to 90th percentile), scaled to a week like the saving; `mean` is the weekly figure it surrounds. */
export interface Spread {
  unit: SpreadUnit;
  low: number;
  high: number;
  mean: number;
}

export interface SuggestionEvidence {
  item_key: string;
  label: string | null;
  seconds: number | null;
  tokens: number | null;
}

export interface Suggestion {
  detector: string;
  process: string;
  title: string;
  runs: number;
  evidence: SuggestionEvidence[];
  finding_key: string;
  /** Tokens saved per week; null when the finding saves no tokens (time only, or a bigger model's use: see `cheaper_model`). */
  tokens_per_week: number | null;
  /** Tokens per week by model and kind, the base of the points; empty for a time-only finding. */
  by_model: ModelTokens[];
  seconds_per_week: number | null;
  spread: Spread | null;
  how_sure: SuggestionSure;
  proposal: string;
  /** Big-model findings: the smaller model the same tokens would run on; null otherwise. */
  cheaper_model: string | null;
}

/** A suggestion with its cap points, derived at read. */
export interface SuggestionPoints {
  points: number | null;
  spread: { low: number; high: number } | null;
}

export interface SuggestionCard {
  key: string;
  project: string;
  type: ItemType;
  status: ItemStatus;
  details_md: string | null;
  created_at: string;
  /** Set when the card is archived; null (or absent) otherwise. Closed and archived finding cards are read only for their keys. */
  archived_at?: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const numberOrNull = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const stringOr = (value: unknown, fallback: string): string => (typeof value === "string" ? value : fallback);

function modelTokensOf(raw: unknown): ModelTokens | null {
  if (!isRecord(raw) || typeof raw.model !== "string") return null;
  const totals = zeroTotals();
  for (const kind of TOKEN_KINDS) totals[kind] = numberOrNull(raw[kind]) ?? 0;
  return { model: raw.model, ...totals };
}

function spreadOf(raw: unknown): Spread | null {
  if (!isRecord(raw)) return null;
  const [low, high, mean] = [numberOrNull(raw.low), numberOrNull(raw.high), numberOrNull(raw.mean)];
  const unit = raw.unit === SpreadUnit.Tokens || raw.unit === SpreadUnit.Seconds ? raw.unit : null;
  return unit === null || low === null || high === null || mean === null ? null : { unit, low, high, mean };
}

function evidenceOf(raw: unknown): SuggestionEvidence | null {
  if (!isRecord(raw) || typeof raw.item_key !== "string") return null;
  return { item_key: raw.item_key, label: typeof raw.label === "string" ? raw.label : null, seconds: numberOrNull(raw.seconds), tokens: numberOrNull(raw.tokens) };
}

const compact = <T>(values: (T | null)[]): T[] => values.filter((value): value is T => value !== null);

/** One suggestion from parsed JSON; null when it lacks what the page cannot do without (detector, process, finding key). */
function suggestionOf(raw: unknown): Suggestion | null {
  if (!isRecord(raw) || typeof raw.detector !== "string" || typeof raw.process !== "string" || typeof raw.finding_key !== "string") return null;
  return {
    detector: raw.detector,
    process: raw.process,
    title: stringOr(raw.title, raw.process),
    runs: numberOrNull(raw.runs) ?? 0,
    evidence: Array.isArray(raw.evidence) ? compact(raw.evidence.map(evidenceOf)) : [],
    finding_key: raw.finding_key,
    tokens_per_week: numberOrNull(raw.tokens_per_week),
    by_model: Array.isArray(raw.by_model) ? compact(raw.by_model.map(modelTokensOf)) : [],
    seconds_per_week: numberOrNull(raw.seconds_per_week),
    spread: spreadOf(raw.spread),
    how_sure: raw.how_sure === SuggestionSure.Fairly ? SuggestionSure.Fairly : SuggestionSure.Rough,
    proposal: stringOr(raw.proposal, ""),
    cheaper_model: typeof raw.cheaper_model === "string" ? raw.cheaper_model : null,
  };
}

/** The suggestions in one card's details: the last fenced block that parses; a block that does not parse gives an empty list, never an error. */
export function suggestionsInDetails(details: string | null): Suggestion[] {
  if (details === null) return [];
  const blocks = [...details.matchAll(BLOCK)];
  const body = blocks.at(-1)?.[1];
  if (body === undefined) return [];
  try {
    const parsed: unknown = JSON.parse(body);
    const list = isRecord(parsed) && Array.isArray(parsed.suggestions) ? parsed.suggestions : [];
    return compact(list.map(suggestionOf));
  } catch {
    return [];
  }
}

const isArchived = (card: SuggestionCard): boolean => card.archived_at !== undefined && card.archived_at !== null;
const isOpenFinding = (card: SuggestionCard): boolean => card.type === ItemType.Finding && !isArchived(card) && OPEN_FINDING_STATUSES.includes(card.status);

/** The report cards of a project that are not archived and no older than `REPORT_MAX_AGE_DAYS`, newest first (the week is in the key, so key order is week order). */
function freshReports(cards: SuggestionCard[], now: Date): SuggestionCard[] {
  const cutoff = now.getTime() - REPORT_MAX_AGE_DAYS * MS_PER_DAY;
  const reports = cards.filter((c) => c.type === ItemType.Unplanned && c.key.includes(REPORT_KEY_MARK) && !isArchived(c) && Date.parse(c.created_at) >= cutoff);
  return reports.sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0));
}

/** The newest fresh report card of a project, as a list of at most one. */
const newestReport = (cards: SuggestionCard[], now: Date): SuggestionCard[] => freshReports(cards, now).slice(0, 1);

/** The week of the newest fresh report card, as its key writes it ("2026-W48"); null when no fresh report exists. The page builds the text from it. */
export function reportWeekOf(cards: SuggestionCard[], now: Date): string | null {
  const weeks = freshReports(cards, now).map((card) => card.key.slice(card.key.indexOf(REPORT_KEY_MARK) + REPORT_KEY_MARK.length));
  return weeks.reduce<string | null>((best, week) => (best === null || week > best ? week : best), null);
}

/**
 * Each applied finding's suggestion from the newest report card that carries it, open, done or archived and whatever its age
 * (the read is bounded by `ARCHIVE_KEEP_DAYS` in SQL), so an applied row outlives the next report that no longer flags it and
 * the report's own expiry (Slice 72 Decision 8). A finding in no stored report gives no row.
 */
function appliedFromReports(cards: SuggestionCard[], applied: AppliedKeys): Suggestion[] {
  const found = new Map<string, Suggestion>();
  const reports = cards.filter((c) => c.type === ItemType.Unplanned && c.key.includes(REPORT_KEY_MARK)).sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0));
  for (const card of reports) {
    for (const suggestion of suggestionsInDetails(card.details_md)) {
      if (applied.has(suggestion.finding_key) && !found.has(suggestion.finding_key)) found.set(suggestion.finding_key, suggestion);
    }
  }
  return [...found.values()];
}

const byProject = (cards: SuggestionCard[]): Map<string, SuggestionCard[]> => {
  const groups = new Map<string, SuggestionCard[]>();
  for (const card of cards) groups.set(card.project, [...(groups.get(card.project) ?? []), card]);
  return groups;
};

/** The finding keys a stored fix names (Slice 69's "applied" read); an applied suggestion stays listed though its card is done (Slice 72). */
export type AppliedKeys = ReadonlySet<string>;

/** One project's suggestions (Decision 10): its open finding cards' blocks, else its newest fresh report card's, minus any whose finding card is done or archived; an applied one (Slice 72) is kept from the report card in either case. */
function suggestionsOfProject(cards: SuggestionCard[], now: Date, applied: AppliedKeys): Suggestion[] {
  const fromFindings = cards.filter(isOpenFinding).flatMap((card) => suggestionsInDetails(card.details_md));
  const closed = new Set(cards.filter((card) => card.type === ItemType.Finding && !isOpenFinding(card)).map((card) => card.key));
  const open =
    fromFindings.length > 0
      ? fromFindings
      : newestReport(cards, now)
          .flatMap((card) => suggestionsInDetails(card.details_md))
          .filter((suggestion) => !closed.has(suggestion.finding_key) && !applied.has(suggestion.finding_key));
  const appliedRows = appliedFromReports(cards, applied).filter((s) => !open.some((o) => o.finding_key === s.finding_key));
  return [...open, ...appliedRows];
}

/**
 * The one reader of suggestions (Slice 70 Decision 5, 8, 10): per project, open finding cards that carry the block win; that
 * project's newest report card (at most `REPORT_MAX_AGE_DAYS` old) is read only when none of its open finding cards carries
 * one, and a report suggestion whose finding card is done or archived is dropped, unless a merged fix named it (`applied`,
 * Slice 72: it stays, shown as applied). Ranked by tokens per week, then seconds, then title.
 */
export function suggestionsOf(cards: SuggestionCard[], now: Date, applied: AppliedKeys = new Set()): Suggestion[] {
  const isApplied = (suggestion: Suggestion): number => (applied.has(suggestion.finding_key) ? 1 : 0);
  return [...byProject(cards).values()]
    .flatMap((group) => suggestionsOfProject(group, now, applied))
    .sort((a, b) => isApplied(a) - isApplied(b) || (b.tokens_per_week ?? 0) - (a.tokens_per_week ?? 0) || (b.seconds_per_week ?? 0) - (a.seconds_per_week ?? 0) || a.title.localeCompare(b.title));
}

/** Points of the cap for these tokens by model and kind, by the one conversion of `impact.ts` (`pointsOfUse`); null while any model has no fitted weight (a dash), never a partial sum. */
function pointsOfModels(models: ModelTokens[], fit: CapCostFit, base: string | null, as: (model: string) => string): number | null {
  const uses = models.map((entry) => ({ model: entry.model, used: { input: entry.input, cache_write: entry.cache_write, cache_read: entry.cache_read, output: entry.output } }));
  return pointsOfUse(uses, fit, base, as);
}

/**
 * Points of the cap one suggestion saves per week, from the Slice 9 fit (the one conversion, `costOf`). A suggestion with
 * tokens saves the points of those tokens; a big-model one (no token saving, `cheaper_model` set) saves the points at the
 * current model minus the points at `cheaper_model`. Null when there are no tokens, the fit is not ready, or a model has no
 * weight. The spread is scaled by the same ratio as the weekly figure; a seconds spread has no points.
 */
export function pointsOfSuggestion(suggestion: Suggestion, fit: CapCostFit | null, base: string | null): SuggestionPoints {
  const none: SuggestionPoints = { points: null, spread: null };
  if (fit === null || suggestion.by_model.length === 0) return none;
  const now = pointsOfModels(suggestion.by_model, fit, base, (model) => model);
  let points = now;
  const cheaper = suggestion.cheaper_model;
  if (cheaper !== null) {
    const later = pointsOfModels(suggestion.by_model, fit, base, () => cheaper);
    points = now === null || later === null ? null : now - later;
  } else if (suggestion.tokens_per_week === null) {
    points = null; // no tokens and no cheaper model: nothing to price
  }
  if (points === null) return none;
  const { spread } = suggestion;
  const scaled = spread !== null && spread.unit === SpreadUnit.Tokens && spread.mean > 0 ? { low: (points * spread.low) / spread.mean, high: (points * spread.high) / spread.mean } : null;
  return { points, spread: scaled };
}

const HOURS_PER_WEEK = 168;

/** The reasons an applied suggestion has no predicted drop. */
export enum NoPrediction {
  /** The suggestion carries no saving at all (no tokens, no points, no seconds): nothing to set against the process's use. */
  NoSaving = "no_saving",
  /** The process had no run before the merge, or its runs used nothing. */
  NoEarlierRuns = "no_earlier_runs",
  /** The saving is in points of the cap and the cap estimate is not ready (or a model has no fitted weight), so the process's use before the merge has no points. */
  NoFit = "no_fit",
  /** The read of the process's runs was cut at its limit, so the rate before the merge is not whole. */
  CutRead = "cut_read",
  /** The measurement could not be read. */
  Unavailable = "unavailable",
}

/** What an applied suggestion shows (Slice 72): when its fix merged, what the optimiser predicted, what the board measured since. */
export interface AppliedRead {
  applied_at: string;
  /** The unit the prediction and the measurement are both in (`savingUnitOf`); null when the suggestion has no saving. */
  unit: SavingUnit | null;
  /** The share of the process's weekly use, in `unit`, the suggestion said it would save (0.7 is "about 70%"; not clamped, so an over-estimate shows above 1); null when `predicted_none` says why there is none. */
  predicted_drop: number | null;
  /** Why `predicted_drop` is null; null when it is not. */
  predicted_none: NoPrediction | null;
  /** The use an hour in `unit` since the merge against before it, as `impactOf` read it (-0.74 is down 74%); null while it cannot be told. */
  measured_change: number | null;
  /** Hours of data since the merge; null before `MIN_IMPACT_HOURS` (no read yet). */
  hours_of_data: number | null;
  early_read: boolean;
}

/** The unit a suggestion saves in, which its prediction and its measurement both use (Slice 72 Decision 7). The values are the keys of `Impact` and `BeforeRates`. */
export enum SavingUnit {
  Tokens = "tokens",
  Points = "points",
  Seconds = "seconds",
}

/** The weekly savings a row carries, in each unit (null where it has none). */
export interface Savings {
  tokens_per_week: number | null;
  points_per_week: number | null;
  seconds_per_week: number | null;
}

/** The one pick of a suggestion's unit: tokens when it saves tokens, else points of the cap, else time; null when it saves nothing. */
export function savingUnitOf(savings: Savings): SavingUnit | null {
  if (savings.tokens_per_week !== null) return SavingUnit.Tokens;
  if (savings.points_per_week !== null) return SavingUnit.Points;
  return savings.seconds_per_week === null ? null : SavingUnit.Seconds;
}

const weeklyOf = (savings: Savings, unit: SavingUnit): number | null =>
  ({ [SavingUnit.Tokens]: savings.tokens_per_week, [SavingUnit.Points]: savings.points_per_week, [SavingUnit.Seconds]: savings.seconds_per_week })[unit];

/** Why there is no prediction, in the order the causes are told apart: no saving figure, a cut read, no earlier runs, a rate that has no points (no fit), else a process that used nothing before. */
function noPredictionOf(unit: SavingUnit | null, partial: boolean, before: BeforeRates, rate: number | null): NoPrediction {
  if (unit === null) return NoPrediction.NoSaving;
  if (partial) return NoPrediction.CutRead;
  if (!before.has_earlier_runs) return NoPrediction.NoEarlierRuns;
  return rate === null && unit === SavingUnit.Points ? NoPrediction.NoFit : NoPrediction.NoEarlierRuns;
}

/**
 * The predicted drop against the measured change of an applied suggestion, both in the suggestion's unit (`savingUnitOf`).
 * The measurement is `impactOf`'s (passed in, never recomputed here); the prediction is the weekly saving over the process's
 * weekly use before the merge, from `before` (the before rates, known before `impactOf`'s first hour has passed). The drop
 * is not clamped: an estimate above the process's use shows as it is.
 */
export function appliedOf(savings: Savings, appliedAt: string, impact: Impact | null, before: BeforeRates, partial = false): AppliedRead {
  const unit = savingUnitOf(savings);
  const saved = unit === null ? null : weeklyOf(savings, unit);
  const rate = unit === null || partial ? null : before[unit];
  const weekly = rate === null ? 0 : rate * HOURS_PER_WEEK;
  const predicted = saved === null || weekly <= 0 ? null : saved / weekly;
  return {
    applied_at: appliedAt,
    unit,
    predicted_drop: predicted,
    predicted_none: predicted !== null ? null : noPredictionOf(unit, partial, before, rate),
    measured_change: unit === null ? null : (impact?.[unit].change ?? null),
    hours_of_data: impact?.hours_of_data ?? null,
    early_read: impact?.early_read ?? false,
  };
}

/** An applied suggestion whose measurement could not be read: only the merge time is known, and the page says the rest is not available. */
export const unmeasuredApplied = (appliedAt: string): AppliedRead => ({
  applied_at: appliedAt,
  unit: null,
  predicted_drop: null,
  predicted_none: NoPrediction.Unavailable,
  measured_change: null,
  hours_of_data: null,
  early_read: false,
});

/** The thread (`threadOf`, so a helper counts under its agent) whose evidence used the most tokens, then the most seconds: "mostly {thread}"; null with no evidence. */
export function topEvidenceKey(suggestion: Suggestion): string | null {
  const byKey = new Map<string, { tokens: number; seconds: number }>();
  for (const row of suggestion.evidence) {
    const thread = threadOf(row.item_key);
    const sum = byKey.get(thread) ?? { tokens: 0, seconds: 0 };
    byKey.set(thread, { tokens: sum.tokens + (row.tokens ?? 0), seconds: sum.seconds + (row.seconds ?? 0) });
  }
  const ranked = [...byKey.entries()].sort(([keyA, a], [keyB, b]) => b.tokens - a.tokens || b.seconds - a.seconds || keyA.localeCompare(keyB));
  return ranked[0]?.[0] ?? null;
}
