import { ItemStatus } from "./item";
import { DomainError } from "./errors";
import { type ExpiryRow, isHeartbeatExpired } from "./stale";
import { costRefOf, isStorableCost, runningCostOf, validCostRef, validRunningCost } from "./stepRuns";
import { type CostRef, leavesOf, ownerBlockedSteps, type RunningCost, type Step, type StepInput, type StepProgress, StepState, TimeSource, WaitsOn } from "./stepTypes";

/** Steps in the whole tree, parents and leaves together (Slice 39). */
export const MAX_STEPS = 200;
/** Levels of the tree: a flat list is depth 1. */
export const MAX_STEP_DEPTH = 4;
export const MAX_STEP_LABEL = 80;
export const MAX_STEP_NOTE = 120;
export const MAX_STEP_ID = 80;
export const MAX_STEP_LINK = 500;
/** Largest compaction count a step may carry. */
export const MAX_STEP_COMPACTIONS = 1000;
/** Longest process key (Slice 55). */
export const MAX_PROCESS_KEY = 80;
/** Named counts one step may carry, the longest count name and the largest count value (Slice 55). */
export const MAX_STEP_COUNTS = 10;
export const MAX_COUNT_NAME = 40;
export const MAX_COUNT_VALUE = 1_000_000;
/** Lower-case words (letters, digits, `-` or `_` inside a word) joined by `/`. */
const PROCESS_KEY_PATTERN = /^[a-z0-9]+(?:[-_][a-z0-9]+)*(?:\/[a-z0-9]+(?:[-_][a-z0-9]+)*)*$/;
const COUNT_NAME_PATTERN = /^[a-z][a-z0-9_]*$/;
const HTTP_PROTOCOLS = ["http:", "https:"];
/** How far ahead of the server's clock a reported time may be (clock skew between the reporter and the Worker). */
export const REPORTED_TIME_SKEW_MS = 60_000;
const PERCENT = 100;
/** A card with an open check never reads 100%. */
const MAX_PERCENT_WITH_OPEN_CHECK = 99;
const ID_SEPARATOR = "/";

function fail(message: string): never {
  throw new DomainError("steps", `field steps: ${message}`);
}

function checkStep(step: StepInput, at: string): void {
  if (step.label.trim().length < 1 || step.label.trim().length > MAX_STEP_LABEL) {
    fail(`${at} label needs 1 to ${MAX_STEP_LABEL} characters`);
  }
  if ((step.note ?? "").trim().length > MAX_STEP_NOTE) fail(`${at} note needs at most ${MAX_STEP_NOTE} characters`);
  if (!Object.values(StepState).includes(step.state)) fail(`${at} state must be done, active, pending or blocked`);
  if (step.id !== undefined && (step.id.trim().length < 1 || step.id.trim().length > MAX_STEP_ID)) {
    fail(`${at} id needs 1 to ${MAX_STEP_ID} characters`);
  }
}

/** Whether the text is a process key: lower-case words joined by "/", at most `MAX_PROCESS_KEY` characters. */
export function isProcessKey(text: string): boolean {
  return text.length >= 1 && text.length <= MAX_PROCESS_KEY && PROCESS_KEY_PATTERN.test(text);
}

/** A sent `process` that clears the stored key (Decision 6): an explicit null or an empty text. */
function clearsProcess(given: unknown): boolean {
  return given === null || (typeof given === "string" && given.trim() === "");
}

/** A sent `process` that is neither a clear nor a key: dropped with a notice, the stored key stays. */
function badProcess(given: unknown): boolean {
  if (given === undefined || clearsProcess(given)) return false;
  return typeof given !== "string" || !isProcessKey(given.trim());
}

/** Counts that fit: an object of at most `MAX_STEP_COUNTS` names, each a valid name with a whole number value. */
function fittingCounts(given: unknown): given is Record<string, number> {
  if (!given || typeof given !== "object" || Array.isArray(given)) return false;
  const entries = Object.entries(given);
  return entries.length <= MAX_STEP_COUNTS && entries.every(([name, value]) => COUNT_NAME_PATTERN.test(name) && name.length <= MAX_COUNT_NAME && isCountValue(value));
}

/** A sent `counts` that is neither a clear (null) nor fitting: dropped with a notice, the stored counts stay. */
function badCounts(given: unknown): boolean {
  return given !== undefined && given !== null && !fittingCounts(given);
}

/** The labels of the sent steps (any level) whose `process` or `counts` was invalid: that field is dropped (the stored one stays), and the reply says so. */
export function badFieldSteps(steps: readonly StepInput[] | undefined): string[] {
  return (steps ?? []).flatMap((step) => {
    const bad = badProcess(step.process) || badCounts(step.counts);
    return [...(bad ? [step.label.trim()] : []), ...badFieldSteps(step.children)];
  });
}

function isCountValue(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_COUNT_VALUE;
}

/** The process key after a report (Decision 6): left out or invalid keeps the stored one; only null or "" clears; a stored value that is no key (a hand-edited row) reads as none. */
function keptProcess(given: unknown, stored: string | undefined): string | null {
  const value = given === undefined || badProcess(given) ? stored : given;
  const text = typeof value === "string" ? value.trim() : "";
  return isProcessKey(text) ? text : null;
}

/** The counts after a report (Decision 6, Slice 60): left out, invalid or an empty `{}` keeps the stored ones; only null clears; stored entries that do not fit are left out. */
function keptCounts(given: unknown, stored: Record<string, number> | undefined): Record<string, number> | null {
  const empty = typeof given === "object" && given !== null && Object.keys(given).length === 0;
  const source = given === undefined || empty || badCounts(given) ? stored : given;
  if (!source || typeof source !== "object") return null;
  const valid = Object.entries(source).filter(([name, value]) => COUNT_NAME_PATTERN.test(name) && name.length <= MAX_COUNT_NAME && isCountValue(value));
  return valid.length > 0 ? Object.fromEntries(valid.slice(0, MAX_STEP_COUNTS)) : null;
}

// A bad `waits_on` or `link` or an empty note on a blocked step never refuses the report: `buildStep` drops the field or stores no note, and the page shows its own text (Slice 59 Decision 2).

function validWaitsOn(value: string | null | undefined): WaitsOn | null {
  return Object.values(WaitsOn).find((known) => known === value) ?? null;
}

/** A blocked step's link as stored: a well-formed http(s) URL within the length limit, else none (dropped, never refused). */
function validLink(value: string | null | undefined): string | null {
  const link = value?.trim() ?? "";
  return link.length > 0 && link.length <= MAX_STEP_LINK && isHttpUrl(link) ? link : null;
}

function isHttpUrl(value: string): boolean {
  try {
    return HTTP_PROTOCOLS.includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

/**
 * Counts the steps of the sent tree and refuses one over the step or depth limits, one pass that stops at the
 * first step past a limit, before any text check or id is built (id building is quadratic in same-label siblings).
 */
function checkSize(steps: readonly StepInput[], agents = false): void {
  let count = 0;
  let total = 0;
  // Kept rows (task rows, marked helper rows, kept agent rows) are fitted after the merge (`fitKeptRows`), so they count only against a cost bound here.
  const walk = (level: readonly StepInput[], depth: number, inTask: boolean): void => {
    if (depth > MAX_STEP_DEPTH && !inTask) fail(`at most ${MAX_STEP_DEPTH} levels of sub-steps`);
    total += level.length;
    // The report's own steps are bounded by MAX_STEPS in the text of that limit; only the kept rows it carries trip the cost bound.
    if (count + level.filter((step) => !inTask && !isKeptRow(step, agents)).length > MAX_STEPS) fail(`at most ${MAX_STEPS} steps in all`);
    if (total > MAX_STEPS * 2) fail(`at most ${MAX_STEPS * 2} steps in a report, mirrored task rows included`);
    level.forEach((step) => {
      const task = inTask || isKeptRow(step, agents);
      if (!task) count += 1;
      if (count > MAX_STEPS) fail(`at most ${MAX_STEPS} steps in all`);
      if (step.children && step.children.length > 0) walk(step.children, depth + 1, task);
    });
  };
  walk(steps, 1, false);
}

/** Checks every step of the given tree (texts, states, ids) before anything is built; `path` is "3.2" style. */
function checkInputs(steps: readonly StepInput[], path: string): void {
  steps.forEach((step, index) => {
    const at = `step ${path}${index + 1}`;
    checkStep(step, at);
    if (step.children) checkInputs(step.children, `${path}${index + 1}.`);
  });
}

/** What a report may carry over from the stored list: the stored tree and the time of this report. */
export interface StampContext {
  previous?: readonly Step[] | null;
  now?: string | null;
  /** Filled while building: the `cost` each sent step carried, by the step's resolved id (a step sent without an id included; Slice 54). */
  costs?: Map<string, unknown>;
  /** True for a report that is not a hook's: the agent rows in its tree are kept ones, so they count as kept rows (limits, trimming; Slice 96). */
  keptAgentRows?: boolean;
}

/** A row the server carries over for the report: a mirrored task row, a marked helper row (Slice 96), or (when `agents`) an agent row. */
function isKeptRow(step: { id?: string; helper?: true }, agents: boolean): boolean {
  return isTaskRow(step.id) || step.helper === true || (agents && isAgentRow(step.id));
}

interface BuildContext {
  /** Where the costs the sent steps carry are collected, by resolved id. */
  costs?: Map<string, unknown>;
  /** The ids the report gives explicitly, anywhere in its tree. */
  explicit: ReadonlySet<string>;
  stamp: (input: StepInput, id: string, state: StepState) => TimeFields;
  kept: (id: string) => Step | undefined;
  /** True while the stored text is read back: a stored step with no `generated_id` stays without one (written before the mark existed). */
  reading?: true;
}

function flatten(steps: readonly Step[]): Step[] {
  return steps.flatMap((step) => [step, ...flatten(step.children)]);
}

const HASH_RADIX = 36;
const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
const HASH_MARK = "~";

/** A short stable hash (FNV-1a, base 36) of the text, to keep a long generated id inside the id limit. */
function shortHash(text: string): string {
  let hash = FNV_OFFSET;
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), FNV_PRIME) >>> 0;
  return hash.toString(HASH_RADIX);
}

/** The id itself when it fits `MAX_STEP_ID`, else its head plus "~" and a hash of the whole, so the id stays sendable. */
function withinLimit(id: string): string {
  if (id.length <= MAX_STEP_ID) return id;
  const tail = `${HASH_MARK}${shortHash(id)}`;
  return `${id.slice(0, MAX_STEP_ID - tail.length)}${tail}`;
}

/**
 * The step id prefix of a task the plugin's hooks mirror (Slice 53). Only a hook report writes rows with it
 * (`keepMirroredRows`, `hookStepsInput`), and `generatedId` never makes an id that starts with it. The plugin holds
 * the same text (`TASK_ID_PREFIX` in background-agents.mjs); `test/taskSteps.test.ts` holds the two equal.
 */
export const TASK_ROW_PREFIX = "mirror-task:";

function isTaskRow(id: string | undefined): boolean {
  return id !== undefined && id.trim().startsWith(TASK_ROW_PREFIX);
}

/** An id made from the label path (at most `MAX_STEP_ID` characters), made unique with "#2", "#3" ... when taken. */
function generatedId(parentId: string | null, label: string, used: Set<string>): string {
  const path = parentId === null ? label : `${parentId}${ID_SEPARATOR}${label}`;
  const base = path.startsWith(TASK_ROW_PREFIX) ? `#${path}` : path;
  let id = withinLimit(base);
  for (let n = 2; used.has(id); n += 1) id = withinLimit(`${base}#${n}`);
  return id;
}

/** Every step of the tree finished; a level whose `children` are left out stays left out (its stored ones are finished when built). */
function asDone(steps: readonly StepInput[]): StepInput[] {
  // A mirrored task row keeps its own state: only a hook report changes it (Slice 53 rule 9).
  return steps.map((step) => (isTaskRow(step.id) ? step : { ...step, state: StepState.Done, children: step.children === undefined ? undefined : asDone(step.children) }));
}

/** The stored children a step whose report left `children` out keeps: the stored ones the report does not place by id. */
function storedKept(previous: Step | undefined, explicit: ReadonlySet<string>): Step[] {
  return previous ? withoutExplicit(previous.children, explicit) : [];
}

/**
 * The stored children of a step whose report left `children` out. A parent reported done finishes them
 * too, like children it sent itself, so no leaf is left running under a done parent (progress counts leaves).
 */
function keptChildren(previous: Step | undefined, state: StepState, ctx: BuildContext): Step[] {
  const kept = storedKept(previous, ctx.explicit);
  return state === StepState.Done ? buildSteps(asDone(kept), ctx) : kept;
}

/** Stored steps the report names itself by id are the report's to place (a flat resend moved them), so the kept copy is dropped. */
function withoutExplicit(steps: readonly Step[], explicit: ReadonlySet<string>): Step[] {
  return steps.filter((step) => !explicit.has(step.id)).map((step) => ({ ...step, children: withoutExplicit(step.children, explicit) }));
}

/** Builds one step whose id is already settled by `resolveIds`. A done parent finishes every descendant, sent or kept. */
function buildStep(input: StepInput, ctx: BuildContext): Step {
  const id = input.id!.trim();
  if (input.cost && ctx.costs) ctx.costs.set(id, input.cost);
  const sent = input.children !== undefined && input.state === StepState.Done ? asDone(input.children) : input.children;
  const children = sent === undefined ? keptChildren(ctx.kept(id), input.state, ctx) : buildSteps(sent, ctx);
  const blocked = input.state === StepState.Blocked;
  const waitsOn = blocked ? (validWaitsOn(input.waits_on) ?? WaitsOn.Work) : null;
  const link = blocked ? validLink(input.link) : null;
  const compactions = keptCompactions(input.compactions, ctx.kept(id)?.compactions);
  const stamp = ctx.stamp(input, id, input.state);
  const costRef = costRefOfStep(input, ctx.kept(id), stamp);
  const process = keptProcess(input.process, ctx.kept(id)?.process);
  const counts = keptCounts(input.counts, ctx.kept(id)?.counts);
  const runningCost = keptRunningCost(input, ctx.kept(id));
  const helper = input.helper === true || ctx.kept(id)?.helper === true;
  return { id, label: input.label.trim(), state: input.state, note: input.note?.trim() || null, ...(input.generated_id === undefined ? {} : { generated_id: input.generated_id }), ...(helper ? { helper: true as const } : {}), ...stamp, waits_on: waitsOn, link, compactions, ...(costRef ? { cost_ref: costRef } : {}), ...(process ? { process } : {}), ...(counts ? { counts } : {}), ...(runningCost ? { running_cost: runningCost } : {}), children };
}

/**
 * The running cost after a report (Slice 62 Decision 3): only an active step has one. A valid `cost` sent with it replaces the stored one (each
 * heartbeat is the newest); with none sent (or an invalid one) the stored one stays (also when the stored text is read back, where it arrives as `input.running_cost`); a step that is not active drops it (the finished run owns the cost).
 */
function keptRunningCost(input: StepInput, stored: Step | undefined): RunningCost | null {
  if (input.state !== StepState.Active) return null;
  const own = runningCostOf(input.cost) ?? validRunningCost(input.running_cost);
  const before = stored?.state === StepState.Active ? validRunningCost(stored.running_cost) : null;
  // an older report (a retry) never overwrites a newer cost: a lower `seq` loses
  return own && !(before && own.seq !== undefined && before.seq !== undefined && own.seq < before.seq) ? own : before;
}

/**
 * The cost row a step shows after a report (Slice 54 Decision 7b): none unless it is done; a done step sent with a cost shows that
 * cost's row (only a cost that is stored as one, Slice 65); else it keeps the reference it already had while it stays done (the stored step, or the one a server merge carried on
 * the input), so a step reopened and finished again shows nothing until a new cost arrives.
 */
function costRefOfStep(input: StepInput, stored: Step | undefined, built: Pick<Step, "started_at" | "done_at" | "started_source" | "done_source">): CostRef | null {
  if (input.state !== StepState.Done) return null;
  // a row is stored only for a built step with both times and sources (`stepRunsOf`), so the reference needs the same
  const hasRunFacts = Boolean(built.started_at && built.done_at && built.started_source && built.done_source);
  if (input.cost && hasRunFacts && isStorableCost(input.cost)) return costRefOf(input.cost);
  const carried = validCostRef(input.cost_ref);
  if (carried) return carried;
  return stored?.state === StepState.Done ? validCostRef(stored.cost_ref) : null;
}

/** The compaction count after a report: the larger of the sent and stored counts (a count only grows), clamped to a whole number in range. */
function keptCompactions(given: number | null | undefined, stored: number | undefined): number {
  const whole = (value: number | null | undefined): number => (Number.isFinite(value) ? Math.min(MAX_STEP_COMPACTIONS, Math.max(0, Math.trunc(value as number))) : 0);
  return Math.max(whole(given), whole(stored));
}

function buildSteps(inputs: readonly StepInput[], ctx: BuildContext): Step[] {
  return inputs.map((input) => buildStep(input, ctx));
}

/** The tree with an id on every step: the explicit one, else one made from the label path that no id in `taken` has. Walks in order. */
function placeIds(inputs: readonly StepInput[], parentId: string | null, taken: Set<string>, ctx: BuildContext): StepInput[] {
  return inputs.map((input) => {
    const given = input.id?.trim();
    const id = given || generatedId(parentId, input.label.trim(), taken);
    taken.add(id);
    return { ...input, id, generated_id: generatedMark(input, given, ctx), children: input.children === undefined ? undefined : placeIds(input.children, id, taken, ctx) };
  });
}

/**
 * Whether a step's id was made from its label (Slice 73 items 1-3). An id made here is true; a mark the input carries (a server merge, the
 * stored text) stays; an id a client sent is the stored step's mark when it echoes that step's id back, else false (explicit). A stored step
 * that has no mark (written before it existed) stays without one while the text is read, so the old id-shape guess still applies to it.
 */
function generatedMark(input: StepInput, given: string | undefined, ctx: BuildContext): boolean | undefined {
  if (!given) return true;
  if (input.generated_id !== undefined) return input.generated_id;
  if (ctx.reading) return undefined;
  const stored = ctx.kept(given);
  // a client's resend of a step stored with no mark decides it once, by the old shape guess, and writes the answer (review 2 item 6)
  return stored ? (stored.generated_id ?? hasLabelId(stored)) : false;
}

/** The ids of the stored children the placed tree keeps (steps that leave `children` out). */
function keptIds(placed: readonly StepInput[], ctx: BuildContext): string[] {
  return placed.flatMap((input) =>
    input.children === undefined
      ? flatten(storedKept(ctx.kept(input.id!), ctx.explicit)).map((step) => step.id)
      : keptIds(input.children, ctx),
  );
}

/**
 * Ids in two passes, so the result never depends on sibling order. Pass 1 collects every explicit id in the
 * whole tree and the ids of every stored child that is kept (not moved by an explicit id). Pass 2 generates
 * ids for the rest, avoiding all of those. A kept id is only known once its parent's id is, so pass 2 repeats
 * with the kept ids found so far reserved until no new one appears (each round only adds, so it ends).
 */
function resolveIds(inputs: readonly StepInput[], ctx: BuildContext): StepInput[] {
  const reserved = new Set(ctx.explicit);
  for (;;) {
    const placed = placeIds(inputs, null, new Set(reserved), ctx);
    const fresh = keptIds(placed, ctx).filter((id) => !reserved.has(id));
    if (fresh.length === 0) return placed;
    fresh.forEach((id) => reserved.add(id));
  }
}

function explicitIds(steps: readonly StepInput[]): string[] {
  return steps.flatMap((step) => [...(step.id?.trim() ? [step.id.trim()] : []), ...explicitIds(step.children ?? [])]);
}

function deepest(level: readonly Step[], depth: number): number {
  return Math.max(depth, ...level.map((step) => deepest(step.children, depth + 1)));
}

function checkTree(steps: readonly Step[]): void {
  const all = flatten(steps);
  if (all.length > MAX_STEPS) fail(`at most ${MAX_STEPS} steps in all, got ${all.length}`);
  if (new Set(all.map((step) => step.id)).size !== all.length) fail("step ids must be unique in the whole list");
  if (deepest(steps, 0) > MAX_STEP_DEPTH) fail(`at most ${MAX_STEP_DEPTH} levels of sub-steps`);
}

function fitsLimits(steps: readonly Step[]): boolean {
  return flatten(steps).length <= MAX_STEPS && deepest(steps, 0) <= MAX_STEP_DEPTH;
}

/** When finished, a task row's done time; a row not finished sorts after every finished one. */
function finishedAt(row: Step): number {
  return row.state === StepState.Done ? Date.parse(row.done_at ?? "") || 0 : Number.MAX_SAFE_INTEGER;
}

/**
 * Slice 53 rule 8, the one place the mirrored task rows are cut to fit: only when the final tree (every kept row in it)
 * is over the step or depth limit, drops mirrored task rows, finished ones first and oldest first, in place, until it
 * fits. A tree still over with none left is the report's own rows, which `checkTree` refuses.
 */
function fitMirroredRows(tree: Step[], agents = false): void {
  if (fitsLimits(tree)) return;
  const rows: { level: Step[]; row: Step }[] = [];
  const gather = (level: Step[]): void => {
    level.forEach((step) => {
      if (isKeptRow(step, agents)) rows.push({ level, row: step });
      else gather(step.children);
    });
  };
  gather(tree);
  rows.sort((left, right) => finishedAt(left.row) - finishedAt(right.row));
  for (const { level, row } of rows) {
    if (fitsLimits(tree)) return;
    level.splice(level.indexOf(row), 1);
  }
}

/** The time fields of a stored step (`blocked_at` only while it is blocked and the server knows when). */
type TimeFields = Pick<Step, "started_at" | "done_at" | "started_source" | "done_source" | "blocked_at">;

interface TimeValue {
  at: string;
  source: TimeSource;
}

const SOURCE_RANK: Record<TimeSource, number> = { [TimeSource.Observed]: 3, [TimeSource.Reported]: 2, [TimeSource.Stamped]: 1 };

/**
 * The one precedence rule for a step time (Slice 51): a later report replaces the stored time only with one from a
 * source at least as good (observed, then reported, then stamped); an observed time is never replaced by a reported or
 * stamped one. The same time again keeps the stored source (a client echoing what it read back must not upgrade a guess),
 * except that an explicit `observed` upgrades it.
 */
export function betterTime(stored: TimeValue | null, given: TimeValue | null): TimeValue | null {
  if (!given) return stored;
  if (!stored) return given;
  if (given.at === stored.at) return given.source === TimeSource.Observed ? given : stored;
  return SOURCE_RANK[given.source] >= SOURCE_RANK[stored.source] ? given : stored;
}

function storedTime(at: string | null | undefined, source: TimeSource | null | undefined): TimeValue | null {
  return at ? { at, source: source ?? TimeSource.Stamped } : null;
}

/** An ISO-8601 date and time with a zone ("Z" or an offset); anything else (a bare number, a date without a zone) is not a reported time. */
export const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;

/**
 * A time a report sent, as ISO. A source of `stamped` (an echo of a guess) is no report; one that is unparsable or
 * ahead of the server's clock (by more than `REPORTED_TIME_SKEW_MS`) is dropped, so that end is stamped by the server
 * and the rest of the report is kept (a bad time never refuses a steps report).
 */
function givenTime(at: string | null | undefined, source: TimeSource | null | undefined, now: string | null): TimeValue | null {
  if (!at || source === TimeSource.Stamped) return null;
  const ms = ISO_WITH_ZONE.test(at) ? Date.parse(at) : Number.NaN;
  if (Number.isNaN(ms) || (now !== null && ms > Date.parse(now) + REPORTED_TIME_SKEW_MS)) return null;
  return { at: new Date(ms).toISOString(), source: source === TimeSource.Observed ? TimeSource.Observed : TimeSource.Reported };
}

function stampedNow(now: string | null): TimeValue | null {
  return now === null ? null : { at: now, source: TimeSource.Stamped };
}

/**
 * The start must not be after the end, and a report is never refused for it: a guessed start moves back to the end;
 * otherwise the end is the offending time and is stamped by the server (the report's time, no earlier than the start).
 */
function orderedTimes(start: TimeValue | null, end: TimeValue | null, now: string | null): { start: TimeValue | null; end: TimeValue | null } {
  if (!start || !end || start.at <= end.at) return { start, end };
  if (start.source === TimeSource.Stamped) return { start: { at: end.at, source: TimeSource.Stamped }, end };
  const stampedAt = now !== null && now >= start.at ? now : start.at;
  return { start, end: { at: stampedAt, source: TimeSource.Stamped } };
}

/**
 * The times of a step after a report. Start: kept while the step stays started, else a reported one, else the
 * report's time. End: only for a done step; kept while it stays done. A given time wins by `betterTime`.
 */
function resolveTimes(input: StepInput, id: string, state: StepState, before: Step | undefined, now: string | null): TimeFields {
  const none: TimeFields = { started_at: null, done_at: null, started_source: null, done_source: null };
  if (state === StepState.Pending) return none;
  const start = betterTime(storedTime(before?.started_at, before?.started_source), givenTime(input.started_at, input.started_source, now)) ?? stampedNow(now);
  const keptEnd = before?.state === StepState.Done ? storedTime(before.done_at, before.done_source) : null;
  const end = state === StepState.Done ? (betterTime(keptEnd, givenTime(input.done_at, input.done_source, now)) ?? stampedNow(now)) : null;
  const ordered = orderedTimes(start, end, now);
  const blockedAt = blockedSince(state, before, now);
  return {
    started_at: ordered.start?.at ?? null,
    done_at: ordered.end?.at ?? null,
    started_source: ordered.start?.source ?? null,
    done_source: ordered.end?.source ?? null,
    ...(blockedAt ? { blocked_at: blockedAt } : {}),
  };
}

/**
 * When a step entered blocked (Slice 59 Decision 5): the server's clock at the move from not blocked to blocked, whatever times the
 * client echoes; kept while it stays blocked; none otherwise. A step stored blocked before this field existed has none (readers fall back to `started_at`).
 */
function blockedSince(state: StepState, before: Step | undefined, now: string | null): string | null {
  if (state !== StepState.Blocked) return null;
  if (before?.state === StepState.Blocked) return before.blocked_at ?? null;
  return now;
}

/** The times of a step after a report, from the stored tree by id and the report's own times (`resolveTimes`). */
function stampFrom(context: StampContext): BuildContext["stamp"] {
  const stored = new Map(flatten(context.previous ?? []).map((step) => [step.id, step]));
  const now = context.now ?? null;
  return (input, id, state) => resolveTimes(input, id, state, stored.get(id), now);
}

/**
 * The tree to store: validated (at most 200 steps in all, 4 levels, labels 1 to 80 characters, notes
 * 0 to 120) with notes, ids and stamps made explicit. Empty or null is no list. The whole list is the
 * newest report's; a step that leaves `children` out keeps the stored children of the step with its id.
 * `started_at` and `done_at` are kept by id from `previous` and stamped with `now` on a change of state.
 */
export function normalizeSteps(steps: StepInput[] | null | undefined, context: StampContext = {}): Step[] | null {
  if (steps === null || steps === undefined || steps.length === 0) return null;
  checkSize(steps, context.keptAgentRows);
  checkInputs(steps, "");
  const stored = new Map(flatten(context.previous ?? []).map((step) => [step.id, step]));
  const explicit = new Set(explicitIds(steps));
  const ctx: BuildContext = { explicit, stamp: stampFrom(context), kept: (id) => stored.get(id), costs: context.costs };
  const built = buildSteps(resolveIds(steps, ctx), ctx);
  fitMirroredRows(built, context.keptAgentRows);
  checkTree(built);
  return built;
}

/** The ids in the tree, in order, for a refusal that lists them. */
export function stepIds(steps: readonly Step[] | null | undefined): string[] {
  return flatten(steps ?? []).map((step) => step.id);
}

/**
 * The stored list with the children of step `id` replaced by `given` (an empty list or null clears them),
 * as input for `normalizeSteps`. An unknown id is refused with the ids that exist; on a task with no steps yet there is no
 * list to protect, so step `id` is made (active) to hold the given children (none given: the list stays empty).
 */
export function replaceChildren(stored: readonly Step[] | null | undefined, id: string, given: StepInput[] | null): StepInput[] {
  const known = stepIds(stored);
  if (!known.length) return given?.length ? [{ id, label: id, state: StepState.Active, children: given }] : [];
  if (!known.includes(id)) {
    throw new DomainError("under_step", `field under_step: "${id}" is not a step of this task; known ids: ${known.join(", ")}`);
  }
  const walk = (level: readonly Step[]): StepInput[] =>
    level.map((step) => ({ ...step, children: step.id === id ? (given ?? []) : walk(step.children) }));
  return walk(stored ?? []);
}

/** The step id prefix of an agent's row; the plugin's hooks own only rows with it (`agentRowId` in the plugin). */
export const AGENT_ROW_PREFIX = "agent-";
/** The report `source` of the plugin's hooks. */
export const HOOK_SOURCE = "hook";

function isAgentRow(id: string | undefined): boolean {
  return id !== undefined && id.trim().startsWith(AGENT_ROW_PREFIX);
}

function sameStep(sent: StepInput, stored: Step): boolean {
  const id = sent.id?.trim();
  if (id) return id === stored.id;
  // an id-less step follows the same restrictions as the label fallback (Slice 73 item 2): a generated stored id, the same owner kind
  return hasLabelId(stored) && ownerKind(stored.id) === ownerKind(undefined) && sent.label.trim() === stored.label;
}

/** Who owns a step by its id (Slice 59 Decision 7): a hook's agent row, a mirrored task row, or the session's own step. */
function ownerKind(id: string | undefined): "agent" | "task" | "own" {
  return isAgentRow(id) ? "agent" : isTaskRow(id) ? "task" : "own";
}

/**
 * Whether a stored step's id was generated from its label (`generatedId`), not given explicitly (Slice 59 Decision 12). Only such a step may
 * be matched by label. Read from the mark recorded when the id was made (Slice 73 item 3), never guessed from the shape of a marked step's
 * id; only a step stored before the mark existed (no field at all) falls back to the old shape test (Slice 73 item 1).
 */
function hasLabelId(stored: Step): boolean {
  if (stored.generated_id !== undefined) return stored.generated_id;
  const id = stored.id.replace(/#\d+$/, "");
  return id === stored.label || id.endsWith(`${ID_SEPARATOR}${stored.label}`) || stored.id.includes(HASH_MARK);
}

/**
 * The stored step each sent one stands for, in the sent order (Slice 59 item 3, Decisions 7 and 12): by id first, else (a sent id that is
 * new while its label is stored) by label, only to a stored step of the same owner kind whose id was made from its label and that no
 * sent step claims by id or took by label. A stored step with an explicit id is matched by id only, so no id repeats and a new step stays new.
 */
function storedMatches(stored: readonly Step[], sent: readonly StepInput[]): (Step | undefined)[] {
  const byId = sent.map((step) => stored.find((candidate) => sameStep(step, candidate)));
  const taken = new Set(byId.filter((match): match is Step => match !== undefined));
  return sent.map((step, index) => {
    if (byId[index] || !step.id?.trim()) return byId[index];
    const found = stored.find((candidate) => !taken.has(candidate) && hasLabelId(candidate) && ownerKind(candidate.id) === ownerKind(step.id) && candidate.label === step.label.trim());
    if (found) taken.add(found);
    return found;
  });
}

/** A step the label fallback matched is the stored step: it takes the stored id, so its times, `blocked_at`, cost and process (kept by id) carry over (Slice 59, review 2 #6). */
function keptId(match: Step | undefined): { id?: string; generated_id?: boolean } {
  return match ? { id: match.id, ...(match.generated_id === undefined ? {} : { generated_id: match.generated_id }) } : {};
}

function isHookOwned(id: string | undefined): boolean {
  return isAgentRow(id) || isTaskRow(id);
}

/** One step a hook sent: its session-owned children are the ones sent, else the stored ones as stored; its agent and task rows are the ones sent. */
function hookStep(sent: StepInput, match: Step | undefined): StepInput {
  const given = sent.children ?? [];
  const givenOwn = given.filter((child) => !isHookOwned(child.id));
  const own: StepInput[] = givenOwn.length > 0 ? hookLevel(match?.children ?? [], givenOwn) : (match?.children ?? []).filter((child) => !isHookOwned(child.id));
  return { ...sent, ...keptId(match), children: [...own, ...hookRows(match?.children ?? [], given), ...given.filter((child) => isTaskRow(child.id)).map(hookTaskRow)] };}

/** The agent rows of a sent level, each with the stored row it stands for. */
function hookRows(stored: readonly Step[], sent: readonly StepInput[]): StepInput[] {
  const rows = sent.filter((step) => isAgentRow(step.id));
  const matches = storedMatches(stored, rows);
  return rows.map((row, index) => hookAgentRow(row, matches[index]));
}

/** One level of a hook report: only the steps sent, the session's own first in order, then the agent rows and the task rows sent, then the stored marked helper rows (Slice 96). */
function hookLevel(stored: readonly Step[], sent: readonly StepInput[]): StepInput[] {
  const ownSent = sent.filter((step) => !isHookOwned(step.id));
  const matches = storedMatches(stored, ownSent);
  const own = ownSent.map((step, index) => hookStep(step, matches[index]));
  const matched = new Set(matches.filter((match): match is Step => match !== undefined));
  return [...own, ...hookRows(stored, sent), ...sent.filter((step) => isTaskRow(step.id)).map(hookTaskRow), ...carriedRows(stored, matched, sent, CARRY_HOOK)];
}

/** A task row from a hook: the hook's list is the whole list, so a row sent with no process key has none (it clears a stale stored one). */
function hookTaskRow(row: StepInput): StepInput {
  return { ...row, process: row.process ?? null };
}

/** An agent row from a hook: the helper's own stored children stay, whatever their ids; its task rows are exactly the ones sent (none clears them). */
function hookAgentRow(row: StepInput, match: Step | undefined): StepInput {
  const helperOwn = (match?.children ?? []).filter((child) => !isTaskRow(child.id));
  return { ...row, ...keptId(match), children: [...helperOwn, ...(row.children ?? []).filter((child) => isTaskRow(child.id)).map(hookTaskRow)] };
}

/**
 * Which stored rows a report carries over (Slice 53 rule 2, Slice 96): mirrored task rows, `agent-` rows (the hook owns them) and
 * marked helper rows (written through `under_step`). A kept row sent again by id is the sent one (task rows excepted: those are dropped from the sent list).
 */
interface Carry {
  tasks: boolean;
  agents: boolean;
  marked: boolean;
}

/** A report that is not a hook's and stands for the whole list. */
const CARRY_PLAIN: Carry = { tasks: true, agents: true, marked: true };
/** An `under_step` report: the replaced step's own rows are the helper's to replace, so its marked rows are not carried (the rest of the list is sent as stored). */
const CARRY_UNDER_STEP: Carry = { tasks: true, agents: true, marked: false };
/** A hook report: it owns task and agent rows (the ones it sends are the whole set), so only marked rows are carried. */
const CARRY_HOOK: Carry = { tasks: false, agents: false, marked: true };

function isCarried(step: Step, carry: Carry, resent: ReadonlySet<string>): boolean {
  if (carry.tasks && isTaskRow(step.id)) return true;
  if (resent.has(step.id)) return false;
  return (carry.marked && step.helper === true) || (carry.agents && isAgentRow(step.id));
}

/** The carried rows under a stored step the report dropped (at any depth below it), which a kept ancestor takes over (Slice 65). */
function orphanedRows(dropped: Step, carry: Carry, resent: ReadonlySet<string>): Step[] {
  // a descendant the report resent by id is placed where it was sent, and the rows under it follow it
  const below = dropped.children.filter((child) => !isCarried(child, carry, resent) && !resent.has(child.id));
  return [...dropped.children.filter((child) => isCarried(child, carry, resent)), ...below.flatMap((child) => orphanedRows(child, carry, resent))];
}

/** The stored rows a level keeps, after the rows the report sent: those of this level, then those of its dropped steps (each id once). */
function carriedRows(stored: readonly Step[], matched: ReadonlySet<Step>, sent: readonly StepInput[], carry: Carry): Step[] {
  // A stored step this report no longer lists is dropped; its carried rows stay, at this level (the closest kept ancestor).
  // One a flat resend moved below another step is not dropped: it is placed there by id.
  const resent = new Set(explicitIds(sent));
  // a stored row the report's own step stands for (matched by label) is that step, not a second row
  const here = stored.filter((step) => isCarried(step, carry, resent) && !matched.has(step));
  const orphans = stored.filter((step) => !isCarried(step, carry, resent) && !matched.has(step) && !resent.has(step.id)).flatMap((step) => orphanedRows(step, carry, resent));
  const seen = new Set(here.map((row) => row.id));
  // a carried row id is carried once at a level (review 3 finding 4)
  return [...here, ...orphans.filter((row) => !seen.has(row.id) && seen.add(row.id))];
}

/** One step of a report that is not a hook's: the stored carried rows of the same step follow the rows it sends. */
function keepMirroredStep(sent: StepInput, match: Step | undefined, carry: Carry): StepInput {
  if (sent.children === undefined) return sent; // the stored children, carried rows with them, are kept as stored
  return { ...sent, children: keepMirroredLevel(match?.children ?? [], sent.children, carry) };
}

function keepMirroredLevel(stored: readonly Step[], sent: readonly StepInput[], carry: Carry): StepInput[] {
  const matched = new Set<Step>();
  const own = sent
    .filter((step) => !(carry.tasks && isTaskRow(step.id)))
    .map((step) => {
      const match = stored.find((candidate) => sameStep(step, candidate));
      if (match) matched.add(match);
      return keepMirroredStep(step, match, carry);
    });
  return [...own, ...carriedRows(stored, matched, sent, carry)];
}

/**
 * The list a report that is not a hook's stands for (Slice 53 rule 2, Slice 96): it cannot add, change or drop the mirrored task rows,
 * the `agent-` rows or the rows written through `under_step`. Task rows it sends are dropped, and the stored carried rows stay under
 * the same parent after the rows it sends. `underStep` (a replaced step's children): the marked rows are the sender's to replace.
 */
export function keepMirroredRows(stored: readonly Step[] | null | undefined, sent: StepInput[], underStep = false): StepInput[] {
  return keepMirroredLevel(stored ?? [], sent, underStep ? CARRY_UNDER_STEP : CARRY_PLAIN);
}

/** The target step's children after an `under_step` write: the rows sent are the helper's, so they are marked; other rows keep their own marks. */
function markHelperRows(steps: Step[], underStep: string): void {
  const mark = (rows: Step[]): void =>
    rows.forEach((row) => {
      if (isTaskRow(row.id) || isAgentRow(row.id)) return;
      row.helper = true;
      mark(row.children);
    });
  const target = flatten(steps).find((step) => step.id === underStep);
  if (target) mark(target.children);
}

/** The stored steps after an `under_step` write by a report that is not a hook's: the target's new rows carry the helper mark. */
export function markUnderStep(built: Step[] | null, underStep: string): Step[] | null {
  if (built) markHelperRows(built, underStep);
  return built;
}

/**
 * The list a report from the plugin's hooks stands for (Slice 51 G): the whole list, so a stored step it does not
 * send is dropped. For each step it sends, the non-agent children are the ones it sent if any, else the stored ones;
 * its agent rows are exactly the ones it sent.
 */
export function hookStepsInput(stored: readonly Step[] | null | undefined, sent: StepInput[]): StepInput[] {
  return hookLevel(stored ?? [], sent);
}

/** An optional free-text field: whitespace-only reads as absent. */
export function blankToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** A stored step as written by any version: the id, stamps and children may be missing (a flat list from before Slice 39). */
interface StoredStep extends StepInput {
  started_at?: string | null;
  done_at?: string | null;
  blocked_at?: string;
  children?: StoredStep[];
}

function isStoredStep(value: unknown): value is StoredStep {
  if (typeof value !== "object" || value === null) return false;
  const { label, state, note, id, children, started_at, done_at } = value as Record<string, unknown>;
  const stateOk = typeof state === "string";
  const timeOk = (time: unknown): boolean => time === undefined || time === null || typeof time === "string";
  const childrenOk = children === undefined || (Array.isArray(children) && children.every(isStoredStep));
  const idOk = id === undefined || typeof id === "string";
  const { waits_on, link } = value as Record<string, unknown>;
  const waitsOk = waits_on === undefined || waits_on === null || typeof waits_on === "string";
  const linkOk = link === undefined || link === null || typeof link === "string";
  const { compactions } = value as Record<string, unknown>;
  const compactionsOk = compactions === undefined || compactions === null || typeof compactions === "number";
  return compactionsOk && typeof label === "string" && stateOk && (note === undefined || note === null || typeof note === "string") && idOk && timeOk(started_at) && timeOk(done_at) && waitsOk && linkOk && childrenOk;
}

/** A stored list this much over the write limit is not read: a legacy row cannot make every board read build thousands of steps (Slice 47 2b). */
export const STORED_STEPS_READ_MAX = MAX_STEPS * 5;

function countStored(steps: readonly StoredStep[]): number {
  return steps.reduce((sum, step) => sum + 1 + countStored(step.children ?? []), 0);
}

/** A stored step with a state this version does not know reads as pending, and only that field: the list is kept (Slice 59 item 7). */
function withKnownStates(steps: readonly StoredStep[]): StoredStep[] {
  return steps.map((step) => ({
    ...step,
    state: Object.values(StepState).includes(step.state) ? step.state : StepState.Pending,
    children: step.children === undefined ? undefined : withKnownStates(step.children),
  }));
}

/** Reads the stored steps column; text that does not parse or is not a valid list reads as no steps. An old flat list reads as a tree of depth 1. */
export function parseStoredSteps(raw: string | null): Step[] | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0 || !parsed.every(isStoredStep)) return null;
    if (countStored(parsed) > STORED_STEPS_READ_MAX) return null;
    const stamp: BuildContext["stamp"] = (input) => {
      const stored = input as StoredStep;
      const started = stored.started_at ?? null;
      const done = stored.done_at ?? null;
      const sourceOf = (at: string | null, source: unknown): TimeSource | null =>
        at === null ? null : Object.values(TimeSource).includes(source as TimeSource) ? (source as TimeSource) : TimeSource.Stamped;
      const blockedAt = typeof stored.blocked_at === "string" && stored.state === StepState.Blocked ? stored.blocked_at : null;
      return { started_at: started, done_at: done, started_source: sourceOf(started, stored.started_source), done_source: sourceOf(done, stored.done_source), ...(blockedAt ? { blocked_at: blockedAt } : {}) };
    };
    const known = withKnownStates(parsed);
    const ctx: BuildContext = { explicit: new Set(explicitIds(known)), stamp, kept: () => undefined, reading: true };
    return buildSteps(resolveIds(known, ctx), ctx);
  } catch {
    return null;
  }
}

function runningLeaves(steps: readonly Step[]): Step[] {
  return leavesOf(steps).filter((step) => step.state === StepState.Active);
}

/** Whether a step of the list is blocked on the owner (red, listed under Needs you). */
export function isBlockedOnOwner(steps: readonly Step[] | null | undefined): boolean {
  return ownerBlockedSteps(steps).length > 0;
}

/** When the owner-blocked steps started waiting: the earliest `blocked_at` among them (`started_at` for a step stored before that field), or null when none has one. */
export function ownerBlockedSince(steps: readonly Step[] | null | undefined): string | null {
  const times = ownerBlockedSteps(steps).flatMap((step) => {
    const at = step.blocked_at ?? step.started_at;
    return at ? [at] : [];
  });
  return times.length > 0 ? times.reduce((a, b) => (a <= b ? a : b)) : null;
}

/**
 * null when the item has no list. Progress counts leaves (steps with no children) and the slice's open checks
 * (`openChecks`, not yet done, Slice 51). A done item reads every step done, and 100% only with no open check; the
 * list is kept. `current` is the running leaf's label when one runs.
 */
export function stepProgress(steps: Step[] | null | undefined, status: ItemStatus, openChecks = 0): StepProgress | null {
  if ((!steps || steps.length === 0) && openChecks === 0) return null;
  const leaves = leavesOf(steps ?? []);
  const total = leaves.length + openChecks;
  const finished = status === ItemStatus.Done;
  const done = finished ? leaves.length : leaves.filter((step) => step.state === StepState.Done).length;
  const running = finished ? [] : runningLeaves(steps ?? []);
  const percent = Math.round((done / total) * PERCENT);
  return {
    done,
    total,
    percent: openChecks > 0 ? Math.min(percent, MAX_PERCENT_WITH_OPEN_CHECK) : finished ? PERCENT : percent,
    running: running.length,
    blocked: finished ? 0 : leaves.filter((step) => step.state === StepState.Blocked).length,
    open_checks: openChecks,
    current: running.length === 1 ? running[0]!.label : null,
  };
}

/** What the working-now rule reads of an item. */
export interface WorkingRow extends ExpiryRow {
  steps?: Step[] | null;
  agent?: string | null;
}

/**
 * Whether an agent is working on the item now: in progress, a steps list or an agent set, and a
 * heartbeat that has not expired. Expiry is decided at read by `isHeartbeatExpired`, because the
 * cron only sweeps every 15 minutes and never sweeps a doc-sourced status (Slice 10).
 */
export function isWorkingNow(row: WorkingRow, staleAfterMinutes: number, now: Date): boolean {
  if (row.status !== ItemStatus.InProgress) return false;
  const hasWork = (row.steps?.length ?? 0) > 0 || Boolean(row.agent);
  return hasWork && !isHeartbeatExpired(row.heartbeat_at, staleAfterMinutes, now, row.agent);
}
