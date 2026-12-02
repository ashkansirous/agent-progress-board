import { describe, expect, it } from "vitest";
import {
  colorIndexOf,
  foldTop,
  spreadOverBuckets,
  THREAD_CHART_LIMIT,
  threadOf,
  useByThread,
  valuesByBucket,
} from "../src/domain/threads";
import { type Bucket, type UsageDelta, type UsageSample, zeroTotals } from "../src/domain/usage";

const HOUR = 3_600_000;
const START = Date.parse("2026-11-16T00:00:00.000Z");

function delta(agentKey: string, atHour: number, tokens: number, environment: string | null = "laptop"): UsageDelta {
  const sample: UsageSample = {
    agentKey,
    model: "model-a",
    environment,
    recordAt: new Date(START + atHour * HOUR + HOUR / 2).toISOString(),
    totals: zeroTotals(),
    taskKey: null,
    agentKind: null,
    step: null,
  };
  return { sample, used: { input: tokens, cache_write: 0, cache_read: 0, output: 0 }, restart: false };
}

function buckets(count: number, hours = 1): Bucket[] {
  return Array.from({ length: count }, (_, i) => ({ key: `b${i}`, startMs: START + i * hours * HOUR, endMs: START + (i + 1) * hours * HOUR }));
}

describe("threadOf", () => {
  it("strips a helper's trailing /agent-<id> and leaves a session key alone", () => {
    expect(threadOf("demo-app/session-1/agent-a1b2")).toBe("demo-app/session-1");
    expect(threadOf("demo-app/session-1")).toBe("demo-app/session-1");
  });

  it("strips only the last segment, and only when it is an agent", () => {
    expect(threadOf("demo-app/agent-x/session-1")).toBe("demo-app/agent-x/session-1");
    expect(threadOf("demo-app/session-1/agent-a/agent-b")).toBe("demo-app/session-1/agent-a");
  });
});

describe("useByThread", () => {
  it("folds a helper's use into its thread and lists the busiest first, with every environment it ran in", () => {
    const uses = useByThread([
      delta("demo-app/session-1", 0, 100, "laptop"),
      delta("demo-app/session-1/agent-a", 0, 250, "cloud"),
      delta("demo-app/session-2", 1, 300, "laptop"),
      delta("demo-app/session-3", 1, 50, null),
    ]);
    expect(uses.map((u) => [u.key, u.tokens])).toEqual([
      ["demo-app/session-1", 350],
      ["demo-app/session-2", 300],
      ["demo-app/session-3", 50],
    ]);
    expect(uses[0]).toEqual({ key: "demo-app/session-1", tokens: 350, environments: ["cloud", "laptop"] });
    expect(uses[2]).toEqual({ key: "demo-app/session-3", tokens: 50, environments: [] });
  });
});

describe("valuesByBucket", () => {
  it("asks once per bucket and gives a thread with no use there 0, an unknown cost null", () => {
    const deltas = [delta("t1", 0, 10), delta("t1", 2, 30), delta("t2", 2, 5)];
    const series = valuesByBucket(deltas, buckets(3), (inBucket) => new Map(useByThread(inBucket).map((u) => [u.key, u.key === "t2" ? null : u.tokens])));
    expect(series.get("t1")).toEqual([10, 0, 30]);
    expect(series.get("t2")).toEqual([0, 0, null]);
  });

  it("leaves a delta outside every bucket out", () => {
    const series = valuesByBucket([delta("t1", 9, 10)], buckets(3), (inBucket) => new Map(useByThread(inBucket).map((u) => [u.key, u.tokens])));
    expect(series.size).toBe(0);
  });
});

describe("spreadOverBuckets", () => {
  it("shares the points by how long the chat was active in each bucket, summing back to the total", () => {
    const spans = [{ start: new Date(START + HOUR / 2).toISOString(), end: new Date(START + 2 * HOUR + HOUR / 2).toISOString() }];
    const spread = spreadOverBuckets(6, spans, buckets(4));
    expect(spread[0]).toBeCloseTo(1.5);
    expect(spread[1]).toBeCloseTo(3);
    expect(spread[2]).toBeCloseTo(1.5);
    expect(spread[3]).toBe(0);
    expect(spread.reduce((a, b) => a + b, 0)).toBeCloseTo(6);
  });

  it("puts the points in the last bucket when no span overlaps any bucket", () => {
    expect(spreadOverBuckets(2, [], buckets(3))).toEqual([0, 0, 2]);
  });
});

describe("foldTop", () => {
  const many = new Map<string, (number | null)[]>(
    Array.from({ length: 7 }, (_, i) => [`t${i}`, [i + 1, null]] as [string, (number | null)[]]),
  );

  it("keeps the biggest five as lines and sums the rest into one Everything else line", () => {
    const chart = foldTop(many);
    expect(chart.map((line) => line.key)).toEqual(["t6", "t5", "t4", "t3", "t2", null]);
    expect(chart.slice(0, THREAD_CHART_LIMIT).map((line) => line.colorIndex)).toEqual([0, 1, 2, 3, 4]);
    expect(chart[5]).toEqual({ key: null, colorIndex: null, values: [3, null] });
  });

  it("ranks a thread with an unknown value above a known 0 and above known ones, never as 0", () => {
    const chart = foldTop(new Map<string, (number | null)[]>([["known", [5, 5]], ["zero", [0, 0]], ["unknown", [null, null]]]), 1);
    expect(chart.map((line) => line.key)).toEqual(["unknown", null]);
  });

  it("makes Everything else null at a bucket when any folded thread is unknown there", () => {
    const chart = foldTop(new Map<string, (number | null)[]>([["a", [9, 9]], ["b", [1, null]], ["c", [2, 2]], ["d", [null, 4]]]), 1);
    expect(chart.map((line) => line.key)).toEqual(["d", null]);
    expect(chart[1]).toEqual({ key: null, colorIndex: null, values: [12, null] });
  });

  it("draws no Everything else line when five or fewer threads exist, and finds a thread's place", () => {
    const chart = foldTop(new Map([["a", [1]], ["b", [2]]]));
    expect(chart.map((line) => line.key)).toEqual(["b", "a"]);
    expect(colorIndexOf(chart, "a")).toBe(1);
    expect(colorIndexOf(chart, "zzz")).toBeNull();
  });
});
