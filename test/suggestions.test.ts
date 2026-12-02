import { env } from "cloudflare:test";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error The plugin's report writer is plain JavaScript with no type declarations.
import { reportKey as pluginReportKey, SUGGESTIONS_FENCE as pluginFence, suggestionsBlock as pluginBlock } from "../plugin/scripts/optimiser/report.mjs";
// @ts-expect-error The plugin's detectors are plain JavaScript with no type declarations.
import { DETECTORS as pluginDetectors } from "../plugin/scripts/optimiser/detectors.mjs";
// @ts-expect-error Vite's ?raw import has no type declaration in this project's tsconfig.
import columnText from "../web/src/SuggestionsColumn.tsx?raw";
import { ACCESS_JWT_HEADER, type AccessKeys } from "../src/api/access";
import type { ConsumptionResponse } from "../src/api/consumptionDto";
import { route, type RouterEnv } from "../src/api/router";
import { reportProgress } from "../src/application/board";
import { APPLIED_WINDOW_DAYS, reportFix } from "../src/application/fixes";
import { readSuggestions } from "../src/application/suggestions";
import { EARLY_READ_HOURS, type Impact, pointsOfModels, tokensOfModels } from "../src/domain/impact";
import { type Costing, reportCap, reportUsage } from "../src/application/usage";
import { type CapCostFit, FitMode, HowSure } from "../src/domain/capCost";
import { ItemStatus, ItemType } from "../src/domain/item";
import {
  appliedOf,
  NoPrediction,
  SavingUnit,
  savingUnitOf,
  type Savings,
  reportWeekOf,
  topEvidenceKey,
  pointsOfSuggestion,
  REPORT_KEY_MARK,
  SpreadUnit,
  SUGGESTIONS_FENCE,
  type Suggestion,
  type SuggestionCard,
  SuggestionSure,
  suggestionsInDetails,
  suggestionsOf as suggestionsAt,
  OPEN_FINDING_STATUSES,
  REPORT_MAX_AGE_DAYS,
} from "../src/domain/suggestions";
import { D1ItemRepository } from "../src/infrastructure/d1Repository";
import { resetBoard } from "./helpers";

const TEAM = "https://team.cloudflareaccess.com";
const AUD = "test-aud-tag";
const KEY_ID = "test-key";
const NOW = new Date("2026-11-16T12:00:00.000Z");
const MS_PER_HOUR = 3_600_000;
const START = Date.parse("2026-11-12T00:00:00.000Z");
const MILLION = 1_000_000;
const POINTS_PER_MILLION = 2.5;
const PLAN = "plan-a";

const weights = (perMillion: number) => ({ input: perMillion / MILLION, cache_write: perMillion / MILLION, cache_read: perMillion / MILLION, output: perMillion / MILLION });

function modelFit(model: string, perMillion: number, enough = true): CapCostFit["models"][number] {
  return { model, mode: FitMode.OneWeight, enough, ownCap: null, perToken: weights(perMillion), priceFactor: null, stretches: 10, finerAt: 5, howSure: HowSure.Sure };
}

const fit = (...models: CapCostFit["models"]): CapCostFit => ({ models, environments: [], stretches: [], residuals: [], leftoverShare: 0, untrackedPerDay: 0, priceAnchored: false });

function suggestion(over: Partial<Suggestion> = {}): Suggestion {
  return {
    detector: "duplicate",
    process: "lint/run",
    title: "lint/run: the same step done again",
    runs: 3,
    evidence: [{ item_key: "demo-app/x", label: "Lint", seconds: 60, tokens: 1000 }],
    finding_key: "demo-app/finding-duplicate-abc",
    tokens_per_week: MILLION,
    by_model: [{ model: "m-large", input: MILLION, cache_write: 0, cache_read: 0, output: 0 }],
    seconds_per_week: 120,
    spread: { unit: SpreadUnit.Tokens, low: MILLION / 2, high: 2 * MILLION, mean: MILLION },
    how_sure: SuggestionSure.Fairly,
    proposal: "Do it once.",
    cheaper_model: null,
    ...over,
  };
}

const suggestionsOf = (cards: SuggestionCard[]): Suggestion[] => suggestionsAt(cards, NOW);

const block = (suggestions: Suggestion[], dropped = 0): string => `Report text\n\n\`\`\`${SUGGESTIONS_FENCE}\n${JSON.stringify({ version: 1, dropped, suggestions })}\n\`\`\``;

function card(over: Partial<SuggestionCard>): SuggestionCard {
  return { key: "demo-app/optimiser-report-2026-W46", project: "demo-app", type: ItemType.Unplanned, status: ItemStatus.Done, details_md: null, created_at: "2026-11-16T00:00:00.000Z", ...over };
}

describe("pointsOfSuggestion", () => {
  it("prices the tokens by model and kind with the fit, spread scaled the same way", () => {
    const result = pointsOfSuggestion(suggestion(), fit(modelFit("m-large", POINTS_PER_MILLION)), null);
    expect(result.points).toBeCloseTo(2.5, 9);
    expect(result.spread?.low).toBeCloseTo(1.25, 9);
    expect(result.spread?.high).toBeCloseTo(5, 9);
  });

  it("gives a dash (null) for a model with no weight, one that is not enough, or no fit", () => {
    const unknown = suggestion({ by_model: [{ model: "m-large", input: MILLION, cache_write: 0, cache_read: 0, output: 0 }, { model: "m-new", input: 1, cache_write: 0, cache_read: 0, output: 0 }] });
    expect(pointsOfSuggestion(unknown, fit(modelFit("m-large", 2.5)), null).points).toBeNull();
    expect(pointsOfSuggestion(suggestion(), fit(modelFit("m-large", 2.5, false)), null).points).toBeNull();
    expect(pointsOfSuggestion(suggestion(), null, null)).toEqual({ points: null, spread: null });
  });

  it("gives a dash for a time-only suggestion and for a seconds spread", () => {
    const timeOnly = suggestion({ tokens_per_week: null, by_model: [], spread: { unit: SpreadUnit.Seconds, low: 1, high: 2, mean: 1.5 } });
    expect(pointsOfSuggestion(timeOnly, fit(modelFit("m-large", 2.5)), null)).toEqual({ points: null, spread: null });
    const noTokenSpread = suggestion({ spread: { unit: SpreadUnit.Seconds, low: 1, high: 2, mean: 1.5 } });
    expect(pointsOfSuggestion(noTokenSpread, fit(modelFit("m-large", 2.5)), null).spread).toBeNull();
  });

  it("a big-model suggestion is the points at the current model minus the points at the cheaper model", () => {
    const big = suggestion({ detector: "big-model", tokens_per_week: null, cheaper_model: "m-small" });
    const result = pointsOfSuggestion(big, fit(modelFit("m-large", 2.5), modelFit("m-small", 0.5)), null);
    expect(result.points).toBeCloseTo(2, 9);
  });

  it("a suggestion with no tokens and no cheaper model is a dash, whatever its models list", () => {
    expect(pointsOfSuggestion(suggestion({ tokens_per_week: null, cheaper_model: null }), fit(modelFit("m-large", 2.5)), null).points).toBeNull();
  });

  it("a big-model suggestion with no cheaper model, or one with no weight, is a dash", () => {
    const base = { detector: "big-model", tokens_per_week: null };
    expect(pointsOfSuggestion(suggestion({ ...base, cheaper_model: null }), fit(modelFit("m-large", 2.5)), null).points).toBeNull();
    expect(pointsOfSuggestion(suggestion({ ...base, cheaper_model: "m-small" }), fit(modelFit("m-large", 2.5)), null).points).toBeNull();
    expect(pointsOfSuggestion(suggestion({ ...base, cheaper_model: "m-small" }), fit(modelFit("m-small", 0.5)), null).points).toBeNull();
  });
});

describe("suggestionsOf", () => {
  const one = suggestion();
  const other = suggestion({ process: "format/files", tokens_per_week: 5, finding_key: "demo-app/finding-big-model-def" });

  it("reads the block of a report card, ranked by tokens per week", () => {
    const list = suggestionsOf([card({ details_md: block([other, one]) })]);
    expect(list.map((s) => s.process)).toEqual(["lint/run", "format/files"]);
  });

  it("a block that does not parse, or has no block, gives an empty list and never an error", () => {
    expect(suggestionsInDetails("```suggestions-json\n{not json\n```")).toEqual([]);
    expect(suggestionsInDetails("```suggestions-json\n{\"suggestions\":\"nope\"}\n```")).toEqual([]);
    expect(suggestionsInDetails("no block")).toEqual([]);
    expect(suggestionsInDetails(null)).toEqual([]);
    expect(suggestionsOf([card({ details_md: "```suggestions-json\n[[[\n```" })])).toEqual([]);
  });

  it("an entry missing its detector, process or key is left out, the rest is kept", () => {
    const text = `\`\`\`${SUGGESTIONS_FENCE}\n${JSON.stringify({ suggestions: [{ process: "x" }, one] })}\n\`\`\``;
    expect(suggestionsInDetails(text)).toHaveLength(1);
  });

  it("the report and the finding cards give the same list", () => {
    const fromReport = suggestionsOf([card({ details_md: block([one, other]) })]);
    const findings = [one, other].map((s, index) => card({ key: `demo-app/finding-${index}`, type: ItemType.Finding, status: ItemStatus.Open, details_md: block([s]) }));
    expect(suggestionsOf(findings)).toEqual(fromReport);
  });

  it("finding cards that carry the block win over the report; a finding card without one does not hide the report", () => {
    const finding = card({ key: "demo-app/finding-1", type: ItemType.Finding, status: ItemStatus.Open, details_md: block([other]) });
    const report = card({ details_md: block([one]) });
    expect(suggestionsOf([report, finding]).map((s) => s.process)).toEqual(["format/files"]);
    const plain = card({ key: "demo-app/finding-2", type: ItemType.Finding, status: ItemStatus.Open, details_md: "no block here" });
    expect(suggestionsOf([report, plain]).map((s) => s.process)).toEqual(["lint/run"]);
    const closed = card({ key: "demo-app/finding-3", type: ItemType.Finding, status: ItemStatus.Done, details_md: block([other]) });
    expect(suggestionsOf([report, closed]).map((s) => s.process)).toEqual(["lint/run"]);
  });

  it("a stale finding card supplies nothing and does not hide the report", () => {
    const stale = card({ key: "demo-app/finding-4", type: ItemType.Finding, status: ItemStatus.Stale, details_md: block([other]) });
    expect(suggestionsOf([card({ details_md: block([one]) }), stale]).map((s) => s.process)).toEqual(["lint/run"]);
  });

  it("the source is chosen per project: a project's finding cards do not hide another project's report", () => {
    const finding = card({ key: "demo-app/finding-1", type: ItemType.Finding, status: ItemStatus.Open, details_md: block([other]) });
    const otherReport = card({ key: "second-app/optimiser-report-2026-W46", project: "second-app", details_md: block([one]) });
    const sameProjectReport = card({ details_md: block([suggestion({ process: "hidden/one" })]) });
    expect(suggestionsOf([finding, otherReport, sameProjectReport]).map((s) => s.process).sort()).toEqual(["format/files", "lint/run"]);
  });

  it("gives every detector id the plugin writes a name on the page, and no key for an id the plugin does not write", () => {
    const table = /const DETECTOR_KEYS[^{]*\{([\s\S]*?)\n\};/.exec(columnText)?.[1] ?? "";
    const pageIds = [...table.matchAll(/^\s*"?([a-z-]+)"?:\s*"sugDetector_/gm)].map((match) => match[1]);
    expect(pageIds.sort()).toEqual(Object.values(pluginDetectors as Record<string, string>).sort());
  });

  it("holds the plugin's report key and fence equal to the board's", () => {
    const text = pluginBlock([suggestion()]);
    expect(suggestionsInDetails(text)).toHaveLength(1);
    expect(pluginReportKey("demo-app", "2026-W46")).toContain(REPORT_KEY_MARK);
    const cards = [card({ key: pluginReportKey("demo-app", "2026-W46"), details_md: text })];
    expect(suggestionsOf(cards).map((s) => s.process)).toEqual(["lint/run"]);
    expect(pluginFence).toBe(SUGGESTIONS_FENCE);
  });

  it("a report suggestion whose finding card is done or archived is dropped; the rest stay", () => {
    const report = card({ details_md: block([one, other]) });
    const done = card({ key: other.finding_key, type: ItemType.Finding, status: ItemStatus.Done, details_md: null });
    expect(suggestionsOf([report, done]).map((s) => s.process)).toEqual(["lint/run"]);
    const archived = card({ key: one.finding_key, type: ItemType.Finding, status: ItemStatus.Open, details_md: null, archived_at: "2026-11-15T00:00:00.000Z" });
    expect(suggestionsOf([report, archived]).map((s) => s.process)).toEqual(["format/files"]);
  });

  it("a report card older than the age limit supplies nothing, whatever its status", () => {
    const day = 86_400_000;
    const edge = (days: number) => new Date(NOW.getTime() - days * day).toISOString();
    expect(suggestionsOf([card({ status: ItemStatus.InProgress, created_at: edge(REPORT_MAX_AGE_DAYS + 1), details_md: block([one]) })])).toEqual([]);
    expect(suggestionsOf([card({ status: ItemStatus.InProgress, created_at: edge(REPORT_MAX_AGE_DAYS - 1), details_md: block([one]) })])).toHaveLength(1);
  });

  it("SUGGESTION_CARDS reads exactly the open statuses of OPEN_FINDING_STATUSES with their text", async () => {
    await resetBoard();
    const repo = new D1ItemRepository(env.DB);
    for (const status of Object.values(ItemStatus)) {
      await env.DB.prepare("INSERT INTO items (key, project, type, title, status, priority, details_md, created_at, updated_at, heartbeat_at, live_status_at) VALUES (?1, 'demo-app', 'finding', 't', ?2, 'P2', 'text', '2026-11-16T00:00:00.000Z', '2026-11-16T00:00:00.000Z', '2026-11-16T00:00:00.000Z', '2026-11-16T00:00:00.000Z')").bind(`demo-app/finding-${status}`, status).run();
    }
    const cards = await repo.suggestionCards(REPORT_KEY_MARK, "2026-11-01T00:00:00.000Z");
    const withText = cards.filter((c) => c.details_md !== null).map((c) => c.status).sort();
    expect(withText).toEqual([...OPEN_FINDING_STATUSES].sort());
    expect(cards).toHaveLength(Object.values(ItemStatus).length);
  });

  it("a failed suggestions read gives an empty list, never a failed reply", async () => {
    const failing = { suggestionCards: () => Promise.reject(new Error("d1 down")) } as unknown as D1ItemRepository;
    const costing = { fit: null, sharedReady: false, base: null } as unknown as Costing;
    expect(await readSuggestions(failing, costing, { now: () => NOW })).toEqual([]);
  });

  it("only the newest report of a project is read", () => {
    const old = card({ key: "demo-app/optimiser-report-2026-W45", details_md: block([other]) });
    const fresh = card({ details_md: block([one]) });
    expect(suggestionsOf([old, fresh]).map((s) => s.process)).toEqual(["lint/run"]);
  });
});

describe("applied suggestions (Slice 72)", () => {
  const KEY = "demo-app/finding-duplicate-abc";
  const reportCardWith = (one: Suggestion, details = block([one])): SuggestionCard => card({ details_md: details });
  const doneFinding = card({ key: KEY, type: ItemType.Finding, status: ItemStatus.Done, details_md: null });

  it("keeps a suggestion whose finding a fix named, though the card is done", () => {
    const cards = [reportCardWith(suggestion()), doneFinding];
    expect(suggestionsAt(cards, NOW)).toEqual([]);
    expect(suggestionsAt(cards, NOW, new Set([KEY])).map((s) => s.finding_key)).toEqual([KEY]);
  });

  it("keeps it beside the open findings' suggestions, once", () => {
    const open = suggestion({ finding_key: "demo-app/finding-other", title: "other" });
    const openCard = card({ key: "demo-app/finding-other", type: ItemType.Finding, status: ItemStatus.Open, details_md: block([open]) });
    const cards = [openCard, doneFinding, reportCardWith(suggestion())];
    expect(suggestionsAt(cards, NOW, new Set([KEY])).map((s) => s.finding_key).sort()).toEqual([KEY, "demo-app/finding-other"]);
    expect(suggestionsAt([...cards, card({ key: "demo-app/optimiser-report-2026-W45", details_md: block([suggestion()]) })], NOW, new Set([KEY])).filter((s) => s.finding_key === KEY)).toHaveLength(1);
  });

  it("names the card whose evidence used the most tokens as the thread", () => {
    const evidence = [
      { item_key: "a/x", label: null, seconds: 10, tokens: 100 },
      { item_key: "b/y", label: null, seconds: 10, tokens: 80 },
      { item_key: "b/y", label: null, seconds: 10, tokens: 80 },
    ];
    expect(topEvidenceKey(suggestion({ evidence }))).toBe("b/y");
    expect(topEvidenceKey(suggestion({ evidence: [] }))).toBeNull();
  });

  const impact = (over: Partial<Impact["tokens"]> = {}, hours = 14): Impact => ({
    hours_of_data: hours,
    early_read: hours < EARLY_READ_HOURS,
    has_earlier_runs: true,
    has_runs_since: true,
    tokens: { before: 10_000, since: 2_600, change: -0.74, ...over },
    points: { before: 20, since: 10, change: -0.5 },
    seconds: { before: 1_000, since: 900, change: -0.1 },
    top_item_key: null,
  });
  const savings = (over: Partial<Savings> = {}): Savings => ({ tokens_per_week: null, points_per_week: null, seconds_per_week: null, ...over });
  const NO_RATES = { has_earlier_runs: false, tokens: null, points: null, seconds: null };
  const RATES = { has_earlier_runs: true, tokens: 10_000, points: 20, seconds: 1_000 };

  it("predicts the share of the process's weekly tokens the saving is, and reports the measured change as impactOf read it", () => {
    // 10,000 tokens an hour is 1,680,000 a week; saving 1,176,000 of them is 70%.
    const read = appliedOf(savings({ tokens_per_week: 1_176_000, points_per_week: 5 }), "2026-11-13T23:10:00.000Z", impact(), RATES);
    expect(read.predicted_drop).toBeCloseTo(0.7, 9);
    expect(read).toMatchObject({ unit: SavingUnit.Tokens, measured_change: -0.74, hours_of_data: 14, early_read: true, applied_at: "2026-11-13T23:10:00.000Z" });
  });

  it("picks the unit tokens, then points, then time, and predicts and measures in that unit", () => {
    expect(savingUnitOf(savings({ tokens_per_week: 1, points_per_week: 1, seconds_per_week: 1 }))).toBe(SavingUnit.Tokens);
    expect(savingUnitOf(savings({ points_per_week: 1, seconds_per_week: 1 }))).toBe(SavingUnit.Points);
    expect(savingUnitOf(savings({ seconds_per_week: 1 }))).toBe(SavingUnit.Seconds);
    expect(savingUnitOf(savings())).toBeNull();
    // 20 points an hour is 3,360 a week; saving 1,680 of them is 50%, and the measured change is the points one.
    const points = appliedOf(savings({ points_per_week: 1_680 }), "t", impact(), RATES);
    expect(points).toMatchObject({ unit: SavingUnit.Points, measured_change: -0.5 });
    expect(points.predicted_drop).toBeCloseTo(0.5, 9);
    // 1,000 seconds an hour is 168,000 a week; saving 117,600 of them is 70%, measured against the time change.
    const time = appliedOf(savings({ seconds_per_week: 117_600 }), "t", impact(), RATES);
    expect(time).toMatchObject({ unit: SavingUnit.Seconds, measured_change: -0.1 });
    expect(time.predicted_drop).toBeCloseTo(0.7, 9);
  });

  it("does not clamp an over-estimate", () => {
    expect(appliedOf(savings({ tokens_per_week: 3_360_000 }), "t", null, RATES).predicted_drop).toBeCloseTo(2, 9);
  });

  it("has no prediction without any saving or earlier runs, and no measurement before an hour of data", () => {
    expect(appliedOf(savings(), "t", impact(), RATES)).toMatchObject({ unit: null, predicted_drop: null, predicted_none: NoPrediction.NoSaving, measured_change: null });
    expect(appliedOf(savings({ tokens_per_week: 1 }), "t", impact({ before: null, change: null }), NO_RATES)).toMatchObject({ predicted_drop: null, predicted_none: NoPrediction.NoEarlierRuns });
    expect(appliedOf(savings({ tokens_per_week: 1 }), "t", null, NO_RATES)).toEqual({
      applied_at: "t",
      unit: SavingUnit.Tokens,
      predicted_drop: null,
      predicted_none: NoPrediction.NoEarlierRuns,
      measured_change: null,
      hours_of_data: null,
      early_read: false,
    });
  });

  it("tells the reasons for no prediction apart: no fit, a process that used nothing, a cut read", () => {
    const earlier = { has_earlier_runs: true, tokens: 5, points: null, seconds: 5 };
    // The saving is in points and the before rate has no points (no fit), though runs exist.
    expect(appliedOf(savings({ points_per_week: 1 }), "t", null, earlier)).toMatchObject({ predicted_drop: null, predicted_none: NoPrediction.NoFit });
    // Runs exist and the rate is 0: nothing to compare, not "no fit".
    expect(appliedOf(savings({ tokens_per_week: 1 }), "t", null, { ...earlier, tokens: 0 })).toMatchObject({ predicted_none: NoPrediction.NoEarlierRuns });
    // A cut read gives no prediction, whatever the rate.
    expect(appliedOf(savings({ tokens_per_week: 1 }), "t", null, RATES, true)).toMatchObject({ predicted_drop: null, predicted_none: NoPrediction.CutRead });
    // No saving beats a cut read.
    expect(appliedOf(savings(), "t", null, RATES, true).predicted_none).toBe(NoPrediction.NoSaving);
  });

  it("prices a suggestion and a measured run with the one conversion, base multiplier included", () => {
    const withBase: CapCostFit = { ...fit(modelFit("m-large", POINTS_PER_MILLION)), environments: [{ environment: "main", multiplier: 2, state: "measured", stretches: 3, howSure: null } as unknown as CapCostFit["environments"][number]] };
    const tokens = { input: MILLION, cache_write: 0, cache_read: 0, output: 0 };
    const predicted = pointsOfSuggestion(suggestion({ by_model: [{ model: "m-large", ...tokens }], tokens_per_week: MILLION, spread: null }), withBase, "main").points;
    const run = pointsOfModels([{ model: "m-large", input_tokens: MILLION, cache_write_tokens: 0, cache_read_tokens: 0, output_tokens: 0 }], withBase, "main");
    expect(predicted).toBe(run);
    expect(predicted).toBeCloseTo(2 * POINTS_PER_MILLION, 9);
  });

  it("counts the token kinds the plugin counts: input, cache read, cache write and output", () => {
    const models = [{ model: "m", input_tokens: 1, cache_write_tokens: 2, cache_read_tokens: 4, output_tokens: 8 }];
    expect(tokensOfModels(models)).toBe(15);
  });

  it("predicts inside the first hour from the before rate alone, with no measurement yet", () => {
    const read = appliedOf(savings({ tokens_per_week: 1_176_000 }), "t", null, RATES);
    expect(read.predicted_drop).toBeCloseTo(0.7, 9);
    expect(read.hours_of_data).toBeNull();
  });

  it("keeps an applied row from an older report once a newer report no longer flags it, and lists it after the open ones", () => {
    const ago = (days: number): string => new Date(NOW.getTime() - days * 86_400_000).toISOString();
    const older = card({ key: "demo-app/optimiser-report-2026-W45", details_md: block([suggestion()]), created_at: ago(3) });
    const newer = card({ key: "demo-app/optimiser-report-2026-W46", details_md: block([suggestion({ finding_key: "demo-app/finding-other", title: "other", tokens_per_week: 1 })]), created_at: ago(1) });
    const rows = suggestionsAt([older, newer, doneFinding], NOW, new Set([KEY]));
    expect(rows.map((s) => s.finding_key)).toEqual(["demo-app/finding-other", KEY]);
    expect(reportWeekOf([older, newer], NOW)).toBe("2026-W46");
  });

  it("names the thread of a helper's evidence under its agent", () => {
    const evidence = [
      { item_key: "p/session-1/agent-a", label: null, seconds: null, tokens: 60 },
      { item_key: "p/session-1/agent-b", label: null, seconds: null, tokens: 60 },
      { item_key: "p/session-2", label: null, seconds: null, tokens: 100 },
    ];
    expect(topEvidenceKey(suggestion({ evidence }))).toBe("p/session-1");
  });
});

describe("GET /api/consumption suggestions", () => {
  let privateKey: CryptoKey;
  let accessKeys: AccessKeys;
  const routerEnv: RouterEnv = { ACCESS_TEAM_DOMAIN: "team.cloudflareaccess.com", ACCESS_AUD: AUD };
  const repo = () => new D1ItemRepository(env.DB);
  const clock = { now: () => NOW };
  const hour = (n: number): string => new Date(START + n * MS_PER_HOUR).toISOString();

  beforeAll(async () => {
    const pair = await generateKeyPair("RS256");
    privateKey = pair.privateKey;
    const keySet = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: KEY_ID, alg: "RS256", use: "sig" }] });
    accessKeys = () => keySet;
  });
  // `resetBoard` leaves the `fixes` table alone, and an applied row now comes from it (Decision 8): clear it per test.
  beforeEach(async () => {
    await resetBoard();
    await env.DB.prepare("DELETE FROM fixes").run();
  });

  async function get(): Promise<ConsumptionResponse> {
    const jwt = await new SignJWT({ email: "owner@example.com" }).setProtectedHeader({ alg: "RS256", kid: KEY_ID }).setIssuer(TEAM).setAudience(AUD).setExpirationTime("1h").sign(privateKey);
    const request = new Request("http://example.com/api/consumption?range=30d", { headers: { [ACCESS_JWT_HEADER]: jwt } });
    const response = await route(request, routerEnv, { repo: repo(), clock, accessKeys });
    expect(response.status).toBe(200);
    return (await response.json()) as ConsumptionResponse;
  }

  async function reportCard(details: string, at: Date = NOW): Promise<void> {
    await reportProgress(repo(), { key: "demo-app/optimiser-report-2026-W46", project: "demo-app", type: ItemType.Unplanned, title: "Process report 2026-W46", status: ItemStatus.Done, details_md: details }, { now: () => at });
  }

  async function applyFinding(key: string, hoursAgo: number): Promise<string> {
    await reportProgress(repo(), { key, project: "demo-app", type: ItemType.Finding, title: "Duplicate lint", status: ItemStatus.Open, details_md: "**Process:** lint/run" }, clock);
    const merged = new Date(NOW.getTime() - hoursAgo * MS_PER_HOUR).toISOString();
    await reportFix(repo(), { key: `demo-org/demo-app/pull-${hoursAgo}`, merged_at: merged, link: "https://example.com/pull/9", title: "Lint once", targets: [{ finding_key: key }] }, clock);
    return merged;
  }

  it("keeps an applied row from an archived report card older than the report age limit, while the fix is inside the window (Decision 8)", async () => {
    const key = "demo-app/finding-duplicate-abc";
    await reportCard(block([suggestion({ finding_key: key })]), new Date(NOW.getTime() - (REPORT_MAX_AGE_DAYS + 5) * 86_400_000));
    await env.DB.prepare("UPDATE items SET archived_at = ?1 WHERE key = ?2").bind(NOW.toISOString(), "demo-app/optimiser-report-2026-W46").run();
    const merged = await applyFinding(key, 3);
    const rows = (await get()).suggestions;
    expect(rows.map((row) => row.finding_key)).toEqual([key]);
    expect(rows[0]?.applied?.applied_at).toBe(merged);
  });

  it("shows no row for a fix merged before the measurement window, or whose finding is in no stored report", async () => {
    const key = "demo-app/finding-duplicate-abc";
    await reportCard(block([suggestion({ finding_key: key })]));
    await applyFinding(key, 24 * (APPLIED_WINDOW_DAYS + 1));
    expect((await get()).suggestions.filter((row) => row.applied !== null)).toEqual([]);
    await applyFinding("demo-app/finding-unreported", 2);
    expect((await get()).suggestions.filter((row) => row.applied !== null)).toEqual([]);
  });

  async function seedUse(): Promise<void> {
    for (let h = 0; h <= 20; h++) {
      await reportUsage(repo(), { agent_key: "demo-app/session-1", model: "model-large", record_at: hour(h), input_tokens: MILLION * (h + 1), cache_write_tokens: 0, cache_read_tokens: 0, output_tokens: 0 }, clock);
      await reportCap(repo(), { taken_at: hour(h), plan: PLAN, windows: [{ kind: "weekly", percent: h * POINTS_PER_MILLION, reset_at: "2026-11-20T08:00:00.000Z" }] });
    }
  }

  it("lists a suggestion a merged fix named as applied, with the fix's merge time and the hours measured since (Slice 72)", async () => {
    const key = "demo-app/finding-duplicate-abc";
    await reportCard(block([suggestion({ finding_key: key })]));
    await reportProgress(repo(), { key, project: "demo-app", type: ItemType.Finding, title: "Duplicate lint", status: ItemStatus.Open, details_md: "**Process:** lint/run" }, clock);
    const merged = new Date(NOW.getTime() - 3 * MS_PER_HOUR).toISOString();
    await reportFix(repo(), { key: "demo-org/demo-app/pull-9", merged_at: merged, link: "https://example.com/pull/9", title: "Lint once", targets: [{ finding_key: key }] }, clock);
    const row = (await get()).suggestions[0];
    expect(row?.finding_key).toBe(key);
    expect(row?.applied).toMatchObject({ applied_at: merged, hours_of_data: 3, early_read: true, measured_change: null });
  });

  it("names the thread of the evidence's top card", async () => {
    await reportProgress(repo(), { key: "demo-app/x", project: "demo-app", type: ItemType.Unplanned, title: "Night builds", status: ItemStatus.Open }, clock);
    await reportCard(block([suggestion()]));
    expect((await get()).suggestions[0]?.top_thread).toBe("Night builds");
  });

  it("returns an empty list when no report card exists", async () => {
    expect((await get()).suggestions).toEqual([]);
  });

  it("returns the report card's suggestions with points from the fit, a dash while the estimate is not ready", async () => {
    await reportCard(block([suggestion({ by_model: [{ model: "model-large", input: MILLION, cache_write: 0, cache_read: 0, output: 0 }] })]));
    const before = await get();
    expect(before.suggestions).toHaveLength(1);
    expect(before.suggestions?.[0]?.points_per_week).toBeNull();
    await seedUse();
    const ready = await get();
    expect(ready.points_ready).toBe(true);
    expect(Math.abs((ready.suggestions?.[0]?.points_per_week ?? 0) / 2.5 - 1)).toBeLessThan(0.02);
  });
});
