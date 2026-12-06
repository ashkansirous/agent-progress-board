import { z } from "zod";
import { MAX_CHECKS, MAX_KEY_LENGTH, PART_SUFFIX_LENGTH } from "../domain/checks";
import { BatchOp, MAX_BATCH_ITEMS, MAX_EXPANDED_ITEMS, MAX_SNAPSHOT_ITEMS } from "../domain/docSync";
import { MAX_FIX_TARGETS } from "../domain/impact";
import { ItemStatus, ItemType, Priority } from "../domain/item";
import { MAX_PARTS } from "../domain/parts";
import { DEFAULT_RUN_LIMIT, DEFAULT_WINDOW_DAYS, MAX_PROCESS_FILTER, MAX_RUN_LIMIT, MAX_WINDOW_DAYS } from "../domain/processStats";
import { MAX_AFTER_ANSWER, MAX_NEEDS_YOU, MAX_OUTCOME } from "../domain/upsert";
import { MAX_PROCESS_KEY, MAX_STEP_COMPACTIONS, MAX_STEP_COUNTS, MAX_STEP_DEPTH, MAX_STEP_ID, MAX_STEP_LABEL, MAX_STEP_LINK, MAX_STEP_NOTE, MAX_STEPS } from "../domain/steps";
import { type StepInput, StepState, TimeSource } from "../domain/stepTypes";

const MAX_KEY = MAX_KEY_LENGTH;
const MAX_LABEL = 300;
const MAX_TEXT = 20_000;
const MAX_LINKS = 20;
const MAX_ENVIRONMENT = 40;
const MAX_MODEL = 100;
const MAX_USAGE_LABEL = 120;
const MAX_CAP_WINDOWS = 20;
const TIME_TEXT_MAX = 40;
const MAX_SYNCED_PAGE = 200;

const key = z.string().min(1).max(MAX_KEY).describe("Stable item key, e.g. demo-app/slice-58");
const label = z.string().min(1).max(MAX_LABEL);
const text = z.string().min(1).max(MAX_TEXT);
const SAFE_LINK_PROTOCOLS = ["http:", "https:"];
const url = z
  .string()
  .max(MAX_TEXT)
  .refine((value) => isSafeUrl(value), "url must be a valid http or https URL");
const link = z.object({ label, url });

function isSafeUrl(value: string): boolean {
  try {
    return SAFE_LINK_PROTOCOLS.includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

const detailShape = {
  parent: label
    .nullable()
    .optional()
    .describe("Free text parent label shown on the tile, e.g. Wave 3; null clears it"),
  priority: z.enum(Priority).optional(),
  why: text.nullable().optional().describe("null clears it"),
  details_md: text.nullable().optional().describe("null clears it"),
  links: z.array(link).max(MAX_LINKS).nullable().optional().describe("null clears them"),
  source: label.nullable().optional().describe("Who reported: hook, agent, human; null clears it"),
  note: text.optional().describe("History note for this report"),
};

const environment = z
  .string()
  .min(1)
  .max(MAX_ENVIRONMENT)
  .describe("Where the work ran, free text as the client names it (for example laptop, cloud-vm, Claude chat or Claude Design)");

// Not checked here: a bad cost never refuses the report, the board drops it per step (`stepRunsOf`, Slice 54).
const stepCost = z
  .unknown()
  .optional()
  .describe("The measured cost of a finished step, sent only by the plugin's hooks: {agent_id?, models: [{model, input_tokens, cache_read_tokens, cache_write_tokens, output_tokens}] (1 to 20), peak_context, compactions, writer?, seq}; seq (a whole number that grows with each report of the same row) is required, a cost without it is dropped; goes on a done step with times, the step's id or its label; stored as its own row, never in the steps list; on an active step the same object is kept on the step as its running cost (tokens, peak context, compactions), replaced by each report and dropped when the step leaves active, and no row is stored; one that does not fit (or is over 16000 characters as JSON) is dropped and the rest of the report is kept");

const MAX_LOOSE_FIELD_JSON = 2000;

// Any JSON value up to a size: a wrong type never refuses the report, the domain drops it with a note (Decision 6, Slice 55).
const looseField = z.unknown().refine((value) => value === undefined || JSON.stringify(value).length <= MAX_LOOSE_FIELD_JSON, { message: `needs at most ${MAX_LOOSE_FIELD_JSON} characters as JSON` });

const stepBase = {
  id: z.string().trim().min(1).max(MAX_STEP_ID).optional().describe("Stable id of the step, kept across reports; made from the label path when left out"),
  label: z.string().trim().min(1).max(MAX_STEP_LABEL),
  state: z.enum(StepState),
  note: z.string().trim().max(MAX_STEP_NOTE).nullable().optional().describe("Short text shown under the label; a blocked step should have one, saying what it waits on"),
  waits_on: z.string().max(MAX_STEP_ID).nullable().optional().describe("For a blocked step: work (default, orange) or owner (red, listed under Needs you)"),
  link: z.string().max(MAX_STEP_LINK).nullable().optional().describe("For a blocked step: an optional http or https link to what it waits on"),
  started_at: z.string().max(TIME_TEXT_MAX).nullable().optional().describe("When the step really started (ISO time), when you know it: kept as sent if not in the future; leave out to let the board stamp it (a stamped time shows no duration)"),
  done_at: z.string().max(TIME_TEXT_MAX).nullable().optional().describe("When the step really finished (ISO time), when you know it; same rules as started_at"),
  started_source: z.enum(TimeSource).nullable().optional().describe("Where started_at came from: reported (default) or observed (only a hook that saw it happen)"),
  done_source: z.enum(TimeSource).nullable().optional().describe("Where done_at came from: reported (default) or observed (only a hook that saw it happen)"),
  compactions: z.number().int().min(0).max(MAX_STEP_COMPACTIONS).nullable().optional().describe("Times the context was compacted while the step ran; a hook counts them, the stored count only grows"),
  process: looseField.optional().describe(`The kind of step as a key of lower-case words joined by "/" (for example slice/implement), at most ${MAX_PROCESS_KEY} characters; the same key for the same kind of step, so runs compare; left out or invalid keeps the stored one, null or "" clears it`),
  counts: looseField.optional().describe(`Up to ${MAX_STEP_COUNTS} named whole numbers the step produced (for example findings, fixed, skipped); name = lower-case letters, digits or _; left out, an empty object or invalid keeps the stored ones, null clears them`),
  cost: stepCost,
};

/** A step with `levels` more levels of children allowed below it; the schema is unrolled, not recursive, so every client reads it as plain JSON Schema. */
function stepSchema(levels: number): z.ZodType<StepInput> {
  // The deepest level still takes a list of plain steps: a non-empty one is a fifth level, refused by checkTree with its "at most 4 levels" message; an empty one (as get_item echoes it) is fine.
  if (levels === 0) return z.object({ ...stepBase, children: z.array(z.object(stepBase)).max(MAX_STEPS).optional() });
  return z.object({
    ...stepBase,
    children: z.array(stepSchema(levels - 1)).max(MAX_STEPS).optional().describe("Sub-steps; left out keeps the stored ones, an empty list clears them"),
  });
}

const stepsField = z
  .array(stepSchema(MAX_STEP_DEPTH - 1))
  .max(MAX_STEPS)
  .nullable()
  .optional()
  .describe(
    `The task's steps as a tree in order (at most ${MAX_STEPS} steps in all, ${MAX_STEP_DEPTH} levels); several may be active; the newest list wins; null or empty clears it. With under_step it is only that step's children`,
  );

const underStepField = z
  .string()
  .trim()
  .min(1)
  .max(MAX_STEP_ID)
  .optional()
  .describe("The id of a step: steps then replaces only that step's children, so a helper writes its own subtree");

export const reportProgressShape = {
  key,
  project: label.optional().describe("Required when the key is new"),
  type: z.enum(ItemType).optional().describe("Required when the key is new"),
  title: label.optional().describe("Required when the key is new"),
  status: z.enum(ItemStatus).optional(),
  environment: environment.nullable().optional().describe("Where the work ran; null clears it"),
  steps: stepsField,
  under_step: underStepField,
  parent_key: key
    .nullable()
    .optional()
    .describe("Key of the item this one belongs to; a part's key is <slice key>/part-<letter> and names its slice; a check always names its slice; a bug or problem may name the slice planned for it; null clears it (not on a check)"),
  agent: z.string().min(1).max(MAX_MODEL).nullable().optional().describe("Kind of agent holding the task; null clears it"),
  model: z.string().min(1).max(MAX_MODEL).nullable().optional().describe("The agent's model; null clears it"),
  needs_you: z
    .string()
    .max(MAX_NEEDS_YOU)
    .refine((text) => text.trim() !== "", "needs_you: blank text is not a question; send null to clear it")
    .nullable()
    .optional()
    .describe(
      "The agent's own question for the owner; the item shows under Needs you until it is cleared. null clears it, and so does a report that sets in_progress or done without one",
    ),
  after_answer: z.string().max(MAX_AFTER_ANSWER).nullable().optional().describe("What the agent does after the answer; null clears it"),
  outcome: z
    .string()
    .max(MAX_OUTCOME)
    .nullable()
    .optional()
    .describe("What the task delivers, one line (for example \"Code merged to main\"); the card shows it under the title. null clears it"),
  ...detailShape,
};

const account = z
  .string()
  .trim()
  .min(1)
  .max(MAX_MODEL)
  .describe("Short label of the Claude account the numbers belong to (never an email or id); default when omitted");

const isoTime = z.iso.datetime({ offset: true }).describe("ISO 8601 time, for example 2026-11-16T14:05:00Z");
const tokenCount = z
  .number()
  .int()
  .min(0)
  .max(Number.MAX_SAFE_INTEGER)
  .describe("A running total so far, not a difference");

export const reportUsageShape = {
  agent_key: key.describe("<project>/session-<id>, or <project>/session-<id>/agent-<id> for a helper"),
  model: z.string().min(1).max(MAX_MODEL),
  record_at: isoTime.describe("Time of the newest record these totals counted"),
  input_tokens: tokenCount.describe("Fresh input tokens, running total"),
  cache_write_tokens: tokenCount.describe("Tokens written to the cache, running total"),
  cache_read_tokens: tokenCount.describe("Tokens read from the cache, running total"),
  output_tokens: tokenCount.describe("Output tokens, running total"),
  task_key: key.optional().describe("Item key of the task (a slice or a slice part) the tokens were for"),
  agent_kind: z.string().min(1).max(MAX_MODEL).optional().describe("Kind of agent, for example reviewer"),
  step: label.optional().describe("The step the agent was on, when known"),
  label: z.string().min(1).max(MAX_USAGE_LABEL).optional().describe("What the session or helper was: a session's custom title or the start of its first prompt, a helper's description"),
  environment: environment.optional(),
  account: account.optional(),
};

const capWindow = z.object({
  kind: z
    .string()
    .min(1)
    .max(MAX_MODEL)
    .describe("weekly, short (any shorter window) or another name such as a per-model window"),
  percent: z.number().min(0).max(100).describe("Percent used, decimals allowed"),
  reset_at: isoTime.optional().describe("When this window resets, when known"),
});

export const reportCapShape = {
  taken_at: isoTime.describe("When the client took the reading"),
  plan: z.string().min(1).max(MAX_MODEL).describe("The subscription plan's name, as the client reads it"),
  windows: z.array(capWindow).min(1).max(MAX_CAP_WINDOWS),
  source: label.optional().describe("What took the reading, for example status-line"),
  account: account.optional(),
};

const fixTarget = z.union([
  z.strictObject({ finding_key: key.describe("The key of a finding card named in a `Fix for:` line") }),
  z.strictObject({ process: z.string().min(1).max(MAX_PROCESS_KEY).describe("A process key named in a `Fix for:` line, for example slice/review") }),
]);

export const reportFixShape = {
  key: key.describe("Stable key of the fix, made from the merged PR's address (for example <owner>/<repo>/pull-<number>); the same key twice stores one fix"),
  merged_at: isoTime.describe("When the change was merged: GitHub's mergedAt for the PR, never the time of this report"),
  link: url.describe("The merged PR's address"),
  title: label.describe("The PR's title"),
  targets: z.array(fixTarget).min(1).max(MAX_FIX_TARGETS).describe("What the change fixes, one entry per `Fix for:` value, in order: the first names the fix on the board"),
};

export const markDoneShape = {
  key,
  source: detailShape.source,
  note: detailShape.note,
};

export const askHumanShape = {
  key,
  project: label.describe("Project the question belongs to"),
  title: label,
  needs_you: reportProgressShape.needs_you.describe(
    "The question for the owner; on a waiting_for_me item it shows under Needs you until it is cleared. On another type the question is this, else why, else the title",
  ),
  after_answer: z
    .string()
    .max(MAX_AFTER_ANSWER)
    .nullable()
    .optional()
    .describe("What the agent does after the answer; shown on the question card"),
  ...detailShape,
};

export const listOpenShape = {
  project: label.optional(),
  type: z.enum(ItemType).optional(),
  window_hours: z.number().positive().optional().describe("Hours a done item stays; capped by config"),
};

export const queryRunsShape = {
  project: label.optional(),
  process: z.string().trim().min(1).max(MAX_PROCESS_FILTER).optional().describe("Only steps of this process key, in any case (a step with none is grouped as <agent type>/<label>, in lower case)"),
  from: z.string().max(TIME_TEXT_MAX).optional().describe("Earliest finish time (ISO); default 30 days before to"),
  to: z.string().max(TIME_TEXT_MAX).optional().describe("Latest finish time (ISO); default now"),
  limit: z.number().int().min(1).max(MAX_RUN_LIMIT).optional().describe(`Most rows, newest first; default ${DEFAULT_RUN_LIMIT}, at most ${MAX_RUN_LIMIT}`),
};

export const processStatsShape = {
  project: label.optional(),
  window_days: z.number().int().min(1).max(MAX_WINDOW_DAYS).optional().describe(`Days back from now; default ${DEFAULT_WINDOW_DAYS}, at most ${MAX_WINDOW_DAYS}`),
};

export const getItemShape = {
  key,
  include_archived: z.boolean().optional().describe("Also read an archived item (the reply then carries archived_at); an archived item is otherwise as good as absent"),
};

export const archiveItemShape = { key };

const snapshotPart = z.object({
  letter: z.string().regex(/^[A-Z]$/, "one capital letter A to Z"),
  title: label.describe("The group's title as the document gives it"),
  done: z.boolean().describe("True when all the group's checkboxes are ticked"),
});

const snapshotCheck = z.object({
  key: key.describe("Stable key of the check line, e.g. demo-app/slice-58/check-2"),
  title: label.describe("The check line as the document gives it"),
});

/** The fields of one snapshot item, declared once; `type` and `priority` are what the docs may set. */
const snapshotFields = {
  key,
  project: label.describe("Must equal the call's project"),
  type: z
    .enum(ItemType)
    .describe("The type of a new key, and of an item the docs already own; a stored item the docs do not own with another type is skipped, never retyped"),
  title: label,
  status: z.enum(ItemStatus).describe("The status the docs give"),
  priority: z.enum(Priority).optional().describe("Used only when the key is new; the docs never change it later"),
  parent: detailShape.parent,
  why: detailShape.why,
  details_md: detailShape.details_md.describe("The rest of a clipped title. A new key stores it; a stored item takes it only while its own details are empty, except an owner step in the documents, whose details follow the document line, and null clears them; for any other item null or left out keeps what is stored"),
  links: z.array(link).max(MAX_LINKS).optional(),
};

const snapshotItem = z.object({
  ...snapshotFields,
  parts: z
    .array(snapshotPart)
    .max(MAX_PARTS)
    .optional()
    .describe(`The slice's lettered work groups; each becomes the item <key>/part-<letter>, so the slice key must be at most ${MAX_KEY_LENGTH - PART_SUFFIX_LENGTH} characters; a part left out is closed`),
  checks: z
    .array(snapshotCheck)
    .max(MAX_CHECKS)
    .optional()
    .describe("The slice's checks not yet tried on a device; each becomes a check item under the slice; one left out is closed; omit the field to leave them as they are"),
  parent_key: key
    .nullable()
    .optional()
    .describe("The slice a top-level check, bug or problem belongs to (it need not be in the snapshot; a check needs one); left out keeps the stored value; null clears it (not on a check)"),
});

/** One item by itself, as the documents describe it: the same fields as a snapshot item, parts and checks included. */
export const upsertItemShape = snapshotItem.shape;

const batchOperation = z.discriminatedUnion("op", [
  z.object({ op: z.literal(BatchOp.Upsert), item: snapshotItem.describe("Add or update this item (a key that was archived comes back)") }),
  z.object({ op: z.literal(BatchOp.Close), key: key.describe("A doc-sync item that left the documents: it and its parts and checks become done") }),
  z.object({ op: z.literal(BatchOp.Archive), key: key.describe("Hide this item and its parts and checks; they are removed for good 30 days later") }),
]);

export const applyBatchShape = {
  project: label.describe("The project every operation belongs to"),
  operations: z
    .array(batchOperation)
    .max(MAX_BATCH_ITEMS)
    .describe(`Operations applied in one atomic batch, each with its own key once. At most ${MAX_BATCH_ITEMS} items together, counting a slice's parts and checks; a bad operation refuses the whole call and names its key`),
};

export const listSyncedShape = {
  project: label.describe("The project whose doc-sync items are listed"),
  after_key: key.optional().describe("The last key of the previous page; leave out for the first page"),
  limit: z.number().int().min(1).max(MAX_SYNCED_PAGE).optional().describe(`Entries per page, at most ${MAX_SYNCED_PAGE}`),
};

export const syncSnapshotShape = {
  project: label.describe("The project whose doc-sync set this is"),
  items: z
    .array(snapshotItem)
    .max(MAX_SNAPSHOT_ITEMS)
    .describe(`The project's full doc-sync set; missing ones close. At most ${MAX_SNAPSHOT_ITEMS} items, and at most ${MAX_EXPANDED_ITEMS} together with their parts and checks`),
};
