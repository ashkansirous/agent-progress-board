import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const MIGRATION = "0014_fixes.sql";
const COMMENT_LINE = /^\s*--.*$/gm;

function statementsOf(name: string): string[] {
  const found = env.TEST_MIGRATIONS.find((migration) => migration.name === name);
  if (!found) throw new Error(`no migration ${name}`);
  return found.queries.filter((query) => query.replace(COMMENT_LINE, "").trim() !== "");
}

const INSERT = "INSERT INTO fixes (key, merged_at, link, title, targets, reported_at) VALUES (?1, '2026-12-01T10:00:00.000Z', 'https://example.com/pull/1', 'T', '[]', '2026-12-01T11:00:00.000Z')";

describe("migration 0014", () => {
  it("creates the fixes table, one row per key, over a database that already holds items and step runs", async () => {
    await env.DB.batch([env.DB.prepare("DROP TABLE IF EXISTS fixes"), env.DB.prepare("DROP INDEX IF EXISTS idx_step_runs_started"), env.DB.prepare("DROP INDEX IF EXISTS idx_step_runs_process_ended")]);
    await env.DB.batch(statementsOf(MIGRATION).map((query) => env.DB.prepare(query)));
    await env.DB.prepare(INSERT).bind("demo/demo-app/pull-1").run();
    await expect(env.DB.prepare(INSERT).bind("demo/demo-app/pull-1").run()).rejects.toThrow();
    const rows = (await env.DB.prepare("SELECT key, merged_at, targets FROM fixes").all()).results;
    expect(rows).toEqual([{ key: "demo/demo-app/pull-1", merged_at: "2026-12-01T10:00:00.000Z", targets: "[]" }]);
    const index = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_fixes_merged'").first();
    expect(index).not.toBeNull();
    await env.DB.prepare("DELETE FROM fixes").run();
  });

  it("plans the impact reads on indexes: the first step run and one process's runs in a window never scan step_runs", async () => {
    const plan = async (sql: string, binds: string[] = []): Promise<string> => {
      const { results } = await env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind(...binds).all<{ detail: string }>();
      return results.map((row) => row.detail).join("\n");
    };
    const first = await plan("SELECT MIN(started_at) AS at FROM step_runs");
    expect(first).toContain("idx_step_runs_started");
    const window = await plan(
      "SELECT item_key, models, ended_at FROM step_runs WHERE process_key = ?1 AND ended_at >= ?2 AND ended_at < ?3 ORDER BY ended_at DESC LIMIT ?4",
      ["slice/review", "2026-11-24T00:00:00.000Z", "2026-12-02T00:00:00.000Z", "5000"],
    );
    expect(window).toContain("idx_step_runs_process_ended");
    expect(window).not.toContain("USE TEMP B-TREE");
  });
});
