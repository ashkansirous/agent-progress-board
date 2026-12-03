import { type ConsumptionImpactDto, type ConsumptionRatesDto, Measure } from "../../src/api/consumptionDto";
import { formatTokens } from "./ConsumptionChart";
import { UNKNOWN_TIME } from "./time";
import { weekdayClock } from "./usageFormat";
import { type UsageView, useUsageView } from "./usageView";

const PERCENT = 100;
const MINUS = "−";

/** "-74%" with the true minus sign, "+12%" up, "0%" for no change. */
export function changeText(change: number): string {
  const percent = Math.round(Math.abs(change) * PERCENT);
  if (percent === 0) return "0%";
  return `${change < 0 ? MINUS : "+"}${percent}%`;
}

/** The bare figure ("0.31", "62k"): the mock says the unit once, after the current rate. */
function figureText(measure: Measure, rate: number): string {
  return measure === Measure.Points ? rate.toFixed(2) : formatTokens(rate);
}

function rateText(measure: Measure, rate: number, view: UsageView): string {
  return view.t(measure === Measure.Points ? "consImpactPoints" : "consImpactTokens", { n: figureText(measure, rate) });
}

/** The sentence's verb follows the headline: the rounded change when there is one (so "0%" reads "unchanged"), else the two rates. */
function sentenceKey(rates: { before: number; since: number; change: number | null }): "consImpactDown" | "consImpactUp" | "consImpactSame" {
  const direction = rates.change !== null ? (Math.round(Math.abs(rates.change) * PERCENT) === 0 ? 0 : rates.change) : rates.since - rates.before;
  if (direction === 0) return "consImpactSame";
  return direction < 0 ? "consImpactDown" : "consImpactUp";
}

/** The sentence under the value; a missing figure says why instead of a number. */
function noteOf(impact: ConsumptionImpactDto, rates: ConsumptionRatesDto, measure: Measure, view: UsageView): string {
  const { t } = view;
  const { name } = impact;
  // `early_read` is also set when the before window is short; the page copy stays "an early read", as the mock has it (Slice 77 item 6).
  const hours = [t("consImpactHours", { hours: Math.max(1, Math.round(impact.hours_of_data)) }) + (impact.early_read ? t("consImpactEarly") : "")];
  const partial = impact.partial ? [t("consImpactPartial")] : [];
  if (!impact.has_earlier_runs) return [t("consImpactNoEarlier", { name }), ...hours, ...partial].join(" · ");
  if (!impact.has_runs_since) return [t("consImpactNoRunsSince", { name }), ...hours, ...partial].join(" · ");
  if (rates.before === null || rates.since === null) return [t("consImpactNoEstimate", { name }), ...hours, ...partial].join(" · ");
  const sentence = t(sentenceKey({ before: rates.before, since: rates.since, change: rates.change }), { name, now: rateText(measure, rates.since, view), was: figureText(measure, rates.before) });
  return [sentence, ...(impact.top_thread === null ? [] : [t("consImpactTop", { thread: impact.top_thread })]), ...hours, ...partial].join(" · ");
}

interface Props {
  impact: ConsumptionImpactDto;
  measure: Measure;
}

/** The newest fix's measured effect (Slice 69): the change in cost per hour of the process it targets, before against since the merge. */
export function ImpactTile({ impact, measure }: Props) {
  const view = useUsageView();
  const { t } = view;
  const rates = impact.rates[measure];
  const when = weekdayClock(view.locale, impact.merged_at, view.offsetAt);
  const value = impact.has_earlier_runs && impact.has_runs_since && rates.change !== null ? changeText(rates.change) : UNKNOWN_TIME;
  return (
    <div
      data-testid="consumption-impact"
      style={{ background: "var(--goodBg)", border: "1px solid var(--goodBd)", borderRadius: 14, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 4 }}
    >
      <span style={{ fontSize: 13, color: "var(--doneFg)", fontWeight: 600 }}>{t("consImpactTitle", { name: impact.name, when })}</span>
      <span style={{ fontSize: 32, fontWeight: 700, letterSpacing: "-0.02em", lineHeight: 1.1, color: "var(--doneFg)", fontVariantNumeric: "tabular-nums" }}>{value}</span>
      <span style={{ fontSize: 13, color: "var(--sub)" }}>{noteOf(impact, rates, measure, view)}</span>
    </div>
  );
}
