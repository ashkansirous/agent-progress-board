import { type ConsumptionPageResponse, type ConsumptionSeriesDto, type ConsumptionThreadDto, Measure, ThreadKind } from "../../src/api/consumptionDto";
import { BucketUnit, type Bucket, xOfMoment } from "../../src/domain/usage";
import type { StringKey, Translate } from "./strings";
import { UNKNOWN_TIME } from "./time";
import { clockAt, dayText, shifted, weekdayClock } from "./usageFormat";
import { seriesColor, useUsageView, type UsageView } from "./usageView";

const MILLION = 1_000_000;
const THOUSAND = 1_000;
const TEN_MILLION = 10 * MILLION;
const WHOLE_POINTS_FROM = 10;
const NICE_STEPS = [1, 2, 2.5, 5, 10];
const GRID_LINES = [0, 0.25, 0.5, 0.75, 1];
const HEADROOM = 1.08;
const END_LABELS = 4;
const END_LABEL_GAP = 14;
const TICKS_DESKTOP = 7;
const TICKS_PHONE = 4;
const OTHER_COLOR = "var(--otherC)";

/** Tokens as the page shows them: "1.6 M", "900k"; under a thousand as they are. */
export function formatTokens(tokens: number): string {
  if (tokens >= MILLION) return `${(tokens / MILLION).toFixed(tokens >= TEN_MILLION ? 0 : 1)} M`;
  return tokens >= THOUSAND ? `${Math.round(tokens / THOUSAND)}k` : String(Math.round(tokens));
}

/** Points of the cap as a percent: one decimal under 10, whole above. */
export function formatPoints(points: number): string {
  return `${points < WHOLE_POINTS_FROM ? points.toFixed(1) : Math.round(points)}%`;
}

/** The smallest 1, 2, 2.5, 5 or 10 times a power of ten that holds `max`. */
export function niceTop(max: number): number {
  if (!(max > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  return (NICE_STEPS.map((step) => step * power).find((candidate) => candidate >= max) ?? max);
}

interface Frame {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const FIX_LABEL_ROWS = 3;
const FIX_LABEL_FIRST_ROW = 12;
const FIX_LABEL_ROW_HEIGHT = 14;
const FIX_LABEL_GAP = 6;
/** About one 12 px character; the label's width is only estimated to decide on which side of the line it fits. */
const FIX_LABEL_CHAR_WIDTH = 6.5;
const FIX_NAME_MAX = 28;

/** A long process key or title is cut for the chart label; the tooltip lists every name in full. */
function fixLabelName(name: string): string {
  return name.length > FIX_NAME_MAX ? `${name.slice(0, FIX_NAME_MAX - 1)}…` : name;
}

const DESKTOP_FRAME: Frame = { width: 1000, height: 300, left: 56, right: 170, top: 16, bottom: 34 };
const PHONE_FRAME: Frame = { width: 360, height: 230, left: 40, right: 8, top: 16, bottom: 34 };

const BUCKET_NAMES: Record<BucketUnit, StringKey> = {
  [BucketUnit.Hour]: "consBucketHour",
  [BucketUnit.SixHours]: "consBucketSixHours",
  [BucketUnit.Day]: "consBucketDay",
};

export function bucketName(unit: BucketUnit, t: Translate): string {
  return t(BUCKET_NAMES[unit]);
}

/** The label of a bucket on the axis and in a tooltip: "Tue 24 08:00" for hours, "Thu 29 Oct" for a month's first day and "Fri 30" after. */
export function bucketText(data: ConsumptionPageResponse, bucket: Bucket & { start: string }, view: UsageView, first: boolean): string {
  const date = shifted(bucket.start, view.offsetAt);
  if (data.bucket_unit !== BucketUnit.Day) return `${dayText(view.locale, date)} ${clockAt(bucket.start, view.offsetAt)}`;
  const month = new Intl.DateTimeFormat(view.locale, { month: "short", timeZone: "UTC" }).format(date);
  return first || date.getUTCDate() === 1 ? `${dayText(view.locale, date)} ${month}` : dayText(view.locale, date);
}

/** The axis text of a tick: on the phone the weekday only (and the hour on the 24 h range). */
function tickText(label: string, phone: boolean, unit: BucketUnit): string {
  if (!phone) return label;
  const words = label.split(" ");
  return unit === BucketUnit.Hour ? `${words[0]} ${words[2] ?? ""}`.trim() : (words[0] ?? label);
}

interface ChartLine {
  key: string | null;
  name: string;
  /** The role word the legend shows after the name (Slice 74); null for "Everything else". */
  role: string | null;
  color: string;
  values: (number | null)[];
}

/** The role word of a thread: as sent; a chat is "chat"; nothing for an agent that sent none (no default word) or a thread the data does not list. */
export function roleText(thread: ConsumptionThreadDto | undefined, t: Translate): string | null {
  if (thread === undefined) return null;
  if (thread.role !== null) return thread.role;
  return thread.kind === ThreadKind.Chat ? t("consRoleChat") : null;
}

function linesOf(data: ConsumptionPageResponse, measure: Measure, view: UsageView): ChartLine[] {
  const threads = new Map(data.threads.map((thread) => [thread.key, thread]));
  return data.measures[measure].map((series: ConsumptionSeriesDto) => ({
    key: series.thread_key,
    name: series.thread_key === null ? view.t("consEverythingElse") : (threads.get(series.thread_key)?.name ?? series.thread_key),
    role: series.thread_key === null ? null : roleText(threads.get(series.thread_key), view.t),
    color: series.color_index === null ? OTHER_COLOR : seriesColor(data.palette, series.color_index, view.scheme),
    values: series.values,
  }));
}

function valueText(measure: Measure, value: number | null): string {
  if (value === null) return UNKNOWN_TIME;
  return measure === Measure.Points ? `${value.toFixed(2)}%` : formatTokens(value);
}

function gridLabel(measure: Measure, value: number): string {
  if (value === 0) return "0";
  if (measure === Measure.Tokens) return formatTokens(value);
  return `${value < 1 ? value.toFixed(2) : value.toFixed(1)}%`;
}

const shortName = (name: string): string => name.split(" · ")[0] ?? name;

/** Where each point sits: one per bucket, spread from the left to the right edge of the plot. */
function xAt(frame: Frame, count: number, position: number): number {
  const plot = frame.width - frame.left - frame.right;
  return frame.left + (count <= 1 ? 0 : (plot * position) / (count - 1));
}

/** A line that breaks at a bucket whose value is unknown, so a gap is never drawn as 0. */
function pathOf(values: (number | null)[], x: (index: number) => number, y: (value: number) => number): string {
  const parts: string[] = [];
  let pen = false;
  values.forEach((value, index) => {
    if (value === null) {
      pen = false;
      return;
    }
    const command = pen ? "L" : "M";
    parts.push(`${command}${x(index).toFixed(1)},${y(value).toFixed(1)}`);
    pen = true;
  });
  if (parts.length === 1) parts.push(parts[0]?.replace("M", "L") ?? "");
  return parts.join(" ");
}

/** End labels, top four lines: each at its last value, pushed down when it would touch the one above. */
function endLabelsOf(lines: ChartLine[], y: (value: number) => number): { key: string; name: string; y: number }[] {
  const used: number[] = [];
  return lines
    .filter((line) => line.key !== null)
    .slice(0, END_LABELS)
    .flatMap((line) => {
      const last = line.values.at(-1) ?? null;
      if (line.key === null || last === null) return [];
      let at = y(last) + 4;
      for (const other of used) if (Math.abs(other - at) < END_LABEL_GAP) at = other + END_LABEL_GAP;
      used.push(at);
      return [{ key: line.key, name: shortName(line.name), y: at }];
    });
}

interface ChartProps {
  data: ConsumptionPageResponse;
  measure: Measure;
  /** "this week", "the last 24 hours" or "the last 30 days", for the chart's accessible name. */
  rangeName: string;
}

/** The legend, then one line per drawn thread over the Worker's own buckets, with a tooltip per bucket (the mock's `<title>`). */
export function ConsumptionChart({ data, measure, rangeName }: ChartProps) {
  const view = useUsageView();
  const { t, phone } = view;
  const frame = phone ? PHONE_FRAME : DESKTOP_FRAME;
  const lines = linesOf(data, measure, view);
  const buckets = data.buckets.map(({ key, start, end }) => ({ key, start, startMs: Date.parse(start), endMs: Date.parse(end) }));
  const count = buckets.length;
  const plotHeight = frame.height - frame.top - frame.bottom;
  const max = Math.max(0, ...lines.flatMap((line) => line.values.map((value) => value ?? 0)));
  const top = niceTop(max * HEADROOM);
  const x = (index: number) => xAt(frame, count, index);
  const y = (value: number) => frame.top + plotHeight * (1 - value / top);
  const step = Math.ceil(count / (phone ? TICKS_PHONE : TICKS_DESKTOP));
  const labels = buckets.map((bucket, index) => bucketText(data, bucket, view, index === 0));
  const bucket = bucketName(data.bucket_unit, t);
  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px", fontSize: 12 }}>
        {lines.map((line) => (
          <span key={line.key ?? "other"} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span aria-hidden="true" style={{ width: 14, height: 3, borderRadius: 2, background: line.color }} />
            {line.name}
            {line.role !== null && <span style={{ color: "var(--muted)", marginLeft: 2 }}>{line.role}</span>}
          </span>
        ))}
      </div>
      <svg
        viewBox={`0 0 ${frame.width} ${frame.height}`}
        width="100%"
        role="img"
        aria-label={t("consChartAria", { bucket, range: rangeName })}
        style={{ display: "block" }}
        data-testid="consumption-chart"
      >
        {GRID_LINES.map((fraction) => (
          <g key={fraction}>
            <line x1={frame.left} x2={frame.width - frame.right} y1={y(top * fraction)} y2={y(top * fraction)} stroke="var(--track)" strokeWidth={1} />
            <text x={frame.left - 8} y={y(top * fraction) + 4} textAnchor="end" fontSize={12} fill="var(--muted)">
              {gridLabel(measure, top * fraction)}
            </text>
          </g>
        ))}
        {labels.map((label, index) =>
          index % step === 0 ? (
            <text key={buckets[index]?.key} x={x(index)} y={frame.height - 10} textAnchor="middle" fontSize={12} fill="var(--muted)">
              {tickText(label, phone, data.bucket_unit)}
            </text>
          ) : null,
        )}
        {data.resets.map((reset) => {
          const at = x(xOfMoment(Date.parse(reset), buckets));
          return (
            <g key={reset} data-testid="consumption-reset">
              <line x1={at} x2={at} y1={frame.top} y2={frame.top + plotHeight} stroke="var(--muted)" strokeWidth={1.5} strokeDasharray="4 4" />
              <text x={at + 4} y={frame.top + 12} fontSize={12} fontWeight={600} fill="var(--muted)">
                {t("consReset")}
              </text>
            </g>
          );
        })}
        {data.fixes.map((fix, index) => {
          const at = x(xOfMoment(Date.parse(fix.merged_at), buckets));
          const label = phone ? t("consFixMarkerPhone") : t("consFixMarker", { name: fixLabelName(fix.name), when: weekdayClock(view.locale, fix.merged_at, view.offsetAt) });
          // Labels sit on staggered rows, and a marker too near the left edge writes its label to the right of the line.
          const labelY = frame.top + FIX_LABEL_FIRST_ROW + (index % FIX_LABEL_ROWS) * FIX_LABEL_ROW_HEIGHT;
          const flip = at - frame.left < label.length * FIX_LABEL_CHAR_WIDTH + FIX_LABEL_GAP;
          return (
            <g key={fix.key} data-testid="consumption-fix">
              <title>{t("consFixTooltip", { title: fix.title, names: fix.names.join(", ") })}</title>
              <line x1={at} x2={at} y1={frame.top} y2={frame.top + plotHeight} stroke="var(--doneFg)" strokeWidth={1.5} strokeDasharray="4 4" />
              <text x={flip ? at + FIX_LABEL_GAP : at - FIX_LABEL_GAP} y={labelY} textAnchor={flip ? "start" : "end"} fontSize={12} fontWeight={600} fill="var(--doneFg)">
                {label}
              </text>
            </g>
          );
        })}
        {[...lines].reverse().map((line) => (
          <path
            key={line.key ?? "other"}
            d={pathOf(line.values, x, y)}
            fill="none"
            stroke={line.color}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
        {!phone &&
          endLabelsOf(lines, y).map((label) => (
            <text key={label.key} x={frame.width - frame.right + 8} y={label.y} fontSize={12} fill="var(--text)">
              {label.name}
            </text>
          ))}
        {buckets.map((bucket, index) => {
          const width = (frame.width - frame.left - frame.right) / Math.max(1, count - 1);
          const tip = `${labels[index]}: ${lines.map((line) => `${shortName(line.name)} ${valueText(measure, line.values[index] ?? null)}`).join(", ")}`;
          return (
            <rect key={bucket.key} x={x(index) - width / 2} y={frame.top} width={width} height={plotHeight} fill="transparent">
              <title>{tip}</title>
            </rect>
          );
        })}
      </svg>
    </>
  );
}
