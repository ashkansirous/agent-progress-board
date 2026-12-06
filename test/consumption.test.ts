import { env } from "cloudflare:test";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ACCESS_JWT_HEADER, type AccessKeys } from "../src/api/access";
import { type ConsumptionResponse, Measure, ThreadKind } from "../src/api/consumptionDto";
import { pageConfigOf } from "../src/api/board";
import { route, type RouterEnv } from "../src/api/router";
import { reportProgress } from "../src/application/board";
import { reportCap, reportUsage } from "../src/application/usage";
import { parseConfig, threadSeries } from "../src/config";
import { ItemStatus, ItemType } from "../src/domain/item";
import { D1ItemRepository } from "../src/infrastructure/d1Repository";
import { resetBoard } from "./helpers";

const TEAM = "https://team.cloudflareaccess.com";
const AUD = "test-aud-tag";
const KEY_ID = "test-key";
const NOW = new Date("2026-11-16T12:00:00.000Z");
const MS_PER_HOUR = 3_600_000;
const START = Date.parse("2026-11-12T00:00:00.000Z");
const MILLION = 1_000_000;
/** The true weight: 2.5 points of the cap per million tokens, so 400,000 tokens use 1%. */
const POINTS_PER_MILLION = 2.5;
const FIRST_RESET = "2026-11-13T08:00:00.000Z";
const SECOND_RESET = "2026-11-20T08:00:00.000Z";
const PLAN = "plan-a";
const MAIN = "demo-app/session-1";
const HELPER = "demo-app/session-1/agent-h1";
const SIDE = "demo-app/session-2";
/** Each hour's million tokens, by who used them. */
const SHARES: [string, number][] = [[MAIN, 0.5], [HELPER, 0.25], [SIDE, 0.25]];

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

function expectNear(value: number | null | undefined, want: number): void {
  expect(Math.abs((value ?? 0) / want - 1)).toBeLessThan(0.01);
}

async function signedRequest(query: string): Promise<Request> {
  const jwt = await new SignJWT({ email: "owner@example.com" })
    .setProtectedHeader({ alg: "RS256", kid: KEY_ID })
    .setIssuer(TEAM)
    .setAudience(AUD)
    .setExpirationTime("1h")
    .sign(privateKey);
  return new Request(`http://example.com/api/consumption${query}`, { headers: { [ACCESS_JWT_HEADER]: jwt } });
}

async function getConsumption(query: string, at: { now: () => Date } = clock): Promise<ConsumptionResponse> {
  const response = await route(await signedRequest(query), routerEnv, { repo: repo(), clock: at, accessKeys });
  expect(response.status).toBe(200);
  return (await response.json()) as ConsumptionResponse;
}

async function useHour(at: number, model = "model-large"): Promise<void> {
  for (const [agentKey, share] of SHARES) {
    await reportUsage(
      repo(),
      { agent_key: agentKey, model, record_at: hour(at), input_tokens: share * MILLION * (at + 1), cache_write_tokens: 0, cache_read_tokens: 0, output_tokens: 0 },
      clock,
    );
  }
}

async function readCap(at: number, percent: number, resetAt: string): Promise<void> {
  await reportCap(repo(), { taken_at: hour(at), plan: PLAN, windows: [{ kind: "weekly", percent, reset_at: resetAt }] });
}

/** Hourly use of one million tokens, split between two sessions and a helper, that moves the cap 2.5 points, across a reset. */
async function seedWeekWithReset(): Promise<void> {
  for (let h = 0; h <= 31; h++) {
    await useHour(h);
    if (h <= 30) await readCap(h, h * POINTS_PER_MILLION, FIRST_RESET);
  }
  await readCap(32, 0, SECOND_RESET);
  await useHour(32);
  for (let h = 33; h <= 42; h++) {
    await useHour(h);
    await readCap(h, (h - 32) * POINTS_PER_MILLION, SECOND_RESET);
  }
}

async function reportChat(key: string, status: `${ItemStatus.InProgress}` | `${ItemStatus.Done}`, at: number): Promise<void> {
  await reportProgress(
    repo(),
    { key, project: "demo-app", type: ItemType.Unplanned, title: "A chat", agent: "session", status: status as ItemStatus, environment: "Claude chat" },
    { now: () => new Date(hour(at)) },
  );
}

describe("GET /api/consumption with several accounts (Slice 86 check 1)", () => {
  async function seedTwoAccounts(): Promise<void> {
    const cap = (account: string, takenAt: string, plan: string) => reportCap(repo(), { taken_at: takenAt, plan, account, windows: [{ kind: "weekly", percent: 10, reset_at: SECOND_RESET }] });
    await cap("a", hour(10), "plan-a");
    await cap("b", hour(20), "plan-b");
    const usage = (account: string, key: string, at: number) =>
      reportUsage(repo(), { agent_key: key, model: "model-large", record_at: hour(at), input_tokens: 1000, cache_write_tokens: 0, cache_read_tokens: 0, output_tokens: 0, account }, clock);
    await usage("a", "demo-app/session-a", 12);
    await usage("b", "demo-app/session-b", 22);
  }

  it("shows the account that reported most recently when none is chosen, and the chosen one on request", async () => {
    await seedTwoAccounts();
    const byDefault = await getConsumption("?range=30d");
    expect(byDefault.account).toBe("b");
    expect(byDefault.cap_scope).toBe("account");
    expect(byDefault.plan).toBe("plan-b");
    expect(byDefault.accounts).toEqual(["a", "b"]);
    expect(byDefault.threads.map((thread) => thread.key)).toEqual(["demo-app/session-b"]);
    const onA = await getConsumption("?range=30d&account=a");
    expect([onA.account, onA.plan, onA.threads.map((thread) => thread.key)]).toEqual(["a", "plan-a", ["demo-app/session-a"]]);
  });

  it("names the newest sample's account when only one account has cap readings (Slice 86 check 2 #4)", async () => {
    await reportCap(repo(), { taken_at: hour(10), plan: "plan-a", account: "a", windows: [{ kind: "weekly", percent: 10, reset_at: SECOND_RESET }] });
    const usage = (account: string, key: string, at: number) =>
      reportUsage(repo(), { agent_key: key, model: "model-large", record_at: hour(at), input_tokens: 1000, cache_write_tokens: 0, cache_read_tokens: 0, output_tokens: 0, account }, clock);
    await usage("a", "demo-app/session-a", 12);
    await usage("b", "demo-app/session-b", 22);
    const data = await getConsumption("?range=30d");
    expect(data.accounts).toEqual(["a", "b"]);
    expect(data.account).toBe("b");
    expect(data.threads.map((thread) => thread.key)).toEqual(["demo-app/session-b"]);
  });
});

describe("GET /api/consumption", () => {
  it("folds a helper into its thread and prices each thread in points of the cap", async () => {
    await seedWeekWithReset();
    const data = await getConsumption("?range=30d");
    expect(data.threads.map((thread) => thread.key)).toEqual([MAIN, SIDE]);
    expect(data.threads.map((thread) => thread.tokens)).toEqual([0.75 * 43 * MILLION, 0.25 * 43 * MILLION]);
    expectNear(data.threads[0]?.points, (0.75 * 43 * MILLION) / 400_000);
    expectNear(data.threads[1]?.points, (0.25 * 43 * MILLION) / 400_000);
    expect(data.threads[0]?.share).toBeCloseTo(0.75, 6);
    expect(data.points_ready).toBe(true);
    expect(data.totals.tokens).toBe(43 * MILLION);
    expectNear(data.totals.points, (43 * MILLION) / 400_000);
  });

  it("names a thread by the card whose key it is, else as unnamed with a short id, never by its key", async () => {
    await seedWeekWithReset();
    await reportProgress(repo(), { key: MAIN, project: "demo-app", type: ItemType.Unplanned, title: "Main build session", agent: "session", status: ItemStatus.Done }, clock);
    const data = await getConsumption("?range=30d");
    expect(data.threads.map((thread) => thread.name)).toEqual(["Main build session", "Unnamed session 2"]);
  });

  it("names a thread by the card its newest sample worked on, else the label the client sent, and lists its helpers (Slice 74)", async () => {
    await reportProgress(repo(), { key: "demo-app/slice-9", project: "demo-app", type: ItemType.Slice, title: "Slice 9: cost estimate", status: ItemStatus.InProgress }, clock);
    const usage = (agentKey: string, extra: { task_key?: string; agent_kind?: string; label?: string }, tokens: number, at: number) =>
      reportUsage(repo(), { agent_key: agentKey, model: "model-large", record_at: hour(at), input_tokens: tokens, cache_write_tokens: 0, cache_read_tokens: 0, output_tokens: 0, ...extra }, clock);
    const helper = "demo-app/session-abcdef123456/agent-h1";
    await usage("demo-app/session-abcdef123456", { task_key: "demo-app/slice-9", agent_kind: "night wave", label: "/build-all wave 6" }, 100, 1);
    await usage("demo-app/session-abcdef123456", { task_key: "demo-app/slice-9", agent_kind: "night wave", label: "/build-all wave 6" }, 400, 2);
    await usage(helper, { task_key: "demo-app/slice-9", agent_kind: "implement-slice", label: "Build slice 9" }, 300, 2);
    await usage("demo-app/session-labelled", { task_key: "demo-app/session-labelled", agent_kind: "chat", label: "Tidy the docs" }, 50, 2);
    await usage("demo-app/session-0123456789abcdef", {}, 10, 2);
    const data = await getConsumption("?range=30d");
    const byKey = new Map(data.threads.map((thread) => [thread.key, thread]));
    const main = byKey.get("demo-app/session-abcdef123456");
    expect(main).toMatchObject({ name: "Slice 9: cost estimate", role: "night wave", tokens: 700 });
    expect(main?.helpers).toEqual([{ key: helper, role: "implement-slice", description: "Build slice 9", tokens: 300, share: 300 / 700 }]);
    expect(byKey.get("demo-app/session-labelled")).toMatchObject({ name: "Tidy the docs", role: "chat", helpers: [] });
    expect(byKey.get("demo-app/session-0123456789abcdef")).toMatchObject({ name: "Unnamed session 01234567", role: null });
    expect(data.threads.some((thread) => thread.name.startsWith("demo-app/session-"))).toBe(false);
  });

  it("draws every thread in both measures, and the chart sums to the table", async () => {
    await seedWeekWithReset();
    const data = await getConsumption("?range=30d");
    expect(data.bucket_unit).toBe("day");
    for (const measure of [Measure.Points, Measure.Tokens]) {
      const lines = data.measures[measure];
      expect(lines.map((line) => line.thread_key)).toEqual([MAIN, SIDE]);
      expect(lines.map((line) => line.color_index)).toEqual([0, 1]);
      for (const line of lines) expect(line.values).toHaveLength(data.buckets.length);
    }
    const drawn = data.measures[Measure.Points].flatMap((line) => line.values).reduce<number>((sum, value) => sum + (value ?? 0), 0);
    expectNear(drawn, data.totals.points ?? Number.NaN);
    expect(data.threads.map((thread) => thread.colors[Measure.Tokens])).toEqual([0, 1]);
  });

  it("marks the reset that began a window inside the range, not the first reading, and counts the windows it touches", async () => {
    await seedWeekWithReset();
    const data = await getConsumption("?range=30d");
    expect(data.resets).toEqual([FIRST_RESET]);
    expect(data.weekly_windows).toBe(2);
  });

  it("starts the window range's six-hour buckets where the window starts", async () => {
    await seedWeekWithReset();
    const data = await getConsumption("?range=window");
    expect(data.bucket_unit).toBe("six_hours");
    expect(data.from).toBe(FIRST_RESET);
    expect(data.buckets[0]?.start).toBe(FIRST_RESET);
    for (const bucket of data.buckets) expect(Date.parse(bucket.end) - Date.parse(bucket.start)).toBe(6 * MS_PER_HOUR);
    expect(data.window_resets_at).toBe(SECOND_RESET);
  });

  it("sends no window reset time once that time is past", async () => {
    await seedWeekWithReset();
    const data = await getConsumption("?range=30d", { now: () => new Date(Date.parse(SECOND_RESET) + MS_PER_HOUR) });
    expect(data.window_resets_at).toBeNull();
  });

  it("gives a thread with a model that has no fitted weight null points, never 0", async () => {
    await seedWeekWithReset();
    await reportUsage(
      repo(),
      { agent_key: "demo-app/session-9", model: "model-never-fitted", record_at: hour(42), input_tokens: MILLION, cache_write_tokens: 0, cache_read_tokens: 0, output_tokens: 0 },
      clock,
    );
    const data = await getConsumption("?range=30d");
    const thread = data.threads.find((t) => t.key === "demo-app/session-9");
    expect(thread?.tokens).toBe(MILLION);
    expect(thread?.points).toBeNull();
    expect(data.totals.points).toBeNull();
  });

  it("lists a chat as its own thread with placed points, no tokens and no share", async () => {
    await seedWeekWithReset();
    await readCap(43, 10 * POINTS_PER_MILLION + 6, SECOND_RESET);
    await reportChat("demo-app/session-chat1", "in_progress", 42);
    await reportChat("demo-app/session-chat1", "done", 42.5);
    const data = await getConsumption("?range=30d");
    const chat = data.threads.find((thread) => thread.kind === ThreadKind.Chat);
    expect(chat).toMatchObject({ key: "chat:demo-app/session-chat1", name: "A chat", tokens: null, share: null });
    expect(chat?.points).toBeCloseTo(3, 1);
    expect(data.totals.tokens).toBe(43 * MILLION);
    expect(data.threads.at(-1)?.key).toBe("chat:demo-app/session-chat1");
    expect(data.measures[Measure.Tokens].map((line) => line.thread_key)).not.toContain("chat:demo-app/session-chat1");
    const line = data.measures[Measure.Points].find((series) => series.thread_key === "chat:demo-app/session-chat1");
    expect(line?.values.reduce<number>((sum, value) => sum + (value ?? 0), 0)).toBeCloseTo(chat?.points ?? 0, 6);
  });

  it("lists two chats of one environment as two threads, the placed points split by how long each worked (Slice 73 item 6)", async () => {
    await seedWeekWithReset();
    await readCap(43, 10 * POINTS_PER_MILLION + 6, SECOND_RESET);
    await reportChat("demo-app/session-chat1", "in_progress", 42);
    await reportChat("demo-app/session-chat1", "done", 42.5);
    const before = (await getConsumption("?range=30d")).threads.find((thread) => thread.kind === ThreadKind.Chat);
    await reportChat("demo-app/session-chat2", "in_progress", 41);
    await reportChat("demo-app/session-chat2", "done", 41.25);
    const data = await getConsumption("?range=30d");
    const chats = data.threads.filter((thread) => thread.kind === ThreadKind.Chat);
    expect(chats.map((chat) => chat.key)).toEqual(["chat:demo-app/session-chat1", "chat:demo-app/session-chat2"]);
    expect(chats[0]?.points).toBeGreaterThan(0);
    expect(chats[1]?.points).toBeGreaterThan(0);
    expect((chats[0]?.points ?? 0) / (chats[1]?.points ?? 1)).toBeCloseTo(2, 3);
    expect(before?.key).toBe("chat:demo-app/session-chat1");
    for (const chat of chats) expect(data.measures[Measure.Points].some((series) => series.thread_key === chat.key)).toBe(true);
  });

  it("answers null points everywhere while the estimate is not ready, and tokens as they are", async () => {
    await useHour(0);
    await useHour(1);
    await readCap(0, 0, FIRST_RESET);
    await readCap(1, 3, FIRST_RESET);
    const data = await getConsumption("?range=30d");
    expect(data.points_ready).toBe(false);
    expect(data.threads.map((thread) => thread.points)).toEqual([null, null]);
    expect(data.totals.points).toBeNull();
    expect(data.threads[0]?.tokens).toBeGreaterThan(0);
  });

  it("answers 400 naming the field for a bad range, and 403 without a valid Access token", async () => {
    const bad = await route(await signedRequest("?range=year"), routerEnv, { repo: repo(), clock, accessKeys });
    expect(bad.status).toBe(400);
    expect(await bad.text()).toContain("range");
    const denied = await route(new Request("http://example.com/api/consumption"), routerEnv, { repo: repo(), clock, accessKeys });
    expect(denied.status).toBe(403);
  });

  it("sends the palette the page paints with, with the new keys and five series colours", async () => {
    const response = await route(await signedRequest("?range=30d"), routerEnv, { repo: repo(), clock, accessKeys });
    const body = (await response.json()) as ConsumptionResponse & { palettes: { light: Record<string, string>; dark: Record<string, string> } };
    expect(body.palette).toHaveLength(5);
    expect(body.palettes.light.otherC).toBe("#8A93A1");
    expect(body.palettes.dark.findFg).toBe("#6FD8C9");
  });
});

describe("a secret written before the Consumption page (Slice 68)", () => {
  const OLD_SECRET = JSON.stringify({
    usage: { series: [{ light: "#111111", dark: "#222222" }, { light: "#333333", dark: "#444444" }, { light: "#555555", dark: "#666666" }] },
    palettes: { light: { page: "#FAFAFA" }, dark: { page: "#050505" } },
  });

  it("still parses, keeps its own colours, and gets the new palette keys and the last two line colours from the defaults", () => {
    const config = parseConfig(OLD_SECRET);
    expect(config.palettes.light?.page).toBe("#FAFAFA");
    const page = pageConfigOf(config).palettes;
    expect(page.light?.page).toBe("#FAFAFA");
    expect(page.light?.otherC).toBe("#8A93A1");
    expect(page.dark?.goodBg).toBe("#123628");
    const lines = threadSeries(config.usage.series);
    expect(lines).toHaveLength(5);
    expect(lines.slice(0, 3)).toEqual(config.usage.series);
    expect(lines[3]).toEqual({ light: "#eda100", dark: "#c98500" });
  });

  it("is not cut short when it already holds five or more colours", () => {
    const six = Array.from({ length: 6 }, (_, i) => ({ light: `#00000${i}`, dark: `#11111${i}` }));
    expect(threadSeries(six)).toEqual(six);
  });
});
