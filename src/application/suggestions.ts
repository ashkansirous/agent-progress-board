import type { SuggestionDto } from "../api/consumptionDto";
import { purgeCutoff } from "../domain/archive";
import {
  type AppliedRead,
  appliedOf,
  pointsOfSuggestion,
  REPORT_KEY_MARK,
  reportWeekOf,
  type Suggestion,
  suggestionsOf,
  topEvidenceKey,
  unmeasuredApplied,
} from "../domain/suggestions";
import type { Clock } from "./board";
import { appliedInWindow, measureProcess } from "./fixes";
import type { FixRepository, ItemRepository, UsageRepository } from "./ports";
import type { Costing } from "./usage";

type SuggestionRepository = ItemRepository & FixRepository & UsageRepository;

/** The thread titles of the evidence's top cards, by card key; a key with no card is left out (the row then names no thread). */
async function topThreads(repo: UsageRepository, suggestions: Suggestion[]): Promise<Map<string, string>> {
  const keys = [...new Set(suggestions.map(topEvidenceKey).filter((key): key is string => key !== null))];
  if (keys.length === 0) return new Map();
  return new Map((await repo.taskInfo(keys)).map((info) => [info.key, info.title]));
}

/**
 * The optimiser's suggestions for the Consumption answer (Slice 70): read from the finding cards or the newest report card
 * of each project (`suggestionsOf`), each with its points of the cap derived now from the fit (`pointsOfSuggestion`); the fit
 * is null while the shared estimate is not ready, so every points figure is then a dash. A suggestion whose finding a merged
 * fix named stays listed as applied, with the measured effect of that fix on its process (`measureProcess`, Slice 72). A
 * failed read gives an empty list and a logged error (Decision 10), so the usage figures never fail with it.
 */
export async function readSuggestions(repo: SuggestionRepository, costing: Costing, clock: Clock): Promise<SuggestionDto[]> {
  try {
    const now = clock.now();
    const fit = costing.sharedReady ? costing.fit : null;
    // Report cards are read back `ARCHIVE_KEEP_DAYS`, archived ones too: an applied row's text comes from the newest report that carried its finding (Decision 8); the domain lists only fresh, unarchived ones as open rows.
    const cards = await repo.suggestionCards(REPORT_KEY_MARK, purgeCutoff(now));
    const applied = await appliedInWindow(repo, now);
    const suggestions = suggestionsOf(cards, now, new Set(applied.keys()));
    const threads = await topThreads(repo, suggestions);
    const week = reportWeekOf(cards, now);
    const measures = new Map<string, Promise<Measurement | null>>();
    const context: DtoContext = { fit, costing, now, applied, threads, week, measures };
    // One row after the other: each applied process is a heavy read (up to two runs reads), so they never all run at once; rows sharing a process and merge time read once (`measures`).
    const rows: SuggestionDto[] = [];
    for (const suggestion of suggestions) rows.push(await suggestionDto(repo, suggestion, context));
    return rows;
  } catch (error) {
    console.error(`suggestions: read failed (${error instanceof Error ? error.name : typeof error})`);
    return [];
  }
}

interface DtoContext {
  fit: Costing["fit"];
  costing: Costing;
  now: Date;
  applied: Map<string, string>;
  threads: Map<string, string>;
  /** The week of the source report as its key writes it ("2026-W48"); the page builds the text. */
  week: string | null;
  /** One measurement per process and merge time: suggestions that share both read the runs once. A failed read is null. */
  measures: Map<string, Promise<Measurement | null>>;
}

type Measurement = Pick<Awaited<ReturnType<typeof measureProcess>>, "found" | "before" | "partial">;

/** The applied read of one suggestion; a failed measurement drops only that row's predicted and measured figures, never the list. */
async function appliedRead(repo: SuggestionRepository, suggestion: Suggestion, points: number | null, appliedAt: string, context: DtoContext): Promise<AppliedRead> {
  const id = `${suggestion.process}|${appliedAt}`;
  const cached = context.measures.get(id);
  const pending = cached ?? measureProcess(repo, suggestion.process, appliedAt, context.costing, context.now).catch((error: unknown) => {
    console.error(`suggestions: measure failed (${error instanceof Error ? error.name : typeof error})`);
    return null;
  });
  if (cached === undefined) context.measures.set(id, pending);
  const measured = await pending;
  return measured === null ? unmeasuredApplied(appliedAt) : appliedOf({ ...suggestion, points_per_week: points }, appliedAt, measured.found, measured.before, measured.partial);
}

async function suggestionDto(repo: SuggestionRepository, suggestion: Suggestion, context: DtoContext): Promise<SuggestionDto> {
  const { points, spread } = pointsOfSuggestion(suggestion, context.fit, context.costing.base);
  const appliedAt = context.applied.get(suggestion.finding_key);
  const topKey = topEvidenceKey(suggestion);
  return {
    ...suggestion,
    points_per_week: points,
    points_spread: spread,
    applied: appliedAt === undefined ? null : await appliedRead(repo, suggestion, points, appliedAt, context),
    report_week: context.week,
    top_thread: topKey === null ? null : (context.threads.get(topKey) ?? null),
  };
}
