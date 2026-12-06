import { type ConsumptionFixDto, type ConsumptionResponse,type ConsumptionSeriesDto, type ConsumptionThreadDto, Measure, ThreadKind } from "../api/consumptionDto";
import { threadSeries, type UsageConfig } from "../config";
import { type CapEvaluation, WEEKLY_WINDOW } from "../domain/cap";
import { environmentIdentity, MAX_PLACE_WINDOWS } from "../domain/capCost";
import { type Forecast, forecastOf, windowResetMs } from "../domain/forecast";
import { type ChartSeries, colorIndexOf, foldTop, spreadOverBuckets, type ThreadFacts, threadFactsOf, threadNameOf, threadOfDelta, useByThread, valuesByBucket } from "../domain/threads";
import {
  accountOf,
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
  inAccount,
  loadCap,
  accountNames,
  capScopeOf,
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
/** Float noise when the points of the split threads are taken from their environment's total. */
const POINTS_EPSILON = 1e-9;
/** A chat thread's key is its environment under this prefix, so it can never equal an agent key (`<project>/session-<id>`). */
const CHAT_KEY_PREFIX = "chat:";
const REMAINDER_KEY_PREFIX = "chat-env:";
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

/** The chat thread key of a session card (Slice 73 item 6: one thread per session, Slice 68 Decision 5). */
function chatKeyOf(sessionKey: string): string {
  return `${CHAT_KEY_PREFIX}${sessionKey}`;
}

/** The thread key of an environment's remainder thread: its own prefix, so it never equals a session's key (review 2 item 3). */
function remainderKeyOf(environment: string): string {
  return `${REMAINDER_KEY_PREFIX}${environment}`;
}

/**
 * One thread per session (Slice 73 item 6). `placeInWindows` places points per environment (its windows merge); each environment's
 * points are split between its sessions pro rata to how long each worked inside the range (a session with no time in it has no thread). `titles` are the session
 * cards' titles by key; a session with none reads as its environment's name.
 */
export function chatThreads(costing: Pick<Costing, "placed">, windows: SessionWindow[], config: UsageConfig, titles: ReadonlyMap<string, string>, range: { from: string; now: Date }): ChatThread[] {
  return [...costing.placed.entries()]
    .filter(([, points]) => points >= NO_PLACED_POINTS)
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([environment, points]) => {
      const label = config.environmentLabels[environment] ?? environment;
      const sessions = windows.filter((w) => environmentIdentity(w.environment) === environmentIdentity(environment)).sort((a, b) => a.key.localeCompare(b.key));
      // Every session is clipped to the range first: only time inside it is weighed or drawn. A session with no positive overlap has no thread.
      const inRange = sessions.flatMap((w) => clipToRange(w, range) ?? []);
      const weights = sessionWeights(inRange);
      const total = weights.reduce((sum, weight) => sum + weight, 0);
      const share = (index: number) => (points * (weights[index] ?? 0)) / total;
      const own = inRange.flatMap((w, index) => (share(index) >= NO_PLACED_POINTS ? [{ key: chatKeyOf(w.key), name: titles.get(w.key) ?? untitledName(label, w.key), points: share(index), spans: [w] }] : []));
      // A share under the floor folds into one thread of the environment (sessions outside the range have no share): its points still count.
      const rest = points - own.reduce((sum, chat) => sum + chat.points, 0);
      if (rest <= POINTS_EPSILON) return own;
      // a remainder under the floor joins the largest own thread, so no thread under the floor is listed; the environment's total stays equal
      const largest = own.reduce<ChatThread | null>((best, chat) => (best === null || chat.points > best.points ? chat : best), null);
      if (largest !== null && rest < NO_PLACED_POINTS) {
        largest.points += rest;
        return own;
      }
      const owned = new Set(own.map((chat) => chat.key));
      const folded = inRange.filter((w) => !owned.has(chatKeyOf(w.key)));
      return [...own, { key: remainderKeyOf(environment), name: label, points: rest, spans: remainderSpans(folded, inRange, environment, range) }];
    });
}

/** A session cut to the range, or null when it has no positive time inside it (a zero-length or out-of-range session). */
function clipToRange(w: SessionWindow, range: { from: string; now: Date }): SessionWindow | null {
  const start = Math.max(Date.parse(w.start), Date.parse(range.from));
  const end = Math.min(Date.parse(w.end), range.now.getTime());
  return end - start > 0 ? { ...w, start: new Date(start).toISOString(), end: new Date(end).toISOString() } : null;
}

/**
 * The spans a remainder thread is drawn over (all clipped to the range): the sessions it absorbed, else the in-range sessions,
 * else the whole range, so its points never pile into the newest bucket.
 */
function remainderSpans(folded: SessionWindow[], inRange: SessionWindow[], environment: string, range: { from: string; now: Date }): SessionWindow[] {
  if (folded.length > 0) return folded;
  if (inRange.length > 0) return inRange;
  return [wholeRange(environment, range)];
}

function wholeRange(environment: string, range: { from: string; now: Date }): SessionWindow {
  return { key: remainderKeyOf(environment), environment, start: new Date(range.from).toISOString(), end: range.now.toISOString() };
}

const SESSION_SUFFIX_LENGTH = 6;

/** A session with no card title reads as its environment plus a short id tail, so untitled sessions of one environment differ (review 3 item 3). */
function untitledName(label: string, sessionKey: string): string {
  return `${label} ${sessionKey.slice(-SESSION_SUFFIX_LENGTH)}`;
}

/** How long each session worked, an overlap with other sessions split equally between the sessions that share it (Slice 73 item 6). */
function sessionWeights(sessions: readonly SessionWindow[]): number[] {
  const spans = sessions.map((w) => ({ start: Date.parse(w.start), end: Date.parse(w.end) }));
  const edges = [...new Set(spans.flatMap((s) => [s.start, s.end]).filter(Number.isFinite))].sort((a, b) => a - b);
  const weights = spans.map(() => 0);
  for (let i = 0; i + 1 < edges.length; i += 1) {
    const [a, b] = [edges[i] as number, edges[i + 1] as number];
    const covering = spans.flatMap((s, index) => (s.start <= a && s.end >= b ? [index] : []));
    for (const index of covering) weights[index] = (weights[index] ?? 0) + (b - a) / covering.length;
  }
  return weights;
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

/** The card titles of the keys given (a thread's own key, the card its newest sample worked on, a chat's session card), by key. */
async function titlesOf(repo: UsageRepository, keys: string[]): Promise<Map<string, string>> {
  if (keys.length === 0) return new Map();
  return new Map((await repo.taskInfo(keys)).map((info) => [info.key, info.title]));
}

/** Every key a thread's name may come from (Slice 74 Decision 1), so one read serves `threadNameOf`. */
function nameKeysOf(uses: ReturnType<typeof useByThread>, facts: Map<string, ThreadFacts>, windows: SessionWindow[]): string[] {
  const taskKeys = uses.flatMap((use) => facts.get(use.key)?.taskKey ?? []);
  return [...new Set([...uses.map((use) => use.key), ...taskKeys, ...windows.map((w) => w.key)])];
}

interface ThreadContext {
  config: UsageConfig;
  titles: Map<string, string>;
  facts: Map<string, ThreadFacts>;
  points: Map<string, number | null>;
  charts: Record<Measure, ChartSeries[]>;
  totalTokens: number;
}

function agentThread(use: ReturnType<typeof useByThread>[number], context: ThreadContext): ConsumptionThreadDto {
  const { config, titles, facts, points, charts, totalTokens } = context;
  const known = facts.get(use.key);
  return {
    key: use.key,
    kind: ThreadKind.Agent,
    name: threadNameOf({ key: use.key, taskKey: known?.taskKey ?? null, label: known?.label ?? null, titles }),
    role: known?.role ?? null,
    helpers: (known?.helpers ?? []).map((helper) => ({ ...helper, share: use.tokens === 0 ? 0 : helper.tokens / use.tokens })),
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
    role: null,
    helpers: [],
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

/**
 * The cap, range start and samples of the one account Consumption prices. With several accounts (cap readings or samples
 * alone) and none chosen it is the newest reporting one: the newest reading's, else the newest sample's, so one is always shown.
 */
async function pricedAccount(repo: UsageRepository, query: UsageQuery, config: UsageConfig, now: Date) {
  const load = async (cap: Awaited<ReturnType<typeof loadCap>>) => {
    const from = clampedStart(rangeStart(query.range, now, cap), now);
    const start = historyStart(from, now, config);
    return { cap, from, start, samples: await repo.usageSamplesFrom(start) };
  };
  const first = await load(await loadCap(repo, query, config, now, true));
  if (first.cap.account !== null || accountNames(first.cap, first.samples).length < 2) return first;
  const newest = first.samples.reduce((best, s) => (Date.parse(s.recordAt) > Date.parse(best.recordAt) ? s : best));
  return load(await loadCap(repo, { ...query, account: accountOf(newest) }, config, now, true));
}

/** The whole Consumption answer for one request (Slice 68): per thread, in the chosen range, in tokens and in points of the cap. */
export async function readConsumption(repo: UsageRepository & ItemRepository & FixRepository, query: UsageQuery, config: UsageConfig, clock: Clock): Promise<ConsumptionResponse> {
  const now = clock.now();
  // Consumption prices one account: with several and none chosen it shows the one that reported most recently.
  const { cap, from, start, samples } = await pricedAccount(repo, query, config, now);
  const history = usageDeltas(inAccount(samples, cap.account));
  // One base for the page and the fit: the busiest environment of the whole history, never of the range.
  const base = config.baseEnvironment ?? busiestEnvironment(history);
  const known = withBaseEnvironment(history, base);
  const deltas = rangeDeltas(known, cap, from, now.toISOString(), query.range);
  // The Usage page's own fit and chat placement (Slice 9, 16, 67), so a thread's points are the points that page prices with.
  const fitted = fitFor(cap, known, config, base);
  const [order, windows] = await Promise.all([repo.seriesNames(), fitted.fit === null ? Promise.resolve([]) : repo.sessionWindowsFrom(start, MAX_PLACE_WINDOWS)]);
  const costing = placeChatGrowth(fitted, known, order, windows, from);
  const ready = costing.sharedReady;
  const offset = offsetForZone(query.timeZone, query.utcOffsetMinutes);
  const buckets = bucketsBetween(Date.parse(from), now.getTime(), offset, BUCKET_UNITS[query.range]);
  const uses = useByThread(deltas);
  const facts = threadFactsOf(deltas);
  const titles = await titlesOf(repo, nameKeysOf(uses, facts, windows));
  const chats = chatThreads(costing, windows, config, titles, { from, now });
  const charts = chartsOf(deltas, buckets, costing, chats);
  const context: ThreadContext = {
    config,
    titles,
    facts,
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
    account: cap.account,
    accounts: accountNames(cap, samples),
    cap_scope: capScopeOf(cap),
    bucket_unit: BUCKET_UNITS[query.range],
    buckets: buckets.map(({ key, startMs, endMs }) => ({ key, start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString() })),
    resets: resetsIn(cap, from, now),
    window_resets_at: upcomingReset(weeklyWindows(cap).at(-1)?.resetAt ?? null, now),
    weekly_windows: windowsTouched(cap, from, now),
    points_ready: ready,
    totals: { tokens: context.totalTokens, points: totalPoints(threads, ready) },
    threads,
    suggestions: await readSuggestions(repo, costing, clock),
    measures: { [Measure.Points]: seriesDtos(charts[Measure.Points]), [Measure.Tokens]: seriesDtos(charts[Measure.Tokens]) },
    fixes,
    impact,
    forecast: readForecast(live, read.fixes, now),
    time_zone: query.timeZone,
    utc_offset_minutes: offsetOf(offset, now.getTime()),
    palette: threadSeries(config.series),
  };
}
