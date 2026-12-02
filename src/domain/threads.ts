/**
 * Threads for the Consumption page (Slice 68). A thread is one agent key with its helpers folded in: the use the
 * board stores is per `agent_key`, `<project>/session-<id>` or `<project>/session-<id>/agent-<id>`, and the owner
 * thinks in sessions. Nothing here is stored; every figure is worked out on read from the deltas.
 */
import { type Bucket, bucketIndexAt, foldedKind, totalOf, type UsageDelta } from "./usage";

/** Lines drawn in the chart; the threads after them are summed into "Everything else". */
export const THREAD_CHART_LIMIT = 5;

/** A helper agent's key ends in `/agent-<id>`. */
const HELPER_SUFFIX = /\/agent-[^/]+$/;

/** The one rule that maps an agent key to its thread: a helper counts under the agent that started it. */
export function threadOf(agentKey: string): string {
  return agentKey.replace(HELPER_SUFFIX, "");
}

export function threadOfDelta(delta: UsageDelta): string {
  return threadOf(delta.sample.agentKey);
}

export interface ThreadUse {
  key: string;
  tokens: number;
  /** The environments the thread ran in, as sent (an unlabelled report already counts under the base), sorted. */
  environments: string[];
}

/** Tokens and environments per thread, the most tokens first (ties: key order). */
export function useByThread(deltas: UsageDelta[]): ThreadUse[] {
  const uses = new Map<string, { tokens: number; environments: Set<string> }>();
  for (const delta of deltas) {
    const key = threadOfDelta(delta);
    const use = uses.get(key) ?? { tokens: 0, environments: new Set<string>() };
    use.tokens += totalOf(delta.used);
    if (delta.sample.environment !== null) use.environments.add(delta.sample.environment);
    uses.set(key, use);
  }
  return [...uses.entries()]
    .map(([key, use]) => ({ key, tokens: use.tokens, environments: [...use.environments].sort() }))
    .sort((a, b) => b.tokens - a.tokens || a.key.localeCompare(b.key));
}

/** What a thread without any name reads as; the short id follows (Slice 74 Decision 1). */
export const UNNAMED_SESSION = "Unnamed session";
const SHORT_ID_LENGTH = 8;
const SESSION_ID_PREFIX = /^session-/;

/** Where a key's short id comes from: the last path part, without the `session-` prefix, cut to 8 characters. */
function shortIdOf(key: string): string {
  const last = key.split("/").at(-1) ?? key;
  return last.replace(SESSION_ID_PREFIX, "").slice(0, SHORT_ID_LENGTH);
}

/** "Unnamed session" and the short id: the name of a thread nothing could name. Never the raw key. */
export function unnamedSession(key: string): string {
  return `${UNNAMED_SESSION} ${shortIdOf(key)}`.trim();
}

export interface ThreadNameInput {
  key: string;
  /** The newest non-null `task_key` of the thread's samples. */
  taskKey: string | null;
  /** The label the client sent (newest non-null of the main session). */
  label: string | null;
  /** Card titles by item key. */
  titles: ReadonlyMap<string, string>;
}

/**
 * The one rule that names a thread (Slice 74 Decision 1): the title of the card its newest sample's task_key points to (when that
 * key is not the session key itself), else the title of the item whose key is the thread's, else the label the client sent, else
 * "Unnamed session" and a short id. The raw key is never the name.
 */
export function threadNameOf({ key, taskKey, label, titles }: ThreadNameInput): string {
  const task = taskKey !== null && taskKey !== key ? titles.get(taskKey) : undefined;
  return task ?? titles.get(key) ?? label ?? unnamedSession(key);
}

/** One helper under its thread: what it was, what it was asked and what it used. */
export interface HelperUse {
  key: string;
  /** The agent type it reported (for example a reviewer); null when none was sent. */
  role: string | null;
  /** What its parent asked it to do, when the client sent it. */
  description: string | null;
  tokens: number;
}

/** What the samples say a thread was, newest first: the card it worked on, its label and role, and each helper. */
export interface ThreadFacts {
  taskKey: string | null;
  label: string | null;
  role: string | null;
  helpers: HelperUse[];
}

interface Newest<T> {
  at: string;
  value: T;
}

/** Keeps the newer of two readings (ties: the later one given). */
function newer<T>(current: Newest<T> | undefined, at: string, value: T): Newest<T> {
  return current === undefined || at >= current.at ? { at, value } : current;
}

interface HelperTally {
  tokens: number;
  role?: Newest<string | null>;
  description?: Newest<string>;
}

interface FactTally {
  task?: Newest<string | null>;
  label?: Newest<string>;
  role?: Newest<string | null>;
  helpers: Map<string, HelperTally>;
}

function addToHelper(tally: FactTally, delta: UsageDelta): void {
  const { agentKey, recordAt, agentKind, label } = delta.sample;
  const helper = tally.helpers.get(agentKey) ?? { tokens: 0 };
  helper.tokens += totalOf(delta.used);
  if (agentKind !== null) helper.role = newer(helper.role, recordAt, foldedKind(agentKind)); // a later null never erases a role
  if (label) helper.description = newer(helper.description, recordAt, label);
  tally.helpers.set(agentKey, helper);
}

/**
 * Per thread (`useByThread`'s keys), from the same deltas: the newest task key, the newest non-null label and role of the main
 * session itself (a helper's agent type and description belong to the helper), and each helper's use, the biggest first.
 */
export function threadFactsOf(deltas: UsageDelta[]): Map<string, ThreadFacts> {
  const tallies = new Map<string, FactTally>();
  for (const delta of deltas) {
    const { agentKey, recordAt, taskKey, agentKind, label } = delta.sample;
    const key = threadOf(agentKey);
    const tally = tallies.get(key) ?? { helpers: new Map<string, HelperTally>() };
    if (taskKey !== null) tally.task = newer(tally.task, recordAt, taskKey);
    if (agentKey !== key) addToHelper(tally, delta);
    else {
      if (agentKind !== null) tally.role = newer(tally.role, recordAt, foldedKind(agentKind)); // a legacy 'main' reads as chat, as in the usage breakdown; a later null never erases a role
      if (label) tally.label = newer(tally.label, recordAt, label);
    }
    tallies.set(key, tally);
  }
  return new Map([...tallies].map(([key, tally]) => [key, factsOf(tally)]));
}

function factsOf(tally: FactTally): ThreadFacts {
  const role = tally.role?.value ?? null;
  const helpers = [...tally.helpers.entries()]
    .map(([key, helper]): HelperUse => ({ key, role: helper.role?.value ?? null, description: helper.description?.value ?? null, tokens: helper.tokens }))
    .sort((a, b) => b.tokens - a.tokens || a.key.localeCompare(b.key));
  return { taskKey: tally.task?.value ?? null, label: tally.label?.value ?? null, role, helpers };
}

/** A value per bucket: null where some of the use has no known cost (a model with no fitted weight), never 0. */
export type BucketValues = (number | null)[];

/**
 * One value per thread per bucket. `valuesOf` is asked once per bucket with that bucket's deltas and answers a value
 * for each thread it has use for; a thread with no use in a bucket has 0 there, which is the truth, not a gap.
 */
export function valuesByBucket(
  deltas: UsageDelta[],
  buckets: Bucket[],
  valuesOf: (inBucket: UsageDelta[]) => Map<string, number | null>,
): Map<string, BucketValues> {
  const grouped: UsageDelta[][] = buckets.map(() => []);
  for (const delta of deltas) {
    const index = bucketIndexAt(Date.parse(delta.sample.recordAt), buckets);
    if (index >= 0) grouped[index]?.push(delta);
  }
  const series = new Map<string, BucketValues>();
  grouped.forEach((inBucket, index) => {
    for (const [key, value] of valuesOf(inBucket)) {
      const values = series.get(key) ?? buckets.map(() => 0);
      values[index] = value;
      series.set(key, values);
    }
  });
  return series;
}

export interface TimeSpan {
  start: string;
  end: string;
}

/**
 * A chat's points spread over the buckets by how long it was active in each: it reports no tokens, so the points
 * `placeInWindows` gave it are estimated from when it was active ("points estimated from when it was active").
 * With no overlap at all the points sit in the last bucket, so the chart's sum still equals the table's.
 */
export function spreadOverBuckets(total: number, spans: TimeSpan[], buckets: Bucket[]): number[] {
  const overlap = buckets.map(({ startMs, endMs }) =>
    spans.reduce((sum, span) => sum + Math.max(0, Math.min(endMs, Date.parse(span.end)) - Math.max(startMs, Date.parse(span.start))), 0),
  );
  const all = overlap.reduce((sum, ms) => sum + ms, 0);
  if (all === 0) return buckets.map((_, index) => (index === buckets.length - 1 ? total : 0));
  return overlap.map((ms) => (total * ms) / all);
}

export interface ChartSeries {
  /** The thread key; null is "Everything else". */
  key: string | null;
  /** 0 to `THREAD_CHART_LIMIT - 1`, the place among the drawn threads; null for "Everything else". */
  colorIndex: number | null;
  values: BucketValues;
}

function knownSum(values: BucketValues): number {
  return values.reduce<number>((sum, value) => sum + (value ?? 0), 0);
}

/** The one ranking rule: a thread with an unknown value ranks above every fully known one (never as 0), then the bigger known sum. */
function compareRank([keyA, a]: [string, BucketValues], [keyB, b]: [string, BucketValues]): number {
  const unknownA = a.includes(null);
  const unknownB = b.includes(null);
  if (unknownA !== unknownB) return unknownA ? -1 : 1;
  return knownSum(b) - knownSum(a) || keyA.localeCompare(keyB);
}

/**
 * The chart's lines: the `limit` threads by `compareRank`, then the rest summed per bucket as one "Everything else"
 * line (null at a bucket when any thread in it is unknown there, never a partial sum). No rest means no such line.
 */
export function foldTop(series: Map<string, BucketValues>, limit: number = THREAD_CHART_LIMIT): ChartSeries[] {
  const ranked = [...series.entries()].sort(compareRank);
  const top = ranked.slice(0, limit).map(([key, values], colorIndex): ChartSeries => ({ key, colorIndex, values }));
  const rest = ranked.slice(limit);
  const first = rest[0];
  if (first === undefined) return top;
  const summed = first[1].map((_, at) => {
    const members = rest.map(([, values]) => values[at] ?? null);
    return members.includes(null) ? null : members.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  });
  return [...top, { key: null, colorIndex: null, values: summed }];
}

/** The thread's place among the drawn lines of a chart, or null (it is in "Everything else", or not drawn). */
export function colorIndexOf(chart: ChartSeries[], key: string): number | null {
  return chart.find((line) => line.key === key)?.colorIndex ?? null;
}
