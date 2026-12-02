import { type ConsumptionPageResponse, type ConsumptionThreadDto, Measure, type SuggestionDto, ThreadKind } from "../src/api/consumptionDto";
import { SavingUnit, SuggestionSure } from "../src/domain/suggestions";
import { configFromRecord, threadSeries } from "../src/config";
import { type Forecast, forecastOf } from "../src/domain/forecast";
import { foldTop } from "../src/domain/threads";
import { BucketUnit, UsageRange } from "../src/domain/usage";
import exampleConfig from "../config/board.example.json" with { type: "json" };
import { SERVER_TIME } from "./fixture";

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const THOUSAND = 1_000;
const WINDOW_START = "2026-11-10T08:00:00.000Z";
const WINDOW_RESET = "2026-11-17T08:00:00.000Z";
/** The 30 day range holds four resets, so it touches five weekly windows (the one running at its start, and the four that began after). */
export const MONTH_RESETS = ["2026-10-20T08:00:00.000Z", "2026-10-27T08:00:00.000Z", "2026-11-03T08:00:00.000Z", WINDOW_START];
export const MONTH_WINDOWS = MONTH_RESETS.length + 1;

/** The forecast week: readings an hour apart from its start to the 125th hour; 0.7 points an hour for the first 60 hours, then `paceSince`. */
const FORECAST_LAST_HOUR = 125;
const FORECAST_FIX_HOUR = 60;
const FORECAST_PACE_BEFORE = 0.7;

export interface DemoForecastOptions {
  /** Points an hour after the fix; 0.3 ends the week near 74%, 1.4 crosses the cap. */
  paceSince?: number;
  /** False: the week has no fix, so one pace line. */
  withFix?: boolean;
  /** How many hours of reports the week has; under 12 is the "Too early to forecast" state. */
  lastHour?: number;
}

/** The forecast the Worker would send: made by the Worker's own `forecastOf`, so the fixture cannot drift from the rule. */
export function demoForecast({ paceSince = 0.3, withFix = true, lastHour = FORECAST_LAST_HOUR }: DemoForecastOptions = {}): Forecast {
  const start = Date.parse(WINDOW_START);
  const at = (hour: number): string => new Date(start + hour * MS_PER_HOUR).toISOString();
  const percentAt = (hour: number): number =>
    withFix && hour > FORECAST_FIX_HOUR ? FORECAST_PACE_BEFORE * FORECAST_FIX_HOUR + paceSince * (hour - FORECAST_FIX_HOUR) : FORECAST_PACE_BEFORE * hour;
  return forecastOf({
    window_start: WINDOW_START,
    resets_at: WINDOW_RESET,
    now: at(lastHour),
    readings: Array.from({ length: lastHour }, (_, i) => ({ at: at(i + 1), percent: percentAt(i + 1) })),
    fix: withFix ? { merged_at: at(FORECAST_FIX_HOUR), name: "slice/review" } : null,
  });
}

const MILLION = 1_000_000;
const BY_MODEL = (tokens: number) => [{ model: "model-large", input: tokens, cache_write: 0, cache_read: 0, output: 0 }];

function demoSuggestion(over: Partial<SuggestionDto> & Pick<SuggestionDto, "finding_key" | "title" | "process" | "detector">): SuggestionDto {
  return {
    runs: 12,
    evidence: [
      { item_key: "demo-app/slice-7", label: "review pass 3", seconds: 960, tokens: 120_000 },
      { item_key: "demo-app/slice-8", label: "review pass 3", seconds: 720, tokens: 90_000 },
    ],
    tokens_per_week: 2.1 * MILLION,
    by_model: BY_MODEL(2.1 * MILLION),
    seconds_per_week: null,
    spread: null,
    how_sure: SuggestionSure.Fairly,
    proposal: "In the slice-build skill: skip pass 3 when pass 2 found nothing.",
    cheaper_model: null,
    points_per_week: 2.8,
    points_spread: { low: 2.3, high: 3.3 },
    applied: null,
    top_thread: "Night builds · demo-app",
    report_week: "2026-W48",
    ...over,
  };
}

/** The optimiser's suggestions the Worker would send: two with points, one time-only and one applied (as the mock shows them). */
export function demoSuggestions(): SuggestionDto[] {
  return [
    demoSuggestion({ finding_key: "demo-app/finding-low-yield-a1", title: "Stop review pass 3 when pass 2 found nothing", process: "slice/review", detector: "low-yield" }),
    demoSuggestion({
      finding_key: "demo-app/finding-big-model-b2",
      title: "Use model-mid for plan-sync steps",
      process: "plan/sync",
      detector: "big-model",
      runs: 31,
      tokens_per_week: 3.9 * MILLION,
      how_sure: SuggestionSure.Rough,
      points_per_week: 4.6,
      points_spread: { low: 3.7, high: 5.5 },
      proposal: "In the plan-sync script: run on model-mid.",
      evidence: [{ item_key: "demo-app/slice-9", label: "plan sync", seconds: null, tokens: 120_000 }],
    }),
    demoSuggestion({
      finding_key: "demo-app/finding-duplicate-c3",
      title: "Run lint once, after the last fix",
      process: "slice/implement",
      detector: "duplicate",
      runs: 8,
      tokens_per_week: null,
      by_model: [],
      seconds_per_week: 1900,
      points_per_week: null,
      points_spread: null,
      proposal: "In the slice-build skill: lint once, after the last fix.",
      evidence: [{ item_key: "demo-app/slice-3", label: "npm run lint ran 3 times", seconds: 300, tokens: null }],
    }),
    demoSuggestion({
      finding_key: "demo-app/finding-context-bloat-d4",
      title: "main re-read the whole plan on every prompt",
      process: "session/main",
      detector: "context-bloat",
      runs: 140,
      points_per_week: 3.1,
      points_spread: null,
      top_thread: "main session · demo-app",
      applied: { applied_at: "2026-11-13T23:10:00.000Z", unit: SavingUnit.Tokens, predicted_drop: 0.7, predicted_none: null, measured_change: -0.74, hours_of_data: 14, early_read: true },
    }),
  ];
}

interface DemoThread {
  key: string;
  name: string;
  kind: ThreadKind;
  environments: string[];
  /** Tokens per point of the cap; null: a chat, which reports none. */
  tokensPerPoint: number | null;
  /** Points per bucket on a typical bucket of the range (the shape is made by `shape`). */
  weight: number;
  /** Slice 74: what it was (as the client sent it); null: none sent (a chat). */
  role?: string | null;
  /** Slice 74: helpers as (role, description, share of the thread's tokens); the tokens are worked out from the thread's. */
  helpers?: { role: string | null; description: string | null; share: number }[];
}

/** Seven threads, so the chart draws five and sums two as "Everything else"; the chat has points and no tokens. */
export const DEMO_THREADS: DemoThread[] = [
  { key: "demo-app/session-main", name: "main session · demo-app", kind: ThreadKind.Agent, environments: ["Laptop"], tokensPerPoint: 600_000, weight: 1.6, role: "chat" },
  {
    key: "demo-app/session-night",
    name: "Night builds · demo-app",
    kind: ThreadKind.Agent,
    environments: ["Cloud VM"],
    tokensPerPoint: 700_000,
    weight: 1.1,
    role: "night wave",
    helpers: [
      { role: "implement-slice", description: "Build slice 12", share: 0.6 },
      { role: "code-review-pass", description: null, share: 0.3 },
    ],
  },
  { key: "chat:Claude chat", name: "Claude chat", kind: ThreadKind.Chat, environments: [], tokensPerPoint: null, weight: 0.7 },
  { key: "notes-site/session-refine", name: "Refine ideas · notes-site", kind: ThreadKind.Agent, environments: ["Laptop"], tokensPerPoint: 800_000, weight: 0.5 },
  { key: "tools/session-clean", name: "Cleanup · tools", kind: ThreadKind.Agent, environments: ["Laptop", "Cloud VM"], tokensPerPoint: 1_500_000, weight: 0.4 },
  { key: "demo-app/session-docs", name: "Docs pass · demo-app", kind: ThreadKind.Agent, environments: ["Laptop"], tokensPerPoint: 900_000, weight: 0.12 },
  { key: "tools/session-lint", name: "Lint sweep · tools", kind: ThreadKind.Agent, environments: ["Cloud VM"], tokensPerPoint: 900_000, weight: 0.05 },
];

interface RangeShape {
  bucketUnit: BucketUnit;
  count: number;
  stepMs: number;
  from: string;
}

const NOW_MS = Date.parse(SERVER_TIME);

function shapeOf(range: UsageRange): RangeShape {
  if (range === UsageRange.Day) return { bucketUnit: BucketUnit.Hour, count: 24, stepMs: MS_PER_HOUR, from: new Date(NOW_MS - 24 * MS_PER_HOUR).toISOString() };
  if (range === UsageRange.Month) {
    const from = new Date(NOW_MS - 30 * MS_PER_DAY).toISOString();
    return { bucketUnit: BucketUnit.Day, count: 31, stepMs: MS_PER_DAY, from };
  }
  return { bucketUnit: BucketUnit.SixHours, count: 22, stepMs: 6 * MS_PER_HOUR, from: WINDOW_START };
}

/** A deterministic wave per thread, so the lines differ and the figures are stable. */
function pointsAt(thread: DemoThread, index: number, bucket: number, range: UsageRange): number {
  const scale = range === UsageRange.Month ? 6 : range === UsageRange.Day ? 0.35 : 1;
  return Number((thread.weight * scale * (((bucket * 7 + index * 3) % 5) + 1) / 3).toFixed(3));
}

function bucketKey(startMs: number, unit: BucketUnit): string {
  return new Date(startMs).toISOString().slice(0, unit === BucketUnit.Day ? 10 : 13);
}

const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);

/** The Worker's answer for the demo threads: the chart lines are made by the Worker's own `foldTop`, so the fixture cannot drift from the rule. */
export function demoConsumption(range: UsageRange = UsageRange.Window): ConsumptionPageResponse {
  const shape = shapeOf(range);
  const fromMs = Date.parse(shape.from);
  const buckets = Array.from({ length: shape.count }, (_, i) => {
    const startMs = fromMs + i * shape.stepMs;
    return { key: bucketKey(startMs, shape.bucketUnit), start: new Date(startMs).toISOString(), end: new Date(startMs + shape.stepMs).toISOString() };
  });
  const points = DEMO_THREADS.map((thread, index) => buckets.map((_, bucket) => pointsAt(thread, index, bucket, range)));
  const tokens = DEMO_THREADS.map((thread, index) => points[index]?.map((p) => Math.round(p * (thread.tokensPerPoint ?? 0))) ?? []);
  const agents = DEMO_THREADS.filter((thread) => thread.kind === ThreadKind.Agent);
  const pointSeries = foldTop(new Map(DEMO_THREADS.map((thread, index) => [thread.key, points[index] ?? []])));
  const tokenSeries = foldTop(new Map(agents.map((thread) => [thread.key, tokens[DEMO_THREADS.indexOf(thread)] ?? []])));
  const totalTokens = sum(agents.map((thread) => sum(tokens[DEMO_THREADS.indexOf(thread)] ?? [])));
  const place = (series: typeof pointSeries, key: string): number | null => series.find((line) => line.key === key)?.colorIndex ?? null;
  const threads: ConsumptionThreadDto[] = DEMO_THREADS.map((thread, index) => {
    const tokenSum = thread.kind === ThreadKind.Chat ? null : sum(tokens[index] ?? []);
    return {
      key: thread.key,
      kind: thread.kind,
      name: thread.name,
      role: thread.role ?? null,
      helpers: (thread.helpers ?? []).map((helper, at) => ({
        key: `${thread.key}/agent-${at}`,
        role: helper.role,
        description: helper.description,
        tokens: Math.round((tokenSum ?? 0) * helper.share),
        share: helper.share,
      })),
      environments: thread.environments,
      tokens: tokenSum,
      share: tokenSum === null ? null : tokenSum / totalTokens,
      points: sum(points[index] ?? []),
      colors: { [Measure.Points]: place(pointSeries, thread.key), [Measure.Tokens]: place(tokenSeries, thread.key) },
    };
  }).sort((a, b) => (b.tokens ?? -1) - (a.tokens ?? -1));
  const toDto = (series: typeof pointSeries) => series.map(({ key, colorIndex, values }) => ({ thread_key: key, color_index: colorIndex, values }));
  return {
    server_time: SERVER_TIME,
    range,
    from: shape.from,
    plan: "Plan One",
    bucket_unit: shape.bucketUnit,
    buckets,
    resets: range === UsageRange.Month ? MONTH_RESETS : [],
    window_resets_at: WINDOW_RESET,
    weekly_windows: range === UsageRange.Month ? MONTH_WINDOWS : 1,
    points_ready: true,
    totals: { tokens: totalTokens, points: sum(threads.map((thread) => thread.points ?? 0)) },
    threads,
    suggestions: demoSuggestions(),
    measures: { [Measure.Points]: toDto(pointSeries), [Measure.Tokens]: toDto(tokenSeries) },
    fixes: [],
    impact: null,
    forecast: demoForecast(),
    time_zone: "UTC",
    utc_offset_minutes: 0,
    palette: threadSeries(configFromRecord(exampleConfig).usage.series),
    palettes: { light: exampleConfig.palettes.light, dark: exampleConfig.palettes.dark },
  };
}

/** A range with no threads at all: the empty card. */
export function emptyConsumption(range: UsageRange = UsageRange.Window): ConsumptionPageResponse {
  const shape = shapeOf(range);
  return {
    ...demoConsumption(range),
    from: shape.from,
    buckets: [],
    resets: [],
    totals: { tokens: 0, points: 0 },
    threads: [],
    measures: { [Measure.Points]: [], [Measure.Tokens]: [] },
  };
}

/** Tokens as the page shows them, for the assertions ("1.6 M", "900k"). */
export function tokensText(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(tokens >= 10_000_000 ? 0 : 1)} M`;
  return `${Math.round(tokens / THOUSAND)}k`;
}
