import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { knownProjectIds, parseConfig, resolveProject } from "../src/config";
import { countRows, fetchWithEnv, resetBoard, WRITE_TOKEN } from "./helpers";

const CONFIG = JSON.stringify({
  projects: [
    { id: "recipe-box", label: "Recipe Box", aliases: ["Recipe Box App", "recipes_v2"] },
    { id: "home-lab", label: "Home Lab" },
  ],
});

describe("resolveProject (Slice 89)", () => {
  const config = parseConfig(CONFIG);

  it("matches an id or alias, ignoring case and punctuation, and returns the id", () => {
    expect(resolveProject(config, "recipe-box")).toBe("recipe-box");
    expect(resolveProject(config, "Recipe_Box")).toBe("recipe-box");
    expect(resolveProject(config, "RECIPE BOX APP")).toBe("recipe-box");
    expect(resolveProject(config, "recipes.v2")).toBe("recipe-box");
    expect(resolveProject(config, "Home Lab")).toBe("home-lab");
  });

  it("always knows chats and refuses anything else", () => {
    expect(resolveProject(config, "Chats")).toBe("chats");
    expect(resolveProject(config, "garden")).toBeNull();
    expect(resolveProject(config, "!!!")).toBeNull();
    expect(knownProjectIds(config)).toEqual(["recipe-box", "home-lab", "chats"]);
  });

  it("accepts every name as sent when the list is empty", () => {
    expect(resolveProject(parseConfig(undefined), "Anything Goes")).toBe("Anything Goes");
  });

  it("reads aliases and drops a list whose aliases are not strings", () => {
    expect(parseConfig(CONFIG).projects[0]?.aliases).toEqual(["Recipe Box App", "recipes_v2"]);
    expect(parseConfig('{"projects":[{"id":"a","label":"A","aliases":[1]}]}').projects).toEqual([]);
  });
});

async function call(name: string, args: Record<string, unknown>, config: string | undefined = CONFIG) {
  const request = new Request("https://example.com/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${WRITE_TOKEN}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const json = (await (await fetchWithEnv(request, { BOARD_CONFIG: config })).json()) as { result: { isError?: boolean; content: { text: string }[] } };
  return { isError: Boolean(json.result.isError), text: json.result.content[0]?.text ?? "" };
}

const projectsStored = async () =>
  (await env.DB.prepare("SELECT DISTINCT project FROM items ORDER BY project").all<{ project: string }>()).results.map((row) => row.project);

const slice = (project: string, n = 1) => ({ key: `recipe-box/slice-${n}`, project, type: "slice", title: `Slice ${n}`, status: "open" });

describe("tools store the canonical project (Slice 89)", () => {
  beforeEach(resetBoard);

  it("report_progress maps an alias to its id", async () => {
    const reply = await call("report_progress", { key: "recipe-box/task-1", project: "Recipe Box App", type: "unplanned", title: "t", status: "in_progress" });
    expect(reply.isError).toBe(false);
    expect(await projectsStored()).toEqual(["recipe-box"]);
  });

  it("report_progress with an unknown project is refused, lists the ids and creates no card", async () => {
    const reply = await call("report_progress", { key: "stray/task-1", project: "stray", type: "unplanned", title: "t" });
    expect(reply.isError).toBe(true);
    expect(reply.text).toContain("unknown project stray; known: recipe-box, home-lab, chats");
    expect(await countRows("items")).toBe(0);
  });

  it("an empty projects list accepts any project, as before", async () => {
    const reply = await call("report_progress", { key: "x/task-1", project: "X Y", type: "unplanned", title: "t" }, "{}");
    expect(reply.isError).toBe(false);
    expect(await projectsStored()).toEqual(["X Y"]);
  });

  it("ask_human and upsert_item map the alias and refuse an unknown project", async () => {
    expect((await call("ask_human", { key: "recipe-box/ask-1", project: "recipes_v2", title: "Which?", needs_you: "Which?" })).isError).toBe(false);
    expect((await call("upsert_item", slice("RECIPE BOX APP"))).isError).toBe(false);
    expect(await projectsStored()).toEqual(["recipe-box"]);
    const refused = await call("ask_human", { key: "stray/ask-1", project: "stray", title: "Which?", needs_you: "Which?" });
    expect(refused.isError).toBe(true);
    expect(await countRows("items")).toBe(2);
  });

  it("sync_snapshot maps its project and items; one unknown item project refuses the whole snapshot", async () => {
    const ok = await call("sync_snapshot", { project: "recipes_v2", items: [slice("Recipe Box App", 1), slice("recipe-box", 2)] });
    expect(ok.isError).toBe(false);
    expect(await countRows("items")).toBe(2);
    await resetBoard();
    const refused = await call("sync_snapshot", { project: "recipe-box", items: [slice("recipe-box", 1), slice("stray", 2)] });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("unknown project stray");
    expect(await countRows("items")).toBe(0);
    const wholly = await call("sync_snapshot", { project: "stray", items: [slice("recipe-box", 1)] });
    expect(wholly.isError).toBe(true);
    expect(await countRows("items")).toBe(0);
  });

  it("apply_batch maps the call and each upserted item, and refuses an unknown one with nothing written", async () => {
    const ok = await call("apply_batch", { project: "Recipe Box App", operations: [{ op: "upsert", item: slice("recipes_v2") }] });
    expect(ok.isError).toBe(false);
    expect(await projectsStored()).toEqual(["recipe-box"]);
    await resetBoard();
    const refused = await call("apply_batch", { project: "recipe-box", operations: [{ op: "upsert", item: slice("recipe-box", 1) }, { op: "upsert", item: slice("stray", 2) }] });
    expect(refused.isError).toBe(true);
    expect(await countRows("items")).toBe(0);
  });

  it("read tools resolve an alias to the id's rows and refuse an unknown project", async () => {
    await call("sync_snapshot", { project: "recipe-box", items: [slice("recipe-box", 1)] });
    const listed = await call("list_synced", { project: "Recipe Box App" });
    expect(listed.isError).toBe(false);
    expect(listed.text).toContain("recipe-box/slice-1");
    expect((await call("list_open", { project: "recipes_v2" })).text).toContain("recipe-box/slice-1");
    for (const name of ["list_synced", "list_open", "query_runs", "process_stats"]) {
      const refused = await call(name, { project: "stray" });
      expect(refused.isError).toBe(true);
      expect(refused.text).toContain("unknown project stray; known: recipe-box, home-lab, chats");
    }
  });

  it("a row stored under another spelling is not refused as another project's", async () => {
    await call("sync_snapshot", { project: "Recipe-Box", items: [slice("Recipe-Box", 1)] }, "{}");
    expect(await projectsStored()).toEqual(["Recipe-Box"]);
    const again = await call("sync_snapshot", { project: "recipe-box", items: [slice("recipe-box", 1)] });
    expect(again.isError).toBe(false);
    expect(again.text).not.toContain("belongs to project");
    expect(await countRows("items")).toBe(1);
  });

  it("a key whose prefix is another spelling of the project is stored exactly as sent; another known project's prefix is refused", async () => {
    expect((await call("report_progress", { key: "recipes_v2/task-1", project: "recipe-box", type: "unplanned", title: "t" })).isError).toBe(false);
    expect((await call("get_item", { key: "recipes_v2/task-1" })).isError).toBe(false);
    expect((await call("get_item", { key: "recipe-box/task-1" })).isError).toBe(true);
    const refused = await call("report_progress", { key: "home-lab/task-2", project: "recipe-box", type: "unplanned", title: "t" });
    expect(refused.isError).toBe(true);
    expect(await countRows("items")).toBe(1);
  });
});

describe("review fixes (Slice 89)", () => {
  beforeEach(resetBoard);

  it("filtered reads also return rows stored under another spelling of the id", async () => {
    await call("sync_snapshot", { project: "Recipe-Box", items: [slice("Recipe-Box", 1)] }, "{}");
    await call("sync_snapshot", { project: "Home Lab", items: [slice("Home Lab", 2)] }, "{}");
    expect(await projectsStored()).toEqual(["Home Lab", "Recipe-Box"]);
    const open = await call("list_open", { project: "recipe-box" });
    expect(open.text).toContain("recipe-box/slice-1");
    expect(open.text).not.toContain("slice-2");
    expect((await call("list_synced", { project: "Recipe Box App" })).text).toContain("recipe-box/slice-1");
    expect((await call("process_stats", { project: "recipe-box" })).isError).toBe(false);
    expect((await call("query_runs", { project: "recipe-box" })).isError).toBe(false);
  });

  it("a key is never rewritten: an alias-spelled key and the id-spelled key are two exact keys", async () => {
    await call("report_progress", { key: "recipe-box/task-9", project: "recipe-box", type: "unplanned", title: "t", status: "in_progress" });
    const other = await call("report_progress", { key: "recipes_v2/task-9", project: "recipe-box", type: "unplanned", title: "t", status: "in_progress" });
    expect(other.isError).toBe(false);
    expect(await countRows("items")).toBe(2);
  });

  it("sync_snapshot refuses an item of another project, writing nothing", async () => {
    const refused = await call("sync_snapshot", { project: "recipe-box", items: [slice("recipe-box", 1), { ...slice("home-lab", 2), key: "home-lab/slice-2" }] });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("home-lab/slice-2");
    expect(await countRows("items")).toBe(0);
  });

  it("apply_batch checks each operation's key prefix against its project", async () => {
    const refused = await call("apply_batch", {
      project: "recipe-box",
      operations: [{ op: "upsert", item: { ...slice("recipe-box", 1), key: "home-lab/slice-1" } }],
    });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("starts with project home-lab");
    expect(await countRows("items")).toBe(0);
  });

  it("a key whose prefix is no known project is refused when a list is set, accepted without one, and chats stays known", async () => {
    const args = { key: "garden/task-1", project: "recipe-box", type: "unplanned", title: "t", status: "in_progress" };
    const refused = await call("report_progress", args);
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("unknown project garden");
    expect(await countRows("items")).toBe(0);
    expect((await call("report_progress", args, "{}")).isError).toBe(false);
    const chats = await call("report_progress", { ...args, key: "chats/task-2", project: "chats" });
    expect(chats.isError).toBe(false);
  });
});

describe("review round 2 fixes (Slice 89)", () => {
  beforeEach(resetBoard);

  it("a report under an alias-spelled key keeps the alias, its project in lower case (Slice 85), with the id as project; mark_done on it works", async () => {
    const first = await call("report_progress", { key: "Recipe_Box/task-x", project: "recipe box", type: "unplanned", title: "t", status: "in_progress" });
    expect(first.isError).toBe(false);
    const stored = await call("get_item", { key: "recipe_box/task-x" });
    expect(stored.text).toContain('"key":"recipe_box/task-x"');
    expect(stored.text).toContain('"project":"recipe-box"');
    expect(await countRows("items")).toBe(1);
    expect((await call("mark_done", { key: "Recipe_Box/task-x" })).isError).toBe(false);
  });

  it("sync_snapshot closes a doc-sync row stored under an alias spelling that the snapshot no longer lists", async () => {
    await call("sync_snapshot", { project: "Recipe Box App", items: [{ ...slice("Recipe Box App", 1), key: "Recipe Box App/slice-1" }] }, "{}");
    const stored = await call("get_item", { key: "Recipe Box App/slice-1" });
    expect(stored.text).toContain('"status":"open"');
    const synced = await call("sync_snapshot", { project: "recipe-box", items: [] });
    expect(synced.isError).toBe(false);
    expect((await call("get_item", { key: "Recipe Box App/slice-1" })).text).toContain('"status":"done"');
  });

  it("apply_batch refuses an upsert item of another project than the batch's, writing nothing", async () => {
    const refused = await call("apply_batch", {
      project: "recipe-box",
      operations: [
        { op: "upsert", item: slice("recipe-box", 1) },
        { op: "upsert", item: { ...slice("home-lab", 2), key: "home-lab/slice-2" } },
      ],
    });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("home-lab/slice-2");
    expect(await countRows("items")).toBe(0);
  });
});

describe("a project list that cannot match names is refused (Slice 89)", () => {
  const lists = {
    empty: [{ id: "a", label: "A", aliases: ["!!!"] }],
    shared: [{ id: "a", label: "A", aliases: ["Shared"] }, { id: "b", label: "B", aliases: ["shared"] }],
    chats: [{ id: "chats-2", label: "C", aliases: ["Chats"] }],
  };
  for (const [name, projects] of Object.entries(lists)) {
    it(`${name}: uses none`, () => {
      expect(parseConfig(JSON.stringify({ projects })).projects).toEqual([]);
    });
  }
  it("an id repeated inside one project is fine", () => {
    expect(parseConfig(JSON.stringify({ projects: [{ id: "a", label: "A", aliases: ["A"] }] })).projects).toHaveLength(1);
  });
});
