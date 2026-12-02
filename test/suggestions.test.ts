import { env } from "cloudflare:test";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error The plugin's report writer is plain JavaScript with no type declarations.
import { reportKey as pluginReportKey, SUGGESTIONS_FENCE as pluginFence, suggestionsBlock as pluginBlock } from "../plugin/scripts/optimiser/report.mjs";
import { ACCESS_JWT_HEADER, type AccessKeys } from "../src/api/access";
import type { ConsumptionResponse } from "../src/api/consumptionDto";
import { route, type RouterEnv } from "../src/api/router";
import { reportProgress } from "../src/application/board";
import { readSuggestions } from "../src/application/suggestions";
import { reportCap, reportUsage } from "../src/application/usage";
import { type CapCostFit, FitMode, HowSure } from "../src/domain/capCost";
import { ItemStatus, ItemType } from "../src/domain/item";
import {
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
    expect(await readSuggestions(failing, null, null, { now: () => NOW })).toEqual([]);
  });

  it("only the newest report of a project is read", () => {
    const old = card({ key: "demo-app/optimiser-report-2026-W45", details_md: block([other]) });
    const fresh = card({ details_md: block([one]) });
    expect(suggestionsOf([old, fresh]).map((s) => s.process)).toEqual(["lint/run"]);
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
  beforeEach(resetBoard);

  async function get(): Promise<ConsumptionResponse> {
    const jwt = await new SignJWT({ email: "owner@example.com" }).setProtectedHeader({ alg: "RS256", kid: KEY_ID }).setIssuer(TEAM).setAudience(AUD).setExpirationTime("1h").sign(privateKey);
    const request = new Request("http://example.com/api/consumption?range=30d", { headers: { [ACCESS_JWT_HEADER]: jwt } });
    const response = await route(request, routerEnv, { repo: repo(), clock, accessKeys });
    expect(response.status).toBe(200);
    return (await response.json()) as ConsumptionResponse;
  }

  async function reportCard(details: string): Promise<void> {
    await reportProgress(repo(), { key: "demo-app/optimiser-report-2026-W46", project: "demo-app", type: ItemType.Unplanned, title: "Process report 2026-W46", status: ItemStatus.Done, details_md: details }, clock);
  }

  async function seedUse(): Promise<void> {
    for (let h = 0; h <= 20; h++) {
      await reportUsage(repo(), { agent_key: "demo-app/session-1", model: "model-large", record_at: hour(h), input_tokens: MILLION * (h + 1), cache_write_tokens: 0, cache_read_tokens: 0, output_tokens: 0 }, clock);
      await reportCap(repo(), { taken_at: hour(h), plan: PLAN, windows: [{ kind: "weekly", percent: h * POINTS_PER_MILLION, reset_at: "2026-11-20T08:00:00.000Z" }] });
    }
  }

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
