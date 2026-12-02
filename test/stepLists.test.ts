import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { normalizeSteps } from "../src/domain/steps";
import { StepState } from "../src/domain/stepTypes";
import { STEP_LISTS_SINCE } from "../src/infrastructure/d1Repository";

describe("the step-list read's index (Slice 60)", () => {
  it("plans: STEP_LISTS_SINCE seeks idx_items_updated_at by the since time", async () => {
    const { results } = await env.DB.prepare(`EXPLAIN QUERY PLAN ${STEP_LISTS_SINCE}`).bind("2026-01-01T00:00:00.000Z", null, 1001).all<{ detail: string }>();
    const lines = results.map((row) => row.detail);
    expect(lines.join("\n")).toMatch(/idx_items_updated_at/);
    expect(lines.filter((line) => line.startsWith("SCAN items"))).toEqual([]);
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
