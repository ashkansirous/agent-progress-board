import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { earlierTime, readConsumption } from "../src/application/consumption";
import { reportFix } from "../src/application/fixes";
import { reportCap, parseUsageQuery } from "../src/application/usage";
import { parseConfig } from "../src/config";
import { D1ItemRepository } from "../src/infrastructure/d1Repository";
import { resetBoard } from "./helpers";
import { BAND_SHARE, FORECAST_MIN_HOURS, forecastOf, WINDOW_HOURS, windowResetMs, withSuggestions, type Forecast, type ForecastInput, type ForecastReading } from "../src/domain/forecast";

const MS_PER_HOUR = 3_600_000;
const START = Date.parse("2026-11-10T08:00:00.000Z");
const RESET = new Date(START + 168 * MS_PER_HOUR).toISOString();
const at = (hours: number): string => new Date(START + hours * MS_PER_HOUR).toISOString();

/** One reading an hour apart from hour 1 to `hours`, growing `perHour` points an hour (a window that began at a reset, so 0 at the start). */
function steady(hours: number, perHour: number): ForecastReading[] {
  return Array.from({ length: hours }, (_, i) => ({ at: at(i + 1), percent: (i + 1) * perHour }));
}

function input(over: Partial<ForecastInput> = {}): ForecastInput {
  return { window_start: at(0), resets_at: RESET, now: at(48), readings: steady(48, 0.5), fix: null, ...over };
}

/** A ready forecast that still projects a pace (the cap is not reached yet). */
function ready(forecast: Forecast) {
  if (!forecast.ready || forecast.pace === null || forecast.band === null) throw new Error("expected a ready forecast with a pace");
  return { ...forecast, pace: forecast.pace, band: forecast.band };
}

describe("forecastOf", () => {
  it("is not ready under 12 hours of reports, and says how many it has", () => {
    const early = forecastOf(input({ now: at(11), readings: steady(11, 0.5) }));
    expect(early.ready).toBe(false);
    expect(early.hours_of_reports).toBe(10);
    expect(forecastOf(input({ now: at(FORECAST_MIN_HOURS + 1), readings: steady(FORECAST_MIN_HOURS + 1, 0.5) })).ready).toBe(true);
  });

  it("is not ready with no readings", () => {
    expect(forecastOf(input({ readings: [] }))).toEqual({ ready: false, hours_of_reports: 0, hours_in_window: 48 });
  });

  it("says the window's real age, not the span of its readings, in the early state", () => {
    const early = forecastOf(input({ now: at(100), readings: [{ at: at(96), percent: 5 }, { at: at(99), percent: 6 }] }));
    expect(early).toEqual({ ready: false, hours_of_reports: 3, hours_in_window: 100 });
  });

  it("assumes a reset a week after the start when none is known, and the caller can tell it is past", () => {
    expect(windowResetMs(at(0), null)).toBe(START + 168 * MS_PER_HOUR);
    expect(windowResetMs(at(0), at(100))).toBe(START + 100 * MS_PER_HOUR);
  });

  it("with no fix has one pace line from the last reading to the reset", () => {
    const forecast = ready(forecastOf(input()));
    expect(forecast.fix).toBeNull();
    expect(forecast.before).toBeNull();
    expect(forecast.now_percent).toBe(24);
    expect(forecast.pace.end_percent).toBeCloseTo(24 + 0.5 * 120, 6);
    expect(forecast.pace.cap_reached_at).toBeNull();
    expect(forecast.pace.to).toEqual({ at: RESET, percent: forecast.pace.end_percent });
  });

  it("reads the pace before and since the fix from the readings around it", () => {
    // 1 point an hour for 24 hours, then 0.25 an hour.
    const readings = Array.from({ length: 48 }, (_, i) => ({ at: at(i + 1), percent: i + 1 <= 24 ? i + 1 : 24 + (i + 1 - 24) * 0.25 }));
    const forecast = ready(forecastOf(input({ readings, fix: { merged_at: at(24), name: "slice/review" } })));
    expect(forecast.fix).toEqual({ at: at(24), percent: 24, name: "slice/review" });
    expect(forecast.before?.from).toEqual({ at: at(24), percent: 24 });
    expect(forecast.before?.end_percent).toBeCloseTo(24 + 1 * 144, 6);
    expect(forecast.pace.from).toEqual({ at: at(48), percent: 30 });
    expect(forecast.pace.end_percent).toBeCloseTo(30 + 0.25 * 120, 6);
  });

  it("names when a line crosses the cap and stops it there", () => {
    const forecast = ready(forecastOf(input({ readings: steady(48, 1) })));
    // 48 at hour 48, 1 an hour: 100 at hour 100.
    expect(forecast.pace.cap_reached_at).toBe(at(100));
    expect(forecast.pace.to).toEqual({ at: at(100), percent: 100 });
    expect(forecast.pace.end_percent).toBeCloseTo(168, 6);
  });

  it("at or over the cap names the first reading at it and projects nothing (Decision 8)", () => {
    const readings = [...steady(48, 1), { at: at(60), percent: 100 }, { at: at(70), percent: 100 }, { at: at(80), percent: 100 }];
    const forecast = forecastOf(input({ now: at(80), readings: [...readings].reverse(), fix: { merged_at: at(20), name: "x" } }));
    if (!forecast.ready) throw new Error("expected ready");
    expect(forecast.cap_reached_at).toBe(at(60));
    expect([forecast.pace, forecast.band, forecast.before, forecast.fix]).toEqual([null, null, null, null]);
    expect(forecast.now_percent).toBe(100);
  });

  it("shows the capped card when the cap is reached inside the first 12 hours, not the early state", () => {
    const readings = [{ at: at(2), percent: 40 }, { at: at(5), percent: 100 }];
    const forecast = forecastOf(input({ now: at(8), readings }));
    if (!forecast.ready) throw new Error("expected ready");
    expect(forecast.cap_reached_at).toBe(at(5));
    expect(forecast.pace).toBeNull();
  });

  it("clips the band to the cap and counts a pace that rounds to the cap as reaching it", () => {
    const over = ready(forecastOf(input({ readings: steady(48, 1) })));
    expect(over.band.high).toBe(100);
    expect(over.band.low).toBeLessThanOrEqual(100);
    // The overall pace from 0 at hour 0 is X/48 an hour, so the end at hour 168 is 3.5 X: X = 28.46 ends at about 99.6.
    const rounds = ready(forecastOf(input({ readings: [{ at: at(1), percent: 0 }, { at: at(48), percent: 28.46 }] })));
    expect(rounds.pace.end_percent).toBeGreaterThanOrEqual(99.5);
    expect(rounds.pace.end_percent).toBeLessThan(100);
    expect(rounds.pace.cap_reached_at).not.toBeNull();
    expect(Date.parse(rounds.pace.cap_reached_at ?? "")).toBeLessThanOrEqual(Date.parse(RESET));
  });

  it("does not depend on the order of the readings", () => {
    const sorted = forecastOf(input());
    expect(forecastOf(input({ readings: [...steady(48, 0.5)].reverse() }))).toEqual(sorted);
  });

  it("puts the band at 15 percent of the growth left either side", () => {
    const forecast = ready(forecastOf(input()));
    const growth = forecast.pace.end_percent - forecast.now_percent;
    expect(forecast.band.low).toBeCloseTo(forecast.pace.end_percent - growth * BAND_SHARE, 6);
    expect(forecast.band.high).toBeCloseTo(forecast.pace.end_percent + growth * BAND_SHARE, 6);
  });

  it("ignores a fix with under an hour of data since it, and draws one pace over the whole window", () => {
    const forecast = ready(forecastOf(input({ fix: { merged_at: at(47.5), name: "x" } })));
    expect(forecast.fix).toBeNull();
    expect(forecast.before).toBeNull();
    expect(forecast.pace.end_percent).toBeCloseTo(24 + 0.5 * 120, 6);
  });

  it("leaves out the pace before when the fix came in the first hour", () => {
    const forecast = ready(forecastOf(input({ fix: { merged_at: at(0.5), name: "x" } })));
    expect(forecast.fix?.name).toBe("x");
    expect(forecast.before).toBeNull();
  });

  it("takes a window with no known reset to last 168 hours", () => {
    expect(ready(forecastOf(input({ resets_at: null }))).resets_at).toBe(RESET);
  });

  it("starts the used line at 0 when the window began at a reset", () => {
    const forecast = ready(forecastOf(input()));
    expect(forecast.used[0]).toEqual({ at: at(0), percent: 0 });
    expect(forecast.used).toHaveLength(49);
  });
});

describe("withSuggestions", () => {
  const POINTS = 14;
  const SPREAD = 3;
  /** 24% at hour 48 and 0.5 an hour: ends at 84% with 120 hours left. */
  const base = (): Forecast => forecastOf(input());

  it("takes the ticked points, scaled to the hours left over a week, off the end", () => {
    const forecast = ready(base());
    const withThem = withSuggestions(forecast, [{ points_per_week: POINTS, spread: 0 }, { points_per_week: POINTS, spread: 0 }]);
    const left = 120;
    expect(withThem?.ticked).toBe(2);
    expect(withThem?.line.end_percent).toBeCloseTo(forecast.pace.end_percent - (2 * POINTS * left) / WINDOW_HOURS, 6);
    expect(withThem?.line.from).toEqual(forecast.pace.from);
  });

  it("widens the band by the summed spread scaled the same way, either side of the band share", () => {
    const forecast = ready(base());
    const withThem = withSuggestions(forecast, [{ points_per_week: POINTS, spread: SPREAD }, { points_per_week: POINTS, spread: SPREAD }]);
    const end = withThem?.line.end_percent ?? 0;
    const growth = end - forecast.now_percent;
    const spread = (2 * SPREAD * 120) / WINDOW_HOURS;
    expect(withThem?.band.low).toBeCloseTo(end - growth * BAND_SHARE - spread, 6);
    expect(withThem?.band.high).toBeCloseTo(end + growth * BAND_SHARE + spread, 6);
  });

  it("never ends below what is already used, and stops at the cap when it still gets there", () => {
    const forecast = ready(base());
    expect(withSuggestions(forecast, [{ points_per_week: 1000, spread: 0 }])?.line.end_percent).toBe(forecast.now_percent);
    const hot = ready(forecastOf(input({ readings: steady(48, 1) })));
    const stillOver = withSuggestions(hot, [{ points_per_week: 7, spread: 0 }]);
    expect(stillOver?.line.cap_reached_at).not.toBeNull();
    expect(stillOver?.band.high).toBe(100);
  });

  it("is null with nothing ticked, before the forecast is ready, and once the cap is reached", () => {
    expect(withSuggestions(base(), [])).toBeNull();
    expect(withSuggestions(forecastOf(input({ readings: [] })), [{ points_per_week: 1, spread: 0 }])).toBeNull();
    const capped = forecastOf(input({ readings: [...steady(48, 1), { at: at(60), percent: 100 }], now: at(60) }));
    expect(withSuggestions(capped, [{ points_per_week: 1, spread: 0 }])).toBeNull();
  });
});

describe("the forecast in the Consumption answer", () => {
  const NOW = new Date(START + 48 * MS_PER_HOUR);
  const clock = { now: () => NOW };
  const repo = () => new D1ItemRepository(env.DB);
  const config = () => parseConfig(undefined).usage;
  const seed = async (hours: number, perHour: number) => {
    for (let h = 1; h <= hours; h++) await reportCap(repo(), { taken_at: at(h), plan: "plan-a", windows: [{ kind: "weekly", percent: h * perHour, reset_at: RESET }] });
  };
  const answer = (range: string) => readConsumption(repo(), parseUsageQuery(new URLSearchParams({ range })), config(), clock);

  beforeEach(async () => {
    await resetBoard();
    await env.DB.prepare("DELETE FROM fixes").run();
  });

  it("is there on every range, from the cap's own readings, and names the newest fix inside the week", async () => {
    await seed(48, 0.5);
    await reportFix(repo(), { key: "demo-org/demo-app/pull-1", merged_at: at(30), link: "https://example.com/pull/1", title: "Stop review pass", targets: [{ process: "slice/review" }] }, clock);
    for (const range of ["24h", "window", "30d"]) {
      const forecast = (await answer(range)).forecast;
      expect(forecast?.ready).toBe(true);
      if (forecast?.ready) {
        expect(forecast.now_percent).toBe(24);
        expect(forecast.fix?.name).toBe("slice/review");
        expect(forecast.resets_at).toBe(RESET);
      }
    }
  });

  it("is not ready under 12 hours of reports, and absent without a weekly reading", async () => {
    expect((await answer("window")).forecast).toBeNull();
    await seed(5, 0.5);
    expect((await answer("window")).forecast).toEqual({ ready: false, hours_of_reports: 4, hours_in_window: 47 });
  });

  it("is null when the reset is unknown and the assumed week (start plus 168 hours) is already over", async () => {
    for (let h = 1; h <= 20; h++) await reportCap(repo(), { taken_at: at(h), plan: "plan-a", windows: [{ kind: "weekly", percent: h * 0.5 }] });
    const later = { now: () => new Date(START + 9 * 24 * MS_PER_HOUR) };
    const forecast = (await readConsumption(repo(), parseUsageQuery(new URLSearchParams({ range: "window" })), config(), later)).forecast;
    expect(forecast).toBeNull();
  });

  it("names a fix inside the week even when the range starts after it", async () => {
    await seed(48, 0.5);
    await reportFix(repo(), { key: "demo-org/demo-app/pull-1", merged_at: at(10), link: "https://example.com/pull/1", title: "Stop review pass", targets: [{ process: "slice/review" }] }, clock);
    const answered = await answer("24h");
    expect(answered.fixes).toHaveLength(0);
    const forecast = answered.forecast;
    expect(forecast?.ready && forecast.fix?.name).toBe("slice/review");
  });
});

describe("earlierTime", () => {
  it("compares moments, not text, and keeps the chosen string as it is", () => {
    // As text "…00Z" > "…00.500Z" ('Z' sorts after '.'), though it is the earlier moment.
    expect(earlierTime("2026-11-30T10:00:00Z", "2026-11-30T10:00:00.500Z")).toBe("2026-11-30T10:00:00Z");
    expect(earlierTime("2026-11-30T10:00:00.500Z", "2026-11-30T10:00:00Z")).toBe("2026-11-30T10:00:00Z");
    expect(earlierTime("2026-11-30T09:59:59Z", "2026-11-30T10:00:00.000Z")).toBe("2026-11-30T09:59:59Z");
    expect(earlierTime("2026-11-30T10:00:00.000Z", "2026-11-30T10:00:00Z")).toBe("2026-11-30T10:00:00Z");
  });
});
