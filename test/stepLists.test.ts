import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { normalizeSteps } from "../src/domain/steps";
import { StepState } from "../src/domain/stepTypes";
import { STEP_LISTS_SINCE } from "../src/infrastructure/d1Repository";

describe("the step-list read's index (Slice 60)", () => {
  it("plans: STEP_LISTS_SINCE seeks idx_items_steps_updated by the since time", async () => {
    const { results } = await env.DB.prepare(`EXPLAIN QUERY PLAN ${STEP_LISTS_SINCE}`).bind("2026-01-01T00:00:00.000Z", null, 1001).all<{ detail: string }>();
    const lines = results.map((row) => row.detail);
    expect(lines.join("\n")).toMatch(/SEARCH items USING INDEX idx_items_steps_updated \(updated_at>/);
  });

  it("Slice 77: the unread full index idx_items_updated_at is gone", async () => {
    const index = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_items_updated_at'").first();
    expect(index).toBeNull();
  });
});

describe("counts after a report (Slice 60 Decision 2)", () => {
  const step = (counts?: Record<string, number> | null) => ({ label: "A", state: StepState.Done, ...(counts === undefined ? {} : { counts }) });
  const stored = normalizeSteps([step({ files: 3 })]) ?? [];
  const countsOf = (given?: Record<string, number> | null) => normalizeSteps([{ ...step(given), id: stored[0]?.id }], { previous: stored })?.[0]?.counts;

  it("keeps the stored counts for {} and for absent, and clears them only for null", () => {
    expect(countsOf({})).toEqual({ files: 3 });
    expect(countsOf(undefined)).toEqual({ files: 3 });
    expect(countsOf(null)).toBeUndefined();
    expect(countsOf({ files: 5 })).toEqual({ files: 5 });
  });
});
