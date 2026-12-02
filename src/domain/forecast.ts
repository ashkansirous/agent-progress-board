/**
 * The week's forecast (Slice 71): where the cap's own readings of the current weekly window are heading by the reset.
 * One rule, derived at read; nothing is stored. The readings are the cap's percent, so every figure here is points of
 * the cap and no estimate of the cost fit is needed.
 */
export const FORECAST_MIN_HOURS = 12;
/** A pace is read only over this many hours; shorter, the line is left out (never a rate from minutes of data). */
export const MIN_PACE_HOURS = 1;
/** The band is this share of the remaining growth either side of the forecast end (the mock's note: about 15%). */
export const BAND_SHARE = 0.15;
export const CAP_PERCENT = 100;
/** A weekly window whose reset is unknown is taken to run this long from its start. */
export const WINDOW_HOURS = 168;

const MS_PER_HOUR = 3_600_000;

export interface ForecastReading {
  at: string;
  percent: number;
}

export interface ForecastInput {
  /** When the window started (a known reset, else its first reading). */
  window_start: string;
  /** When it resets; null: the window is taken to last `WINDOW_HOURS`. */
  resets_at: string | null;
  /** The clock's time: the window's age for the early state. The caller gives no forecast for a window whose reset is not after it. */
  now: string;
  /** The accepted readings of the window, any order. */
  readings: ForecastReading[];
  /** The newest fix merged inside the window, or null. */
  fix: { merged_at: string; name: string } | null;
}

export interface ForecastPoint {
  at: string;
  percent: number;
}

/** A dotted line from a point to the reset, stopping at the cap when it gets there first. */
export interface ForecastLine {
  from: ForecastPoint;
  to: ForecastPoint;
  /** Where the pace would end at the reset, past 100 when it crosses the cap. */
  end_percent: number;
  /** When the line crosses the cap; null when it does not. */
  cap_reached_at: string | null;
}

export interface ForecastFix {
  at: string;
  percent: number;
  name: string;
}

export type Forecast =
  | {
      ready: false;
      hours_of_reports: number;
      /** The window's real age at `now` (not the span of its readings): what "The week started n hours ago" says. */
      hours_in_window: number;
    }
  | {
      ready: true;
      hours_of_reports: number;
      window_start: string;
      resets_at: string;
      /** Used so far: the window's readings from its start. */
      used: ForecastPoint[];
      now_percent: number;
      /**
       * Decision 8: the time of the first reading in the window at or over `CAP_PERCENT`, else null. When set, `fix`,
       * `before`, `pace` and `band` are all null: the cap is already reached, so nothing is projected.
       */
      cap_reached_at: string | null;
      /** Set only when the pace since it could be read (`MIN_PACE_HOURS`). */
      fix: ForecastFix | null;
      /** The pace before the fix, drawn from the fix; null with no fix or under an hour before it. */
      before: ForecastLine | null;
      /** "At this pace" with no fix, else "Pace since the fix"; null once the cap is reached. */
      pace: ForecastLine | null;
      /** The forecast end of `pace` either side by `BAND_SHARE` of the growth left; null with no pace. */
      band: { low: number; high: number } | null;
    };

const ms = (iso: string): number => Date.parse(iso);
const iso = (at: number): string => new Date(at).toISOString();
const hoursBetween = (from: number, to: number): number => (to - from) / MS_PER_HOUR;

/** When the window resets, in ms: its known reset, else `WINDOW_HOURS` after its start. The one place the assumed reset is made. */
export function windowResetMs(windowStart: string, resetsAt: string | null): number {
  return resetsAt === null ? ms(windowStart) + WINDOW_HOURS * MS_PER_HOUR : ms(resetsAt);
}

interface Anchor {
  at: number;
  percent: number;
}

/** The readings in time order, behind a 0 at the window start when the window began at a reset (before its first reading). */
function seriesOf(input: ForecastInput, readings: Anchor[]): Anchor[] {
  const start = ms(input.window_start);
  const first = readings[0];
  return first !== undefined && start < first.at ? [{ at: start, percent: 0 }, ...readings] : readings;
}

/** The percent at a time, between the two readings around it (the first or last one outside them). */
function percentAt(series: Anchor[], at: number): number {
  const first = series[0];
  const last = series[series.length - 1];
  if (first === undefined || last === undefined) return 0;
  if (at <= first.at) return first.percent;
  if (at >= last.at) return last.percent;
  const after = series.findIndex((point) => point.at >= at);
  const before = series[after - 1];
  const next = series[after];
  if (before === undefined || next === undefined || next.at === before.at) return next?.percent ?? last.percent;
  return before.percent + ((next.percent - before.percent) * (at - before.at)) / (next.at - before.at);
}

/** The one rounding rule for a shown percent: a pace that rounds to the cap is worded and labelled as reaching it. */
export const roundPercent = (percent: number): number => Math.round(percent);

/** A line from `from` at `perHour` to the reset; stops at the cap. */
function lineFrom(from: Anchor, perHour: number, resetAt: number): ForecastLine {
  const left = Math.max(0, hoursBetween(from.at, resetAt));
  const end = from.percent + perHour * left;
  const crosses = roundPercent(end) >= CAP_PERCENT && perHour > 0;
  const hitAt = crosses ? Math.min(from.at + (Math.max(0, CAP_PERCENT - from.percent) / perHour) * MS_PER_HOUR, resetAt) : null;
  const to = hitAt === null ? { at: iso(resetAt), percent: end } : { at: iso(hitAt), percent: Math.min(end, CAP_PERCENT) };
  return { from: { at: iso(from.at), percent: from.percent }, to, end_percent: end, cap_reached_at: hitAt === null ? null : iso(hitAt) };
}

function fixOf(input: ForecastInput, series: Anchor[], last: Anchor): { fix: ForecastFix; before: number | null; since: number } | null {
  if (input.fix === null) return null;
  const at = ms(input.fix.merged_at);
  const start = series[0];
  if (start === undefined || at <= start.at) return null;
  const sinceHours = hoursBetween(at, last.at);
  if (!(sinceHours >= MIN_PACE_HOURS)) return null;
  const percent = percentAt(series, at);
  const beforeHours = hoursBetween(start.at, at);
  return {
    fix: { at: iso(at), percent, name: input.fix.name },
    before: beforeHours >= MIN_PACE_HOURS ? Math.max(0, (percent - start.percent) / beforeHours) : null,
    since: Math.max(0, (last.percent - percent) / sinceHours),
  };
}

/** The window already at the cap (Decision 8): the first reading at or over it names when; no pace line, no band. */
function cappedForecast(input: ForecastInput, series: Anchor[], hours: number, resetAt: number, capped: Anchor): Forecast {
  const last = series[series.length - 1] ?? capped;
  return {
    ready: true,
    hours_of_reports: hours,
    window_start: input.window_start,
    resets_at: iso(resetAt),
    used: series.map((point) => ({ at: iso(point.at), percent: point.percent })),
    now_percent: last.percent,
    cap_reached_at: iso(capped.at),
    fix: null,
    before: null,
    pace: null,
    band: null,
  };
}

/** One ticked suggestion's weekly saving in points of the cap and its spread (the half-width of its range); a suggestion without points is never passed. */
export interface TickedSaving {
  points_per_week: number;
  spread: number;
}

/** The forecast with the ticked suggestions (Slice 72): a dashed line from the last reading and its own band. */
export interface WithSuggestions {
  ticked: number;
  line: ForecastLine;
  band: { low: number; high: number };
}

/**
 * Removes the ticked suggestions' points from the pace's end, each scaled to the hours left over `WINDOW_HOURS` (a week's
 * saving, spent only over what remains of the week); the band is `BAND_SHARE` of the growth left either side plus the summed
 * scaled spread. Null with nothing ticked, or no pace to take it from (not ready, or the cap already reached). Page-only: nothing is stored.
 */
export function withSuggestions(forecast: Forecast, ticked: readonly TickedSaving[]): WithSuggestions | null {
  if (!forecast.ready || forecast.pace === null || ticked.length === 0) return null;
  const { pace } = forecast;
  const from: Anchor = { at: ms(pace.from.at), percent: pace.from.percent };
  const resetAt = ms(forecast.resets_at);
  const left = Math.max(0, hoursBetween(from.at, resetAt));
  const scale = left / WINDOW_HOURS;
  const saved = ticked.reduce((sum, t) => sum + t.points_per_week * scale, 0);
  const spread = ticked.reduce((sum, t) => sum + t.spread * scale, 0);
  const end = Math.max(from.percent, pace.end_percent - saved);
  const line = lineFrom(from, left > 0 ? (end - from.percent) / left : 0, resetAt);
  const growth = end - from.percent;
  return {
    ticked: ticked.length,
    line,
    band: { low: Math.min(CAP_PERCENT, Math.max(from.percent, end - growth * BAND_SHARE - spread)), high: Math.min(CAP_PERCENT, end + growth * BAND_SHARE + spread) },
  };
}

/**
 * The forecast of the current weekly window: used so far, the pace before the latest fix and since it (or one pace with no
 * fix), each projected to the reset. Not ready until `FORECAST_MIN_HOURS` of reports are in the window (Decision 2); the pace
 * is the percent grown per hour between the readings, so a line is never drawn from under an hour of data.
 */
export function forecastOf(input: ForecastInput): Forecast {
  // Sorted by parsed time here, once: nothing below relies on the input's order.
  const readings = input.readings.map((r) => ({ at: ms(r.at), percent: r.percent })).sort((a, b) => a.at - b.at);
  const series = seriesOf(input, readings);
  const firstReport = readings[0]?.at ?? 0;
  const last = series[series.length - 1];
  const hours = last === undefined ? 0 : Math.max(0, hoursBetween(firstReport, last.at));
  const resetAt = windowResetMs(input.window_start, input.resets_at);
  // Decision 8 runs before the early gate: a cap reached in the first hours shows the capped card, not "too early".
  const capped = readings.find((reading) => reading.percent >= CAP_PERCENT);
  if (last !== undefined && capped !== undefined) return cappedForecast(input, series, hours, resetAt, capped);
  if (last === undefined || hours < FORECAST_MIN_HOURS) {
    return { ready: false, hours_of_reports: hours, hours_in_window: Math.max(0, hoursBetween(ms(input.window_start), ms(input.now))) };
  }
  const found = fixOf(input, series, last);
  const start = series[0] ?? last;
  const overall = Math.max(0, (last.percent - start.percent) / Math.max(MIN_PACE_HOURS, hoursBetween(start.at, last.at)));
  const pace = lineFrom(last, found?.since ?? overall, resetAt);
  const growth = pace.end_percent - last.percent;
  return {
    ready: true,
    hours_of_reports: hours,
    window_start: input.window_start,
    resets_at: iso(resetAt),
    used: series.map((point) => ({ at: iso(point.at), percent: point.percent })),
    now_percent: last.percent,
    cap_reached_at: null,
    fix: found?.fix ?? null,
    before: found?.before == null ? null : lineFrom({ at: ms(found.fix.at), percent: found.fix.percent }, found.before, resetAt),
    pace,
    // Clipped to the cap, the same 100% the pace line stops at.
    band: { low: Math.min(CAP_PERCENT, pace.end_percent - growth * BAND_SHARE), high: Math.min(CAP_PERCENT, pace.end_percent + growth * BAND_SHARE) },
  };
}
