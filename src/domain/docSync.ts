import { DEFAULT_PRIORITY, DOC_SYNC_SOURCE, type Item, type ItemLink, ItemStatus, ItemType, type Priority } from "./item";
import { isCountedCheck } from "./checks";
import { DomainError } from "./upsert";

export const MAX_SNAPSHOT_ITEMS = 200;
/**
 * Slices and their parts together, after the parts are expanded into items (Slice 11); bounds the write batch.
 * Cloudflare D1 documents no cap on statements in one `batch()`: the batch counts as one query against the
 * per-invocation limit (50 free, 1000 paid), and a sync issues two (the read and the batch). The
 * limits that bind are per statement (100 KB, 100 bound parameters; an upsert binds 19), which a
 * larger batch does not change. 1000 items (2000 statements at most) stays under every documented limit,
 * and the batch stays one atomic write.
 */
export const MAX_EXPANDED_ITEMS = 1000;
/** Items one `apply_batch` call may touch, counted after parts and checks are expanded (Slice 50). */
export const MAX_BATCH_ITEMS = 200;

/** The kinds of operation `apply_batch` takes (Slice 50). */
export enum BatchOp {
  Upsert = "upsert",
  Close = "close",
  Archive = "archive",
}
export const SYNC_ADDED_NOTE = "Added by doc sync";
export const SYNC_CHANGED_NOTE = "Docs changed the status";
/** The history note of a doc sync that moved a done item back to a live status; the reason follows the colon (Slice 51). */
export const SYNC_REOPENED_NOTE = "Docs reopened it";
/** The words before the status in a reopen note; `reopenedOf` reads the status after them, so the page words it itself. */
export const SYNC_REOPENED_SAYS = `${SYNC_REOPENED_NOTE}: the plan now says `;
export const SYNC_LEFT_NOTE = "Left the plan";

/** One item of a project's doc-sync set, as the docs describe it. */
export interface SnapshotItem {
  key: string;
  project: string;
  type: ItemType;
  title: string;
  status: ItemStatus;
  priority?: Priority;
  parent?: string | null;
  why?: string | null;
  /** The rest of a clipped title, so it reaches the card; set when the item is first stored, or later while the stored `details_md` is still null; a set one is kept, except an owner step (a doc-synced waiting item), whose details follow the document line (`detailsOf`). */
  details_md?: string | null;
  links?: ItemLink[];
  /** The slice's lettered parts as the documents list them (Slice 11). */
  parts?: SnapshotPart[];
  /** The slice's "not yet tried on a device" lines (Slice 14); a check left out is closed. */
  checks?: SnapshotCheck[];
  /**
   * Set by `expandParts` on a part's own item and by `nestedChecks` on a check's; a client sends it
   * only on a top-level check item, to name a slice that is not in the snapshot; null clears a stored one.
   */
  parent_key?: string | null;
}

/** One check line of a slice: the client owns its key (stable across syncs) and the document owns its text. */
export interface SnapshotCheck {
  key: string;
  title: string;
}

const SLICE_KEY_NUMBER = /slice-(\d+)$/;
/** "Slice N" followed by a space, a colon, a dash or the end of the string: never a letter, digit or dot after the number. */
const SLICE_TITLE_PREFIX = /^Slice\s+(\d+)(?=$|[\s·:–—-])\s*(?:[·:–—-]\s*)?(.*)$/i;

/** A slice's number and its title as two values ("Slice 12", "App crashes on start"). */
export interface SliceName {
  number: number | null;
  title: string;
}

/**
 * Splits a slice's stored title into its number and its words. The number is the N of a key ending in
 * `slice-N` when there is one (the title's "Slice N" prefix leaves the title only when it names that
 * same N), else the title's own prefix, else null; a title that is only a prefix stays whole.
 */
export function splitSliceTitle(key: string, title: string): SliceName {
  const keyNumber = SLICE_KEY_NUMBER.exec(key)?.[1];
  const prefixed = SLICE_TITLE_PREFIX.exec(title.trim());
  if (keyNumber !== undefined) {
    const words = prefixed !== null && Number(prefixed[1]) === Number(keyNumber) ? prefixed[2]?.trim() : undefined;
    return { number: Number(keyNumber), title: words || title };
  }
  if (prefixed) return { number: Number(prefixed[1]), title: prefixed[2] ? prefixed[2].trim() : title };
  return { number: null, title };
}

/** One lettered group of a slice's work list: the document owns its title and whether it is done. */
export interface SnapshotPart {
  letter: string;
  title: string;
  done: boolean;
}

/** The history row a sync writes; the source is always doc-sync. */
export interface SyncEvent {
  at: string;
  status: ItemStatus;
  note: string;
}

/** A stored item with the sync's internal columns; these never leave the sync (not in Item). */
export interface SyncRow extends Item {
  /** The item was in its project's last doc-sync snapshot. */
  in_doc_sync: boolean;
  /** The status the docs last gave; null for an item no snapshot has touched. */
  doc_status: ItemStatus | null;
  /** When a sync first saw that doc status; null while a live status has outranked the docs. */
  doc_status_at: string | null;
  /** When a report from a source other than doc-sync last set the status. */
  live_status_at: string | null;
  /** When the item was archived (Slice 50); a sync write of the key brings it back. Left out on a row read before the column existed. */
  archived_at?: string | null;
}

/** What the sync read; the write applies only while the row still looks like this. */
export interface SyncRead {
  updated_at: string;
  live_status_at: string | null;
  /** True when the row was archived at the read: only then does the write add its `restored` history row. */
  archived: boolean;
}

/** The full row to store, the event if any, and the read it was computed from (null = new key). */
export interface SyncWrite {
  item: SyncRow;
  event: SyncEvent | null;
  read: SyncRead | null;
}

/** Rejects a snapshot that is too big, names another project, or repeats a key. */
export function validateSnapshot(project: string, items: SnapshotItem[], max: number = MAX_SNAPSHOT_ITEMS): void {
  if (items.length > max) {
    throw new DomainError("items", `field items: at most ${max} items per snapshot, got ${items.length}`);
  }
  const seen = new Set<string>();
  for (const item of items) {
    if (item.project !== project) {
      throw new DomainError("items", `field items: ${item.key} has project ${item.project}, the call is for ${project}`);
    }
    if (seen.has(item.key)) throw new DomainError("items", `field items: key ${item.key} appears twice`);
    seen.add(item.key);
  }
}

/** The key is stored under another project, which a snapshot may not take over. */
export function assertSameProject(stored: SyncRow | undefined, project: string): void {
  if (stored && stored.project !== project) {
    throw new DomainError("items", `field items: ${stored.key} belongs to project ${stored.project}, not ${project}`);
  }
}

/** The live status wins when it was set after the docs last changed; no doc time is older. */
export function showsLiveStatus(liveAt: string | null, docAt: string | null): boolean {
  return liveAt !== null && (docAt === null || liveAt > docAt);
}

function doneAt(status: ItemStatus, stored: Item | undefined, now: string): string | null {
  if (status !== ItemStatus.Done) return null;
  return stored?.status === ItemStatus.Done ? (stored.done_at ?? now) : now;
}

function newRow(snap: SnapshotItem, project: string, now: string): SyncRow {
  return {
    key: snap.key,
    project,
    parent: snap.parent ?? null,
    parent_key: snap.parent_key ?? null,
    type: snap.type,
    priority: snap.priority ?? DEFAULT_PRIORITY,
    status: snap.status,
    title: snap.title,
    why: snap.why ?? null,
    details_md: snap.details_md ?? null,
    links: snap.links ?? [],
    source: DOC_SYNC_SOURCE,
    heartbeat_at: now,
    created_at: now,
    updated_at: now,
    done_at: doneAt(snap.status, undefined, now),
    in_doc_sync: true,
    doc_status: snap.status,
    doc_status_at: now,
    live_status_at: null,
  };
}

/** Same list in the same order, each link equal by label and url (key order is irrelevant). */
function sameLinks(a: ItemLink[], b: ItemLink[]): boolean {
  return a.length === b.length && a.every((link, i) => link.label === b[i]?.label && link.url === b[i]?.url);
}

function docFieldsDiffer(stored: SyncRow, next: SyncRow): boolean {
  return (
    stored.type !== next.type ||
    stored.title !== next.title ||
    stored.why !== next.why ||
    stored.parent !== next.parent ||
    (stored.parent_key ?? null) !== (next.parent_key ?? null) ||
    !sameLinks(stored.links, next.links) ||
    (stored.details_md ?? null) !== (next.details_md ?? null) ||
    stored.in_doc_sync !== next.in_doc_sync ||
    stored.doc_status !== next.doc_status ||
    stored.doc_status_at !== next.doc_status_at ||
    stored.status !== next.status ||
    stored.done_at !== next.done_at ||
    Boolean(stored.archived_at) !== Boolean(next.archived_at)
  );
}

/**
 * The details the row keeps: for an owner step (a waiting item, whose details are the document line's own steps and the
 * text cut off its title) the snapshot's, so a line that changed or an old long title is refreshed; for any other item
 * the stored text when there is one (a reporter's notes are never overwritten), else the snapshot's.
 */
function detailsOf(stored: SyncRow, snap: SnapshotItem): string | null {
  if (snap.details_md !== undefined && stored.type === ItemType.WaitingForMe && stored.in_doc_sync) return snap.details_md;
  return stored.details_md ?? snap.details_md ?? null;
}

/**
 * The status a sync writes: the live one while it is newer than the docs' last change, else the docs'. A done slice
 * that still has a check to do (`listsChecks`, decided from the resulting checks by `keepsDoneForChecks`) is never moved back
 * to in progress: it stays done and shows as Built (Slice 51, Decision 4); once every check is done it is reopened as usual.
 */
function statusAfterSync(stored: SyncRow, snap: SnapshotItem, docStatusAt: string | null, listsChecks: boolean): ItemStatus {
  if (showsLiveStatus(stored.live_status_at, docStatusAt)) return stored.status;
  const stayDone = stored.status === ItemStatus.Done && snap.type === ItemType.Slice && snap.status === ItemStatus.InProgress && listsChecks;
  return stayDone ? stored.status : snap.status;
}

/**
 * Whether a done slice that the documents call in progress stays done (Slice 51, Decision 4): decided from the state
 * after the snapshot's own checks are applied, so it stays only when at least one check is then counted
 * (`isCountedCheck`), stored or new in this snapshot. `checks` are the slice's nested checks the sync keeps (a skipped one
 * keeps its stored row, so pass that row in `stored`); a check the snapshot dropped is closed and does not count.
 */
export function keepsDoneForChecks(checks: readonly SnapshotItem[], stored: ReadonlyMap<string, SyncRow>, now: string): boolean {
  return checks.some((check) => {
    const row = stored.get(check.key);
    const status = row ? statusAfterSync(row, check, nextDocStatusAt(row, check, now), false) : check.status;
    return isCountedCheck(status);
  });
}

/**
 * Whether stored rows hold a counted check under the slice: not archived, type check, `isCountedCheck`. The in-memory twin of
 * `OPEN_CHECK_OF` in `src/infrastructure/d1Repository.ts`; `test/batch.test.ts` holds the two equal (Slice 59 Decision 8).
 */
export function hasStoredOpenCheck(rows: Iterable<Pick<SyncRow, "type" | "parent_key" | "archived_at" | "status">>, sliceKey: string): boolean {
  for (const row of rows) {
    if (row.type === ItemType.Check && row.parent_key === sliceKey && !row.archived_at && isCountedCheck(row.status)) return true;
  }
  return false;
}

/** A check's state after a batch: the slice it sits under and its status. */
export interface CheckAfterBatch {
  parent: string | null;
  status: ItemStatus;
}

/**
 * Every check's state after the whole batch (Slice 59 Decision 11): a stored, unarchived check as stored, replaced by the batch's
 * upsert of it (its status, and its parent when the upsert names one), and gone when the batch closes or archives it. A check the
 * batch upserts and the store has not seen is added. `applied` are the batch's upserted items (any type: only checks count).
 */
export function checksAfterBatch(
  stored: Iterable<Pick<SyncRow, "key" | "type" | "parent_key" | "archived_at" | "status">>,
  applied: readonly Pick<SnapshotItem, "key" | "type" | "parent_key" | "status">[],
  ending: ReadonlySet<string>,
): Map<string, CheckAfterBatch> {
  const states = new Map<string, CheckAfterBatch>();
  for (const row of stored) {
    if (row.type === ItemType.Check && !row.archived_at) states.set(row.key, { parent: row.parent_key ?? null, status: row.status });
  }
  for (const item of applied) {
    if (item.type !== ItemType.Check) continue;
    const before = states.get(item.key);
    states.set(item.key, { parent: item.parent_key === undefined ? (before?.parent ?? null) : item.parent_key, status: item.status });
  }
  for (const key of ending) states.delete(key);
  // the checks of an ending slice end with it (Slice 73 item 4); a check this batch upserted with a parent of its own is written as sent, so it stays as the batch left it (item 6 of review 1).
  // One upserted with no parent_key only keeps its stored parent, so it ends with that slice (review 2 item 4).
  const upserted = new Set(applied.filter((item) => item.type === ItemType.Check && item.parent_key !== undefined).map((item) => item.key));
  for (const [key, state] of states) if (!upserted.has(key) && state.parent !== null && ending.has(state.parent)) states.delete(key);
  return states;
}

/** The slices that hold a counted check (`isCountedCheck`) in these states. */
export function slicesHoldingOpenChecks(states: ReadonlyMap<string, CheckAfterBatch>): Set<string> {
  const slices = new Set<string>();
  for (const state of states.values()) {
    if (state.parent !== null && isCountedCheck(state.status)) slices.add(state.parent);
  }
  return slices;
}

/** The history note of a sync's status change: a reopen of a done item names the status the plan now gives (Slice 51), so the card can show why. */
export function changeNote(from: ItemStatus, to: ItemStatus): string {
  return from === ItemStatus.Done && to !== ItemStatus.Done ? `${SYNC_REOPENED_SAYS}${to}` : SYNC_CHANGED_NOTE;
}

/**
 * Merges one snapshot item into the stored row (or none). Title takes the snapshot's value; why, parent,
 * parent_key and links do too when the snapshot sends them (null clears one), and a field the snapshot leaves
 * out keeps its stored value on every sync, so a live value is never lost; the status shown is the live one
 * only while it is newer than the docs' last status change. Returns null when nothing would change (idempotent).
 * A closed key that returns as done (Slice 4 #3): the close wrote status done with in_doc_sync off, so the
 * return flips in_doc_sync, which `docFieldsDiffer` sees; the row is saved, with no history row (the status
 * did not change) and its done_at kept. That is the right outcome: the item is in the docs again.
 */
export function planItem(
  stored: SyncRow | undefined,
  snap: SnapshotItem,
  project: string,
  now: string,
  listsChecks = false,
  /** True for `upsert_item` and an `apply_batch` upsert: the caller names the item's content, so an archived key comes back even when nothing else changed. */
  explicit = false,
  /** What storage leaves in `archived_at` after an explicit write (`archivedAtAfterWrite`, Decision 4): the parent's time while the parent stays archived, else null. */
  archivedAfterWrite?: string | null,
): SyncWrite | null {
  if (!stored) {
    const event = { at: now, status: snap.status, note: SYNC_ADDED_NOTE };
    return { item: newRow(snap, project, now), event, read: null };
  }
  const docStatusAt = nextDocStatusAt(stored, snap, now);
  const status = statusAfterSync(stored, snap, docStatusAt, listsChecks);
  const next: SyncRow = {
    ...stored,
    type: snap.type,
    title: snap.title,
    why: snap.why === undefined ? stored.why : snap.why,
    parent: snap.parent === undefined ? stored.parent : snap.parent,
    parent_key: snap.parent_key === undefined ? (stored.parent_key ?? null) : snap.parent_key,
    links: snap.links ?? stored.links,
    details_md: detailsOf(stored, snap),
    status,
    in_doc_sync: true,
    doc_status: snap.status,
    doc_status_at: docStatusAt,
    done_at: doneAt(status, stored, now),
    // Only an explicit upsert brings an archived key back (Slice 50); `archived_at` is not a document field, so a sync
    // of an unchanged item leaves it archived, and a sync write of a changed one clears it in storage with the subtree.
    archived_at: explicit ? (archivedAfterWrite ?? null) : stored.archived_at,
  };
  if (!docFieldsDiffer(stored, next)) return null;
  // A sync write that goes ahead stores what `SYNC_UPSERT` leaves (the parent's time), so the plan says the same (Decision 4).
  if (!explicit && archivedAfterWrite !== undefined) next.archived_at = archivedAfterWrite;
  const statusChanged = status !== stored.status;
  const source = statusChanged ? DOC_SYNC_SOURCE : stored.source;
  const event = statusChanged ? { at: now, status, note: changeNote(stored.status, status) } : null;
  const read = { updated_at: stored.updated_at, live_status_at: stored.live_status_at, archived: Boolean(stored.archived_at) };
  return { item: { ...next, source, updated_at: now }, event, read };
}

/** What one call writes, as the revive rule needs it (Slice 58 Decision 4). */
export interface ArchiveOutlook {
  /** Every stored row the call loaded (the keys it names, their descendants and their ancestors). */
  byKey: Map<string, SyncRow>;
  /** Each key the call writes (an upsert that changes it) with the parent key it will have. */
  writtenParents: Map<string, string | null>;
  /** The keys the call archives (the batch's archive operations run last). */
  archiving: Set<string>;
}

const OUTLOOK_MAX_HOPS = 32;

function archivingAbove(key: string | null, outlook: ArchiveOutlook): boolean {
  for (let hops = 0; key && hops < OUTLOOK_MAX_HOPS; hops++) {
    if (outlook.archiving.has(key)) return true;
    key = outlook.byKey.get(key)?.parent_key ?? null;
  }
  return false;
}

/**
 * The one revive rule (Slice 58 Decision 4): is this row archived once the whole call has run? A written row takes its
 * parent's state (`SYNC_UPSERT` copies the parent's `archived_at`, after the parent's own revive earlier in the batch),
 * so it comes back only when its parent is absent or ends live, whatever the parent's `in_doc_sync` and wherever the
 * parent sits in the batch. An unwritten archived row comes back only with a parent that ends live and was archived at
 * the same time (the subtree revive of `SYNC_REVIVE`). `SYNC_REVIVE` and `RESTORE_EVENTS` express the same condition.
 */
export function endsArchived(key: string, outlook: ArchiveOutlook, hops = 0): boolean {
  if (hops > OUTLOOK_MAX_HOPS || outlook.archiving.has(key)) return true;
  const row = outlook.byKey.get(key);
  if (outlook.writtenParents.has(key)) {
    const parent = outlook.writtenParents.get(key) ?? null;
    return parent !== null && endsArchived(parent, outlook, hops + 1);
  }
  if (!row) return false;
  if (archivingAbove(row.parent_key ?? null, outlook)) return true;
  if (!row.archived_at) return false;
  const parent = row.parent_key ? outlook.byKey.get(row.parent_key) : undefined;
  return !(parent?.archived_at === row.archived_at && !endsArchived(parent.key, outlook, hops + 1));
}

/** True when the call brings this archived row back. */
export function isRevived(row: SyncRow, outlook: ArchiveOutlook): boolean {
  return Boolean(row.archived_at) && !endsArchived(row.key, outlook);
}

/** The `archived_at` storage leaves on a written row: its parent's time while the parent stays archived, else null. */
export function archivedAtAfterWrite(parentKey: string | null, outlook: ArchiveOutlook): string | null {
  if (parentKey === null || !endsArchived(parentKey, outlook)) return null;
  return outlook.byKey.get(parentKey)?.archived_at ?? null;
}

/**
 * When a sync first saw the doc status. A first sight of an item that already has a live
 * status leaves it empty, which counts as older than any live status, except a first-sight
 * `blocked` (Slice 137: a parked row is not being worked on, so it is now and the docs' blocked
 * beats an older live open or in_progress status, never a live `done`); with no live status it
 * is now, and so is a first-sight `done` (docs record a finish only after it happened, so it
 * is never older news than a live open status). After that it moves only when the docs' status
 * changes.
 */
function nextDocStatusAt(stored: SyncRow, snap: SnapshotItem, now: string): string | null {
  // Slice 137: first sight only, so a later live report still wins over a plain re-sync.
  if (stored.doc_status === null && snap.status === ItemStatus.Blocked && stored.status !== ItemStatus.Done) return now;
  if (stored.doc_status === null) {
    return stored.live_status_at === null || snap.status === ItemStatus.Done ? now : null;
  }
  return stored.doc_status === snap.status ? stored.doc_status_at : now;
}

/** The stored doc-sync items of the project that the snapshot no longer lists. */
export function closeTargets(
  stored: SyncRow[],
  project: string,
  listed: Set<string>,
  /** Slices whose snapshot item sent no `parts`: their stored parts are left as they are (Slice 11). */
  keepPartsOf: Set<string> = new Set(),
  /** Slices whose snapshot item sent no `checks`: their stored checks are left as they are (Slice 14). */
  keepChecksOf: Set<string> = new Set(),
  /** Keys whose archived subtree is revived by this write: an archived row under one (at any depth, through rows archived at its time) that the documents dropped is closed with the revive. */
  revivedParents: Set<string> = new Set(),
  /** Every loaded row, for walking a candidate's parents; defaults to `stored`. */
  lookup: ReadonlyMap<string, SyncRow> = new Map(stored.map((row) => [row.key, row])),
): SyncRow[] {
  return stored.filter(
    (item) =>
      item.project === project &&
      item.in_doc_sync &&
      (!item.archived_at || revivesWith(item, revivedParents, lookup)) &&
      !listed.has(item.key) &&
      !isKeptChild(item, keepPartsOf, keepChecksOf),
  );
}

/** True when `SYNC_REVIVE` brings this archived row back with a revived key: every row up to that key shares its `archived_at`. */
function revivesWith(item: SyncRow, revived: Set<string>, lookup: ReadonlyMap<string, SyncRow>): boolean {
  let row = item;
  for (let hops = 0; hops < OUTLOOK_MAX_HOPS; hops++) {
    const parent = row.parent_key ? lookup.get(row.parent_key) : undefined;
    if (!parent || parent.archived_at !== item.archived_at) return false;
    if (revived.has(parent.key)) return true;
    row = parent;
  }
  return false;
}

/**
 * A part or check whose slice sent no list of its kind is kept as it is. A bug or problem names its slice in
 * `parent_key` too, but the slice does not own it: the document dropped it, so it closes.
 */
function isKeptChild(item: SyncRow, keepParts: Set<string>, keepChecks: Set<string>): boolean {
  if (!item.parent_key) return false;
  if (item.type === ItemType.Check) return keepChecks.has(item.parent_key);
  return item.type === ItemType.Part && keepParts.has(item.parent_key);
}

/** One top-level doc-sync item of a project as `list_synced` reports it (Slice 50). */
export interface SyncedEntry {
  key: string;
  status: ItemStatus;
  /** `docHash` of the item as the documents last described it, parts and checks included. */
  hash: string;
  /** Present (true) only on an archived item: the plugin leaves it archived while its hash is unchanged, and an upsert (a changed hash) brings it back. */
  archived?: true;
  /** Present (true) only on a slice card the sync did not create (a session made it): its hash is empty, and the plugin may close it when the documents list no open row for its number, never upsert over it (Slice 90). */
  unsynced?: true;
}

/** The hash of an unsynced card: it has no stored document description, so it never equals a hash the documents give. */
export const UNSYNCED_HASH = "";

/** A slice card the plan did not make and that is still live: the plan sync may close it when its number leaves the plan (Slice 90). */
export function isOrphanCandidate(row: SyncRow): boolean {
  return row.type === ItemType.Slice && !row.in_doc_sync && row.status !== ItemStatus.Done && !row.archived_at;
}

const HASH_MASK_HIGH = 2097151;
const HASH_HEX_DIGITS = 14;

/**
 * cyrb53, a 53-bit string hash. It is not for security: it only tells whether the documents' description of an item
 * changed, so the plugin sends only the items whose hash differs. The plugin holds a copy (`docHash` in
 * plugin/scripts/sync-docs.mjs); `test/docHash.test.ts` and the plugin's own test hold the two equal.
 */
function hashText(text: string): number {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (HASH_MASK_HIGH & h2) + (h1 >>> 0);
}

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The hash of what the documents say about one item: its type, title, status, why, parent label, parent key and
 * links, an owner step's details (the only details the documents keep refreshing), and its parts and checks
 * in letter and key order. Priority, project and a reporter's own notes are not in it: the sync never changes them.
 */
export function docHash(item: SnapshotItem): string {
  const view = [
    item.type,
    item.title,
    item.status,
    item.why ?? null,
    item.parent ?? null,
    item.parent_key ?? null,
    (item.links ?? []).map((link) => [link.label, link.url]),
    item.type === ItemType.WaitingForMe ? (item.details_md ?? null) : null,
    [...(item.parts ?? [])].sort((a, b) => compareText(a.letter, b.letter)).map((part) => [part.letter, part.title, part.done]),
    [...(item.checks ?? [])].sort((a, b) => compareText(a.key, b.key)).map((check) => [check.key, check.title]),
  ];
  return hashText(JSON.stringify(view)).toString(16).padStart(HASH_HEX_DIGITS, "0");
}

const PART_KEY_LETTER = /\/part-([A-Z])$/;

/** A stored top-level item with its stored parts and checks, in the shape the plugin hashes. */
export function storedView(row: SyncRow, children: SyncRow[]): SnapshotItem {
  const parts: SnapshotPart[] = [];
  const checks: SnapshotCheck[] = [];
  for (const child of children) {
    const letter = PART_KEY_LETTER.exec(child.key)?.[1];
    if (child.type === ItemType.Part && letter) parts.push({ letter, title: child.title, done: child.doc_status === ItemStatus.Done });
    else if (child.type === ItemType.Check) checks.push({ key: child.key, title: child.title });
  }
  return {
    key: row.key,
    project: row.project,
    type: row.type,
    title: row.title,
    status: row.doc_status ?? row.status,
    why: row.why,
    parent: row.parent,
    parent_key: row.parent_key ?? null,
    details_md: row.details_md,
    links: row.links,
    parts,
    checks,
  };
}

/** One `list_synced` line per stored top-level item, its stored parts and checks matched by `parent_key`. */
export function syncedEntries(rows: SyncRow[], children: SyncRow[]): SyncedEntry[] {
  const byParent = new Map<string, SyncRow[]>();
  for (const child of children) {
    const parent = child.parent_key ?? "";
    byParent.set(parent, [...(byParent.get(parent) ?? []), child]);
  }
  return rows.map((row) => ({
    key: row.key,
    status: row.status,
    hash: row.in_doc_sync ? docHash(storedView(row, byParent.get(row.key) ?? [])) : UNSYNCED_HASH,
    ...(row.archived_at ? { archived: true as const } : {}),
    ...(row.in_doc_sync ? {} : { unsynced: true as const }),
  }));
}
