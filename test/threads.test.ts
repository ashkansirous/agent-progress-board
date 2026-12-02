import { describe, expect, it } from "vitest";
import {
  colorIndexOf,
  foldTop,
  spreadOverBuckets,
  THREAD_CHART_LIMIT,
  threadFactsOf,
  threadNameOf,
  threadOf,
  unnamedSession,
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

function noted(agentKey: string, atHour: number, tokens: number, note: { taskKey?: string; agentKind?: string | null; label?: string }): UsageDelta {
  const base = delta(agentKey, atHour, tokens);
  return { ...base, sample: { ...base.sample, taskKey: note.taskKey ?? null, agentKind: note.agentKind ?? null, label: note.label ?? null } };
}

describe("threadNameOf (Slice 74 Decision 1)", () => {
  const titles = new Map([["demo-app/slice-9", "Slice 9: cost"], ["demo-app/session-abc12345xyz", "Own card"]]);
  const key = "demo-app/session-abc12345xyz";

  it("prefers the card the newest sample worked on, then the thread's own card, then the label, then unnamed", () => {
    expect(threadNameOf({ key, taskKey: "demo-app/slice-9", label: "A label", titles })).toBe("Slice 9: cost");
    expect(threadNameOf({ key, taskKey: key, label: "A label", titles })).toBe("Own card");
    expect(threadNameOf({ key, taskKey: "demo-app/task-gone", label: "A label", titles })).toBe("Own card");
    expect(threadNameOf({ key, taskKey: null, label: "A label", titles: new Map() })).toBe("A label");
    expect(threadNameOf({ key, taskKey: key, label: null, titles: new Map() })).toBe("Unnamed session abc12345");
  });

  it("never returns the raw key", () => {
    expect(threadNameOf({ key: "demo-app/session-1", taskKey: null, label: null, titles: new Map() })).not.toContain("demo-app/");
    expect(unnamedSession("demo-app/session-1")).toBe("Unnamed session 1");
  });
});

describe("threadFactsOf", () => {
  it("takes the newest task key, the main session's newest label and role, and lists each helper with its own", () => {
    const facts = threadFactsOf([
      noted("p/session-1", 1, 100, { taskKey: "p/slice-1", agentKind: "main", label: "first prompt" }),
      noted("p/session-1", 3, 50, { taskKey: "p/slice-2", agentKind: "night wave", label: "newer prompt" }),
      noted("p/session-1", 4, 5, { taskKey: "p/slice-2", agentKind: "night wave" }),
      noted("p/session-1/agent-a", 2, 300, { taskKey: "p/slice-1", agentKind: "implement-slice", label: "Build slice 1" }),
      noted("p/session-1/agent-b", 2, 20, { agentKind: "code-review-pass" }),
    ]).get("p/session-1");
    expect(facts).toMatchObject({ taskKey: "p/slice-2", label: "newer prompt", role: "night wave" });
    expect(facts?.helpers).toEqual([
      { key: "p/session-1/agent-a", role: "implement-slice", description: "Build slice 1", tokens: 300 },
      { key: "p/session-1/agent-b", role: "code-review-pass", description: null, tokens: 20 },
    ]);
  });

  it("keeps the newest non-null task key: a later sample with none does not erase the card", () => {
    const facts = threadFactsOf([noted("p/session-3", 1, 10, { taskKey: "p/slice-3" }), noted("p/session-3", 2, 10, {})]).get("p/session-3");
    expect(facts?.taskKey).toBe("p/slice-3");
  });

  it("keeps the newest non-null role: a later null sample does not replace it", () => {
    const facts = threadFactsOf([noted("p/session-4", 1, 10, { agentKind: "night wave" }), noted("p/session-4", 2, 10, { agentKind: null })]).get("p/session-4");
    expect(facts?.role).toBe("night wave");
  });

  it("keeps a helper's role when a later sample has none", () => {
    const facts = threadFactsOf([noted("p/session-5/agent-a", 1, 10, { agentKind: "reviewer" }), noted("p/session-5/agent-a", 2, 10, { agentKind: null })]).get("p/session-5");
    expect(facts?.helpers[0]?.role).toBe("reviewer");
  });

  it("shows the legacy main kind as chat, and a helper's label never becomes the thread's", () => {
    const facts = threadFactsOf([noted("p/session-2", 1, 10, { agentKind: "main" }), noted("p/session-2/agent-a", 1, 5, { label: "helper text" })]).get("p/session-2");
    expect(facts).toMatchObject({ role: "chat", label: null });
  });
});
