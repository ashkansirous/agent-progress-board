import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { Measure } from "../src/api/consumptionDto";
import { appliedFindings, readFixes } from "../src/application/fixes";
import { IMPACT_RUN_LIMIT } from "../src/application/ports";
import type { Costing } from "../src/application/usage";
import type { CapCostFit } from "../src/domain/capCost";
import { D1ItemRepository } from "../src/infrastructure/d1Repository";
import { callTool, READ_TOKEN, resetBoard } from "./helpers";

const FINDING = "demo-app/finding-low-yield-1a2b3c4d5e";
const OTHER_FINDING = "demo-app/finding-big-model-9f8e7d6c5b";
const PR = "https://github.com/demo-org/demo-app/pull/42";
const FIX_KEY = "demo-org/demo-app/pull-42";
const MERGED = "2026-12-01T12:00:00.000Z";
const HOUR = 3_600_000;
const NOW = new Date(Date.parse(MERGED) + 14 * HOUR);
const repo = () => new D1ItemRepository(env.DB);
const at = (hoursFromMerge: number): string => new Date(Date.parse(MERGED) + hoursFromMerge * HOUR).toISOString();

beforeEach(async () => {
  await resetBoard();
  await env.DB.prepare("DELETE FROM fixes").run();
});

const FIX = { key: FIX_KEY, merged_at: MERGED, link: PR, title: "Stop review pass 3", targets: [{ finding_key: FINDING }, { process: "slice/review" }] };

async function seedFinding(key: string, status = "open", process = "slice/review"): Promise<void> {
  await callTool("report_progress", {
    key, project: "demo-app", type: "finding", status, priority: "P3", title: `${process}: later passes found little`,
    details_md: `**Detector:** low-yield · **Process:** ${process} · **Runs:** 12\n**Estimated saving:** time 10 min`,
  });
}

async function card(key: string): Promise<{ status: string; why: string | null; details_md: string | null } | null> {
  return env.DB.prepare("SELECT status, why, details_md FROM items WHERE key = ?1").bind(key).first();
}

describe("report_fix", () => {
  it("stores GitHub's merge time as sent, not the report time, and marks the named finding done with no close marker", async () => {
    await seedFinding(FINDING);
    const before = await card(FINDING);
    const reply = await callTool("report_fix", FIX);
    expect(reply.isError).toBeFalsy();
    expect(reply.data).toMatchObject({ key: FIX_KEY, stored: true, merged_at: MERGED, applied: [FINDING], not_marked: [] });
    const row = await env.DB.prepare("SELECT key, merged_at, link, title, targets FROM fixes").first<Record<string, string>>();
    expect(row).toEqual({ key: FIX_KEY, merged_at: MERGED, link: PR, title: "Stop review pass 3", targets: JSON.stringify(FIX.targets) });
    const after = await card(FINDING);
    // The card keeps its own `why`; the applied note goes in front of the details, which keep the process line.
    expect(after).toMatchObject({ status: "done", why: before?.why ?? null });
    expect(after?.details_md).toBe(`Applied by ${PR}\n\n${before?.details_md}`);
  });

  it("keeps the finding's estimated saving in `why` when it is marked applied", async () => {
    await seedFinding(FINDING);
    await env.DB.prepare("UPDATE items SET why = 'Estimated saving: 40k tokens a week' WHERE key = ?1").bind(FINDING).run();
    await callTool("report_fix", FIX);
    expect((await card(FINDING))?.why).toBe("Estimated saving: 40k tokens a week");
  });

  it("marks only the stored fix's targets when a repeat names others", async () => {
    await seedFinding(FINDING);
    await seedFinding(OTHER_FINDING);
    await callTool("report_fix", { ...FIX, targets: [{ finding_key: FINDING }] });
    const again = await callTool("report_fix", { ...FIX, targets: [{ finding_key: FINDING }, { finding_key: OTHER_FINDING }] });
    expect(again.data).toMatchObject({ stored: false, applied: [FINDING], not_marked: [] });
    expect((await card(OTHER_FINDING))?.status).toBe("open");
  });

  it("is idempotent: a repeat stores nothing new and writes no second event", async () => {
    await seedFinding(FINDING);
    await callTool("report_fix", FIX);
    const events = (await env.DB.prepare("SELECT COUNT(*) AS n FROM events").first<{ n: number }>())?.n;
    const again = await callTool("report_fix", { ...FIX, title: "A changed title", merged_at: "2026-12-01T13:00:00.000Z" });
    expect(again.data).toMatchObject({ stored: false, merged_at: MERGED, applied: [FINDING] });
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM fixes").first<{ n: number }>())?.n).toBe(1);
    expect((await env.DB.prepare("SELECT title, merged_at FROM fixes").first())).toEqual({ title: "Stop review pass 3", merged_at: MERGED });
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM events").first<{ n: number }>())?.n).toBe(events);
  });

  it("stores a finding key trimmed, so the card is found", async () => {
    await seedFinding(FINDING);
    const reply = await callTool("report_fix", { ...FIX, targets: [{ finding_key: `  ${FINDING} ` }] });
    expect(reply.data).toMatchObject({ applied: [FINDING], not_marked: [] });
    expect((await env.DB.prepare("SELECT targets FROM fixes").first<{ targets: string }>())?.targets).toBe(JSON.stringify([{ finding_key: FINDING }]));
  });

  it("a repeat marks again from the stored fix, so a card that was not markable the first time is marked on the retry", async () => {
    const first = await callTool("report_fix", { ...FIX, targets: [{ finding_key: FINDING }] });
    expect(first.data).toMatchObject({ stored: true, applied: [], not_marked: [FINDING] });
    await seedFinding(FINDING);
    const again = await callTool("report_fix", { ...FIX, targets: [{ finding_key: FINDING }] });
    expect(again.data).toMatchObject({ stored: false, applied: [FINDING], not_marked: [] });
    expect((await card(FINDING))?.status).toBe("done");
  });

  it("stores the fix when a named finding has no card, and says so", async () => {
    await seedFinding(OTHER_FINDING, "done");
    const reply = await callTool("report_fix", { ...FIX, targets: [{ finding_key: FINDING }, { finding_key: OTHER_FINDING }] });
    expect(reply.data).toMatchObject({ stored: true, applied: [OTHER_FINDING], not_marked: [FINDING] });
  });

  it("a reopened finding that was applied by the same link gets no second \"Applied by\" line (Slice 75)", async () => {
    await seedFinding(FINDING);
    await callTool("report_fix", FIX);
    const applied = await card(FINDING);
    await callTool("report_progress", { key: FINDING, status: "open" });
    await env.DB.prepare("UPDATE items SET details_md = ?2 WHERE key = ?1").bind(FINDING, applied?.details_md).run();
    await callTool("report_fix", FIX);
    const lines = ((await card(FINDING))?.details_md ?? "").split("\n").filter((line) => line.startsWith("Applied by"));
    expect(lines).toEqual([`Applied by ${PR}`]);
  });

  it("a reopened finding fixed by another PR has its first \"Applied by\" line replaced, the process line kept (Slice 77)", async () => {
    await seedFinding(FINDING);
    const before = await card(FINDING);
    await callTool("report_fix", FIX);
    await callTool("report_progress", { key: FINDING, status: "open" });
    const other = "https://github.com/example/repo/pull/99";
    await callTool("report_fix", { ...FIX, key: `${FIX_KEY}-2`, link: other });
    const details = (await card(FINDING))?.details_md ?? "";
    expect(details).toBe(`Applied by ${other}\n\n${before?.details_md}`);
  });

  it("a repeat with malformed targets is refused, though the fix is stored (Slice 77)", async () => {
    await seedFinding(FINDING);
    await callTool("report_fix", FIX);
    const again = await callTool("report_fix", { ...FIX, targets: [{ finding_key: "  " }] });
    expect(again.isError).toBe(true);
  });

  it("an archived finding, even a done one, is not marked and not reported applied (Slice 75)", async () => {
    await seedFinding(FINDING, "done");
    await env.DB.prepare("UPDATE items SET archived_at = ?2 WHERE key = ?1").bind(FINDING, MERGED).run();
    const reply = await callTool("report_fix", { ...FIX, targets: [{ finding_key: FINDING }] });
    expect(reply.data).toMatchObject({ applied: [], not_marked: [FINDING] });
  });

  it("a retry of a stored fix is not refused for its own skewed merge time (Slice 75)", async () => {
    await seedFinding(FINDING);
    await callTool("report_fix", FIX);
    const again = await callTool("report_fix", { ...FIX, merged_at: "2099-01-01T00:00:00Z" });
    expect(again.isError).toBeFalsy();
    expect(again.data).toMatchObject({ stored: false, merged_at: MERGED });
  });

  it("refuses a future merge time, a bad process key and an empty target list, and the read token", async () => {
    const future = await callTool("report_fix", { ...FIX, merged_at: "2099-01-01T00:00:00Z" });
    expect(future.isError).toBe(true);
    expect(future.text).toContain("merged_at");
    expect((await callTool("report_fix", { ...FIX, targets: [{ process: "Not A Key" }] })).isError).toBe(true);
    expect((await callTool("report_fix", { ...FIX, targets: [] })).isError).toBe(true);
    expect((await callTool("report_fix", FIX, READ_TOKEN)).isError).toBe(true);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM fixes").first<{ n: number }>())?.n).toBe(0);
  });
});

describe("applied, derived at read", () => {
  it("a finding is applied when a stored fix names it, at that fix's merge time", async () => {
    await callTool("report_fix", FIX);
    const applied = await appliedFindings(repo(), [FINDING, OTHER_FINDING]);
    expect([...applied.entries()]).toEqual([[FINDING, MERGED]]);
  });

  it("is derived for a finding named by an old fix, however many fixes came after it", async () => {
    await callTool("report_fix", FIX);
    const inserts = Array.from({ length: 510 }, (_, index) =>
      env.DB.prepare("INSERT INTO fixes (key, merged_at, link, title, targets, reported_at) VALUES (?1, ?2, 'https://example.test/x', 't', ?3, ?2)").bind(
        `demo/pull-${1000 + index}`,
        new Date(Date.parse(MERGED) + (index + 1) * 60_000).toISOString(),
        JSON.stringify([{ process: "slice/review" }]),
      ),
    );
    await env.DB.batch(inserts);
    expect([...(await appliedFindings(repo(), [FINDING])).keys()]).toEqual([FINDING]);
  });

  it("reads 150 finding keys at once, past D1's bind limit", async () => {
    await callTool("report_fix", FIX);
    const keys = [FINDING, ...Array.from({ length: 149 }, (_, index) => `demo-app/finding-none-${index}`)];
    expect([...(await appliedFindings(repo(), keys)).keys()]).toEqual([FINDING]);
  });
});

function costing(points: boolean): Costing {
  const fit = { models: [{ model: "m", enough: true, ownCap: null, perToken: { input: 0.001, cache_write: 0.001, cache_read: 0.001, output: 0.001 } }], environments: [] } as unknown as CapCostFit;
  return { fit: points ? fit : null, sharedReady: points, ownReady: false, stretches: 0, base: null, minStretches: 0, placed: new Map() };
}

async function seedRun(item: string, hoursFromMerge: number, process = "slice/review", tokens = 1000): Promise<void> {
  const ended = at(hoursFromMerge);
  await env.DB.prepare(
    `INSERT INTO step_runs (item_key, step_id, agent_id, writer, process_key, models, started_at, ended_at, started_source, ended_source, peak_context, compactions, seq, reported_at)
     VALUES (?1, ?2, '', 'w', ?3, ?4, ?5, ?5, 'observed', 'observed', 0, 0, 0, ?5)`,
  )
    .bind(item, `step-${item}-${hoursFromMerge}-${process}`, process, JSON.stringify([{ model: "m", input_tokens: tokens, cache_read_tokens: 0, cache_write_tokens: 0, output_tokens: 0 }]), ended)
    .run();
}

const RANGE = { from: at(-48), now: NOW };

describe("readFixes", () => {
  it("lists the fixes merged inside the range with the first target's name, and measures the newest fix", async () => {
    await seedFinding(FINDING);
    await callTool("report_fix", FIX);
    await seedRun("demo-app/slice-1", -100, "slice/review", 168_000);
    await seedRun("demo-app/slice-1", -3, "slice/review", 168_000);
    await seedRun("demo-app/slice-2", 5, "slice/review", 14_000);
    await seedRun("demo-app/slice-2", 5, "other/process", 99_000_000);
    const read = await readFixes(repo(), RANGE, costing(true), true);
    expect(read.fixes).toEqual([{ key: FIX_KEY, merged_at: MERGED, link: PR, title: "Stop review pass 3", name: "slice/review", names: ["slice/review", "slice/review"] }]);
    const impact = read.impact;
    expect(impact).toMatchObject({ fix_key: FIX_KEY, name: "slice/review", has_earlier_runs: true, early_read: true });
    expect(impact?.hours_of_data).toBeCloseTo(14);
    const tokens = impact?.rates[Measure.Tokens];
    // The board's first step run is 100 hours before the merge, so "before" is those 100 hours, not 168.
    expect(tokens?.before).toBeCloseTo(336_000 / 100);
    expect(tokens?.since).toBeCloseTo(14_000 / 14);
    expect(impact?.rates[Measure.Points].change).toBeCloseTo(tokens?.change ?? 0);
  });

  it("has no points rate while the estimate is not ready, but still has tokens", async () => {
    await callTool("report_fix", { ...FIX, targets: [{ process: "slice/review" }] });
    await seedRun("demo-app/slice-1", -3);
    await seedRun("demo-app/slice-1", 3);
    const read = await readFixes(repo(), RANGE, costing(false), true);
    expect(read.impact?.rates[Measure.Points]).toEqual({ before: null, since: null, change: null });
    expect(read.impact?.rates[Measure.Tokens].since).not.toBeNull();
  });

  it("says there are no earlier runs for a process with none before the merge, or a finding with no process", async () => {
    await callTool("report_fix", { ...FIX, targets: [{ process: "slice/review" }] });
    await seedRun("demo-app/slice-1", 3);
    expect((await readFixes(repo(), RANGE, costing(true), true)).impact?.has_earlier_runs).toBe(false);
    await env.DB.prepare("DELETE FROM fixes").run();
    await seedFinding(FINDING);
    await env.DB.prepare("UPDATE items SET details_md = 'no process line' WHERE key = ?1").bind(FINDING).run();
    await callTool("report_fix", { ...FIX, targets: [{ finding_key: FINDING }] });
    const read = await readFixes(repo(), RANGE, costing(true), true);
    expect(read.impact).toMatchObject({ has_earlier_runs: false, name: expect.stringContaining("later passes") });
    // A process never measured has unknown rates, never 0.
    expect(read.impact?.rates[Measure.Tokens]).toEqual({ before: null, since: null, change: null });
    expect(read.impact?.rates[Measure.Points]).toEqual({ before: null, since: null, change: null });
  });

  it("measures the first target that has a process, and says there are no runs since the merge when none ran", async () => {
    await seedFinding(FINDING);
    await env.DB.prepare("UPDATE items SET details_md = 'no process line' WHERE key = ?1").bind(FINDING).run();
    await callTool("report_fix", { ...FIX, targets: [{ finding_key: FINDING }, { process: "slice/review" }] });
    await seedRun("demo-app/slice-1", -3, "slice/review", 168_000);
    const impact = (await readFixes(repo(), RANGE, costing(true), true)).impact;
    expect(impact).toMatchObject({ name: "slice/review", has_earlier_runs: true, has_runs_since: false });
    expect(impact?.rates[Measure.Tokens]).toMatchObject({ since: null, change: null });
    expect(impact?.rates[Measure.Points]).toMatchObject({ since: null, change: null });
  });

  it("reads a range start without milliseconds as a moment, not as text", async () => {
    await callTool("report_fix", { ...FIX, merged_at: "2026-12-01T12:00:00.400Z" });
    const read = await readFixes(repo(), { from: "2026-12-01T12:00:00Z", now: NOW }, costing(true), false);
    expect(read.fixes.map((fix) => fix.key)).toEqual([FIX_KEY]);
  });

  it("says the read was partial and rates 'before' only over the hours the rows cover when the run limit cuts it", async () => {
    await callTool("report_fix", { ...FIX, targets: [{ process: "slice/review" }] });
    const rows = Array.from({ length: IMPACT_RUN_LIMIT }, (_, index) => {
      const ended = at(-1 - index * 0.01);
      return env.DB.prepare(
        `INSERT INTO step_runs (item_key, step_id, agent_id, writer, process_key, models, started_at, ended_at, started_source, ended_source, peak_context, compactions, seq, reported_at)
         VALUES ('demo-app/slice-1', ?1, '', 'w', 'slice/review', ?2, ?3, ?3, 'observed', 'observed', 0, 0, 0, ?3)`,
      ).bind(`s${index}`, JSON.stringify([{ model: "m", input_tokens: 10, cache_read_tokens: 0, cache_write_tokens: 0, output_tokens: 0 }]), ended);
    });
    await env.DB.batch(rows);
    await env.DB.prepare("INSERT INTO step_runs (item_key, step_id, agent_id, writer, process_key, models, started_at, ended_at, started_source, ended_source, peak_context, compactions, seq, reported_at) VALUES ('demo-app/slice-1', 'old', '', 'w', 'slice/review', '[]', ?1, ?1, 'observed', 'observed', 0, 0, 0, ?1)").bind(at(-160)).run();
    const impact = (await readFixes(repo(), RANGE, costing(true), true)).impact;
    expect(impact?.partial).toBe(true);
    // 5000 runs of 10 tokens over the 50.99 hours from the oldest kept run to the merge, not over the 160 hours of data.
    expect(impact?.rates[Measure.Tokens].before).toBeCloseTo(50_000 / (1 + (IMPACT_RUN_LIMIT - 1) * 0.01), 0);
  });

  it("reads before and since as two reads: a cut 'since' is partial, divided by the hours it covers, and does not crowd out 'before'", async () => {
    await callTool("report_fix", { ...FIX, targets: [{ process: "slice/review" }] });
    await seedRun("demo-app/slice-1", -3, "slice/review", 168_000);
    const rows = Array.from({ length: IMPACT_RUN_LIMIT + 1 }, (_, index) =>
      env.DB.prepare(
        `INSERT INTO step_runs (item_key, step_id, agent_id, writer, process_key, models, started_at, ended_at, started_source, ended_source, peak_context, compactions, seq, reported_at)
         VALUES ('demo-app/slice-1', ?1, '', 'w', 'slice/review', ?2, ?3, ?3, 'observed', 'observed', 0, 0, 0, ?3)`,
      ).bind(`s${index}`, JSON.stringify([{ model: "m", input_tokens: 10, cache_read_tokens: 0, cache_write_tokens: 0, output_tokens: 0 }]), at(13.9 - index * 0.002)),
    );
    await env.DB.batch(rows);
    const impact = (await readFixes(repo(), RANGE, costing(true), true)).impact;
    expect(impact?.partial).toBe(true);
    expect(impact?.has_earlier_runs).toBe(true);
    // 5000 runs of 10 tokens over the 10.1 hours from the oldest kept run (at 3.9 h) to now (14 h), not over the 14 hours since the merge.
    expect(impact?.rates[Measure.Tokens].since).toBeCloseTo(50_000 / (14 - (13.9 - (IMPACT_RUN_LIMIT - 1) * 0.002)), 0);
  });

  it("a read of exactly the run limit is whole, not partial", async () => {
    await callTool("report_fix", { ...FIX, targets: [{ process: "slice/review" }] });
    const rows = Array.from({ length: IMPACT_RUN_LIMIT }, (_, index) =>
      env.DB.prepare(
        `INSERT INTO step_runs (item_key, step_id, agent_id, writer, process_key, models, started_at, ended_at, started_source, ended_source, peak_context, compactions, seq, reported_at)
         VALUES ('demo-app/slice-1', ?1, '', 'w', 'slice/review', ?2, ?3, ?3, 'observed', 'observed', 0, 0, 0, ?3)`,
      ).bind(`s${index}`, JSON.stringify([{ model: "m", input_tokens: 10, cache_read_tokens: 0, cache_write_tokens: 0, output_tokens: 0 }]), at(13.9 - index * 0.002)),
    );
    await env.DB.batch(rows);
    expect((await readFixes(repo(), RANGE, costing(true), true)).impact?.partial).toBe(false);
  });

  it("shows no tile before an hour of data, none when not asked for, and no marker for a fix outside the range", async () => {
    await callTool("report_fix", FIX);
    const young = { from: at(-48), now: new Date(Date.parse(MERGED) + 30 * 60_000) };
    expect((await readFixes(repo(), young, costing(true), true)).impact).toBeNull();
    expect((await readFixes(repo(), RANGE, costing(true), false)).impact).toBeNull();
    expect((await readFixes(repo(), { from: at(1), now: NOW }, costing(true), true)).fixes).toEqual([]);
  });
});
