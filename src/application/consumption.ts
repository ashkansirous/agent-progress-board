import { type ConsumptionFixDto, type ConsumptionResponse,type ConsumptionSeriesDto, type ConsumptionThreadDto, Measure, ThreadKind } from "../api/consumptionDto";
import { threadSeries, type UsageConfig } from "../config";
import { type CapEvaluation, WEEKLY_WINDOW } from "../domain/cap";
import { environmentIdentity, MAX_PLACE_WINDOWS } from "../domain/capCost";
import { type Forecast, forecastOf, windowResetMs } from "../domain/forecast";
import { type ChartSeries, colorIndexOf, foldTop, spreadOverBuckets, threadOfDelta, useByThread, valuesByBucket } from "../domain/threads";
import {
  type Bucket,
  BucketUnit,
  bucketsBetween,
  busiestEnvironment,
  offsetForZone,
  offsetOf,
  UsageRange,
  type UsageDelta,
  usageDeltas,
  withBaseEnvironment,
} from "../domain/usage";
import type { Clock } from "./board";
import { readFixes } from "./fixes";
import type { FixRepository, ItemRepository, SessionWindow, UsageRepository } from "./ports";
import { readSuggestions } from "./suggestions";
import {
  type CapState,
  clampedStart,
  costsBy,
  type Costing,
  fitFor,
  historyStart,
  loadCap,
  placeChatGrowth,
  rangeDeltas,
  rangeStart,
  type UsageQuery,
} from "./usage";

const BUCKET_UNITS: Record<UsageRange, BucketUnit> = {
  [UsageRange.Day]: BucketUnit.Hour,
  [UsageRange.Window]: BucketUnit.SixHours,
  [UsageRange.Month]: BucketUnit.Day,
};
/** Placed growth below this many points is not a chat's cost (the same floor as the Usage page's environments). */
const NO_PLACED_POINTS = 0.05;
/** A chat thread's key is its environment under this prefix, so it can never equal an agent key (`<project>/session-<id>`). */
const CHAT_KEY_PREFIX = "chat:";
const NO_CHART_COLOR: Record<Measure, number | null> = { [Measure.Points]: null, [Measure.Tokens]: null };

function weeklyWindows(cap: CapState): CapEvaluation["windows"] {
  return cap.evaluation.windows.filter((w) => w.plan === cap.plan && w.windowKind === WEEKLY_WINDOW);
}

/** The next reset only while it is still ahead; a reset already past is not announced as coming. */
function upcomingReset(resetAt: string | null, now: Date): string | null {
  return resetAt !== null && Date.parse(resetAt) > now.getTime() ? resetAt : null;
}

/** Points of the cap per thread, by the Usage page's own rule (`costsBy`); empty while the shared estimate is not ready. */
const pointsOf = (costing: Costing, deltas: UsageDelta[]): Map<string, number | null> => costsBy(deltas, costing, threadOfDelta) ?? new Map();

/** Weekly windows that began inside the range: each is a "Reset" marker. The oldest window is left out: it starts at the first reading kept, which is no reset. */
function resetsIn(cap: CapState, from: string, now: Date): string[] {
  return weeklyWindows(cap)
    .slice(1)
    .map((w) => w.startedAt)
    .filter((start) => start > from && Date.parse(start) <= now.getTime());
}

/** Weekly windows the range touches: a window counts when it starts by now and the next one starts after the range start. */
function windowsTouched(cap: CapState, from: string, now: Date): number {
  const starts = weeklyWindows(cap).map((w) => w.startedAt).sort();
  const touched = starts.filter((start, i) => Date.parse(start) <= now.getTime() && (starts[i + 1] ?? "9999") > from);
  return Math.max(1, touched.length);
}

interface ChatThread {
  key: string;
  name: string;
  points: number;
  spans: SessionWindow[];
}

function chatThreads(costing: Costing, windows: SessionWindow[], config: UsageConfig): ChatThread[] {
  return [...costing.placed.entries()]
    .filter(([, points]) => points >= NO_PLACED_POINTS)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([environment, points]) => ({
      key: `${CHAT_KEY_PREFIX}${environment}`,
      name: config.environmentLabels[environment] ?? environment,
      points,
      spans: windows.filter((w) => environmentIdentity(w.environment) === environmentIdentity(environment)),
    }));
}

/** The chart's two measures; a chat has points (spread over when it worked) and no tokens. */
function chartsOf(deltas: UsageDelta[], buckets: Bucket[], costing: Costing, chats: ChatThread[]): Record<Measure, ChartSeries[]> {
  const tokens = valuesByBucket(deltas, buckets, (inBucket) => new Map(useByThread(inBucket).map((use) => [use.key, use.tokens])));
  const points = !costing.sharedReady ? nullPoints(tokens, buckets) : valuesByBucket(deltas, buckets, (inBucket) => pointsOf(costing, inBucket));
  for (const chat of chats) points.set(chat.key, spreadOverBuckets(chat.points, chat.spans, buckets));
  return { [Measure.Points]: foldTop(points), [Measure.Tokens]: foldTop(tokens) };
}

function nullPoints(tokens: Map<string, (number | null)[]>, buckets: Bucket[]): Map<string, (number | null)[]> {
  return new Map([...tokens.keys()].map((key) => [key, buckets.map(() => null)]));
}

function seriesDtos(chart: ChartSeries[]): ConsumptionSeriesDto[] {
  return chart.map(({ key, colorIndex, values }) => ({ thread_key: key, color_index: colorIndex, values }));
}

/** The card title of the item whose key is the thread's, else the key itself. */
async function namesOf(repo: UsageRepository, keys: string[]): Promise<Map<string, string>> {
  if (keys.length === 0) return new Map();
  return new Map((await repo.taskInfo(keys)).map((info) => [info.key, info.title]));
}

interface ThreadContext {
  config: UsageConfig;
  names: Map<string, string>;
  points: Map<string, number | null>;
  charts: Record<Measure, ChartSeries[]>;
  totalTokens: number;
}

function agentThread(use: ReturnType<typeof useByThread>[number], context: ThreadContext): ConsumptionThreadDto {
  const { config, names, points, charts, totalTokens } = context;
  return {
    key: use.key,
    kind: ThreadKind.Agent,
    name: names.get(use.key) ?? use.key,
    environments: use.environments.map((value) => config.environmentLabels[value] ?? value),
    tokens: use.tokens,
    share: totalTokens === 0 ? 0 : use.tokens / totalTokens,
    points: points.get(use.key) ?? null,
    colors: { [Measure.Points]: colorIndexOf(charts[Measure.Points], use.key), [Measure.Tokens]: colorIndexOf(charts[Measure.Tokens], use.key) },
  };
}

function chatThread(chat: ChatThread, context: ThreadContext): ConsumptionThreadDto {
  return {
    key: chat.key,
    kind: ThreadKind.Chat,
    name: chat.name,
    environments: [],
    tokens: null,
    share: null,
    points: chat.points,
    colors: { ...NO_CHART_COLOR, [Measure.Points]: colorIndexOf(context.charts[Measure.Points], chat.key) },
  };
}

/** The sum of every thread's points; null while any is unknown (a dash), never a partial figure shown as the total. */
function totalPoints(threads: ConsumptionThreadDto[], ready: boolean): number | null {
  if (!ready || threads.some((thread) => thread.points === null)) return null;
  return threads.reduce((sum, thread) => sum + (thread.points ?? 0), 0);
}

/** The current weekly window while its reset (known, else assumed from its start) is still ahead; null otherwise. */
function liveWindow(cap: CapState, now: Date): CapEvaluation["windows"][number] | null {
  const current = weeklyWindows(cap).at(-1);
  if (current === undefined || windowResetMs(current.startedAt, current.resetAt) <= now.getTime()) return null;
  return current;
}

/**
 * The forecast of the plan's current weekly window (Slice 71), whatever range the page asks for: its accepted cap readings
 * and the newest of `fixes` merged inside it. Null while there is no such window or its reset has already passed.
 */
function readForecast(window: CapEvaluation["windows"][number] | null, fixes: ConsumptionFixDto[], now: Date): Forecast | null {
  if (window === null) return null;
  const since = Date.parse(window.startedAt);
  const latest = fixes.filter((fix) => Date.parse(fix.merged_at) > since).reduce<ConsumptionFixDto | undefined>((newest, fix) => (newest === undefined || Date.parse(fix.merged_at) > Date.parse(newest.merged_at) ? fix : newest), undefined);
  return forecastOf({
    window_start: window.startedAt,
    resets_at: window.resetAt,
    now: now.toISOString(),
    readings: window.readings.map((reading) => ({ at: reading.takenAt, percent: reading.percent })),
    fix: latest === undefined ? null : { merged_at: latest.merged_at, name: latest.name },
  });
}

/** The earlier of two stored times, compared as moments (a time with and without milliseconds sorts wrong as text); the chosen string is returned as it is. */
export function earlierTime(a: string, b: string): string {
  return Date.parse(a) < Date.parse(b) ? a : b;
}

/** The whole Consumption answer for one request (Slice 68): per thread, in the chosen range, in tokens and in points of the cap. */
export async function readConsumption(repo: UsageRepository & ItemRepository & FixRepository, query: UsageQuery, config: UsageConfig, clock: Clock): Promise<ConsumptionResponse> {
  const now = clock.now();
  const cap = await loadCap(repo, query, config, now);
  const from = clampedStart(rangeStart(query.range, now, cap), now);
  const start = historyStart(from, now, config);
  const history = usageDeltas(await repo.usageSamplesFrom(start));
  // One base for the page and the fit: the busiest environment of the whole history, never of the range.
  const base = config.baseEnvironment ?? busiestEnvironment(history);
  const known = withBaseEnvironment(history, base);
  const deltas = rangeDeltas(known, cap, from, now.toISOString());
  // The Usage page's own fit and chat placement (Slice 9, 16, 67), so a thread's points are the points that page prices with.
  const fitted = fitFor(cap, known, config, base);
  const [order, windows] = await Promise.all([repo.seriesNames(), fitted.fit === null ? Promise.resolve([]) : repo.sessionWindowsFrom(start, MAX_PLACE_WINDOWS)]);
  const costing = placeChatGrowth(fitted, known, order, windows, from);
  const ready = costing.sharedReady;
  const offset = offsetForZone(query.timeZone, query.utcOffsetMinutes);
  const buckets = bucketsBetween(Date.parse(from), now.getTime(), offset, BUCKET_UNITS[query.range]);
  const chats = chatThreads(costing, windows, config);
  const charts = chartsOf(deltas, buckets, costing, chats);
  const uses = useByThread(deltas);
  const context: ThreadContext = {
    config,
    names: await namesOf(repo, uses.map((use) => use.key)),
    points: pointsOf(costing, deltas),
    charts,
    totalTokens: uses.reduce((sum, use) => sum + use.tokens, 0),
  };
  const threads = [...uses.map((use) => agentThread(use, context)), ...chats.map((chat) => chatThread(chat, context))];
  // One read of the fixes serves the range's markers and the forecast's week (which may start before the range).
  const live = liveWindow(cap, now);
  const fixFrom = live !== null ? earlierTime(live.startedAt, from) : from;
  const read = await readFixes(repo, { from: fixFrom, now }, costing, query.range !== UsageRange.Month);
  const { impact } = read;
  const fixes = read.fixes.filter((fix) => Date.parse(fix.merged_at) > Date.parse(from));
  return {
    server_time: now.toISOString(),
    range: query.range,
    from,
    plan: cap.plan,
    bucket_unit: BUCKET_UNITS[query.range],
    buckets: buckets.map(({ key, startMs, endMs }) => ({ key, start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString() })),
    resets: resetsIn(cap, from, now),
    window_resets_at: upcomingReset(weeklyWindows(cap).at(-1)?.resetAt ?? null, now),
    weekly_windows: windowsTouched(cap, from, now),
    points_ready: ready,
    totals: { tokens: context.totalTokens, points: totalPoints(threads, ready) },
    threads,
    suggestions: await readSuggestions(repo, ready ? costing.fit : null, costing.base, clock),
    measures: { [Measure.Points]: seriesDtos(charts[Measure.Points]), [Measure.Tokens]: seriesDtos(charts[Measure.Tokens]) },
    fixes,
    impact,
    forecast: readForecast(live, read.fixes, now),
    time_zone: query.timeZone,
    utc_offset_minutes: offsetOf(offset, now.getTime()),
    palette: threadSeries(config.series),
  };
}
