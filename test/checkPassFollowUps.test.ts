import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { slicesWithOpenChecks } from "../src/application/board";
import { chatThreads } from "../src/application/consumption";
import { spreadOverBuckets } from "../src/domain/threads";
import { builtKeys } from "../web/src/cards";
import { ItemStatus, ItemType } from "../src/domain/item";
import { checksAfterBatch, type SnapshotItem, slicesHoldingOpenChecks } from "../src/domain/docSync";
import { hookStepsInput, normalizeSteps, parseStoredSteps } from "../src/domain/steps";
import { type Step, type StepInput, StepState } from "../src/domain/stepTypes";
import { callTool, resetBoard } from "./helpers";

// Slice 73: the follow-ups of Slice 59's second check pass and Slice 68.

const PROJECT = "demo-app";
const slice = (n: number, over: Record<string, unknown> = {}): SnapshotItem =>
  ({ key: `demo-app/slice-${n}`, project: PROJECT, type: "slice", title: `Slice ${n}`, status: "open", ...over }) as SnapshotItem;
const upsert = (item: SnapshotItem) => ({ op: "upsert", item });
const archive = (key: string) => ({ op: "archive", key });
const batch = (operations: unknown[]) => callTool("apply_batch", { project: PROJECT, operations });
const statusOf = async (key: string) => (await env.DB.prepare("SELECT status FROM items WHERE key = ?1").bind(key).first<{ status: string }>())?.status;
const at = (minutes: number) => vi.setSystemTime(new Date(Date.UTC(2026, 10, 15, 10, minutes)));
const CHECK = "demo-app/slice-1/check-1";

describe("item 1: a check the batch dropped is not held by its stored row", () => {
  const done = slice(1, { status: "done", checks: [{ key: CHECK, title: "On the S21" }] });
  const storedOpen = new Map([[CHECK, { key: CHECK, type: "check", status: "open", parent_key: "demo-app/slice-1", archived_at: null }]]) as unknown as Parameters<typeof slicesWithOpenChecks>[2];
  const NOW = "2026-11-15T10:05:00.000Z";

  it("with a batch outlook that dropped C1 (ended, screened out), the slice listing C1 is not held by the stored open row", () => {
    expect([...slicesWithOpenChecks([done], new Set(), storedOpen, NOW, new Map())]).toEqual([]);
  });

  it("a snapshot sync (no outlook) still reads the stored row", () => {
    expect([...slicesWithOpenChecks([done], new Set(), storedOpen, NOW, null)]).toEqual(["demo-app/slice-1"]);
  });

  it("a batch that archives C1 and upserts the slice done listing C1 ends with the slice done and C1 archived", async () => {
    await resetBoard();
    vi.useFakeTimers({ toFake: ["Date"] });
    at(0);
    try {
      await batch([upsert(slice(1, { status: "in_progress", checks: [{ key: CHECK, title: "On the S21" }] }))]);
      at(5);
      const reply = await batch([archive(CHECK), upsert(done)]);
      expect(reply.isError, reply.text).toBe(false);
      expect(await statusOf("demo-app/slice-1")).toBe("done");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("item 4: checksAfterBatch drops the checks of an ending slice", () => {
  const rows = [
    { key: "s1", type: ItemType.Slice, parent_key: null, archived_at: null, status: ItemStatus.Done },
    { key: "c1", type: ItemType.Check, parent_key: "s1", archived_at: null, status: ItemStatus.Open },
  ];
  const holding = (applied: Pick<SnapshotItem, "key" | "type" | "parent_key" | "status">[], ending: string[]) =>
    [...slicesHoldingOpenChecks(checksAfterBatch(rows, applied, new Set(ending)))];

  it("an archived slice no longer lists the slice as holding its check, whatever else the batch sends", () => {
    const other = { key: "t1", type: ItemType.Slice, status: "open" as const } as Pick<SnapshotItem, "key" | "type" | "parent_key" | "status">;
    expect(holding([other], ["s1"])).toEqual([]);
  });

  it("a check the batch re-parented to another slice is held by that one", () => {
    const moved = { key: "c1", type: ItemType.Check, parent_key: "s2", status: "open" as const } as Pick<SnapshotItem, "key" | "type" | "parent_key" | "status">;
    expect(holding([moved], ["s1"])).toEqual(["s2"]);
  });

  it("with no ending slice the check stays counted under its slice", () => {
    expect(holding([], [])).toEqual(["s1"]);
  });
});

describe("items 2 and 3: the label fallback", () => {
  const stored = (input: StepInput[]): Step[] => normalizeSteps(input)!;

  it("an id-less step never takes an explicit-id stored step by label (item 2)", () => {
    const before = stored([{ id: "deploy-1", label: "Deploy", state: StepState.Done, started_at: "2026-12-02T10:00:00Z", done_at: "2026-12-02T10:05:00Z" }]);
    const built = normalizeSteps(hookStepsInput(before, [{ id: "deploy-1", label: "Deploy", state: StepState.Done }, { label: "Deploy", state: StepState.Active }]), { previous: before })!;
    expect(built.map((step) => step.id)).toEqual(["deploy-1", "Deploy"]);
    expect(built[1]?.started_at).not.toBe("2026-12-02T10:00:00.000Z");
  });

  it("an id-less step still takes a generated-id stored step by label", () => {
    const before = stored([{ label: "Deploy", state: StepState.Active }]);
    const built = normalizeSteps(hookStepsInput(before, [{ label: "Deploy", state: StepState.Done }]), { previous: before })!;
    expect(built.map((step) => step.id)).toEqual(["Deploy"]);
  });

  it("an explicit id that looks generated (phase/build, label build) is matched by id only (item 3)", () => {
    const before = stored([{ id: "phase/build", label: "build", state: StepState.Active }]);
    const built = normalizeSteps(hookStepsInput(before, [{ id: "phase/build2", label: "build", state: StepState.Active }]), { previous: before })!;
    expect(built.map((step) => step.id)).toEqual(["phase/build2"]);
  });

  it("an explicit id containing the hash mark is matched by id only (item 3)", () => {
    const before = stored([{ id: "a~b", label: "Deploy", state: StepState.Active }]);
    const built = normalizeSteps(hookStepsInput(before, [{ id: "other", label: "Deploy", state: StepState.Active }]), { previous: before })!;
    expect(built.map((step) => step.id)).toEqual(["other"]);
  });

  it("the generated mark survives the stored text and a merge (item 3)", () => {
    const before = stored([{ label: "Deploy", state: StepState.Active }, { id: "x", label: "X", state: StepState.Active }]);
    const read = parseStoredSteps(JSON.stringify(before))!;
    expect(read.map((step) => step.generated_id)).toEqual([true, false]);
    const merged = normalizeSteps(hookStepsInput(read, [{ label: "Deploy", state: StepState.Done }]), { previous: read })!;
    expect(merged[0]?.generated_id).toBe(true);
  });
});

describe("review 1 item 1: steps stored before the mark existed", () => {
  const legacy = (steps: unknown[]): Step[] => parseStoredSteps(JSON.stringify(steps))!;
  const base = { state: "active", note: null, started_at: "2026-12-02T10:00:00.000Z", done_at: null, started_source: "stamped", done_source: null, waits_on: null, link: null, compactions: 0, children: [] };

  it("a stored step with no mark whose id is its label still matches an id-less report by label", () => {
    const before = legacy([{ ...base, id: "Deploy", label: "Deploy" }]);
    expect(before[0]?.generated_id).toBeUndefined();
    const built = normalizeSteps(hookStepsInput(before, [{ label: "Deploy", state: StepState.Done }]), { previous: before })!;
    expect(built.map((step) => step.id)).toEqual(["Deploy"]);
    expect(built[0]?.started_at).toBe("2026-12-02T10:00:00.000Z");
  });

  it("a stored step with no mark and an id that is not its label shape is matched by id only", () => {
    const before = legacy([{ ...base, id: "deploy-1", label: "Deploy" }]);
    const built = normalizeSteps(hookStepsInput(before, [{ label: "Deploy", state: StepState.Active }]), { previous: before })!;
    expect(built.map((step) => step.id)).toEqual(["Deploy"]);
  });

  it("a step marked explicit never takes the shape guess, even when its id looks generated", () => {
    const before = legacy([{ ...base, id: "phase/Deploy", label: "Deploy", generated_id: false }]);
    const built = normalizeSteps(hookStepsInput(before, [{ label: "Deploy", state: StepState.Active }]), { previous: before })!;
    expect(built.map((step) => step.id)).toEqual(["Deploy"]);
  });

  it("the same stored step without the mark is matched by the old shape guess", () => {
    const before = legacy([{ ...base, id: "phase/Deploy", label: "Deploy" }]);
    const built = normalizeSteps(hookStepsInput(before, [{ label: "Deploy", state: StepState.Active }]), { previous: before })!;
    expect(built.map((step) => step.id)).toEqual(["phase/Deploy"]);
  });
});

describe("review 1 item 2: a client echoing the ids it read keeps the mark", () => {
  it("a list resent with the ids get_item returned still matches an id-less hook report by label", () => {
    const first = normalizeSteps([{ label: "Deploy", state: StepState.Active }])!;
    const resent = normalizeSteps([{ id: first[0]!.id, label: "Deploy", state: StepState.Active }], { previous: first })!;
    expect(resent[0]?.generated_id).toBe(true);
    const hooked = normalizeSteps(hookStepsInput(resent, [{ label: "Deploy", state: StepState.Done }]), { previous: resent })!;
    expect(hooked.map((step) => step.id)).toEqual(["Deploy"]);
  });

  it("a new explicit id with no stored step stays explicit", () => {
    const built = normalizeSteps([{ id: "mine", label: "Mine", state: StepState.Active }])!;
    expect(built[0]?.generated_id).toBe(false);
  });
});

describe("review 3 item 5: every merge path writes the stored step's own mark", () => {
  const before = normalizeSteps([
    { label: "Deploy", state: StepState.Active },
    { id: "keep", label: "Keep", state: StepState.Active },
    { id: "mirror-task:1", label: "Task", state: StepState.Active },
  ])!;
  const marks = (steps: readonly Step[]) => steps.map((step) => [step.id, step.generated_id]);

  it("a label match (an id-less step) writes the mark of the stored step it took", () => {
    const built = normalizeSteps(hookStepsInput(before, [{ label: "Deploy", state: StepState.Done }]), { previous: before })!;
    expect(marks(built)).toContainEqual(["Deploy", true]);
  });

  it("hook rows echoing stored ids write each stored step's own mark", () => {
    const built = normalizeSteps(hookStepsInput(before, [{ id: "keep", label: "Keep", state: StepState.Done }, { label: "Deploy", state: StepState.Done }]), { previous: before })!;
    expect(marks(built)).toEqual(expect.arrayContaining([["keep", false], ["Deploy", true]]));
  });

  it("task rows keep their stored mark through a hook report", () => {
    const built = normalizeSteps(hookStepsInput(before, [{ id: "mirror-task:1", label: "Task", state: StepState.Done }]), { previous: before })!;
    expect(built.find((step) => step.id === "mirror-task:1")?.generated_id).toBe(before.find((step) => step.id === "mirror-task:1")?.generated_id);
  });
});

describe("review 1 item 6: a check the batch upserted under an ending slice", () => {
  it("stays as the batch left it, so the slice holds it", () => {
    const rows = [{ key: "s1", type: ItemType.Slice, parent_key: null, archived_at: null, status: ItemStatus.Done }];
    const check = { key: "c9", type: ItemType.Check, parent_key: "s1", status: "open" as const } as Pick<SnapshotItem, "key" | "type" | "parent_key" | "status">;
    expect([...slicesHoldingOpenChecks(checksAfterBatch(rows, [check], new Set(["s1"])))]).toEqual(["s1"]);
  });
});

describe("review 1 items 3, 4 and 5: chat threads per session", () => {
  const config = { environmentLabels: {} } as unknown as Parameters<typeof chatThreads>[2];
  const FROM = "2026-12-01T00:00:00.000Z";
  const range = { from: FROM, now: new Date("2026-12-02T00:00:00.000Z") };
  const win = (key: string, start: string, end: string) => ({ key, environment: "Claude chat", start, end });
  const threads = (windows: ReturnType<typeof win>[], points = 6) => chatThreads({ placed: new Map([["Claude chat", points]]) }, windows, config, new Map(), range);
  const total = (list: { points: number }[]) => list.reduce((sum, t) => sum + t.points, 0);

  it("sessions that ended before the range have no thread and take no points (item 3; changed by the redesign: weights are in-range)", () => {
    const list = threads([win("a", "2026-12-01T10:00:00.000Z", "2026-12-01T11:00:00.000Z"), win("b", "2026-11-10T10:00:00.000Z", "2026-11-10T11:00:00.000Z"), win("c", "2026-11-11T10:00:00.000Z", "2026-11-11T11:00:00.000Z")]);
    expect(list.map((t) => t.key)).toEqual(["chat:a"]);
    expect(total(list)).toBeCloseTo(6, 6);
  });

  it("a long pre-range session does not outweigh a short in-range one (review 4 item 1)", () => {
    const list = threads([win("a", "2026-11-20T00:00:00.000Z", "2026-12-01T12:00:00.000Z"), win("b", "2026-12-01T13:00:00.000Z", "2026-12-01T18:00:00.000Z")], 6);
    // in range: a 12 h, b 5 h
    expect(list.find((t) => t.key === "chat:a")?.points).toBeCloseTo((6 * 12) / 17, 6);
    expect(list.find((t) => t.key === "chat:b")?.points).toBeCloseTo((6 * 5) / 17, 6);
  });

  it("a session touching the range only at its edge gets no thread (review 4 item 3)", () => {
    const list = threads([win("a", "2026-12-01T10:00:00.000Z", "2026-12-01T11:00:00.000Z"), win("x", "2026-11-30T20:00:00.000Z", "2026-12-01T00:00:00.000Z"), win("y", "2026-12-02T00:00:00.000Z", "2026-12-02T05:00:00.000Z")]);
    expect(list.map((t) => t.key)).toEqual(["chat:a"]);
    expect(list[0]?.points).toBeCloseTo(6, 6);
  });

  it("a remainder under the floor joins the largest own thread, and the total stays equal (review 4 item 2)", () => {
    const list = threads([win("a", "2026-12-01T10:00:00.000Z", "2026-12-01T11:00:00.000Z"), win("t", "2026-12-01T12:00:00.000Z", "2026-12-01T12:00:24.000Z")], 3);
    expect(list.map((t) => t.key)).toEqual(["chat:a"]);
    expect(list[0]?.points).toBeCloseTo(3, 6);
    expect(list.every((t) => t.points >= 0.05)).toBe(true);
  });

  it("a remainder at or over the floor is its own thread over its folded in-range spans (review 4 items 2 and 4)", () => {
    const list = threads([win("a", "2026-12-01T10:00:00.000Z", "2026-12-01T11:00:00.000Z"), win("t1", "2026-12-01T12:00:00.000Z", "2026-12-01T12:00:24.000Z"), win("t2", "2026-12-01T12:10:00.000Z", "2026-12-01T12:10:24.000Z")]);
    expect(list.map((t) => t.key)).toEqual(["chat:a", "chat-env:Claude chat"]);
    expect(list[1]?.spans.map((s) => s.key)).toEqual(["t1", "t2"]);
    expect(total(list)).toBeCloseTo(6, 6);
  });

  it("when no session is in range the whole range carries the points (review 4 items 4 and 5)", () => {
    const out = threads([win("b", "2026-11-10T10:00:00.000Z", "2026-11-10T11:00:00.000Z")]);
    expect(out).toHaveLength(1);
    expect(out[0]?.points).toBeCloseTo(6, 6);
    expect(out[0]?.spans.map((s) => [s.start, s.end])).toEqual([[FROM, "2026-12-02T00:00:00.000Z"]]);
  });

  it("overlapping sessions split their overlap, and a zero-length session is not listed as a 0-point thread (item 4)", () => {
    const list = threads([win("a", "2026-12-01T10:00:00.000Z", "2026-12-01T11:00:00.000Z"), win("b", "2026-12-01T10:00:00.000Z", "2026-12-01T11:00:00.000Z"), win("z", "2026-12-01T12:00:00.000Z", "2026-12-01T12:00:00.000Z")]);
    expect(list.map((t) => t.key)).toEqual(["chat:a", "chat:b"]);
    expect(list.map((t) => t.points)).toEqual([3, 3]);
  });

  it("an environment with placed points and no session keeps one fallback thread (item 5)", () => {
    const list = threads([]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ key: "chat-env:Claude chat", name: "Claude chat", points: 6 });
    // changed by the redesign: spread over the whole range instead of no span (review 4 item 5)
    expect(list[0]?.spans.map((s) => [s.start, s.end])).toEqual([[FROM, "2026-12-02T00:00:00.000Z"]]);
  });

  it("a share under the floor folds into the remainder thread, not a thread of its own (review 2 item 2)", () => {
    const sessions = Array.from({ length: 40 }, (_, i) => win(`s${String(i).padStart(2, "0")}`, "2026-12-01T10:00:00.000Z", "2026-12-01T11:00:00.000Z"));
    const list = threads(sessions, 0.5);
    expect(list.map((t) => t.key)).toEqual(["chat-env:Claude chat"]);
    expect(total(list)).toBeCloseTo(0.5, 6);
  });

  it("the remainder carries only the spans of the sessions it folds in, and its chart sums to its points (review 3 item 2)", () => {
    const a = win("a", "2026-12-01T10:00:00.000Z", "2026-12-01T11:00:00.000Z");
    const t1 = win("t1", "2026-12-01T12:00:00.000Z", "2026-12-01T12:00:24.000Z");
    const t2 = win("t2", "2026-12-01T12:10:00.000Z", "2026-12-01T12:10:24.000Z");
    const rest = threads([a, t1, t2, win("b", "2026-11-10T10:00:00.000Z", "2026-11-10T11:00:00.000Z")]).find((t) => t.key === "chat-env:Claude chat");
    expect(rest?.spans.map((s) => s.key)).toEqual(["t1", "t2"]);
    const buckets = [0, 1, 2].map((i) => ({ key: `k${i}`, startMs: Date.parse("2026-12-01T00:00:00.000Z") + i * 8 * 3600_000, endMs: Date.parse("2026-12-01T00:00:00.000Z") + (i + 1) * 8 * 3600_000 }));
    const values = spreadOverBuckets(rest?.points ?? 0, rest?.spans ?? [], buckets);
    expect(values.reduce((sum, v) => sum + v, 0)).toBeCloseTo(rest?.points ?? 0, 6);
    // a ran 10:00-11:00 (bucket 1): the points are there, not piled into the newest bucket
    expect(values[1]).toBeCloseTo(rest?.points ?? 0, 6);
    expect(values[2]).toBe(0);
  });

  it("untitled sessions of one environment get different names (review 3 item 3)", () => {
    const list = threads([win("sess-aaaaaa", "2026-12-01T10:00:00.000Z", "2026-12-01T11:00:00.000Z"), win("sess-bbbbbb", "2026-12-01T10:00:00.000Z", "2026-12-01T11:00:00.000Z")]);
    expect(list.map((t) => t.name)).toEqual(["Claude chat aaaaaa", "Claude chat bbbbbb"]);
  });

  it("a session named like the environment never shares a thread key with its remainder (review 2 item 3)", () => {
    const list = threads([win("Claude chat", "2026-12-01T10:00:00.000Z", "2026-12-01T11:00:00.000Z"), win("t1", "2026-12-01T12:00:00.000Z", "2026-12-01T12:00:24.000Z"), win("t2", "2026-12-01T12:10:00.000Z", "2026-12-01T12:10:24.000Z")]);
    expect(list.map((t) => t.key)).toEqual(["chat:Claude chat", "chat-env:Claude chat"]);
  });
});

describe("review 2 item 4: a check upserted with no parent under an ending slice", () => {
  it("ends with its stored parent, so the slice no longer holds it", () => {
    const rows = [
      { key: "s1", type: ItemType.Slice, parent_key: null, archived_at: null, status: ItemStatus.Done },
      { key: "c1", type: ItemType.Check, parent_key: "s1", archived_at: null, status: "open" as const },
    ] as unknown as Parameters<typeof checksAfterBatch>[0];
    const check = { key: "c1", type: ItemType.Check, status: "open" as const } as Pick<SnapshotItem, "key" | "type" | "parent_key" | "status">;
    expect([...slicesHoldingOpenChecks(checksAfterBatch(rows, [check], new Set(["s1"])))]).toEqual([]);
  });
});

describe("review 2 item 6: a client resending a legacy step's id", () => {
  const legacy = (steps: unknown[]): Step[] => parseStoredSteps(JSON.stringify(steps))!;
  const base = { state: "active", note: null, started_at: "2026-12-02T10:00:00.000Z", done_at: null, started_source: "stamped", done_source: null, waits_on: null, link: null, compactions: 0, children: [] };

  it("writes an explicit boolean by the id's shape instead of leaving the mark unset", () => {
    const before = legacy([{ ...base, id: "Build", label: "Build" }, { ...base, id: "custom-1", label: "Other" }]);
    const resent = normalizeSteps([{ id: "Build", label: "Build", state: StepState.Active }, { id: "custom-1", label: "Other", state: StepState.Active }], { previous: before })!;
    expect(resent.map((step) => step.generated_id)).toEqual([true, false]);
  });
});

describe("review 1 item 7: a board body without groups", () => {
  it("builds no Built keys instead of throwing", () => {
    expect([...builtKeys(undefined)]).toEqual([]);
  });
});

