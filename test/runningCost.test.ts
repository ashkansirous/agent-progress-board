import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { boardResponse } from "../src/api/board";
import type { BoardItemDto, BoardResponse } from "../src/api/boardDto";
import { type BudgetsConfig, parseConfig } from "../src/config";
import { breachOf } from "../src/domain/budgets";
import { runningCostOf, validRunningCost } from "../src/domain/stepRuns";
import { normalizeSteps } from "../src/domain/steps";
import { type StepInput, StepState, TimeSource } from "../src/domain/stepTypes";
import { D1ItemRepository } from "../src/infrastructure/d1Repository";
import { callTool, countRows, resetBoard } from "./helpers";
import { storedStep } from "./stepFixtures";

const NOW = new Date("2026-12-02T12:00:00.000Z");
const BUDGETS: BudgetsConfig = { defaultPeakContext: 150_000, processes: { "build/run-tests": { tokens: 1000, minutes: 60 } } };
const model = { model: "model-a", input_tokens: 10, cache_read_tokens: 20, cache_write_tokens: 30, output_tokens: 40 };
const cost = (peak: number, seq = 1, compactions = 0) => ({ models: [model], peak_context: peak, compactions, seq });

describe("a running step's cost (Slice 62)", () => {
  it("sums the tokens of a valid cost and drops one that would not be a stored row (no seq)", () => {
    expect(runningCostOf(cost(500))).toEqual({ total_tokens: 100, peak_context: 500, compactions: 0, seq: 1 });
    expect(runningCostOf({ models: [model], peak_context: 5, compactions: 0 })).toBeNull();
    expect(runningCostOf("nope")).toBeNull();
    expect(validRunningCost({ total_tokens: 1, peak_context: 2, compactions: 3 })).toEqual({ total_tokens: 1, peak_context: 2, compactions: 3 });
    expect(validRunningCost({ total_tokens: -1, peak_context: 2, compactions: 3 })).toBeNull();
  });

  const runningInput = (extra: Partial<StepInput> = {}): StepInput[] => [{ id: "s", label: "Run tests", state: StepState.Active, process: "build/run-tests", ...extra }];

  it("keeps it on an active step, replaces it by each report, keeps it when a report sends none, and drops it when the step leaves active", () => {
    const first = normalizeSteps(runningInput({ cost: cost(500) }))!;
    expect(first[0]!.running_cost).toEqual({ total_tokens: 100, peak_context: 500, compactions: 0, seq: 1 });
    const second = normalizeSteps(runningInput({ cost: cost(900, 2, 1) }), { previous: first })!;
    expect(second[0]!.running_cost).toEqual({ total_tokens: 100, peak_context: 900, compactions: 1, seq: 2 });
    // a retried older report (lower seq) does not overwrite the newer cost (finding 2)
    expect(normalizeSteps(runningInput({ cost: cost(90, 1) }), { previous: second })![0]!.running_cost).toEqual(second[0]!.running_cost);
    expect(normalizeSteps(runningInput(), { previous: second })![0]!.running_cost).toEqual(second[0]!.running_cost);
    expect(normalizeSteps(runningInput({ cost: { junk: true } }), { previous: second })![0]!.running_cost).toEqual(second[0]!.running_cost);
    for (const state of [StepState.Done, StepState.Pending, StepState.Blocked]) {
      expect(normalizeSteps(runningInput({ state, cost: cost(900) }), { previous: second })![0]!.running_cost).toBeUndefined();
    }
    const reopened = normalizeSteps(runningInput(), { previous: normalizeSteps(runningInput({ state: StepState.Done }), { previous: second })! })!;
    expect(reopened[0]!.running_cost).toBeUndefined();
  });
});

describe("a running step's breach (Slice 62)", () => {
  const running = (running_cost?: { total_tokens: number; peak_context: number; compactions: number }) =>
    storedStep("Run tests", StepState.Active, { started_at: "2026-12-02T11:59:00.000Z", started_source: TimeSource.Reported, process: "build/run-tests", running_cost });

  it("flags peak context, then tokens, from the running cost on a live card, and says whether it compacted", () => {
    expect(breachOf(running({ total_tokens: 5, peak_context: 160_000, compactions: 0 }), BUDGETS, NOW)).toEqual({ kind: "context", used: 160_000, budget: 150_000, compacted: false });
    expect(breachOf(running({ total_tokens: 5, peak_context: 160_000, compactions: 2 }), BUDGETS, NOW)).toMatchObject({ kind: "context", compacted: true });
    expect(breachOf(running({ total_tokens: 5000, peak_context: 10, compactions: 0 }), BUDGETS, NOW)).toEqual({ kind: "tokens", used: 5000, budget: 1000, compacted: false });
  });

  it("flags nothing within budget, with no running cost, or on a card that is not live; time still applies", () => {
    expect(breachOf(running({ total_tokens: 5, peak_context: 10, compactions: 0 }), BUDGETS, NOW)).toBeNull();
    expect(breachOf(running(), BUDGETS, NOW)).toBeNull();
    expect(breachOf(running({ total_tokens: 5, peak_context: 160_000, compactions: 0 }), BUDGETS, NOW, false)).toBeNull();
    const slow = { ...running({ total_tokens: 5, peak_context: 10, compactions: 0 }), started_at: "2026-12-02T10:00:00.000Z" };
    expect(breachOf(slow, BUDGETS, NOW)).toMatchObject({ kind: "time" });
  });

  it("reads the running cost's compactions on a live card only; else the hook's count", () => {
    const slow = { ...running({ total_tokens: 5, peak_context: 10, compactions: 2 }), started_at: "2026-12-02T10:00:00.000Z", compactions: 0 };
    expect(breachOf(slow, BUDGETS, NOW)).toMatchObject({ kind: "time", compacted: true });
    const hooked = { ...slow, running_cost: undefined, compactions: 3 };
    expect(breachOf(hooked, BUDGETS, NOW)).toMatchObject({ kind: "time", compacted: true });
    expect(breachOf({ ...hooked, compactions: 0 }, BUDGETS, NOW)).toMatchObject({ kind: "time", compacted: false });
  });

  it("takes the larger of the running cost's and the hook's count (running 0, hook 3 is compacted); a non-live card ignores the running cost", () => {
    const slow = { ...running({ total_tokens: 5, peak_context: 10, compactions: 0 }), started_at: "2026-12-02T10:00:00.000Z", compactions: 3 };
    expect(breachOf(slow, BUDGETS, NOW)).toMatchObject({ kind: "time", compacted: true });
    const runningOnly = { ...running({ total_tokens: 5, peak_context: 10, compactions: 2 }), started_at: "2026-12-02T10:00:00.000Z", compactions: 0 };
    expect(breachOf(runningOnly, BUDGETS, NOW)).toMatchObject({ kind: "time", compacted: true });
    // a non-live card's active step has no breach at all, so its running cost is never read
    expect(breachOf(runningOnly, BUDGETS, NOW, false)).toBeNull();
  });

  it("applies the same count to a context or tokens breach when the two counts differ", () => {
    const hookHigh = { ...running({ total_tokens: 5, peak_context: 160_000, compactions: 0 }), compactions: 3 };
    expect(breachOf(hookHigh, BUDGETS, NOW)).toMatchObject({ kind: "context", compacted: true });
    const runningHigh = { ...running({ total_tokens: 5000, peak_context: 10, compactions: 2 }), compactions: 0 };
    expect(breachOf(runningHigh, BUDGETS, NOW)).toMatchObject({ kind: "tokens", compacted: true });
    const tokensHookHigh = { ...running({ total_tokens: 5000, peak_context: 10, compactions: 1 }), compactions: 4 };
    expect(breachOf(tokensHookHigh, BUDGETS, NOW)).toMatchObject({ kind: "tokens", compacted: true });
  });

  it("ignores a running cost once the step is done (the finished run owns the cost)", () => {
    const done = { ...running({ total_tokens: 5, peak_context: 160_000, compactions: 0 }), state: StepState.Done };
    expect(breachOf(done, BUDGETS, NOW)).toBeNull();
  });
});

describe("a running step's cost through the board (Slice 62)", () => {
  const TASK = "demo-app/task-running-cost";
  const config = parseConfig(JSON.stringify({ budgets: { processes: { "build/run-tests": { tokens: 1000 } } } }));

  beforeEach(resetBoard);

  async function itemOf(): Promise<BoardItemDto> {
    const response = await boardResponse(new D1ItemRepository(env.DB), config, { now: () => new Date() });
    const found = ((await response.json()) as BoardResponse).items.find((item) => item.key === TASK);
    if (!found) throw new Error("no task on the board");
    return found;
  }

  const report = (step: Record<string, unknown>) =>
    callTool("report_progress", { key: TASK, project: "demo-app", type: "unplanned", title: "Running cost", status: "in_progress", steps: [{ id: "tests", label: "Run tests", process: "build/run-tests", ...step }] });

  it("shows the breach of an active step at read, stores no run row, and drops it when the step ends", async () => {
    await report({ state: "active", cost: { models: [{ ...model, input_tokens: 5000 }], peak_context: 100, compactions: 0, seq: 1, writer: "w" } });
    expect((await itemOf()).steps![0]!.breach).toEqual({ kind: "tokens", used: 5090, budget: 1000, compacted: false });
    expect(await countRows("step_runs")).toBe(0);
    await report({ state: "active" });
    expect((await itemOf()).steps![0]!.breach).toMatchObject({ kind: "tokens" });
    await report({ state: "done" });
    const done = (await itemOf()).steps![0]!;
    expect(done.breach).toBeUndefined();
    const stored = await env.DB.prepare("SELECT steps FROM items WHERE key = ?").bind(TASK).first<{ steps: string }>();
    expect(stored!.steps).not.toContain("running_cost");
    expect(stored!.steps).not.toContain("breach");
  });
});
