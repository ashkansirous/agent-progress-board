import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyBatch } from "../src/application/board";
import { ItemStatus, ItemType } from "../src/domain/item";
import { BatchOp, checksAfterBatch, docHash, hasStoredOpenCheck, MAX_BATCH_ITEMS, type SnapshotItem, slicesHoldingOpenChecks } from "../src/domain/docSync";
import { DEFAULT_STALE_AFTER_MINUTES, EXPIRING_STATUSES, isHeartbeatExpired, liveCutoffs, SESSION_AGENT } from "../src/domain/stale";
import { CLOSE_GROUPS, CLOSE_ROWS, D1ItemRepository, EXPIRED_ROWS, workingNow } from "../src/infrastructure/d1Repository";
import { callTool, countRows, READ_TOKEN, resetBoard } from "./helpers";

const PROJECT = "demo-app";
type TestItem = SnapshotItem & Record<string, unknown>;
const slice = (n: number, over: Record<string, unknown> = {}): TestItem =>
  ({ key: `demo-app/slice-${n}`, project: PROJECT, type: "slice", title: `Slice ${n}`, status: "open", ...over }) as TestItem;
const upsert = (item: TestItem) => ({ op: "upsert", item });
const close = (key: string) => ({ op: "close", key });
const archive = (key: string) => ({ op: "archive", key });
const batch = (operations: unknown[], token?: string) => callTool("apply_batch", { project: PROJECT, operations }, token);
const stored = async (key: string) =>
  env.DB.prepare("SELECT status, in_doc_sync, archived_at FROM items WHERE key = ?1").bind(key).first<{ status: string; in_doc_sync: number; archived_at: string | null }>();
const at = (minutes: number) => vi.setSystemTime(new Date(Date.UTC(2026, 10, 15, 10, minutes)));

beforeEach(async () => {
  await resetBoard();
  vi.useFakeTimers({ toFake: ["Date"] });
  at(0);
});
afterEach(() => vi.useRealTimers());

describe("apply_batch", () => {
  it("does not reopen a done slice sent in progress with no checks field while a stored check is open (Slice 59 item 8)", async () => {
    await batch([upsert(slice(1, { status: "done", checks: [{ key: "demo-app/slice-1/check-1", title: "On the S21" }] }))]);
    at(5);
    await batch([upsert(slice(1, { status: "in_progress" }))]);
    expect((await stored("demo-app/slice-1"))?.status).toBe("done");
    await env.DB.prepare("UPDATE items SET status = 'done' WHERE key = 'demo-app/slice-1/check-1'").run();
    at(10);
    await batch([upsert(slice(1, { status: "in_progress", title: "Again" }))]);
    expect((await stored("demo-app/slice-1"))?.status).toBe("in_progress");
  });

  it("does not count a stored check the same batch archives or closes (Slice 59, review 2 #4)", async () => {
    for (const end of [archive, close]) {
      await resetBoard();
      await batch([upsert(slice(1, { status: "done", checks: [{ key: "demo-app/slice-1/check-1", title: "On the S21" }] }))]);
      at(5);
      const reply = await batch([end("demo-app/slice-1/check-1"), upsert(slice(1, { status: "in_progress" }))]);
      expect(reply.isError, reply.text).toBe(false);
      expect((await stored("demo-app/slice-1"))?.status).toBe("in_progress");
    }
  });

  it("a stored check the same batch upserts as done no longer holds its slice done (Slice 59 Decision 11)", async () => {
    await batch([upsert(slice(1, { status: "done", checks: [{ key: "demo-app/slice-1/check-1", title: "On the S21" }] }))]);
    at(5);
    const check = { key: "demo-app/slice-1/check-1", project: PROJECT, type: "check", title: "On the S21", status: "done", parent_key: "demo-app/slice-1" } as TestItem;
    const reply = await batch([upsert(check), upsert(slice(1, { status: "in_progress" }))]);
    expect(reply.isError, reply.text).toBe(false);
    expect((await stored("demo-app/slice-1"))?.status).toBe("in_progress");
  });

  it("accepts 200 items and refuses 201, writing nothing for the refused call", async () => {
    const ok = await batch(Array.from({ length: MAX_BATCH_ITEMS }, (_, i) => upsert(slice(i + 1))));
    expect(ok.isError).toBe(false);
    expect(ok.data).toMatchObject({ created: 200, updated: 0, unchanged: 0, closed: 0, archived: 0, raced: 0 });
    expect(await countRows("items")).toBe(200);
    const over = await batch(Array.from({ length: MAX_BATCH_ITEMS + 1 }, (_, i) => upsert(slice(i + 1000))));
    expect(over.isError).toBe(true);
    expect(over.text).toMatch(/expected array to have <=200 items/);
    expect(await countRows("items")).toBe(200);
  });

  it("counts parts and checks toward the 200: 101 slices with one part each is refused", async () => {
    const withPart = (n: number) => slice(n, { parts: [{ letter: "A", title: "Work", done: false }] });
    const refused = await batch(Array.from({ length: 101 }, (_, i) => upsert(withPart(i + 1))));
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("at most 200 items per call after parts and checks, got 202");
    const accepted = await batch(Array.from({ length: 100 }, (_, i) => upsert(withPart(i + 1))));
    expect(accepted.data).toMatchObject({ created: 200 - 100 });
    expect(await countRows("items")).toBe(200);
  });

  it("applies a mixed batch of upsert, close and archive with one result line per operation", async () => {
    await batch([upsert(slice(1)), upsert(slice(2, { parts: [{ letter: "A", title: "Work", done: false }], checks: [{ key: "demo-app/slice-2/check-1", title: "On the S21" }] })), upsert(slice(3))]);
    at(5);
    const reply = await batch([upsert(slice(1, { title: "Renamed" })), upsert(slice(4)), close("demo-app/slice-2"), archive("demo-app/slice-3")]);
    expect(reply.isError).toBe(false);
    const data = reply.data as { results: { op: string; key: string; outcome: string }[] };
    expect(data.results).toEqual([
      { op: "upsert", key: "demo-app/slice-1", outcome: "updated" },
      { op: "upsert", key: "demo-app/slice-4", outcome: "created" },
      { op: "close", key: "demo-app/slice-2", outcome: "closed" },
      { op: "archive", key: "demo-app/slice-3", outcome: "archived" },
    ]);
    expect(reply.data).toMatchObject({ created: 1, updated: 1, closed: 3, archived: 1, raced: 0 });
    expect(await stored("demo-app/slice-2")).toMatchObject({ status: "done", in_doc_sync: 0 });
    expect(await stored("demo-app/slice-2/part-A")).toMatchObject({ status: "done", in_doc_sync: 0 });
    expect(await stored("demo-app/slice-2/check-1")).toMatchObject({ status: "done", in_doc_sync: 0 });
    expect(await stored("demo-app/slice-3")).toMatchObject({ archived_at: "2026-11-15T10:05:00.000Z" });
    const events = await env.DB.prepare("SELECT note FROM events WHERE item_key = 'demo-app/slice-2'").all<{ note: string }>();
    expect(events.results.map((row) => row.note)).toContain("Left the plan");
  });

  it("refuses the whole call for one bad operation and names its key; nothing is written", async () => {
    const bad = { key: "demo-app/slice-9/check-1", project: PROJECT, type: "check", title: "No slice named", status: "open" };
    const reply = await batch([upsert(slice(1)), upsert(bad as TestItem), upsert(slice(2))]);
    expect(reply.isError).toBe(true);
    expect(reply.text).toContain("demo-app/slice-9/check-1");
    expect(await countRows("items")).toBe(0);
    expect(await countRows("events")).toBe(0);
  });

  it("refuses a repeated key, another project's item, an unknown close and an unknown archive", async () => {
    await batch([upsert(slice(1))]);
    expect((await batch([upsert(slice(1)), close("demo-app/slice-1")])).text).toContain("operation 1 repeats key demo-app/slice-1");
    expect((await batch([upsert(slice(2, { project: "other" }))])).isError).toBe(true);
    expect((await batch([close("demo-app/slice-77")])).text).toContain("no item demo-app/slice-77");
    expect((await batch([archive("demo-app/slice-77")])).text).toContain("no item demo-app/slice-77");
    expect(await countRows("items")).toBe(1);
  });

  it("treats a close of an item already closed as a no-op, and leaves other items alone", async () => {
    await batch([upsert(slice(1)), upsert(slice(2))]);
    await batch([close("demo-app/slice-1")]);
    const again = await batch([close("demo-app/slice-1")]);
    expect(again.data).toMatchObject({ closed: 0, results: [{ outcome: "already_closed" }] });
    expect(await stored("demo-app/slice-2")).toMatchObject({ status: "open", in_doc_sync: 1 });
  });

  it("closes the parts and checks an upserted slice no longer lists, and keeps them when it sends no lists", async () => {
    const lists = { parts: [{ letter: "A", title: "One", done: false }, { letter: "B", title: "Two", done: false }], checks: [{ key: "demo-app/slice-1/check-1", title: "Try it" }] };
    await batch([upsert(slice(1, lists))]);
    await batch([upsert(slice(1))]);
    expect(await stored("demo-app/slice-1/part-B")).toMatchObject({ in_doc_sync: 1 });
    await batch([upsert(slice(1, { parts: [{ letter: "A", title: "One", done: true }], checks: [] }))]);
    expect(await stored("demo-app/slice-1/part-B")).toMatchObject({ in_doc_sync: 0, status: "done" });
    expect(await stored("demo-app/slice-1/part-A")).toMatchObject({ in_doc_sync: 1, status: "done" });
    expect(await stored("demo-app/slice-1/check-1")).toMatchObject({ in_doc_sync: 0 });
  });

  it("refuses a read token, and an upsert or close from a caller that may not write plan documents", async () => {
    expect((await batch([upsert(slice(1))], READ_TOKEN)).isError).toBe(true);
    const repo = new D1ItemRepository(env.DB);
    const clock = { now: () => new Date() };
    const input = (operation: unknown) => ({ project: PROJECT, operations: [operation as never] });
    await expect(applyBatch(repo, input({ op: BatchOp.Upsert, item: slice(1) }), clock, false)).rejects.toThrow(/need the static write token/);
    await expect(applyBatch(repo, input({ op: BatchOp.Close, key: "demo-app/slice-1" }), clock, false)).rejects.toThrow(/need the static write token/);
    expect(await countRows("items")).toBe(0);
  });
});

describe("upsert_item", () => {
  it("adds and updates one item with its parts and checks, and closes nothing else", async () => {
    await callTool("upsert_item", slice(1));
    await callTool("upsert_item", slice(2));
    at(5);
    const reply = await callTool("upsert_item", slice(1, { title: "Renamed", parts: [{ letter: "A", title: "Work", done: false }] }));
    expect(reply.data).toMatchObject({ op: "upsert", key: "demo-app/slice-1", outcome: "updated", raced: 0 });
    expect(await stored("demo-app/slice-1/part-A")).toMatchObject({ in_doc_sync: 1 });
    expect(await stored("demo-app/slice-2")).toMatchObject({ status: "open", in_doc_sync: 1 });
    const same = await callTool("upsert_item", slice(1, { title: "Renamed", parts: [{ letter: "A", title: "Work", done: false }] }));
    expect(same.data).toMatchObject({ outcome: "unchanged" });
  });

  it("refuses a read token and the same key in another project", async () => {
    expect((await callTool("upsert_item", slice(1), READ_TOKEN)).isError).toBe(true);
    await callTool("upsert_item", slice(1));
    const other = await callTool("upsert_item", slice(1, { project: "other" }));
    expect(other.isError).toBe(true);
    expect(other.text).toContain("belongs to project demo-app");
  });
});

describe("list_synced", () => {
  const lists = { parts: [{ letter: "A", title: "One", done: true }], checks: [{ key: "demo-app/slice-2/check-1", title: "Try it" }] };

  it("lists top-level doc-sync items by key with the hash of what was sent, parts and checks inside it", async () => {
    const two = slice(2, lists);
    await batch([upsert(slice(1)), upsert(two), upsert(slice(3, { type: "waiting_for_me", status: "open", details_md: "Steps" }))]);
    const reply = await callTool("list_synced", { project: PROJECT });
    expect(reply.data).toEqual([
      { key: "demo-app/slice-1", status: "open", hash: docHash(slice(1)) },
      { key: "demo-app/slice-2", status: "open", hash: docHash(two) },
      { key: "demo-app/slice-3", status: "open", hash: docHash(slice(3, { type: "waiting_for_me", status: "open", details_md: "Steps" })) },
    ]);
  });

  it("pages by key, lists an archived item flagged, and leaves out closed and other projects' items", async () => {
    await batch([upsert(slice(1)), upsert(slice(2)), upsert(slice(3)), upsert(slice(4)), upsert(slice(5))]);
    await callTool("upsert_item", slice(6, { project: "other" }));
    await batch([close("demo-app/slice-2"), archive("demo-app/slice-4")]);
    const first = (await callTool("list_synced", { project: PROJECT, limit: 2 })).data as { key: string }[];
    expect(first.map((e) => e.key)).toEqual(["demo-app/slice-1", "demo-app/slice-3"]);
    const next = (await callTool("list_synced", { project: PROJECT, limit: 2, after_key: "demo-app/slice-3" })).data as { key: string; archived?: true; hash: string }[];
    expect(next.map((e) => e.key)).toEqual(["demo-app/slice-4", "demo-app/slice-5"]);
    expect(next[0]).toEqual({ key: "demo-app/slice-4", status: "open", hash: docHash(slice(4)), archived: true });
    expect(next[1]?.archived).toBeUndefined();
    expect((await callTool("list_synced", { project: PROJECT, after_key: "demo-app/slice-5" })).data).toEqual([]);
  });

  it("an archived item with archived parts and checks keeps the hash of what the documents listed", async () => {
    const full = slice(2, lists);
    await batch([upsert(full)]);
    await batch([archive("demo-app/slice-2")]);
    const [entry] = (await callTool("list_synced", { project: PROJECT })).data as { hash: string; archived?: true }[];
    expect(entry).toMatchObject({ hash: docHash(full), archived: true });
  });

  it("changes the hash when the documents change the item, and not when a live report moves its status", async () => {
    await batch([upsert(slice(1))]);
    const before = ((await callTool("list_synced", { project: PROJECT })).data as { hash: string }[])[0]!.hash;
    at(2);
    await callTool("report_progress", { key: "demo-app/slice-1", status: "in_progress" });
    expect(((await callTool("list_synced", { project: PROJECT })).data as { hash: string }[])[0]!.hash).toBe(before);
    await batch([upsert(slice(1, { title: "New words" }))]);
    expect(((await callTool("list_synced", { project: PROJECT })).data as { hash: string }[])[0]!.hash).not.toBe(before);
  });

  it("lists a live slice card a session made as unsynced with an empty hash, and no other unsynced item (Slice 90)", async () => {
    await batch([upsert(slice(1))]);
    await callTool("report_progress", { key: "demo-app/slice-2", project: PROJECT, type: "slice", title: "Claimed", status: "in_progress", agent: "session" });
    await callTool("report_progress", { key: "demo-app/slice-3", project: PROJECT, type: "slice", title: "Merged", status: "done" });
    await callTool("report_progress", { key: "demo-app/task-9", project: PROJECT, type: "unplanned", title: "A task", status: "in_progress", agent: "session" });
    const entries = (await callTool("list_synced", { project: PROJECT })).data as { key: string; hash: string; unsynced?: true }[];
    expect(entries.map((entry) => entry.key)).toEqual(["demo-app/slice-1", "demo-app/slice-2"]);
    expect(entries[0]?.unsynced).toBeUndefined();
    expect(entries[1]).toEqual({ key: "demo-app/slice-2", status: "in_progress", hash: "", unsynced: true });
  });

  it("a close names an unsynced slice card and finishes it with the note 'Left the plan'; a done one is a no-op (Slice 90)", async () => {
    await callTool("report_progress", { key: "demo-app/slice-2", project: PROJECT, type: "slice", title: "Claimed", status: "in_progress", agent: "session" });
    await callTool("report_progress", { key: "demo-app/slice-3", project: PROJECT, type: "slice", title: "Merged", status: "done" });
    at(60);
    const reply = await batch([close("demo-app/slice-2"), close("demo-app/slice-3")]);
    expect(reply.isError, reply.text).toBe(false);
    expect(reply.data).toMatchObject({ closed: 1, results: [{ outcome: "closed" }, { outcome: "already_closed" }] });
    expect((await stored("demo-app/slice-2"))?.status).toBe("done");
    const note = await env.DB.prepare("SELECT note FROM events WHERE item_key = 'demo-app/slice-2' ORDER BY id DESC LIMIT 1").first<{ note: string }>();
    expect(note?.note).toBe("Left the plan");
    expect((await callTool("list_synced", { project: PROJECT })).data).toEqual([]);
  });

  it("refuses the close of an unsynced slice card a session works on now (in progress, fresh heartbeat), then closes it once the heartbeat expires (Slice 90 review 1)", async () => {
    at(0);
    await callTool("report_progress", { key: "demo-app/slice-2", project: PROJECT, type: "slice", title: "Claimed", status: "in_progress", agent: "session" });
    at(5);
    await batch([close("demo-app/slice-2")]);
    expect((await stored("demo-app/slice-2"))?.status).toBe("in_progress");
    at(60);
    await batch([close("demo-app/slice-2")]);
    expect((await stored("demo-app/slice-2"))?.status).toBe("done");
  });

  it("refuses the close of an unsynced slice card that is blocked with a fresh heartbeat, then closes it once the heartbeat expires (Slice 90 check pass 1)", async () => {
    at(0);
    await callTool("report_progress", { key: "demo-app/slice-2", project: PROJECT, type: "slice", title: "Asking", status: "blocked", agent: "session" });
    at(5);
    await batch([close("demo-app/slice-2")]);
    expect((await stored("demo-app/slice-2"))?.status).toBe("blocked");
    at(60);
    await batch([close("demo-app/slice-2")]);
    expect((await stored("demo-app/slice-2"))?.status).toBe("done");
  });

  it("closing an orphan slice card closes its session-made open check with it, with the same note (Slice 90 review 2)", async () => {
    at(0);
    await callTool("report_progress", { key: "demo-app/slice-2", project: PROJECT, type: "slice", title: "Claimed", status: "in_progress", agent: "session" });
    await callTool("report_progress", { key: "demo-app/slice-2/check-1", project: PROJECT, type: "check", title: "Device check", status: "open", parent_key: "demo-app/slice-2" });
    expect((await stored("demo-app/slice-2/check-1"))?.status).toBe("open");
    at(60);
    const reply = await batch([close("demo-app/slice-2")]);
    expect(reply.isError, reply.text).toBe(false);
    expect((await stored("demo-app/slice-2"))?.status).toBe("done");
    expect((await stored("demo-app/slice-2/check-1"))?.status).toBe("done");
    const note = await env.DB.prepare("SELECT note FROM events WHERE item_key = 'demo-app/slice-2/check-1' ORDER BY id DESC LIMIT 1").first<{ note: string }>();
    expect(note?.note).toBe("Left the plan");
  });

  it("a refused orphan close (fresh in progress card) leaves the card and its open check untouched (Slice 90 review 2)", async () => {
    at(0);
    await callTool("report_progress", { key: "demo-app/slice-2", project: PROJECT, type: "slice", title: "Claimed", status: "in_progress", agent: "session" });
    await callTool("report_progress", { key: "demo-app/slice-2/check-1", project: PROJECT, type: "check", title: "Device check", status: "open", parent_key: "demo-app/slice-2" });
    at(5);
    await batch([close("demo-app/slice-2")]);
    expect((await stored("demo-app/slice-2"))?.status).toBe("in_progress");
    expect((await stored("demo-app/slice-2/check-1"))?.status).toBe("open");
  });

  describe("the one orphan group rule (Slice 90, redesign after review 3)", () => {
    const S = "demo-app/slice-2";
    const add = async (key: string, type: string, status: string, parent: string | null, agent = "helper", minutes = 0) => {
      at(minutes);
      const now = new Date().toISOString();
      await env.DB.prepare(
        "INSERT INTO items (key, project, type, priority, status, title, agent, parent_key, heartbeat_at, live_status_at, created_at, updated_at) VALUES (?1, 'demo-app', ?2, 'P2', ?3, ?1, ?4, ?5, ?6, ?6, ?6, ?6)",
      ).bind(key, type, status, agent, parent, now).run();
    };
    const statuses = async (...keys: string[]) => Promise.all(keys.map(async (key) => (await stored(key))?.status));

    it("a stale group closes whole: a part, its nested check, a direct check, and a check under a done part", async () => {
      await add(S, "slice", "in_progress", null, "session");
      await add(`${S}/part-A`, "part", "open", S);
      await add(`${S}/part-A/check-1`, "check", "open", `${S}/part-A`);
      await add(`${S}/check-2`, "check", "open", S);
      await add(`${S}/part-B`, "part", "done", S);
      await add(`${S}/part-B/check-3`, "check", "open", `${S}/part-B`);
      at(240);
      const reply = await batch([close(S)]);
      expect(reply.isError, reply.text).toBe(false);
      const keys = [S, `${S}/part-A`, `${S}/part-A/check-1`, `${S}/check-2`, `${S}/part-B`, `${S}/part-B/check-3`];
      expect(await statuses(...keys)).toEqual(Array(6).fill("done"));
      expect(reply.data).toMatchObject({ closed: 5, raced: 0 });
    });

    it("a live child (in progress, fresh heartbeat) keeps the whole group open; a blocked one too", async () => {
      for (const status of ["in_progress", "blocked"]) {
        await resetBoard();
        await add(S, "slice", "in_progress", null, "session");
        await add(`${S}/part-A`, "part", status, S, "helper", 0);
        await add(`${S}/part-A/check-1`, "check", "open", `${S}/part-A`);
        await add(`${S}/check-2`, "check", "open", S);
        at(60);
        await batch([close(S)]);
        expect(await statuses(S, `${S}/part-A`, `${S}/part-A/check-1`, `${S}/check-2`)).toEqual(["in_progress", status, "open", "open"]);
      }
    });

    it("a live grandchild keeps the whole group open", async () => {
      await add(S, "slice", "in_progress", null, "session");
      await add(`${S}/part-A`, "part", "open", S);
      await add(`${S}/part-A/check-1`, "check", "in_progress", `${S}/part-A`, "helper", 0);
      await add(`${S}/check-2`, "check", "open", S);
      at(60);
      await batch([close(S)]);
      expect(await statuses(S, `${S}/part-A`, `${S}/check-2`)).toEqual(["in_progress", "open", "open"]);
    });

    it("a fresh in-progress parent leaves every child open", async () => {
      await add(S, "slice", "in_progress", null, "session");
      await add(`${S}/part-A`, "part", "open", S);
      await add(`${S}/part-A/check-1`, "check", "open", `${S}/part-A`);
      at(5);
      await batch([close(S)]);
      expect(await statuses(S, `${S}/part-A`, `${S}/part-A/check-1`)).toEqual(["in_progress", "open", "open"]);
    });

    it("a doc-synced child of an orphan card stays open and does not block the close", async () => {
      await add(S, "slice", "in_progress", null, "session");
      await add(`${S}/check-1`, "check", "open", S);
      await add(`${S}/check-2`, "check", "open", S);
      await env.DB.prepare("UPDATE items SET in_doc_sync = 1 WHERE key = ?1").bind(`${S}/check-2`).run();
      at(60);
      await batch([close(S)]);
      expect(await statuses(S, `${S}/check-1`, `${S}/check-2`)).toEqual(["done", "done", "open"]);
    });

    it("a parent that moved after the read is refused and its children stay open (compare-and-set)", async () => {
      await add(S, "slice", "in_progress", null, "session");
      await add(`${S}/check-1`, "check", "open", S);
      const repo = new D1ItemRepository(env.DB);
      const read = await repo.loadForSync(PROJECT, [S]);
      at(60);
      await env.DB.prepare("UPDATE items SET updated_at = '2026-11-15T11:00:00.000Z' WHERE key = ?1").bind(S).run();
      const applied = await repo.applyBatch([], read.filter((row) => row.key === S || row.key === `${S}/check-1`), { keys: [], canSync: true }, new Date().toISOString());
      expect(applied.closed).toBe(0);
      expect(await statuses(S, `${S}/check-1`)).toEqual(["in_progress", "open"]);
    });

    it("the SQL 'working now' fragment equals the stale sweep's rule and the TS rule, row by row", async () => {
      const now = new Date(Date.UTC(2026, 10, 15, 12, 0));
      const iso = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
      const { cutoff, sessionCutoff } = liveCutoffs(now, DEFAULT_STALE_AFTER_MINUTES);
      let n = 0;
      for (const status of Object.values(ItemStatus)) {
        for (const agent of [SESSION_AGENT, "helper"]) {
          for (const minutes of [1, 14, 16, 100, 119, 121, 500]) {
            const key = `demo-app/row-${n++}`;
            await env.DB.prepare(
              "INSERT INTO items (key, project, type, priority, status, title, agent, heartbeat_at, live_status_at, created_at, updated_at) VALUES (?1, 'demo-app', 'part', 'P2', ?2, 't', ?3, ?4, ?4, ?4, ?4)",
            ).bind(key, status, agent, iso(minutes)).run();
          }
        }
      }
      const keysOf = async (where: string, params: unknown[]) =>
        ((await env.DB.prepare(`SELECT key FROM items WHERE ${where}`).bind(...params).all<{ key: string }>()).results.map((r) => r.key)).sort();
      const working = await keysOf(workingNow("?1", "?2"), [cutoff, sessionCutoff]);
      const swept = await keysOf(EXPIRED_ROWS, [cutoff, now.toISOString(), "n", sessionCutoff]);
      const live = (await keysOf(`status IN ('${ItemStatus.InProgress}', '${ItemStatus.Blocked}')`, []));
      expect([...working, ...swept].sort()).toEqual(live);
      expect(working.filter((key) => swept.includes(key))).toEqual([]);
      const rows = (await env.DB.prepare("SELECT key, status, agent, heartbeat_at FROM items").all<{ key: string; status: ItemStatus; agent: string; heartbeat_at: string }>()).results;
      const byTs = rows.filter((r) => EXPIRING_STATUSES.includes(r.status) && !isHeartbeatExpired(r.heartbeat_at, DEFAULT_STALE_AFTER_MINUTES, now, r.agent)).map((r) => r.key).sort();
      expect(working).toEqual(byTs);
    });
  });

  it("can be read with a read token", async () => {
    await batch([upsert(slice(1))]);
    expect((await callTool("list_synced", { project: PROJECT }, READ_TOKEN)).isError).toBe(false);
  });
});

describe("checksAfterBatch (Slice 59 Decision 11)", () => {
  const row = (key: string, parent: string, status: ItemStatus, archived_at: string | null = null) => ({ key, type: ItemType.Check, parent_key: parent, status, archived_at });
  const upserted = (key: string, status: ItemStatus, parent_key?: string) => ({ key, type: ItemType.Check, status, parent_key });
  const holding = (rows: ReturnType<typeof row>[], applied: ReturnType<typeof upserted>[], ending: string[] = []) =>
    [...slicesHoldingOpenChecks(checksAfterBatch(rows, applied, new Set(ending)))].sort();

  it("a stored open check holds its slice", () => {
    expect(holding([row("c1", "s1", ItemStatus.Open)], [])).toEqual(["s1"]);
  });
  it("a check upserted done holds nothing", () => {
    expect(holding([row("c1", "s1", ItemStatus.Open)], [upserted("c1", ItemStatus.Done)])).toEqual([]);
  });
  it("a check moved to another slice holds the new one, not the old", () => {
    expect(holding([row("c1", "s1", ItemStatus.Open)], [upserted("c1", ItemStatus.Open, "s2")])).toEqual(["s2"]);
  });
  it("a check the batch archives or closes holds nothing, even when it also upserts it", () => {
    expect(holding([row("c1", "s1", ItemStatus.Open)], [], ["c1"])).toEqual([]);
    expect(holding([row("c1", "s1", ItemStatus.Open)], [upserted("c1", ItemStatus.Open)], ["c1"])).toEqual([]);
  });
  it("a new open check in the batch holds its slice; an archived stored one does not", () => {
    expect(holding([row("c2", "s1", ItemStatus.Open, "2026-11-15T10:00:00.000Z")], [upserted("c3", ItemStatus.Open, "s3")])).toEqual(["s3"]);
  });
});

describe("the stored open-check rule and the board's OPEN_CHECK_OF (Slice 59 item 8)", () => {
  const sliceKey = "demo-app/slice-1";
  const listed = async () => ((await callTool("list_open", { project: PROJECT })).data as { key: string }[]).some((item) => item.key === sliceKey);

  it("agrees for a stored check in every status, archived or not, that the snapshot did not send", async () => {
    const cases: { status: ItemStatus; archived: boolean }[] = Object.values(ItemStatus).flatMap((status) => [
      { status, archived: false },
      { status, archived: true },
    ]);
    for (const { status, archived } of cases) {
      await resetBoard();
      await batch([upsert(slice(1, { checks: [{ key: `${sliceKey}/check-1`, title: "On the S21" }] }))]);
      await env.DB.prepare("UPDATE items SET status = ?1, archived_at = ?2 WHERE key = ?3").bind(status, archived ? "2026-11-15T10:00:00.000Z" : null, `${sliceKey}/check-1`).run();
      await env.DB.prepare("UPDATE items SET status = 'done', done_at = '2020-01-01T00:00:00.000Z' WHERE key = ?1").bind(sliceKey).run();
      const rows = await new D1ItemRepository(env.DB).loadForSync(PROJECT, [sliceKey]);
      expect(hasStoredOpenCheck(rows, sliceKey), `${status} archived=${archived}`).toBe(await listed());
    }
  });
});

describe("close statements scale (Slice 90 check 3 finding 1)", () => {
  const prefilter = "IN (SELECT json_extract(k.value, '$.key') FROM json_each(?1) AS k)";

  it("keeps the listed-key prefilter on the orphan candidates and on the doc-synced close, ahead of the JSON re-scan", () => {
    const candidates = CLOSE_GROUPS.slice(CLOSE_GROUPS.indexOf("cand(key)"), CLOSE_GROUPS.indexOf("grp(root"));
    expect(candidates).toContain(`i.key ${prefilter}`);
    expect(candidates.indexOf(prefilter)).toBeLessThan(candidates.indexOf("EXISTS"));
    const docSynced = CLOSE_ROWS.slice(0, CLOSE_ROWS.indexOf("OR (in_doc_sync = 0"));
    expect(docSynced).toContain(`items.key ${prefilter}`);
    expect(docSynced.indexOf(prefilter)).toBeLessThan(docSynced.indexOf("EXISTS"));
  });
});
