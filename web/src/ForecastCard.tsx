import type { Forecast, ForecastLine, ForecastPoint } from "../../src/domain/forecast";
import { CAP_PERCENT, FORECAST_MIN_HOURS, roundPercent, type WithSuggestions } from "../../src/domain/forecast";
import type { StringKey } from "./strings";
import { longReset, shifted } from "./usageFormat";
import { useUsageView, type UsageView } from "./usageView";

type ReadyForecast = Extract<Forecast, { ready: true }>;

const MS_PER_HOUR = 3_600_000;
const HOURS_PER_DAY = 24;
const Y_MAX = 110;
const PHONE_FRAME = { width: 360, height: 220, left: 40, right: 8 };
const DESKTOP_FRAME = { width: 760, height: 280, left: 48, right: 130 };
const FRAME_TOP = 14;
const FRAME_BOTTOM = 30;
const GRID_PERCENTS = [0, 25, 50, 75, 100];
const END_LABEL_GAP = 14;
const NOW_LABEL_DROP = 10;
const TICK_DROP = 8;

interface Geometry {
  width: number;
  height: number;
  left: number;
  right: number;
  weekHours: number;
  x: (at: string) => number;
  y: (percent: number) => number;
}

function geometryOf(forecast: ReadyForecast, phone: boolean): Geometry {
  const frame = phone ? PHONE_FRAME : DESKTOP_FRAME;
  const start = Date.parse(forecast.window_start);
  const weekHours = (Date.parse(forecast.resets_at) - start) / MS_PER_HOUR;
  const plotWidth = frame.width - frame.left - frame.right;
  const plotHeight = frame.height - FRAME_TOP - FRAME_BOTTOM;
  return {
    ...frame,
    weekHours,
    x: (at) => frame.left + (plotWidth * ((Date.parse(at) - start) / MS_PER_HOUR)) / weekHours,
    y: (percent) => FRAME_TOP + plotHeight * (1 - Math.min(percent, Y_MAX) / Y_MAX),
  };
}

const pointText = (g: Geometry, point: ForecastPoint): string => `${g.x(point.at).toFixed(1)},${g.y(point.percent).toFixed(1)}`;

const lineD = (g: Geometry, line: ForecastLine): string => `M${pointText(g, line.from)} L${pointText(g, line.to)}`;

function usedD(g: Geometry, forecast: ReadyForecast): string {
  return forecast.used.map((point, index) => `${index === 0 ? "M" : "L"}${pointText(g, point)}`).join(" ");
}

/** The band under the lines: the ticked suggestions' own band when some are ticked (it replaces the pace band, as the mock's does), else the pace's. */
function bandD(g: Geometry, forecast: ReadyForecast, ticked: WithSuggestions | null): string | null {
  const end = forecast.resets_at;
  const band = ticked?.band ?? forecast.band;
  if (forecast.pace === null || band === null) return null;
  const { from } = forecast.pace;
  return `M${pointText(g, from)} L${pointText(g, { at: end, percent: band.high })} L${pointText(g, { at: end, percent: band.low })} Z`;
}

/** "Mon 08:00" with the minutes dropped to the hour, as the mock's end label reads. */
function hourOf(iso: string, view: UsageView): string {
  const date = shifted(iso, view.offsetAt);
  const day = new Intl.DateTimeFormat(view.locale, { weekday: "short", timeZone: "UTC" }).format(date);
  return `${day} ${String(date.getUTCHours()).padStart(2, "0")}:00`;
}

function longDay(iso: string, view: UsageView): string {
  return new Intl.DateTimeFormat(view.locale, { weekday: "long", timeZone: "UTC" }).format(shifted(iso, view.offsetAt));
}

const rounded = roundPercent;

/** The sentence under the chart: where the week stood, was heading before the fix, and ends now. */
export function forecastSentence(forecast: ReadyForecast, view: UsageView, ticked: WithSuggestions | null = null): string {
  const { t } = view;
  const parts = [t("fcUsed", { n: rounded(forecast.now_percent) })];
  const { fix, before, pace } = forecast;
  // Already at the cap (Decision 8): the first reading's time, the past tense, nothing projected.
  if (forecast.cap_reached_at !== null) return [...parts, `${t("fcCapReached", { when: hourOf(forecast.cap_reached_at, view) })}.`].join(" ");
  if (pace === null) return parts.join(" ");
  if (fix !== null && before !== null) {
    parts.push(before.cap_reached_at === null ? t("fcBeforeEnd", { name: fix.name, n: rounded(before.end_percent) }) : t("fcBeforeCap", { name: fix.name, day: longDay(before.cap_reached_at, view) }));
  }
  const keys = fix === null ? PACE_KEYS : SINCE_KEYS;
  parts.push(pace.cap_reached_at === null ? t(keys.end, { n: rounded(pace.end_percent) }) : t(keys.cap, { when: hourOf(pace.cap_reached_at, view) }));
  if (ticked !== null) parts.push(withSentence(ticked, view));
  return parts.join(" ");
}

/** The ticked suggestions' effect: where the week ends with them, and the band; or that it still reaches the cap. */
function withSentence(ticked: WithSuggestions, view: UsageView): string {
  const { t } = view;
  if (ticked.line.cap_reached_at !== null) return t("fcWithCap", { when: hourOf(ticked.line.cap_reached_at, view) });
  const key = t.plural(ticked.ticked, "fcWithOne", "fcWithOther");
  return t(key, { count: ticked.ticked, n: rounded(ticked.line.end_percent), low: rounded(ticked.band.low), high: rounded(ticked.band.high) });
}

const PACE_KEYS: { end: StringKey; cap: StringKey } = { end: "fcPaceEnd", cap: "fcPaceCap" };
const SINCE_KEYS: { end: StringKey; cap: StringKey } = { end: "fcSinceEnd", cap: "fcSinceCap" };

interface EndLabel {
  y: number;
  text: string;
  muted: boolean;
  /** The ticked suggestions' label (teal). */
  with?: boolean;
}

/** The labels at the right end (desktop only): a line that crosses the cap says when, the pace line otherwise says where it ends; ticked suggestions add "about N% with them". */
function endLabels(g: Geometry, forecast: ReadyForecast, view: UsageView, ticked: WithSuggestions | null): EndLabel[] {
  const { t } = view;
  const { before, pace } = forecast;
  const labels: EndLabel[] = [];
  if (pace === null) return labels;
  if (before?.cap_reached_at != null) labels.push({ y: g.y(CAP_PERCENT) + 4, text: t("fcCapReached", { when: hourOf(before.cap_reached_at, view) }), muted: true });
  const paceText = pace.cap_reached_at === null ? t("fcAtPace", { n: rounded(pace.end_percent) }) : t("fcCapReached", { when: hourOf(pace.cap_reached_at, view) });
  labels.push({ y: g.y(pace.cap_reached_at === null ? pace.end_percent : CAP_PERCENT) - 6, text: paceText, muted: false });
  if (ticked !== null) {
    const text = ticked.line.cap_reached_at === null ? t("fcWithEnd", { n: rounded(ticked.line.end_percent) }) : t("fcCapReached", { when: hourOf(ticked.line.cap_reached_at, view) });
    labels.push({ y: g.y(ticked.line.cap_reached_at === null ? ticked.line.end_percent : CAP_PERCENT) + 16, text, muted: false, with: true });
  }
  return spread(labels);
}

/** Pushes a label down when it would touch the one above it. */
function spread(labels: EndLabel[]): EndLabel[] {
  const placed: EndLabel[] = [];
  for (const label of [...labels].sort((a, b) => a.y - b.y)) {
    const above = placed[placed.length - 1];
    placed.push(above !== undefined && label.y - above.y < END_LABEL_GAP ? { ...label, y: above.y + END_LABEL_GAP } : label);
  }
  return placed;
}

function dayTicks(g: Geometry, forecast: ReadyForecast, view: UsageView): { x: number; label: string }[] {
  const start = Date.parse(forecast.window_start);
  const midpoint = (day: number): number => day * HOURS_PER_DAY + HOURS_PER_DAY / 2;
  return Array.from({ length: Math.ceil(g.weekHours / HOURS_PER_DAY) }, (_, day) => day)
    .filter((day) => midpoint(day) <= g.weekHours)
    .map((day) => {
      const at = new Date(start + midpoint(day) * MS_PER_HOUR).toISOString();
      return { x: g.x(at), label: new Intl.DateTimeFormat(view.locale, { weekday: "short", timeZone: "UTC" }).format(shifted(at, view.offsetAt)) };
    });
}

interface LegendItem {
  label: string;
  color: string;
  style: "solid" | "dotted" | "dashed";
}

function legendOf(forecast: ReadyForecast, view: UsageView, ticked: WithSuggestions | null): LegendItem[] {
  const { t } = view;
  const used: LegendItem = { label: t("fcLegendUsed"), color: "var(--text)", style: "solid" };
  if (forecast.pace === null) return [used];
  const withThem: LegendItem[] = ticked === null ? [] : [{ label: t("fcLegendWith"), color: "var(--findFg)", style: "dashed" }];
  if (forecast.fix === null) return [used, { label: t("fcLegendPace"), color: "var(--text)", style: "dotted" }, ...withThem];
  const before: LegendItem[] = forecast.before === null ? [] : [{ label: t("fcLegendBefore"), color: "var(--muted)", style: "dotted" }];
  return [used, ...before, { label: t("fcLegendSince"), color: "var(--text)", style: "dotted" }, ...withThem];
}

function Legend({ items }: { items: LegendItem[] }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px", fontSize: 12 }}>
      {items.map((item) => (
        <span key={item.label} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span aria-hidden="true" style={{ width: 16, height: 0, borderTop: `2px ${item.style} ${item.color}` }} />
          {item.label}
        </span>
      ))}
    </div>
  );
}

function ForecastChart({ forecast, view, nowAt, ticked }: { forecast: ReadyForecast; view: UsageView; nowAt: string; ticked: WithSuggestions | null }) {
  const { t, phone } = view;
  const g = geometryOf(forecast, phone);
  const nowX = g.x(nowAt);
  const bottom = g.height - FRAME_BOTTOM;
  const band = bandD(g, forecast, ticked);
  return (
    <svg viewBox={`0 0 ${g.width} ${g.height}`} width="100%" role="img" aria-label={t("fcAria")} style={{ display: "block", fontFamily: "Inter, system-ui, sans-serif" }} data-testid="forecast-chart">
      {GRID_PERCENTS.map((percent) => (
        <g key={percent}>
          <line x1={g.left} x2={g.width - g.right} y1={g.y(percent)} y2={g.y(percent)} stroke={percent === CAP_PERCENT ? "var(--bugFg)" : "var(--track)"} strokeWidth={percent === CAP_PERCENT ? 1.5 : 1} strokeDasharray={percent === CAP_PERCENT ? "5 4" : undefined} />
          <text x={g.left - 8} y={g.y(percent) + 4} textAnchor="end" fontSize={12} fill="var(--muted)">
            {percent === CAP_PERCENT ? t("fcCap") : `${percent}%`}
          </text>
        </g>
      ))}
      {dayTicks(g, forecast, view).map((tick) => (
        <text key={tick.x} x={tick.x} y={g.height - TICK_DROP} textAnchor="middle" fontSize={12} fill="var(--muted)">
          {tick.label}
        </text>
      ))}
      {band !== null && <path d={band} fill="var(--findBg)" stroke="none" data-line="band" />}
      <line x1={nowX} x2={nowX} y1={FRAME_TOP} y2={bottom} stroke="var(--hairline)" strokeWidth={1} />
      <text x={nowX} y={FRAME_TOP + NOW_LABEL_DROP} textAnchor="middle" fontSize={12} fontWeight={600} fill="var(--sub)">
        {t("fcNow")}
      </text>
      {forecast.before !== null && <path d={lineD(g, forecast.before)} fill="none" stroke="var(--muted)" strokeWidth={2} strokeDasharray="2 4" strokeLinecap="round" data-line="before" />}
      {forecast.pace !== null && <path d={lineD(g, forecast.pace)} fill="none" stroke="var(--text)" strokeWidth={2} strokeDasharray="2 4" strokeLinecap="round" data-line="pace" />}
      {ticked !== null && <path d={lineD(g, ticked.line)} fill="none" stroke="var(--findFg)" strokeWidth={2.5} strokeDasharray="7 5" strokeLinecap="round" data-line="with" />}
      <path d={usedD(g, forecast)} fill="none" stroke="var(--text)" strokeWidth={2} strokeLinejoin="round" data-line="used" />
      {!phone &&
        endLabels(g, forecast, view, ticked).map((label) => (
          <text
            key={label.with ? "with" : label.muted ? "before" : "pace"}
            x={g.width - 4}
            y={label.y}
            fontSize={12}
            fontWeight={label.with ? 700 : label.muted ? 400 : 600}
            fill={label.with ? "var(--findFg)" : label.muted ? "var(--muted)" : "var(--text)"}
            textAnchor="end"
            data-testid="forecast-end"
          >
            {label.text}
          </text>
        ))}
    </svg>
  );
}

function NotReadyCard({ forecast }: { forecast: Extract<Forecast, { ready: false }> }) {
  const { t } = useUsageView();
  const hours = Math.floor(forecast.hours_in_window);
  return (
    <section className="state-card state-center" data-testid="forecast-early" aria-label={t("fcEarlyTitle")}>
      <svg aria-hidden="true" width={44} height={44} viewBox="0 0 24 24" fill="none" stroke="var(--findFg)" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
      <p className="state-title">{t("fcEarlyTitle")}</p>
      <p className="state-body">{t(t.plural(hours, "fcEarlyOne", "fcEarlyOther"), { n: hours, min: FORECAST_MIN_HOURS })}</p>
    </section>
  );
}

/** This week's cap and where it is heading (Slice 71): the cap readings so far, the pace before and since the latest fix, a band, and a sentence. */
export function ForecastCard({ forecast, nowAt, ticked = null }: { forecast: Forecast; nowAt: string; ticked?: WithSuggestions | null }) {
  const view = useUsageView();
  const { t, phone } = view;
  if (!forecast.ready) return <NotReadyCard forecast={forecast} />;
  return (
    <section aria-labelledby="forecast-h" data-testid="forecast-card" style={{ background: "var(--card)", border: "1px solid var(--hairline)", borderRadius: 14, padding: phone ? "14px" : "18px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "8px 14px" }}>
        <h2 id="forecast-h" style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
          {t("fcTitle")}
        </h2>
        <span style={{ fontSize: 13, color: "var(--muted)" }}>{t("fcResets", { when: longReset(view.locale, forecast.resets_at, view.offsetAt) })}</span>
      </div>
      <Legend items={legendOf(forecast, view, ticked)} />
      <ForecastChart forecast={forecast} view={view} nowAt={nowAt} ticked={ticked} />
      <p data-testid="forecast-line" style={{ margin: 0, fontSize: 13, color: "var(--sub)" }}>
        {forecastSentence(forecast, view, ticked)}
      </p>
    </section>
  );
}
