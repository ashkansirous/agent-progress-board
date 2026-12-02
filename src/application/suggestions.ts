import type { SuggestionDto } from "../api/consumptionDto";
import type { CapCostFit } from "../domain/capCost";
import { pointsOfSuggestion, REPORT_KEY_MARK, REPORT_MAX_AGE_DAYS, suggestionsOf } from "../domain/suggestions";
import type { Clock } from "./board";
import type { ItemRepository } from "./ports";

const MS_PER_DAY = 86_400_000;

/**
 * The optimiser's suggestions for the Consumption answer (Slice 70): read from the finding cards or the newest report card
 * of each project (`suggestionsOf`), each with its points of the cap derived now from the fit (`pointsOfSuggestion`); `fit` is
 * null while the shared estimate is not ready, so every points figure is then a dash. A failed read gives an empty list and a
 * logged error (Decision 10), so the usage figures never fail with it.
 */
export async function readSuggestions(repo: ItemRepository, fit: CapCostFit | null, base: string | null, clock: Clock): Promise<SuggestionDto[]> {
  try {
    const now = clock.now();
    const cutoff = new Date(now.getTime() - REPORT_MAX_AGE_DAYS * MS_PER_DAY).toISOString();
    const cards = await repo.suggestionCards(REPORT_KEY_MARK, cutoff);
    return suggestionsOf(cards, now).map((suggestion) => {
      const { points, spread } = pointsOfSuggestion(suggestion, fit, base);
      return { ...suggestion, points_per_week: points, points_spread: spread };
    });
  } catch (error) {
    console.error(`suggestions: read failed (${error instanceof Error ? error.name : typeof error})`);
    return [];
  }
}
