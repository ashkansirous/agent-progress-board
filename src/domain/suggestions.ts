/**
 * The optimiser's suggestions as the board reads them (Slice 70). The plugin writes them as a fenced `suggestions-json`
 * block at the end of a report card's or finding card's `details_md`; this file is the one reader (`suggestionsOf`) and the one
 * place a suggestion becomes points of the cap (`pointsOfSuggestion`). The plugin never computes points.
 */
import { costedModels, costOf, type CapCostFit } from "./capCost";
import { ItemStatus, ItemType } from "./item";
import { TOKEN_KINDS, type TokenKind, type UsageDelta, type UsageSample, zeroTotals } from "./usage";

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

/** The newest report card of a project that is not archived and is no older than `REPORT_MAX_AGE_DAYS` (the week is in its key, so key order is week order). */
function newestReport(cards: SuggestionCard[], now: Date): SuggestionCard[] {
  const cutoff = now.getTime() - REPORT_MAX_AGE_DAYS * MS_PER_DAY;
  const reports = cards.filter((c) => c.type === ItemType.Unplanned && c.key.includes(REPORT_KEY_MARK) && !isArchived(c) && Date.parse(c.created_at) >= cutoff);
  const newest = reports.reduce<SuggestionCard | null>((best, card) => (best === null || card.key > best.key ? card : best), null);
  return newest === null ? [] : [newest];
}

const byProject = (cards: SuggestionCard[]): Map<string, SuggestionCard[]> => {
  const groups = new Map<string, SuggestionCard[]>();
  for (const card of cards) groups.set(card.project, [...(groups.get(card.project) ?? []), card]);
  return groups;
};

/** One project's suggestions (Decision 10): its open finding cards' blocks, else its newest fresh report card's, minus any whose finding card is done or archived. */
function suggestionsOfProject(cards: SuggestionCard[], now: Date): Suggestion[] {
  const fromFindings = cards.filter(isOpenFinding).flatMap((card) => suggestionsInDetails(card.details_md));
  if (fromFindings.length > 0) return fromFindings;
  const closed = new Set(cards.filter((card) => card.type === ItemType.Finding && !isOpenFinding(card)).map((card) => card.key));
  return newestReport(cards, now)
    .flatMap((card) => suggestionsInDetails(card.details_md))
    .filter((suggestion) => !closed.has(suggestion.finding_key));
}

/**
 * The one reader of suggestions (Slice 70 Decision 5, 8, 10): per project, open finding cards that carry the block win; that
 * project's newest report card (at most `REPORT_MAX_AGE_DAYS` old) is read only when none of its open finding cards carries
 * one, and a report suggestion whose finding card is done or archived is dropped. Ranked by tokens per week, then seconds, then title.
 */
export function suggestionsOf(cards: SuggestionCard[], now: Date): Suggestion[] {
  return [...byProject(cards).values()]
    .flatMap((group) => suggestionsOfProject(group, now))
    .sort((a, b) => (b.tokens_per_week ?? 0) - (a.tokens_per_week ?? 0) || (b.seconds_per_week ?? 0) - (a.seconds_per_week ?? 0) || a.title.localeCompare(b.title));
}

/** Points of the cap for these tokens by model and kind; null while any model has no fitted weight (a dash), never a partial sum. */
function pointsOfModels(models: ModelTokens[], fit: CapCostFit, base: string | null, as: (model: string) => string): number | null {
  const fitted = costedModels(fit);
  let total = 0;
  for (const entry of models) {
    const model = as(entry.model);
    if (!fitted.has(model)) return null;
    const used = zeroTotals();
    for (const kind of TOKEN_KINDS) used[kind] = entry[kind];
    const sample: UsageSample = { agentKey: "", model, environment: null, recordAt: "", totals: zeroTotals(), taskKey: null, agentKind: null, step: null };
    const delta: UsageDelta = { sample, used, restart: false };
    total += costOf(delta, fit, base);
  }
  return total;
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
