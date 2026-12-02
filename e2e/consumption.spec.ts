import { expect, type Page, test } from "@playwright/test";
import exampleConfig from "../config/board.example.json" with { type: "json" };
import type { ConsumptionPageResponse } from "../src/api/consumptionDto";
import { UsageRange } from "../src/domain/usage";
import { demoConsumption, demoForecast, DEMO_THREADS, emptyConsumption, MONTH_WINDOWS, tokensText } from "./consumptionFixture";
import { demoBoard, SERVER_TIME } from "./fixture";
import { expectLoadingAfterDelay, pausedClock } from "./loadingClock";
import { demoUsage } from "./usageFixture";

const CONSUMPTION_ROUTE = "**/api/consumption?*";
const BOARD_ROUTE = "**/api/board";
const USAGE_ROUTE = "**/api/usage?*";
const PAGE = "/#/consumption";
const TABS = ["Board", /^Active work\d*$/, "Consumption", "Usage"];

const MS_PER_HOUR = 3_600_000;
/** A fix merged 14 hours before the page's "now" (the fixture clock). */
const FIX_MERGED = new Date(Date.parse(SERVER_TIME) - 14 * MS_PER_HOUR).toISOString();
const FIX_WHEN = `${new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(new Date(FIX_MERGED))} ${FIX_MERGED.slice(11, 16)}`;

/** The Worker's answer with one fix and its impact (before 0.31 points an hour, since 0.08; tokens 62k and 16k), as the fixture's data cannot say. */
function withFix(body: ConsumptionPageResponse, impact: Partial<NonNullable<ConsumptionPageResponse["impact"]>> = {}): ConsumptionPageResponse {
  const rates = { change: -0.742 };
  return {
    ...body,
    fixes: [{ key: "demo-org/demo-app/pull-42", merged_at: FIX_MERGED, link: "https://github.com/demo-org/demo-app/pull/42", title: "Stop review pass 3", name: "slice/review", names: ["slice/review", "plan/sync"] }],
    impact: {
      fix_key: "demo-org/demo-app/pull-42",
      name: "slice/review",
      merged_at: FIX_MERGED,
      has_earlier_runs: true,
      has_runs_since: true,
      hours_of_data: 14,
      early_read: true,
      top_thread: "main session · demo-app",
      partial: false,
      rates: { points: { before: 0.31, since: 0.08, ...rates }, tokens: { before: 62_000, since: 16_000, ...rates } },
      ...impact,
    },
  };
}

const isPhone = () => test.info().project.name === "phone";
const scheme = () => (isPhone() ? "dark" : "light");
const palette = () => exampleConfig.palettes[scheme()] as Record<string, string>;
const seriesColour = (index: number) => (exampleConfig.usage.series[index] as { light: string; dark: string })[scheme()];

type Answer = (url: URL) => ConsumptionPageResponse | number;

const rangeOf = (url: URL): UsageRange => url.searchParams.get("range") as UsageRange;

/** Fakes GET /api/consumption; `answer` sees each request's URL and returns a body or an HTTP status. */
async function serveConsumption(page: Page, answer: Answer = (url) => demoConsumption(rangeOf(url))) {
  const urls: URL[] = [];
  await page.route(CONSUMPTION_ROUTE, (route) => {
    const url = new URL(route.request().url());
    urls.push(url);
    const body = answer(url);
    return typeof body === "number" ? route.fulfill({ status: body, body: "{}" }) : route.fulfill({ json: body });
  });
  return urls;
}

async function openConsumption(page: Page, answer?: Answer) {
  await page.clock.setFixedTime(new Date(SERVER_TIME));
  const urls = await serveConsumption(page, answer);
  await page.goto(PAGE);
  await expect(page.getByRole("heading", { level: 1, name: "Consumption" })).toBeVisible();
  return urls;
}

const rangeButton = (page: Page, name: string) => page.getByRole("group", { name: "Time range" }).getByRole("button", { name, exact: true });
const measureButton = (page: Page, name: string) => page.getByRole("group", { name: "Measure" }).getByRole("button", { name, exact: true });
const rows = (page: Page) => page.locator("tbody tr[data-thread]");
const chart = (page: Page) => page.getByTestId("consumption-chart");
const lines = (page: Page) => chart(page).locator("path");
const legend = (page: Page) => page.locator("section[aria-labelledby='consumption-line-h'] > div").nth(1).locator("> span");

async function css(page: Page, selector: string, property: string): Promise<string> {
  return page.locator(selector).first().evaluate((el, prop) => getComputedStyle(el).getPropertyValue(prop), property);
}

function rgbOf(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
}

test.describe("consumption page", () => {
  test("the tab sits between Active work and Usage on every page that has the tab bar", async ({ page }) => {
    await page.route(BOARD_ROUTE, (route) => route.fulfill({ json: demoBoard() }));
    await page.route(USAGE_ROUTE, (route) => route.fulfill({ json: demoUsage() }));
    await serveConsumption(page);
    for (const [address, heading] of [["/", "Board"], ["/#/active", "Active work"], [PAGE, "Consumption"], ["/#/usage", "Usage"]] as const) {
      await page.goto(address);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Views" }).getByRole("link")).toHaveText(TABS);
    }
    await expect(page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Usage" })).toHaveAttribute("aria-current", "page");
    await page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Consumption" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Consumption" })).toBeVisible();
    expect(page.url()).toContain("#/consumption");
  });

  test("this week: the header, both tiles, the legend, and a table that matches the data", async ({ page }) => {
    const urls = await openConsumption(page);
    const data = demoConsumption(UsageRange.Window);
    expect(urls[0]?.searchParams.get("range")).toBe("window");
    if (!isPhone()) {
      await expect(page.locator(".header-text .subtitle")).toHaveText(/^Who used the cap, when, and what to change · Tue 10 08:00 to now \(window resets Tue 17 Nov, 08:00\) · updated \d\d:\d\d$/);
    }
    await expect(rangeButton(page, "This week")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByLabel("Totals")).toContainText("Used in this range");
    await expect(page.getByLabel("Totals")).toContainText(tokensText(data.totals.tokens));
    await expect(page.getByLabel("Totals")).toContainText("Biggest user");
    await expect(page.getByLabel("Totals")).toContainText(data.threads[0]?.name ?? "");
    await expect(page.getByLabel("Totals")).toContainText("of this week’s cap");
    await expect(legend(page)).toHaveCount(6);
    await expect(legend(page).last()).toHaveText("Everything else");
    await expect(rows(page)).toHaveCount(DEMO_THREADS.length);
    await expect(rows(page).first().locator("th")).toContainText(data.threads[0]?.name ?? "");
    await expect(rows(page).first().locator("td").first()).toHaveText(tokensText(data.threads[0]?.tokens ?? 0));
    await expect(page.getByRole("row", { name: /All threads/ })).toContainText("100%");
    await expect(page.locator("caption")).toHaveText("Each thread in this week");
  });

  test("a chat has points and dashes under Tokens and Share, with the note; several environments read \"several\"", async ({ page }) => {
    await openConsumption(page);
    const chat = rows(page).filter({ hasText: "Claude chat" });
    await expect(chat.locator("td").first()).toHaveText("–");
    await expect(chat.locator("td").nth(1)).toHaveText("–");
    await expect(chat.locator("td").last()).toHaveText(/%$/);
    await expect(rows(page).filter({ hasText: "Cleanup · tools" })).toContainText("several");
    await expect(rows(page).filter({ hasText: "main session" })).toContainText("Laptop");
    await expect(page.getByText("Chats report no tokens: their points are estimated from when they were active.")).toBeVisible();
  });

  test("the chart draws five threads and Everything else in the config colours, with a tooltip listing every thread", async ({ page }) => {
    await openConsumption(page);
    await expect(lines(page)).toHaveCount(6);
    const strokes = await lines(page).evaluateAll((paths) => paths.map((path) => path.getAttribute("stroke")));
    expect(strokes.slice().reverse()).toEqual([0, 1, 2, 3, 4].map(seriesColour).concat(["var(--otherC)"]));
    const swatch = legend(page).last().locator("span").first();
    expect(await swatch.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(rgbOf(palette().otherC ?? ""));
    const tip = await chart(page).locator("rect title").first().textContent();
    expect(tip?.startsWith("Tue 10 08:00: ")).toBe(true);
    for (const name of ["main session", "Night builds", "Claude chat", "Refine ideas", "Cleanup", "Everything else"]) expect(tip).toContain(name);
    await expect(chart(page).getByText("Reset")).toHaveCount(0);
  });

  test("the measure switch moves the same threads between % of the cap and tokens", async ({ page }) => {
    await openConsumption(page);
    await expect(page.getByText("Points of the cap per 6 h · hover a point for every thread")).toBeVisible();
    await expect(measureButton(page, "% of the cap")).toHaveAttribute("aria-pressed", "true");
    await measureButton(page, "Tokens").click();
    await expect(measureButton(page, "Tokens")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Tokens per 6 h · hover a point for every thread")).toBeVisible();
    // The chat reports no tokens, so it has no line in tokens; its row stays in the table.
    await expect(lines(page)).toHaveCount(6);
    await expect(legend(page).filter({ hasText: "Claude chat" })).toHaveCount(0);
    await expect(rows(page)).toHaveCount(DEMO_THREADS.length);
    const tip = await chart(page).locator("rect title").first().textContent();
    expect(tip).toMatch(/main session \d+k|main session \d(\.\d)? M/);
  });

  test("24 h: hourly buckets, the last 24 hours, and the range goes to the Worker", async ({ page }) => {
    const urls = await openConsumption(page);
    await rangeButton(page, "24 h").click();
    await expect(page.locator("caption")).toHaveText("Each thread in the last 24 hours");
    await expect(rangeButton(page, "24 h")).toHaveAttribute("aria-pressed", "true");
    expect(urls.at(-1)?.searchParams.get("range")).toBe("24h");
    expect(urls.at(-1)?.searchParams.get("utc_offset")).toBe("0");
    await expect(page.getByText("Points of the cap per 1 h · hover a point for every thread")).toBeVisible();
    await expect(page.getByLabel("Totals")).toContainText("of the weekly cap");
    expect(await chart(page).locator("rect title").count()).toBe(24);
  });

  test("30 days: points are summed (pts), never a percent, and the resets are marked", async ({ page }) => {
    await openConsumption(page);
    await rangeButton(page, "30 days").click();
    await expect(page.locator("caption")).toHaveText("Each thread in the last 30 days");
    await expect(page.getByLabel("Totals")).toContainText(`summed over the ${MONTH_WINDOWS} weekly windows it touches`);
    const cap = rows(page).first().locator("td").last();
    await expect(cap).toHaveText(/^\d+ pts$/);
    await expect(page.getByRole("row", { name: /All threads/ })).toContainText(/\d+ pts$/);
    await expect(page.getByTestId("consumption-reset")).toHaveCount(4);
    await expect(page.getByTestId("consumption-reset").first()).toContainText("Reset");
    await expect(page.getByLabel("Totals")).toContainText(/\d+ cap points/);
    expect(await chart(page).locator("rect title").count()).toBe(31);
  });

  test("a thread whose cost is unknown shows a dash in Of the cap, never 0", async ({ page }) => {
    await openConsumption(page, (url) => {
      const data = demoConsumption(rangeOf(url));
      const [first, ...rest] = data.threads;
      return { ...data, threads: first ? [{ ...first, points: null }, ...rest] : rest, totals: { ...data.totals, points: null } };
    });
    await expect(rows(page).first().locator("td").last()).toHaveText("–");
    await expect(page.getByRole("row", { name: /All threads/ }).locator("td").last()).toHaveText("–");
  });

  test("the phone draws a 360 wide chart with no end labels", async ({ page }) => {
    test.skip(!isPhone(), "phone layout only");
    await openConsumption(page);
    await expect(chart(page)).toHaveAttribute("viewBox", "0 0 360 230");
    await expect(chart(page).locator("text", { hasText: /^Claude chat$/ })).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Views" })).toBeVisible();
  });

  test("the desktop chart is 1000 wide and names its top four threads at the line ends", async ({ page }) => {
    test.skip(isPhone(), "desktop layout only");
    await openConsumption(page);
    await expect(chart(page)).toHaveAttribute("viewBox", "0 0 1000 300");
    await expect(chart(page).locator("text", { hasText: /^main session$/ })).toHaveCount(1);
    await expect(chart(page).locator("text", { hasText: /^Night builds$/ })).toHaveCount(1);
  });

  test("a wait over 500 ms shows the loading card, after the 500 ms and not before", async ({ page }) => {
    await pausedClock(page);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const closed = new Promise<void>((resolve) => page.once("close", () => resolve()));
    let markRequested: () => void = () => {};
    const requested = new Promise<void>((resolve) => {
      markRequested = resolve;
    });
    await page.route(CONSUMPTION_ROUTE, async (route) => {
      markRequested();
      await Promise.race([gate, closed]);
      await route.fulfill({ json: demoConsumption() }).catch(() => {});
    });
    await page.goto(PAGE);
    await requested;
    await expectLoadingAfterDelay(
      page,
      () => expect(page.getByText("Loading consumption…")).toHaveCount(0),
      () => expect(page.getByRole("status", { name: "Loading consumption…" })).toBeVisible(),
    );
    expect(await css(page, ".state-card", "background-color")).toBe(rgbOf(palette().card ?? ""));
    release();
    await expect(rows(page)).toHaveCount(DEMO_THREADS.length);
    await expect(page.getByText("Loading consumption…")).toHaveCount(0);
  });

  test("a range with no use shows the empty card naming the range", async ({ page }) => {
    await openConsumption(page, (url) => (rangeOf(url) === UsageRange.Day ? emptyConsumption(UsageRange.Day) : demoConsumption(rangeOf(url))));
    await rangeButton(page, "24 h").click();
    await expect(page.getByText("No usage in this range")).toBeVisible();
    await expect(page.getByText("No agent or chat reported tokens in the last 24 hours. Pick a longer range to see earlier use.")).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
  });

  test("a fix is marked at its merge time's place on the chart, and the impact tile reads down 74% as an early read (Slice 69)", async ({ page }) => {
    await openConsumption(page, (url) => withFix(demoConsumption(rangeOf(url))));
    const marker = page.getByTestId("consumption-fix");
    await expect(marker).toHaveCount(1);
    const label = isPhone() ? "Fix" : `Fix to slice/review merged · ${FIX_WHEN}`;
    await expect(marker.locator("text")).toHaveText(label);
    await expect(marker.locator("title")).toHaveText("Stop review pass 3 · fixes slice/review, plan/sync");
    const frame = isPhone() ? { width: 360, left: 40, right: 8 } : { width: 1000, left: 56, right: 170 };
    const buckets = demoConsumption(UsageRange.Window).buckets;
    const index = (Date.parse(FIX_MERGED) - Date.parse(buckets[0]?.start ?? "")) / (6 * MS_PER_HOUR);
    const want = frame.left + ((frame.width - frame.left - frame.right) * index) / (buckets.length - 1);
    expect(Number(await marker.locator("line").getAttribute("x1"))).toBeCloseTo(want, 0);
    expect(await marker.locator("line").getAttribute("stroke")).toBe("var(--doneFg)");
    const tile = page.getByTestId("consumption-impact");
    await expect(tile).toContainText(`Since the fix to slice/review (${FIX_WHEN})`);
    await expect(tile).toContainText("−74%");
    await expect(tile).toContainText("slice/review uses 0.08 points an hour, down from 0.31 · most of it in main session · demo-app · 14 h of data, an early read");
    expect(await css(page, "[data-testid=consumption-impact]", "background-color")).toBe(rgbOf(palette().goodBg ?? ""));
    expect(await css(page, "[data-testid=consumption-impact]", "border-top-color")).toBe(rgbOf(palette().goodBd ?? ""));
  });

  test("the impact tile follows the measure, and past 24 hours of data it is no longer an early read", async ({ page }) => {
    await openConsumption(page, (url) => withFix(demoConsumption(rangeOf(url)), { hours_of_data: 30, early_read: false }));
    const tile = page.getByTestId("consumption-impact");
    await expect(tile).toContainText("0.08 points an hour, down from 0.31");
    await expect(tile).toContainText("30 h of data");
    await expect(tile).not.toContainText("early read");
    await measureButton(page, "Tokens").click();
    await expect(tile).toContainText("slice/review uses 16k tokens an hour, down from 62k ·");
    await expect(tile).toContainText("−74%");
  });

  test("a fix whose process has no earlier runs says so, with no percentage", async ({ page }) => {
    await openConsumption(page, (url) => withFix(demoConsumption(rangeOf(url)), { has_earlier_runs: false }));
    const tile = page.getByTestId("consumption-impact");
    await expect(tile).toContainText("slice/review: no earlier runs to compare");
    await expect(tile).toContainText("14 h of data, an early read");
    await expect(tile).not.toContainText("%");
  });

  test("a fix whose process has not run since the merge says so, never a 100% drop", async ({ page }) => {
    await openConsumption(page, (url) =>
      withFix(demoConsumption(rangeOf(url)), { has_runs_since: false, rates: { points: { before: 0.31, since: null, change: null }, tokens: { before: 62_000, since: null, change: null } } }),
    );
    const tile = page.getByTestId("consumption-impact");
    await expect(tile).toContainText("slice/review: no runs since the fix");
    await expect(tile).not.toContainText("%");
  });

  test("an unchanged cost reads 'unchanged', and a cut read says it is partial", async ({ page }) => {
    const same = { change: 0 };
    await openConsumption(page, (url) =>
      withFix(demoConsumption(rangeOf(url)), { partial: true, rates: { points: { before: 0.5, since: 0.5, ...same }, tokens: { before: 5, since: 5, ...same } } }),
    );
    const tile = page.getByTestId("consumption-impact");
    await expect(tile).toContainText("unchanged from 0.50");
    await expect(tile).toContainText("partial: only the newest runs of this process were read");
    await expect(tile).not.toContainText("down from");
  });

  test("30 days marks the fix but shows no impact tile; a range with no fix has neither", async ({ page }) => {
    await openConsumption(page, (url) => (rangeOf(url) === UsageRange.Window ? demoConsumption(UsageRange.Window) : withFix(demoConsumption(rangeOf(url)))));
    await expect(page.getByTestId("consumption-fix")).toHaveCount(0);
    await expect(page.getByTestId("consumption-impact")).toHaveCount(0);
    await rangeButton(page, "30 days").click();
    await expect(page.getByTestId("consumption-fix")).toHaveCount(1);
    await expect(page.getByTestId("consumption-impact")).toHaveCount(0);
  });

  test("a failed load shows the status and Retry loads again", async ({ page }) => {
    let failing = true;
    await openConsumption(page, (url) => (failing ? 503 : demoConsumption(rangeOf(url))));
    await expect(page.getByText("Couldn’t load consumption")).toBeVisible();
    await expect(page.getByText("The usage API answered 503 (service unavailable).")).toBeVisible();
    expect(await css(page, ".state-card svg", "stroke")).toBe(rgbOf(palette().danger ?? ""));
    failing = false;
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(rows(page)).toHaveCount(DEMO_THREADS.length);
  });

  test("the forecast shows the used line and both pace lines, the cap-reached end label and the sentence (Slice 71)", async ({ page }) => {
    await openConsumption(page);
    const card = page.getByTestId("forecast-card");
    await expect(card.getByRole("heading", { name: "This week’s cap, and where it is heading" })).toBeVisible();
    await expect(card).toContainText("Resets Tue 17 Nov, 08:00 · estimates, could be 10 to 20% off");
    for (const name of ["Used so far", "Pace before the fix", "Pace since the fix"]) await expect(card.getByText(name, { exact: true })).toBeVisible();
    const chartLines = page.getByTestId("forecast-chart");
    for (const line of ["used", "before", "pace", "band"]) await expect(chartLines.locator(`path[data-line='${line}']`)).toHaveCount(1);
    await expect(page.getByTestId("forecast-line")).toHaveText(
      "Used so far: 62%. Before the fix to slice/review this week was heading for the cap by Monday. At the pace since the fix it ends near 74%.",
    );
    await expect(chartLines).toHaveAttribute("viewBox", isPhone() ? "0 0 360 220" : "0 0 760 280");
    await expect(page.getByTestId("forecast-end")).toHaveText(isPhone() ? [] : ["Cap reached Mon 06:00", "74% at this pace"]);
  });

  test("the forecast colours come from the page palette and the pace lines are dotted", async ({ page }) => {
    await openConsumption(page);
    const chartLines = page.getByTestId("forecast-chart");
    const stroke = (line: string) => chartLines.locator(`path[data-line='${line}']`).evaluate((el) => getComputedStyle(el).stroke);
    expect(await stroke("used")).toBe(rgbOf(palette().text ?? ""));
    expect(await stroke("before")).toBe(rgbOf(palette().muted ?? ""));
    expect(await stroke("pace")).toBe(rgbOf(palette().text ?? ""));
    await expect(chartLines.locator("path[data-line='pace']")).toHaveAttribute("stroke-dasharray", "2 4");
    await expect(chartLines.locator("path[data-line='band']")).toHaveAttribute("fill", "var(--findBg)");
  });

  test("a line that crosses the cap is labelled with when, on the desktop", async ({ page }) => {
    await openConsumption(page, (url) => ({ ...demoConsumption(rangeOf(url)), forecast: demoForecast({ paceSince: 0.6 }) }));
    await expect(page.getByTestId("forecast-line")).toContainText("At the pace since the fix it reaches the cap Mon 20:00.");
    if (isPhone()) return;
    await expect(page.getByTestId("forecast-end")).toHaveText(["Cap reached Mon 20:00", "Cap reached Mon 06:00"]);
  });

  test("with no fix in the week there is one pace line, At this pace", async ({ page }) => {
    await openConsumption(page, (url) => ({ ...demoConsumption(rangeOf(url)), forecast: demoForecast({ withFix: false }) }));
    const card = page.getByTestId("forecast-card");
    await expect(card.getByText("At this pace", { exact: true })).toBeVisible();
    await expect(card.getByText("Pace before the fix")).toHaveCount(0);
    await expect(page.getByTestId("forecast-chart").locator("path[data-line='before']")).toHaveCount(0);
    await expect(page.getByTestId("forecast-line")).toHaveText("Used so far: 88%. At this pace it reaches the cap Mon 06:00.");
  });

  test("at the cap the card shows only Used so far and when the cap was first reached", async ({ page }) => {
    const base = demoForecast({ withFix: false });
    if (!base.ready) throw new Error("expected a ready forecast");
    const hit = base.used[base.used.length - 1]?.at ?? base.window_start;
    const capped = { ...base, now_percent: 100, cap_reached_at: hit, fix: null, before: null, pace: null, band: null };
    await openConsumption(page, (url) => ({ ...demoConsumption(rangeOf(url)), forecast: capped }));
    const chartLines = page.getByTestId("forecast-chart");
    await expect(chartLines.locator("path[data-line='used']")).toHaveCount(1);
    for (const line of ["pace", "band", "before"]) await expect(chartLines.locator(`path[data-line='${line}']`)).toHaveCount(0);
    await expect(page.getByTestId("forecast-end")).toHaveCount(0);
    await expect(page.getByTestId("forecast-line")).toHaveText(/^Used so far: 100%\. Cap reached \w{3} \d\d:00\.$/);
  });

  test("under 12 hours of reports the forecast says Too early to forecast, with no chart", async ({ page }) => {
    await openConsumption(page, (url) => ({ ...demoConsumption(rangeOf(url)), forecast: demoForecast({ lastHour: 3, withFix: false }) }));
    const early = page.getByTestId("forecast-early");
    await expect(early.getByText("Too early to forecast")).toBeVisible();
    await expect(early).toContainText("The week started 3 hours ago. The forecast and the suggestions’ effect show after 12 hours of reports.");
    await expect(page.getByTestId("forecast-chart")).toHaveCount(0);
  });

  test("the forecast is the current week on every range", async ({ page }) => {
    await openConsumption(page);
    await expect(page.getByTestId("forecast-card")).toBeVisible();
    await rangeButton(page, "30 days").click();
    await expect(page.getByTestId("forecast-card")).toBeVisible();
    await rangeButton(page, "24 h").click();
    await expect(page.getByTestId("forecast-card")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("forecast-card")).toBeVisible();
  });

  test("the forecast stays under the empty card when the range has no threads", async ({ page }) => {
    await openConsumption(page, (url) => (rangeOf(url) === UsageRange.Day ? emptyConsumption(UsageRange.Day) : demoConsumption(rangeOf(url))));
    await rangeButton(page, "24 h").click();
    await expect(rows(page)).toHaveCount(0);
    await expect(page.getByText("No usage in this range")).toBeVisible();
    await expect(page.getByTestId("forecast-card")).toBeVisible();
    await rangeButton(page, "This week").click();
    await expect(page.getByTestId("forecast-card")).toBeVisible();
  });

  test("no forecast card without a weekly window", async ({ page }) => {
    await openConsumption(page, (url) => ({ ...demoConsumption(rangeOf(url)), forecast: null }));
    await expect(rows(page)).toHaveCount(DEMO_THREADS.length);
    await expect(page.getByTestId("forecast-card")).toHaveCount(0);
    await expect(page.getByTestId("forecast-early")).toHaveCount(0);
  });
});
