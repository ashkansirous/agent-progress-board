import { beforeEach, describe, expect, it } from "vitest";
import { MAX_STEPS, normalizeSteps, parseStoredSteps } from "../src/domain/steps";
import { type Step, type StepInput, StepState } from "../src/domain/stepTypes";
import { checkReport, type ReportInput } from "../src/domain/upsert";
import { callTool, resetBoard } from "./helpers";

beforeEach(resetBoard);

const NOW = "2026-12-27T10:00:00.000Z";
const LATER = "2026-12-27T10:30:00.000Z";

const leaf = (id: string, state: StepState = StepState.Done): StepInput => ({ id, label: id, state });
const REPORT = { key: "demo-app/session-1", project: "demo-app", title: "Session" } as unknown as ReportInput;

/** The steps a report stores, given the stored ones (the full report path: checkReport). */
function store(existing: Step[] | null, report: Partial<ReportInput>, now = NOW): Step[] {
  return checkReport({ ...REPORT, ...report }, { steps: existing }, now).steps as unknown as Step[];
}

const find = (steps: readonly Step[], id: string): Step | undefined => {
  for (const step of steps) {
    if (step.id === id) return step;
    const below = find(step.children, id);
    if (below) return below;
  }
  return undefined;
};
const ids = (steps: readonly Step[]): string[] => steps.map((step) => step.id);

/** A session step "brief" with a hook-owned helper row (and its child) and one of the session's own children. */
function sessionWithHelper(): Step[] {
  return normalizeSteps(
    [{ id: "brief", label: "Brief", state: StepState.Active, children: [leaf("own-a"), { id: "agent-h1", label: "Helper", state: StepState.Active, children: [leaf("h1-step", StepState.Active)] }] }],
    { now: NOW },
  )!;
}

describe("a helper's rows survive other reports (Slice 96)", () => {
  it("an under_step report on a session step keeps a sibling agent row and its children", () => {
    const stored = sessionWithHelper();
    const next = store(stored, { under_step: "brief", steps: [leaf("own-b", StepState.Active)] }, LATER);
    const brief = find(next, "brief")!;
    expect(ids(brief.children)).toEqual(["own-b", "agent-h1"]);
    expect(ids(find(next, "agent-h1")!.children)).toEqual(["h1-step"]);
  });

  it("a whole-list report that sends the step with other children keeps the agent row", () => {
    const stored = sessionWithHelper();
    const next = store(stored, { steps: [{ id: "brief", label: "Brief", state: StepState.Active, children: [leaf("own-c", StepState.Active)] }] }, LATER);
    expect(ids(find(next, "brief")!.children)).toEqual(["own-c", "agent-h1"]);
    expect(ids(find(next, "agent-h1")!.children)).toEqual(["h1-step"]);
  });

  it("rows written through under_step are marked, and the mark is read back from the stored text", () => {
    const stored = sessionWithHelper();
    const next = store(stored, { under_step: "brief", steps: [{ ...leaf("w1"), children: [leaf("w1-a")] }] }, LATER);
    expect(find(next, "w1")!.helper).toBe(true);
    expect(find(next, "w1-a")!.helper).toBe(true);
    expect(find(next, "own-a")).toBeUndefined();
    const back = parseStoredSteps(JSON.stringify(next))!;
    expect(find(back, "w1")!.helper).toBe(true);
    expect(find(back, "brief")!.helper).toBeUndefined();
  });

  it("a mark a client sends is not kept, and one through under_step comes back from the tool marked", async () => {
    const key = "demo-app/session-mark";
    const base = { key, project: "demo-app", type: "slice", title: "Session", status: "in_progress" };
    await callTool("report_progress", { ...base, steps: [{ id: "brief", label: "Brief", state: "active", children: [{ id: "x", label: "X", state: "done", helper: true }] }] });
    await callTool("report_progress", { key, under_step: "brief", steps: [{ id: "y", label: "Y", state: "done" }] });
    const got = (await callTool("get_item", { key })).data as { steps: { id: string; children: { id: string; helper?: boolean }[] }[] };
    expect(got.steps[0]!.children).toEqual([expect.objectContaining({ id: "y" })]);
    await callTool("report_progress", { key, steps: [{ id: "brief", label: "Brief", state: "active", children: [{ id: "x", label: "X", state: "done", helper: true }] }] });
    const again = (await callTool("get_item", { key })).data as { steps: { children: { id: string }[] }[] };
    // `y` is kept as a helper's row, so `x` (sent with a client mark) is an ordinary row listed first; `x` carries no mark of its own
    expect(again.steps[0]!.children.map((child) => child.id)).toEqual(["x", "y"]);
    await callTool("report_progress", { key, steps: [{ id: "brief", label: "Brief", state: "active", children: [] }] });
    const last = (await callTool("get_item", { key })).data as { steps: { children: { id: string }[] }[] };
    expect(last.steps[0]!.children.map((child) => child.id)).toEqual(["y"]);
  });

  it("a whole-list session report keeps a marked row, under the step when it is still listed", () => {
    const marked = store(sessionWithHelper(), { under_step: "brief", steps: [leaf("w1", StepState.Active)] }, LATER);
    const next = store(marked, { steps: [{ id: "brief", label: "Brief", state: StepState.Active, children: [leaf("own-z", StepState.Active)] }] }, LATER);
    expect(ids(find(next, "brief")!.children)).toEqual(["own-z", "w1", "agent-h1"]); // after the rows sent, in stored order
  });

  it("the same through a hook report", () => {
    const marked = store(sessionWithHelper(), { under_step: "brief", steps: [leaf("w1", StepState.Active)] }, LATER);
    const next = store(marked, { source: "hook", steps: [{ id: "brief", label: "Brief", state: StepState.Active, children: [leaf("own-z", StepState.Active)] }] }, LATER);
    expect(find(next, "w1")).toBeDefined();
    expect(find(next, "brief")!.children.map((child) => child.id)).toContain("w1");
    expect(find(next, "agent-h1")).toBeUndefined(); // the hook no longer sends it
  });

  it("an id-less step with the label of a stored marked row is that row, not a second one (plain and hook path)", () => {
    const marked = store(sessionWithHelper(), { under_step: "brief", steps: [{ label: "Review", state: StepState.Active }] }, LATER);
    const sent = [{ id: "brief", label: "Brief", state: StepState.Active, children: [{ label: "Review", state: StepState.Done }] }];
    for (const source of [undefined, "hook"]) {
      const next = store(marked, { steps: sent, ...(source ? { source } : {}) }, LATER);
      expect(find(next, "brief")!.children.filter((child) => child.label === "Review")).toHaveLength(1);
    }
  });

  it("a marked row whose parent step is dropped moves to the closest kept ancestor", () => {
    const base = normalizeSteps([{ id: "top", label: "Top", state: StepState.Active, children: [leaf("mid", StepState.Active)] }, leaf("other", StepState.Pending)], { now: NOW })!;
    const marked = store(base, { under_step: "mid", steps: [leaf("w2", StepState.Active)] }, LATER);
    const plain = store(marked, { steps: [{ id: "top", label: "Top", state: StepState.Active, children: [] }] }, LATER);
    expect(ids(plain)).toEqual(["top"]);
    expect(ids(find(plain, "top")!.children)).toEqual(["w2"]);
    const hooked = store(marked, { source: "hook", steps: [{ id: "top", label: "Top", state: StepState.Active, children: [leaf("new", StepState.Active)] }] }, LATER);
    expect(ids(find(hooked, "top")!.children)).toEqual(["new", "w2"]);
  });

  it("an agent row under a dropped step moves up to the closest kept ancestor", () => {
    const base = normalizeSteps([{ id: "top", label: "Top", state: StepState.Active, children: [{ id: "mid", label: "Mid", state: StepState.Active, children: [{ id: "agent-h2", label: "H2", state: StepState.Active }] }] }], { now: NOW })!;
    const next = store(base, { steps: [{ id: "top", label: "Top", state: StepState.Active, children: [leaf("only", StepState.Active)] }] }, LATER);
    expect(ids(find(next, "top")!.children)).toEqual(["only", "agent-h2"]);
  });
});

describe("what still drops (Slice 96)", () => {
  it("a session's own step the report does not list is dropped", () => {
    const stored = sessionWithHelper();
    const next = store(stored, { steps: [{ id: "brief", label: "Brief", state: StepState.Active, children: [leaf("own-b", StepState.Active)] }] }, LATER);
    expect(find(next, "own-a")).toBeUndefined();
  });

  it("a helper's second under_step list replaces its first; [] clears them and keeps agent rows", () => {
    const first = store(sessionWithHelper(), { under_step: "brief", steps: [leaf("w1", StepState.Active)] }, LATER);
    const second = store(first, { under_step: "brief", steps: [leaf("w2", StepState.Active)] }, LATER);
    expect(ids(find(second, "brief")!.children)).toEqual(["w2", "agent-h1"]);
    const cleared = store(second, { under_step: "brief", steps: [] }, LATER);
    expect(ids(find(cleared, "brief")!.children)).toEqual(["agent-h1"]);
  });

  it("an agent row a hook report no longer sends is dropped", () => {
    const next = store(sessionWithHelper(), { source: "hook", steps: [{ id: "brief", label: "Brief", state: StepState.Active, children: [leaf("own-a")] }] }, LATER);
    expect(find(next, "agent-h1")).toBeUndefined();
  });
});

describe("kept rows never refuse a report (Slice 96)", () => {
  it("over the step limit because of kept rows, the oldest finished kept rows are trimmed", () => {
    const rows: StepInput[] = Array.from({ length: 150 }, (_, index) => ({ ...leaf(`w${index}`), done_at: `2026-12-27T09:${String(Math.floor(index / 60)).padStart(2, "0")}:${String(index % 60).padStart(2, "0")}.000Z`, started_at: "2026-12-27T08:00:00.000Z" }));
    const base = normalizeSteps([{ id: "brief", label: "Brief", state: StepState.Active, children: [leaf("own-a", StepState.Active)] }], { now: NOW })!;
    const marked = store(base, { under_step: "brief", steps: rows }, LATER);
    expect(marked.length).toBe(1);
    const own: StepInput[] = Array.from({ length: MAX_STEPS - 5 }, (_, index) => leaf(`s${index}`, StepState.Pending));
    const next = store(marked, { steps: [{ id: "brief", label: "Brief", state: StepState.Active, children: own }] }, LATER);
    const all: string[] = [];
    const walk = (level: readonly Step[]): void => level.forEach((step) => (all.push(step.id), walk(step.children)));
    walk(next);
    expect(all.length).toBeLessThanOrEqual(MAX_STEPS);
    expect(all).toContain("s0");
    expect(all).toContain("w149"); // newest finished kept row stays, oldest go first
    expect(all).not.toContain("w0");
  });
});
