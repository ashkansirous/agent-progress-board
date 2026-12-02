/**
 * Threads for the Consumption page (Slice 68). A thread is one agent key with its helpers folded in: the use the
 * board stores is per `agent_key`, `<project>/session-<id>` or `<project>/session-<id>/agent-<id>`, and the owner
 * thinks in sessions. Nothing here is stored; every figure is worked out on read from the deltas.
 */
import { type Bucket, bucketIndexAt, totalOf, type UsageDelta } from "./usage";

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
