// A key's project (the part before the first "/") in another case names the same card (Slice 85).
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { callTool, resetBoard } from "./helpers";

const CARD = { project: "demo-app", type: "slice", title: "Slice 3", status: "in_progress" };

async function keys(): Promise<string[]> {
  const rows = await env.DB.prepare("SELECT key FROM items ORDER BY key").all<{ key: string }>();
  return rows.results.map((row) => row.key);
}

async function fieldOf(key: string, field: "status" | "title" | "parent_key" | "needs_you"): Promise<string | null | undefined> {
  return (await env.DB.prepare(`SELECT ${field} AS value FROM items WHERE key = ?1`).bind(key).first<{ value: string | null }>())?.value;
}

/** A card stored under a mixed-case project, as a report before Slice 85 left it. */
async function storeMixedCase(key: string): Promise<void> {
  await callTool("report_progress", { ...CARD, key: key.toLowerCase() });
  await env.DB.prepare("DELETE FROM events WHERE item_key = ?1").bind(key.toLowerCase()).run(); // they reference the key
  await env.DB.prepare("UPDATE items SET key = ?2 WHERE key = ?1").bind(key.toLowerCase(), key).run();
}

beforeEach(resetBoard);

describe("the case of a key's project", () => {
  it("reports on the lower-case card, and never makes a second one", async () => {
    await callTool("report_progress", { ...CARD, key: "demo-app/slice-3" });
    const reply = await callTool("report_progress", { key: "Demo-App/slice-3", title: "Renamed" });
    expect(reply.isError).toBeFalsy();
    expect(await keys()).toEqual(["demo-app/slice-3"]);
    expect(await fieldOf("demo-app/slice-3", "title")).toBe("Renamed");
  });

  it("creates a new card with its project in lower case and the rest as typed", async () => {
    await callTool("report_progress", { ...CARD, key: "Demo-App/slice-3/part-B" });
    expect(await keys()).toEqual(["demo-app/slice-3/part-B"]);
  });

  it("keeps a stored mixed-case card addressable as typed", async () => {
    await storeMixedCase("Demo-App/slice-3");
    await callTool("report_progress", { key: "Demo-App/slice-3", title: "Renamed" });
    expect(await keys()).toEqual(["Demo-App/slice-3"]);
    expect(await fieldOf("Demo-App/slice-3", "title")).toBe("Renamed");
  });

  it("links parent_key to the lower-case parent", async () => {
    await callTool("report_progress", { ...CARD, key: "demo-app/slice-3" });
    await callTool("report_progress", { ...CARD, type: "bug", key: "demo-app/bug-1", parent_key: "Demo-App/slice-3" });
    expect(await fieldOf("demo-app/bug-1", "parent_key")).toBe("demo-app/slice-3");
  });

  it("keeps a parent_key that names a stored mixed-case card as typed", async () => {
    await storeMixedCase("Demo-App/slice-3");
    await callTool("report_progress", { ...CARD, type: "bug", key: "demo-app/bug-1", parent_key: "Demo-App/slice-3" });
    expect(await fieldOf("demo-app/bug-1", "parent_key")).toBe("Demo-App/slice-3");
  });

  it("files a usage sample under the card its task_key means", async () => {
    const usage = { agent_key: "demo-app/session-1", model: "model-large", input_tokens: 1, cache_write_tokens: 0, cache_read_tokens: 0, output_tokens: 1 };
    await callTool("report_progress", { ...CARD, key: "Demo-App/slice-3" });
    await callTool("report_usage", { ...usage, record_at: "2026-11-15T09:00:00Z", task_key: "Demo-App/slice-3" });
    await storeMixedCase("Demo-App/slice-4");
    await callTool("report_usage", { ...usage, record_at: "2026-11-15T10:00:00Z", task_key: "Demo-App/slice-4" });
    const rows = await env.DB.prepare("SELECT task_key FROM usage_samples ORDER BY record_at").all<{ task_key: string }>();
    expect(rows.results.map((row) => row.task_key)).toEqual(["demo-app/slice-3", "Demo-App/slice-4"]);
  });

  it("asks on and closes the card by the key it was reported with", async () => {
    const key = "Demo-App/task-1";
    await callTool("report_progress", { ...CARD, type: "unplanned", key });
    await callTool("ask_human", { key, project: "demo-app", title: "Q", needs_you: "Which one?" });
    expect(await fieldOf("demo-app/task-1", "needs_you")).toBe("Which one?");
    expect((await callTool("mark_done", { key })).isError).toBeFalsy();
    expect(await keys()).toEqual(["demo-app/task-1"]);
    expect(await fieldOf("demo-app/task-1", "status")).toBe("done");
  });
});
