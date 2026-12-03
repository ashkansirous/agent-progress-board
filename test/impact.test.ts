import { describe, expect, it } from "vitest";
import { appliedAtOf, beforeRatesOf, type Fix, type ImpactRun, findingProcessOf, impactOf, pointsOfModels, tokensOfModels } from "../src/domain/impact";
import type { CapCostFit } from "../src/domain/capCost";

const MERGED = "2026-12-01T12:00:00.000Z";
const HOUR = 3_600_000;
const at = (hoursFromMerge: number): string => new Date(Date.parse(MERGED) + hoursFromMerge * HOUR).toISOString();
const run = (hours: number, points: number | null, tokens = 1000, item = "demo-app/session-1"): ImpactRun => ({ item_key: item, ended_at: at(hours), tokens, points, seconds: null });
const NOW = at(14);

describe("impactOf seconds (Slice 72)", () => {
  it("reads the step time per hour before and since, leaving the token result as it was", () => {
    const timed = (hours: number, seconds: number | null): ImpactRun => ({ ...run(hours, null), seconds });
    const impact = impactOf({ merged_at: MERGED, now: NOW, data_start: at(-10), runs: [timed(-5, 3600), timed(-1, 3600), timed(5, 3600)] });
    expect(impact?.seconds.before).toBeCloseTo(720, 9);
    expect(impact?.seconds.since).toBeCloseTo(3600 / 14, 9);
    expect(impactOf({ merged_at: MERGED, now: NOW, data_start: at(-10), runs: [timed(-5, null), timed(5, 10)] })?.seconds.before).toBeNull();
    expect(impact?.tokens.before).toBeCloseTo(200, 9);
  });
});

describe("beforeRatesOf (Slice 72 Decision 8)", () => {
  const runs = [run(-10, 8, 100), run(-100, 8, 200), run(-168.5, 99, 999_999), run(1, 1, 5)];

  it("is the before rate impactOf reads, whatever now is, and has no now of its own", () => {
    const impact = impactOf({ merged_at: MERGED, now: NOW, data_start: null, runs });
    const before = beforeRatesOf({ merged_at: MERGED, data_start: null, runs });
    expect(before).toMatchObject({ has_earlier_runs: true, tokens: impact?.tokens.before, points: impact?.points.before, seconds: impact?.seconds.before });
    expect(before.tokens).toBeCloseTo(300 / 168, 9);
  });

  it("tells no earlier runs from a rate that is not known", () => {
    expect(beforeRatesOf({ merged_at: MERGED, data_start: null, runs: [run(1, 1)] })).toEqual({ has_earlier_runs: false, tokens: null, points: null, seconds: null });
    expect(beforeRatesOf({ merged_at: MERGED, data_start: null, runs: [run(-5, null)] })).toMatchObject({ has_earlier_runs: true, points: null });
  });
});

describe("impactOf", () => {
  it("compares the cost per hour before the merge (7 days) with the cost per hour since", () => {
    const before = [run(-10, 8), run(-100, 8), run(-167, 8)]; // 24 points over 168 hours
    const since = [run(1, 1), run(10, 1)]; // 2 points over 14 hours
    const impact = impactOf({ merged_at: MERGED, now: NOW, data_start: null, runs: [...before, ...since] });
    expect(impact?.points.before).toBeCloseTo(24 / 168);
    expect(impact?.points.since).toBeCloseTo(2 / 14);
    expect(impact?.points.change).toBeCloseTo((2 / 14 - 24 / 168) / (24 / 168));
    expect(impact?.hours_of_data).toBeCloseTo(14);
    expect(impact?.early_read).toBe(true);
    expect(impact?.has_earlier_runs).toBe(true);
  });

  it("reads tokens the same way, and a run before the 7 days or at the merge instant is counted on the right side", () => {
    const runs = [run(-168.5, 0, 999_999), run(-1, 0, 168), run(0, 0, 14)];
    const impact = impactOf({ merged_at: MERGED, now: NOW, data_start: null, runs });
    expect(impact?.tokens.before).toBeCloseTo(1);
    expect(impact?.tokens.since).toBeCloseTo(1);
    expect(impact?.tokens.change).toBeCloseTo(0);
  });

  it("uses less than 7 days when the board's data starts later", () => {
    const impact = impactOf({ merged_at: MERGED, now: NOW, data_start: at(-24), runs: [run(-5, 24)] });
    expect(impact?.points.before).toBeCloseTo(1); // 24 points over 24 hours, not 168
  });

  it("is null before an hour of data since the merge, and not early from 24 hours", () => {
    expect(impactOf({ merged_at: MERGED, now: at(0.99), data_start: null, runs: [run(-1, 1)] })).toBeNull();
    expect(impactOf({ merged_at: MERGED, now: at(1), data_start: null, runs: [run(-1, 1)] })?.early_read).toBe(true);
    expect(impactOf({ merged_at: MERGED, now: at(24), data_start: null, runs: [run(-1, 1)] })?.early_read).toBe(false);
  });

  it("says there are no earlier runs, with no change figure, when none ended before the merge", () => {
    const impact = impactOf({ merged_at: MERGED, now: NOW, data_start: null, runs: [run(2, 1)] });
    expect(impact?.has_earlier_runs).toBe(false);
    expect(impact?.points.before).toBeNull();
    expect(impact?.points.change).toBeNull();
    expect(impact?.points.since).toBeCloseTo(1 / 14);
  });

  it("a run with no known cost leaves the points rate unknown, never 0; tokens still count", () => {
    const impact = impactOf({ merged_at: MERGED, now: NOW, data_start: null, runs: [run(-5, 4), run(2, null, 700)] });
    expect(impact?.points.since).toBeNull();
    expect(impact?.points.change).toBeNull();
    expect(impact?.tokens.since).toBeCloseTo(700 / 14);
  });

  it("no run since the merge has no rate and no change, never down 100%", () => {
    const impact = impactOf({ merged_at: MERGED, now: NOW, data_start: null, runs: [run(-5, 4)] });
    expect(impact?.has_runs_since).toBe(false);
    expect(impact?.points).toMatchObject({ since: null, change: null });
    expect(impact?.tokens).toMatchObject({ since: null, change: null });
  });

  it("a cut read of 'since' divides by the hours from its oldest kept row, not from the merge", () => {
    const impact = impactOf({ merged_at: MERGED, now: NOW, data_start: null, since_start: at(10), runs: [run(-5, 4), run(11, 2), run(12, 2)] });
    expect(impact?.points.since).toBeCloseTo(4 / 4);
    expect(impact?.has_runs_since).toBe(true);
  });

  it("names the item whose runs used the most tokens", () => {
    const runs = [run(-5, 1, 100, "demo-app/session-a"), run(2, 1, 900, "demo-app/session-b"), run(3, 1, 50, "demo-app/session-a")];
    expect(impactOf({ merged_at: MERGED, now: NOW, data_start: null, runs })?.top_item_key).toBe("demo-app/session-b");
    expect(impactOf({ merged_at: MERGED, now: NOW, data_start: null, runs: [] })?.top_item_key).toBeNull();
  });
});

const fix = (key: string, mergedAt: string, ...findings: string[]): Fix => ({ key, merged_at: mergedAt, link: "https://example.com", title: "T", targets: findings.map((finding_key) => ({ finding_key })), reported_at: mergedAt });

describe("appliedAtOf", () => {
  it("is the merge time of the newest stored fix that names the finding, else null", () => {
    const fixes = [fix("a", "2026-11-01T00:00:00.000Z", "demo/finding-x"), fix("b", "2026-11-05T00:00:00.000Z", "demo/finding-x", "demo/finding-y")];
    expect(appliedAtOf(fixes, "demo/finding-x")).toBe("2026-11-05T00:00:00.000Z");
    expect(appliedAtOf(fixes, "demo/finding-y")).toBe("2026-11-05T00:00:00.000Z");
    expect(appliedAtOf(fixes, "demo/finding-z")).toBeNull();
  });
});

describe("findingProcessOf", () => {
  it("reads the process the optimiser wrote on the card", () => {
    expect(findingProcessOf("**Detector:** low-yield · **Process:** slice/review · **Runs:** 12\n**Estimated saving:** x")).toBe("slice/review");
    expect(findingProcessOf("no process here")).toBeNull();
    expect(findingProcessOf(null)).toBeNull();
  });
});

describe("pointsOfModels and tokensOfModels", () => {
  const fit = {
    models: [
      { model: "m-fitted", enough: true, ownCap: null, perToken: { input: 1, cache_write: 2, cache_read: 3, output: 4 } },
      { model: "m-thin", enough: false, ownCap: null, perToken: { input: 1, cache_write: 1, cache_read: 1, output: 1 } },
    ],
    environments: [],
  } as unknown as CapCostFit;
  const used = (model: string) => ({ model, input_tokens: 1, cache_write_tokens: 1, cache_read_tokens: 1, output_tokens: 1 });

  it("prices each kind by the model's weights", () => {
    expect(pointsOfModels([used("m-fitted")], fit)).toBe(10);
    expect(tokensOfModels([used("m-fitted"), used("m-thin")])).toBe(8);
  });

  it("is null for a model with no fitted weight and when no estimate is ready", () => {
    expect(pointsOfModels([used("m-fitted"), used("m-thin")], fit)).toBeNull();
    expect(pointsOfModels([used("m-unknown")], fit)).toBeNull();
    expect(pointsOfModels([used("m-fitted")], null)).toBeNull();
  });

  it("is early while the before window holds under 24 hours of data, even when 24 hours have passed since the merge (Slice 75)", () => {
    const young = impactOf({ merged_at: MERGED, now: at(30), data_start: at(-3), runs: [run(-2, 1), run(5, 1)] });
    expect(young?.early_read).toBe(true);
    const full = impactOf({ merged_at: MERGED, now: at(30), data_start: null, runs: [run(-2, 1), run(5, 1)] });
    expect(full?.early_read).toBe(false);
  });
});
