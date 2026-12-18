import type { CapReading } from "../domain/cap";
import type { SyncRow, SyncWrite } from "../domain/docSync";
import type { Fix } from "../domain/impact";
import type { Item, ItemEvent, ItemStatus, ItemType, ItemWithEvents } from "../domain/item";
import type { ExpiryRow, LiveCutoffs } from "../domain/stale";
import type { StepRun } from "../domain/stepRuns";
import type { ModelTokens, Step } from "../domain/stepTypes";
import type { SuggestionCard } from "../domain/suggestions";
import type { ReportInput } from "../domain/upsert";
import type { UsageSample } from "../domain/usage";

export const LIST_EVENT_LIMIT = 20;

export interface BoardFilter {
  project?: string;
  /** Other spellings of `project` whose stored rows count too, compared ignoring case (Slice 89). */
  projectNames?: readonly string[];
  type?: ItemType;
  /** Done items count only when done_at is later than this ISO time. */
  cutoff: string;
  eventLimit: number;
  /**
   * Also list the parts and not-done checks of a listed slice, whatever the type filter (the board page needs them for
   * a slice's bar and its checks); `list_open` leaves them out, since a part has no tile (Slice 34).
   */
  withRiders: boolean;
}

/** A board item plus the two stored times the expiry rule needs, which an Item does not carry (Slice 10). */
export interface BoardRow extends ItemWithEvents {
  expiry: Pick<ExpiryRow, "doc_status_at" | "live_status_at">;
  /** Whether the last doc sync listed the item and the status it gave; a part that left the documents is told by these (Slice 11). */
  docSync: { in_doc_sync: boolean; doc_status: ItemStatus | null };
  /** For a listed bug or problem whose `parent_key` names a slice: that slice, read even when the slice itself is not listed, so the chip keeps its number (Slice 34). */
  parentSlice?: { key: string; title: string } | null;
}

/** Heartbeats older than `cutoff` have expired; a session card's own, shorter expiry is `sessionCutoff` (Slice 13). */
export interface StaleCutoffs {
  cutoff: string;
  sessionCutoff: string;
  /** A waiting card with no slice behind it whose last report is older than this is closed (Slice 34). */
  waitingCutoff: string;
}

/** What one stale pass did: items turned stale, and waiting cards closed after 24 hours (Slice 34). */
export interface StaleResult {
  stale: number;
  waitingClosed: number;
}

/** What one doc-sync batch did: the keys whose write took effect (a write the stale-read guard skipped is not in it) and how many rows it closed. */
export interface SyncApplied {
  written: ReadonlySet<string>;
  closed: number;
}

export interface ItemWrite {
  /** The row to insert when the key is new (defaults filled). */
  insert: Item;
  /** What the caller gave; on an existing key only these fields change, decided in SQL. */
  input: ReportInput;
  now: string;
  /**
   * Compare-and-swap for an `under_step` write: when set (even to null), the row is written only while
   * its stored steps text still equals this, else `save` throws `StepsChangedError` and writes nothing.
   */
  ifStepsText?: string | null;
  /** The measured rows of the report's finished steps (Slice 54), written in the same batch right after the event, bound to the upsert having taken effect. */
  stepRuns?: StepRun[];
}

/** A report named an archived key: `save` wrote nothing (a report never brings an archived item back; Slice 50). */
export class ArchivedItemError extends Error {
  constructor(readonly key: string) {
    super(`${key} is archived`);
  }
}

/** A guarded save found the stored steps changed since they were read (Slice 39). */
export class StepsChangedError extends Error {
  constructor() {
    super("the steps changed since they were read");
  }
}

/** An item with the raw steps column it was read with, the token a guarded `save` compares. */
export interface ItemWithStepsText {
  item: Item | null;
  stepsText: string | null;
}

export interface ItemRepository {
  find(key: string): Promise<Item | null>;
  /** `find` plus the time the item was archived (null when live), read in the same statement (Slice 75). */
  findWithArchive(key: string): Promise<{ item: Item | null; archivedAt: string | null }>;
  /** `find` plus whether the last doc sync lists the item, read in the same statement (Slice 45). */
  findWithDocSync(key: string): Promise<{ item: Item | null; inDocSync: boolean }>;
  /** `find` plus the raw stored steps text, read in the same statement. */
  findWithStepsText(key: string): Promise<ItemWithStepsText>;
  /**
   * The item at `key`, then its parent, then that one's parent, nearest first, at most `limit` items, in one read
   * (Slice 48 9). It ends at a missing item or a key already listed, so a stored loop ends the walk.
   */
  findChain(key: string, limit: number): Promise<Item[]>;
  /**
   * One atomic upsert plus its event row in one batch: writes only the given fields, never
   * touches created_at, and sets or clears done_at from the status change. SQL decides whether
   * anything changed (and so the event note); the item returned is the stored row.
   */
  save(write: ItemWrite): Promise<Item>;
  /** Every item of the project plus any item with one of the keys (whatever its project). */
  loadForSync(project: string, keys: string[], projectNames?: readonly string[]): Promise<SyncRow[]>;
  /**
   * The writes plus the close of the given rows (set-based, a fixed number of statements) in
   * one atomic batch: a failure leaves nothing half applied. Each write and close applies only
   * while its row still matches what was read, so a live report in between is never undone.
   * Returns what took effect, so the summary counts only that. The closes go in chunks of
   * `CLOSE_CHUNK_ROWS` rows or `CLOSE_CHUNK_BYTES` bytes (one JSON parameter each), all inside the same batch.
   */
  applySync(writes: SyncWrite[], closes: SyncRow[], now: string, live?: LiveCutoffs): Promise<SyncApplied>;
  /**
   * One atomic batch: a history event (status stale) for every item whose heartbeat is older
   * than the cutoff and whose shown status is a live one, then those items set to stale. Both
   * statements carry the rule, so a report that lands in between is never overwritten; items
   * already stale no longer match, so a second run writes nothing. Returns how many turned stale.
   * The same batch closes the waiting cards that have no slice behind them and are past
   * `waitingCutoff` (status done, one history row each); those are counted apart, in `waitingClosed`.
   */
  markStale(cutoffs: StaleCutoffs, now: string): Promise<StaleResult>;
  listBoard(filter: BoardFilter): Promise<BoardRow[]>;
  /**
   * The cards the optimiser's suggestions are read from (Slice 70), only their key, project, type, status, text and creation time:
   * every finding card (the text only of an open one), and the report cards (an unplanned card whose key holds `reportKeyMark`)
   * created after `cutoff`, archived ones too (Slice 72 Decision 8: an applied row's text). Never the steps or events of other cards.
   */
  suggestionCards(reportKeyMark: string, cutoff: string): Promise<SuggestionCard[]>;
  /** Newest first, all events. */
  eventsFor(key: string): Promise<ItemEvent[]>;
  /** The stored step runs of the given items, newest end first, at most `STEP_RUN_READ_LIMIT` for each item (Slice 54). */
  stepRunsFor(keys: string[]): Promise<StepRun[]>;
  /** Deletes the step runs that ended before `cutoff`; returns how many (Slice 54). */
  deleteStepRunsBefore(cutoff: string): Promise<number>;
  /**
   * The step lists of the live (not archived) items with steps that were updated at or after `since`, newest update first, at most
   * `limit` of them, optionally one project's (Slice 55). A step finished at `since` or later is on an item updated then or later.
   * When more items matched than `limit`, `cutAt` is the update time of the oldest item returned (items updated before it were not read).
   */
  stepListsSince(filter: StepListFilter): Promise<StepListPage>;
}

export interface StepListPage {
  rows: StepListRow[];
  cutAt: string | null;
}

export interface StepListFilter {
  project?: string;
  /** Other spellings of `project` whose stored rows count too, compared ignoring case (Slice 89). */
  projectNames?: readonly string[];
  since: string;
  limit: number;
}

/** One item's stored steps for the process reads. */
export interface StepListRow {
  key: string;
  project: string;
  agent: string | null;
  updated_at: string;
  steps: Step[];
}

/** Items one process read scans; a read that hits it says so (`StepListPage.cutAt`), so a figure is never silently partial. */
export const PROCESS_ITEM_LIMIT = 1000;

/** Items whose step costs one process read looks up (the newest first); a read that has more says so. */
export const PROCESS_COST_ITEM_LIMIT = 200;

/** Rows one board read takes of the step runs of each item; the newest ones win, so a busy item never hides another item's costs. */
export const STEP_RUN_READ_LIMIT = 1000;

export enum SeriesKind {
  Model = "model",
  AgentKind = "agent_kind",
  Environment = "environment",
}

export interface SeriesName {
  kind: SeriesKind;
  value: string;
}

export interface TaskInfo {
  key: string;
  title: string;
  project: string;
}

export interface SessionWindow {
  /** The session card's key (Slice 73 item 6): one chat is one session. */
  key: string;
  environment: string;
  start: string;
  end: string;
}

/** What the usage tools and the usage route need from storage (Slice 8). Append-only: rows are never updated. */
export interface UsageRepository {
  /**
   * One batch: the sample (INSERT OR IGNORE on agent key, model, environment and record time, so
   * the same report twice stores one row) plus a usage_series row for each name it carries.
   * Returns true when the sample was new, false when it was already stored.
   */
  saveUsage(sample: UsageSample, now: string): Promise<boolean>;
  /** One atomic batch of INSERT OR IGNORE rows (time taken, plan, window kind); returns how many were new. */
  saveCapReadings(readings: CapReading[]): Promise<number>;
  /**
   * The samples at or after `from`, plus per series the newest one before it (the sample the
   * first delta in range subtracts from). A series with no sample in range is not read. Every
   * stored time is UTC ISO (normalised before the write), so text order is time order.
   */
  usageSamplesFrom(from: string): Promise<UsageSample[]>;
  capReadingsFrom(from: string): Promise<CapReading[]>;
  /** Model, agent kind and environment names by first seen, then by value. */
  seriesNames(): Promise<SeriesName[]>;
  taskInfo(keys: string[]): Promise<TaskInfo[]>;
  /**
   * Session cards that named an environment (Slice 16): per card, its first report to its last
   * (the board's own stale marks are not reports), for cards last reported at or after `from`,
   * newest `limit` of each environment (by `environmentIdentity`) only, and only for environments with no series of their own (they report no tokens).
   */
  sessionWindowsFrom(from: string, limit: number): Promise<SessionWindow[]>;
  /**
   * Deletes samples older than the cutoff down to the last of each hour per agent, model and
   * environment, always keeping every restart sample and the one before it, so the use worked
   * out afterwards is the same. A second run deletes nothing more. Returns how many were deleted.
   */
  thinUsage(cutoff: string): Promise<number>;
}

/** One finished step of a process as the impact reads it (Slice 69): the item, the models it used and when it ended. */
export interface ProcessStepRun {
  item_key: string;
  models: ModelTokens[];
  started_at: string;
  ended_at: string;
}

/** Rows one impact read takes of a process's runs (the newest first); a busier process is read in part and its rates are of those runs. */
export const IMPACT_RUN_LIMIT = 5000;

/** The shipped fixes (Slice 69). Append-only: a fix is stored once, by its key. */
export interface FixRepository {
  /** Stores the fix unless its key is already stored (the first report wins); true when it was new. */
  saveFix(fix: Fix): Promise<boolean>;
  /** The stored fix of the key; null when none. */
  fixByKey(key: string): Promise<Fix | null>;
  /** The fixes merged at or after `from` (an empty text reads them all), oldest merge first. */
  fixesFrom(from: string): Promise<Fix[]>;
  /** Every stored fix that names one of the finding keys (no cap on how many fixes exist), oldest merge first. */
  fixesNamingFindings(findingKeys: string[]): Promise<Fix[]>;
  /** The finished steps of one process that ended in [from, to), newest first, at most `IMPACT_RUN_LIMIT` + 1 (one more than the limit tells a cut). */
  stepRunsOfProcess(process: string, from: string, to: string): Promise<ProcessStepRun[]>;
  /** When the earliest stored step run (of any process) began; null when there is none. */
  firstStepRunAt(): Promise<string | null>;
}
