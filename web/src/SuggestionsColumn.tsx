import type { SuggestionDto } from "../../src/api/consumptionDto";
import type { TickedSaving } from "../../src/domain/forecast";
import { NoPrediction, SavingUnit, savingUnitOf, SuggestionSure } from "../../src/domain/suggestions";
import { formatTokens } from "./ConsumptionChart";
import type { StringKey } from "./strings";
import { clockAt, dayText, shifted } from "./usageFormat";
import { useUsageView, type UsageView } from "./usageView";

const SECONDS_PER_MINUTE = 60;
const PERCENT = 100;
const HALF = 2;

/** The detector ids the plugin writes (`DETECTORS` in `plugin/scripts/optimiser/detectors.mjs`) and the words the page gives them. */
const DETECTOR_KEYS: Record<string, StringKey> = {
  "fan-out": "sugDetector_fanOut",
  approval: "sugDetector_approval",
  serial: "sugDetector_serial",
  "over-budget": "sugDetector_overBudget",
  duplicate: "sugDetector_duplicate",
  "low-yield": "sugDetector_lowYield",
  "context-bloat": "sugDetector_contextBloat",
  "big-model": "sugDetector_bigModel",
};

const NO_PREDICTION_KEYS: Record<NoPrediction, StringKey> = {
  [NoPrediction.NoSaving]: "sugPredictedNoSaving",
  [NoPrediction.NoEarlierRuns]: "sugPredictedNone",
  [NoPrediction.NoFit]: "sugPredictedNoFit",
  [NoPrediction.CutRead]: "sugPredictedCutRead",
  [NoPrediction.Unavailable]: "sugPredictedUnavailable",
};

/** The detector's name for the kicker; an id this page does not know is shown as it is. */
export const detectorName = (view: UsageView, detector: string): string => {
  const key = DETECTOR_KEYS[detector];
  return key === undefined ? detector : view.t(key);
};

/** "Fri 27, 23:10" in the viewer's time. */
function dayClock(iso: string, view: UsageView): string {
  return `${dayText(view.locale, shifted(iso, view.offsetAt))}, ${clockAt(iso, view.offsetAt)}`;
}

const ISO_WEEK = /^(\d{4})-W(\d{2})$/;
const MS_PER_DAY = 86_400_000;
const DAYS_PER_WEEK = 7;
const JAN_4 = 4;
const MONDAY_OFFSET = 1;

/** "23 Nov" for the Monday of an ISO week key ("2026-W48"); null for a key that is not one (the subtitle then has no week). */
export function weekOfText(week: string | null, locale: string): string | null {
  const match = week === null ? null : ISO_WEEK.exec(week);
  if (match === null) return null;
  const jan4 = new Date(Date.UTC(Number(match[1]), 0, JAN_4));
  const firstMonday = jan4.getTime() - (((jan4.getUTCDay() + DAYS_PER_WEEK - MONDAY_OFFSET) % DAYS_PER_WEEK) * MS_PER_DAY);
  const monday = new Date(firstMonday + (Number(match[2]) - 1) * DAYS_PER_WEEK * MS_PER_DAY);
  return `${monday.getUTCDate()} ${new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }).format(monday)}`;
}

/** A suggestion can be ticked only when it has points of the cap and is not applied yet (Decision 2, 4). */
export const isTickable = (suggestion: SuggestionDto): boolean => suggestion.points_per_week !== null && suggestion.applied === null;

/** The savings of the ticked suggestions, as the forecast takes them; the spread is the half-width of the points' range. */
export function tickedSavings(suggestions: SuggestionDto[], ticked: ReadonlySet<string>): TickedSaving[] {
  return suggestions
    .filter((suggestion) => ticked.has(suggestion.finding_key) && isTickable(suggestion))
    .map((suggestion) => ({
      points_per_week: suggestion.points_per_week ?? 0,
      spread: suggestion.points_spread === null ? 0 : (suggestion.points_spread.high - suggestion.points_spread.low) / HALF,
    }));
}

/** The saving line of a row and the drawer: tokens and points, time only, or a known token saving whose points are not known yet. */
export function saveLine(suggestion: SuggestionDto, view: UsageView): string {
  const { t } = view;
  const unit = savingUnitOf(suggestion);
  if (unit === SavingUnit.Points) {
    const points = (suggestion.points_per_week ?? 0).toFixed(1);
    return suggestion.cheaper_model === null ? t("sugSavesPointsOnly", { points }) : t("sugSavesModel", { model: suggestion.cheaper_model, points });
  }
  if (unit === null) return t("sugNoSaving");
  if (unit !== SavingUnit.Tokens) return t("sugTimeOnly", { n: Math.round((suggestion.seconds_per_week ?? 0) / SECONDS_PER_MINUTE) });
  const tokens = formatTokens(suggestion.tokens_per_week ?? 0);
  if (suggestion.points_per_week === null) return t("sugSavesTokensOnly", { tokens });
  const points = suggestion.points_per_week.toFixed(1);
  const { points_spread: spread } = suggestion;
  return spread === null ? t("sugSaves", { tokens, points }) : t("sugSavesSpread", { tokens, points, spread: ((spread.high - spread.low) / HALF).toFixed(1) });
}

/** "12 runs · slice/review · mostly Night builds". */
export function basisLine(suggestion: SuggestionDto, view: UsageView): string {
  const params = { runs: suggestion.runs, process: suggestion.process, thread: suggestion.top_thread ?? "" };
  return view.t(suggestion.top_thread === null ? "sugBasis" : "sugBasisMostly", params);
}

/** "Predicted: {name} drops about N%" and "Measured since: down N% (H h of data, an early read)" of an applied suggestion. */
export function appliedLines(suggestion: SuggestionDto, view: UsageView): { predicted: string; measured: string } | null {
  const { applied } = suggestion;
  if (applied === null) return null;
  const { t } = view;
  const predicted = applied.predicted_drop === null ? t(NO_PREDICTION_KEYS[applied.predicted_none ?? NoPrediction.NoEarlierRuns]) : t("sugPredicted", { name: suggestion.process, n: Math.round(applied.predicted_drop * PERCENT) });
  if (applied.hours_of_data === null) return { predicted, measured: t("sugMeasuredWait") };
  if (applied.measured_change === null) return { predicted, measured: t("sugMeasuredNone") };
  const n = Math.abs(Math.round(applied.measured_change * PERCENT));
  // `early_read` is also set when the before window is short; the page copy stays "an early read", as the mock has it (Slice 77 item 6).
  const params = { n, hours: Math.floor(applied.hours_of_data), early: applied.early_read ? t("sugEarly") : "" };
  const key: StringKey = n === 0 ? "sugMeasuredSame" : applied.measured_change < 0 ? "sugMeasuredDown" : "sugMeasuredUp";
  return { predicted, measured: t(key, params) };
}

interface RowProps {
  suggestion: SuggestionDto;
  on: boolean;
  /** False while the forecast has no pace to take a saving from: the tick box is left out. */
  canTick: boolean;
  onToggle: () => void;
  onOpen: () => void;
}

function SuggestionRow({ suggestion, on, canTick, onToggle, onOpen }: RowProps) {
  const view = useUsageView();
  const { t } = view;
  const applied = suggestion.applied !== null;
  const forecastable = suggestion.points_per_week !== null;
  const lines = appliedLines(suggestion, view);
  const detector = detectorName(view, suggestion.detector);
  const accent = applied ? "var(--doneFg)" : "var(--findFg)";
  return (
    <article
      data-testid="suggestion"
      data-state={applied ? "applied" : forecastable ? "forecastable" : "no-forecast"}
      style={{
        background: applied ? "var(--goodBg)" : forecastable ? "var(--findBg)" : "var(--card)",
        border: `1px ${forecastable || applied ? "solid" : "dashed"} ${applied ? "var(--goodBd)" : "var(--findBd)"}`,
        borderRadius: 12,
        padding: "14px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <span style={{ display: "flex", flexWrap: "wrap", gap: "6px 10px", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: accent }}>
        <span>{applied ? t("sugAppliedKicker", { detector }) : detector}</span>
        {!applied && <span style={{ marginLeft: "auto", textTransform: "none", letterSpacing: 0, fontWeight: 600, color: "var(--muted)" }}>{t(suggestion.how_sure === SuggestionSure.Fairly ? "sugFairly" : "sugRough")}</span>}
      </span>
      <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{suggestion.title}</h3>
      <span style={{ fontSize: 13, fontWeight: 600, color: applied ? "var(--doneFg)" : forecastable ? "var(--findFg)" : "var(--sub)" }}>
        {suggestion.applied === null ? saveLine(suggestion, view) : t("sugApplied", { when: dayClock(suggestion.applied.applied_at, view) })}
      </span>
      <span style={{ fontSize: 12, color: "var(--sub)" }}>{basisLine(suggestion, view)}</span>
      {lines !== null && (
        <>
          <span style={{ fontSize: 12, color: "var(--sub)" }}>{lines.predicted}</span>
          <span style={{ fontSize: 13, fontWeight: 600, color: "var(--doneFg)" }}>{lines.measured}</span>
        </>
      )}
      <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 14px", marginTop: 2 }}>
        {forecastable && !applied && canTick && (
          <label style={{ minHeight: 44, display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer" }}>
            <input type="checkbox" checked={on} onChange={onToggle} style={{ width: 18, height: 18, accentColor: "var(--findFg)" }} />
            {t("sugShow")}
          </label>
        )}
        <button type="button" onClick={onOpen} aria-label={`${t("details")}: ${suggestion.title}`} style={{ minHeight: 44, padding: "0 14px", borderRadius: 10, border: "1px solid var(--hairline)", background: "var(--card)", color: "var(--text)", cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
          {t("details")}
        </button>
      </span>
    </article>
  );
}

interface ColumnProps {
  suggestions: SuggestionDto[];
  ticked: ReadonlySet<string>;
  canTick: boolean;
  onToggle: (findingKey: string) => void;
  onOpen: (findingKey: string) => void;
}

/** The optimiser's suggestions beside the forecast (Slice 72): each with what it saves, a tick box to show it in the forecast (page state only), and a Details button. */
export function SuggestionsColumn({ suggestions, ticked, canTick, onToggle, onOpen }: ColumnProps) {
  const { t, locale } = useUsageView();
  const week = weekOfText(suggestions[0]?.report_week ?? null, locale);
  return (
    <div data-testid="suggestions" style={{ flex: "1 1 380px", minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>{t("sugTitle")}</h2>
        <span style={{ fontSize: 13, color: "var(--muted)" }}>{week === null ? t("sugFrom") : t("sugFromWeek", { day: week })}</span>
      </div>
      {suggestions.length === 0 && (
        <p data-testid="suggestions-empty" style={{ margin: 0, fontSize: 13, color: "var(--sub)" }}>
          {t("sugEmpty")}
        </p>
      )}
      {suggestions.map((suggestion) => (
        <SuggestionRow
          key={suggestion.finding_key}
          suggestion={suggestion}
          on={ticked.has(suggestion.finding_key)}
          canTick={canTick}
          onToggle={() => onToggle(suggestion.finding_key)}
          onOpen={() => onOpen(suggestion.finding_key)}
        />
      ))}
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>{t("sugFooter")}</p>
    </div>
  );
}
