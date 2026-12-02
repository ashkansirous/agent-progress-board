import type { ConsumptionFixDto, ConsumptionImpactDto, ConsumptionRatesDto } from "../api/consumptionDto";
import { Measure } from "../api/consumptionDto";
import type { Costing } from "./usage";
import {
  APPLIED_CARD_TYPE,
  appliedAtOf,
  type Fix,
  type FixTarget,
  findingProcessOf,
  impactOf,
  beforeStartOf,
  isFindingTarget,
  MAX_FIX_TARGETS,
  pointsOfModels,
  tokensOfModels,
  type Rates,
} from "../domain/impact";
import { type Item, ItemStatus } from "../domain/item";
import { ISO_WITH_ZONE, isProcessKey, REPORTED_TIME_SKEW_MS } from "../domain/steps";
import { DomainError } from "../domain/errors";
import { type Clock, reportProgress } from "./board";
import { ArchivedItemError, type FixRepository, IMPACT_RUN_LIMIT, type ItemRepository, type ProcessStepRun, type UsageRepository } from "./ports";

/** The source a finding card's change is attributed to when a fix marks it applied. */
const APPLIED_SOURCE = "agent";

export interface ReportFixInput {
  key: string;
  merged_at: string;
  link: string;
  title: string;
  targets: FixTarget[];
}

export interface ReportFixResult {
  key: string;
  /** False when the key was already stored: nothing about the fix changed. */
  stored: boolean;
  merged_at: string;
  /** The finding cards that are now done because of this fix (or already were). */
  applied: string[];
  /** The named findings with no open finding card to mark (no such card, archived, or not a finding). */
  not_marked: string[];
}

function targetProblem(target: FixTarget): string | null {
  if (isFindingTarget(target)) return target.finding_key.trim() === "" ? "a finding_key is blank" : null;
  return isProcessKey(target.process) ? null : `"${target.process}" is not a process key (lower-case words joined by "/")`;
}

/** The merge time as UTC ISO; a time that is not an ISO date-time with a zone, or lies in the future, is refused. */
function mergedAtOf(text: string, now: Date): string {
  const ms = ISO_WITH_ZONE.test(text) ? Date.parse(text) : Number.NaN;
  if (Number.isNaN(ms)) throw new DomainError("merged_at", `field merged_at: needs an ISO date and time with a zone, got "${text}"`);
  if (ms > now.getTime() + REPORTED_TIME_SKEW_MS) throw new DomainError("merged_at", "field merged_at: is in the future");
  return new Date(ms).toISOString();
}

function targetsOf(input: ReportFixInput): FixTarget[] {
  // A finding key is stored trimmed (the check below is on the trimmed text), so lookups by the card's key match.
  const targets = input.targets.slice(0, MAX_FIX_TARGETS).map((target) => (isFindingTarget(target) ? { finding_key: target.finding_key.trim() } : target));
  if (targets.length === 0) throw new DomainError("targets", "field targets: name at least one finding_key or process");
  const problem = targets.map(targetProblem).find((text) => text !== null);
  if (problem) throw new DomainError("targets", `field targets: ${problem}`);
  const seen = new Set<string>();
  return targets.filter((target) => {
    const id = isFindingTarget(target) ? `finding:${target.finding_key}` : `process:${target.process}`;
    return !seen.has(id) && seen.add(id);
  });
}

/** Marks the finding card done through the one application upsert, with no close marker (Decision 6); false when there is no live finding card. */
async function markApplied(repo: ItemRepository, findingKey: string, link: string, clock: Clock): Promise<boolean> {
  const card = await repo.find(findingKey);
  if (card === null || card.type !== APPLIED_CARD_TYPE) return false;
  if (card.status === ItemStatus.Done) return true;
  // The card keeps its own `why` (the estimated saving); the note goes in front of its details, which keep the process line.
  const details = `Applied by ${link}${card.details_md ? `\n\n${card.details_md}` : ""}`;
  try {
    await reportProgress(repo, { key: findingKey, status: ItemStatus.Done, details_md: details, source: APPLIED_SOURCE }, clock);
    return true;
  } catch (error) {
    if (error instanceof ArchivedItemError) return false;
    throw error;
  }
}

/**
 * `report_fix` (Slice 69): stores the fix as reported (idempotent by key, the first report wins) and marks each named
 * finding card done. A repeat changes nothing; it only retries a card that is still open.
 */
export async function reportFix(repo: ItemRepository & FixRepository, input: ReportFixInput, clock: Clock): Promise<ReportFixResult> {
  const now = clock.now();
  const fix: Fix = { key: input.key, merged_at: mergedAtOf(input.merged_at, now), link: input.link, title: input.title, targets: targetsOf(input), reported_at: now.toISOString() };
  const stored = await repo.saveFix(fix);
  // The first report wins: a repeat marks and answers from the stored fix, never from its own (possibly edited) targets.
  const kept = stored ? fix : ((await repo.fixByKey(fix.key)) ?? fix);
  const keys = kept.targets.filter(isFindingTarget).map((target) => target.finding_key);
  const applied: string[] = [];
  const notMarked: string[] = [];
  for (const key of keys) ((await markApplied(repo, key, kept.link, clock)) ? applied : notMarked).push(key);
  return { key: kept.key, stored, merged_at: kept.merged_at, applied, not_marked: notMarked };
}

/** The finding cards (of the keys) that a stored fix names, each with the merge time of that fix: the one "applied" read (Decision 6; Slice 72 reads it too). */
export async function appliedFindings(repo: FixRepository, findingKeys: string[]): Promise<Map<string, string>> {
  const fixes = await repo.fixesNamingFindings(findingKeys);
  const applied = new Map<string, string>();
  for (const key of findingKeys) {
    const at = appliedAtOf(fixes, key);
    if (at !== null) applied.set(key, at);
  }
  return applied;
}

interface TargetName {
  /** The process the target measures; null for a finding with none (Decision 7). */
  process: string | null;
  name: string;
}

/** A target's process and its shown name: the process key, or for a finding with none the card's title (else its key). */
async function targetName(finder: CardFinder, target: FixTarget): Promise<TargetName> {
  if (!isFindingTarget(target)) return { process: target.process, name: target.process };
  const card = await finder(target.finding_key);
  const process = findingProcessOf(card?.details_md);
  return { process, name: process ?? card?.title ?? target.finding_key };
}

/** One read of a card per key for the whole page read: a finding named by several fixes (or by the newest fix too) is read once. */
type CardFinder = (key: string) => Promise<Item | null>;

function cachedFinder(repo: ItemRepository): CardFinder {
  const cards = new Map<string, Promise<Item | null>>();
  return (key) => {
    const known = cards.get(key);
    if (known !== undefined) return known;
    const read = repo.find(key);
    cards.set(key, read);
    return read;
  };
}

async function namesOf(finder: CardFinder, fix: Fix): Promise<TargetName[]> {
  return Promise.all(fix.targets.map((target) => targetName(finder, target)));
}

async function fixDto(finder: CardFinder, fix: Fix): Promise<ConsumptionFixDto> {
  const names = (await namesOf(finder, fix)).map((target) => target.name);
  return { key: fix.key, merged_at: fix.merged_at, link: fix.link, title: fix.title, name: names[0] ?? fix.title, names };
}

const UNKNOWN_RATES: Rates = { before: null, since: null, change: null };

function ratesDto(rates: Rates): ConsumptionRatesDto {
  return { before: rates.before, since: rates.since, change: rates.change };
}

interface RunsRead {
  rows: ProcessStepRun[];
  /** Where "before" starts counting hours: the oldest row kept when that read was cut, else the board's first data. */
  dataStart: string | null;
  /** The oldest row kept when the "since" read was cut, else null. */
  sinceStart: string | null;
  partial: boolean;
}

/** A newest-first read of `IMPACT_RUN_LIMIT` + 1 rows: the rows kept, and the oldest of them when an extra row proved the read was cut (undefined when whole). */
function cutOf(rows: ProcessStepRun[]): { kept: ProcessStepRun[]; cutAt: string | undefined } {
  if (rows.length <= IMPACT_RUN_LIMIT) return { kept: rows, cutAt: undefined };
  const kept = rows.slice(0, IMPACT_RUN_LIMIT);
  return { kept, cutAt: kept[kept.length - 1]?.ended_at };
}

/**
 * The runs before and since the merge as two reads, each with its own limit (Decision 10): a busy "since" never crowds out
 * "before" or the other way. A cut read counts only the hours its rows cover, and the reply says it is partial.
 */
async function readRuns(repo: UsageRepository & FixRepository, process: string, boardStart: string | null, merged: string, now: Date, mergedAt: string): Promise<RunsRead> {
  const beforeFrom = new Date(beforeStartOf(mergedAt, boardStart)).toISOString();
  const [before, since] = await Promise.all([repo.stepRunsOfProcess(process, beforeFrom, merged), repo.stepRunsOfProcess(process, merged, new Date(now.getTime() + 1).toISOString())]);
  const { kept: beforeRows, cutAt: beforeCut } = cutOf(before);
  const { kept: sinceRows, cutAt: sinceCut } = cutOf(since);
  const dataStart = beforeCut !== undefined && (boardStart === null || beforeCut > boardStart) ? beforeCut : boardStart;
  return { rows: [...beforeRows, ...sinceRows], dataStart, sinceStart: sinceCut ?? null, partial: beforeCut !== undefined || sinceCut !== undefined };
}

/** The impact of the newest fix, or null before an hour of data since it (Decision 5); the page, not this, hides it on the 30 day range. */
async function impactDto(repo: ItemRepository & FixRepository & UsageRepository, finder: CardFinder, fix: Fix, costing: Costing, now: Date): Promise<ConsumptionImpactDto | null> {
  const names = await namesOf(finder, fix);
  // The tile measures the first target that has a process (Decision 10); with none it names the first target and measures nothing.
  const measured = names.find((target) => target.process !== null);
  const process = measured?.process ?? null;
  const boardStart = await repo.firstStepRunAt();
  const nowText = now.toISOString();
  const merged = new Date(fix.merged_at).toISOString();
  const read = process === null ? null : await readRuns(repo, process, boardStart, merged, now, fix.merged_at);
  const rows = read?.rows ?? [];
  const fit = costing.sharedReady ? costing.fit : null;
  const runs = rows.map((row) => ({ item_key: row.item_key, ended_at: row.ended_at, tokens: tokensOfModels(row.models), points: pointsOfModels(row.models, fit) }));
  const found = impactOf({ merged_at: fix.merged_at, now: nowText, data_start: read?.dataStart ?? boardStart, since_start: read?.sinceStart ?? null, runs });
  if (found === null) return null;
  // A target with no process was never measured (Decision 7): its rates are unknown, never 0.
  const impact = process === null ? { ...found, tokens: UNKNOWN_RATES, points: UNKNOWN_RATES } : found;
  const top = impact.top_item_key === null ? null : ((await repo.taskInfo([impact.top_item_key]))[0]?.title ?? impact.top_item_key);
  const partial = read?.partial ?? false;
  return {
    fix_key: fix.key,
    name: (measured ?? names[0])?.name ?? fix.title,
    merged_at: fix.merged_at,
    has_earlier_runs: impact.has_earlier_runs,
    has_runs_since: impact.has_runs_since,
    hours_of_data: impact.hours_of_data,
    early_read: impact.early_read,
    top_thread: top,
    partial,
    rates: { [Measure.Points]: ratesDto(impact.points), [Measure.Tokens]: ratesDto(impact.tokens) },
  };
}

export interface FixesRead {
  fixes: ConsumptionFixDto[];
  impact: ConsumptionImpactDto | null;
}

/** The fixes merged inside the range (each a marker) and the newest fix's impact (not read for `withImpact` false: the 30 day range shows no tile). */
export async function readFixes(
  repo: ItemRepository & FixRepository & UsageRepository,
  range: { from: string; now: Date },
  costing: Costing,
  withImpact: boolean,
): Promise<FixesRead> {
  const all = await repo.fixesFrom("");
  const finder = cachedFinder(repo);
  const fromMs = Date.parse(range.from);
  const inRange = all.filter((fix) => Date.parse(fix.merged_at) > fromMs && Date.parse(fix.merged_at) <= range.now.getTime());
  const latest = all.filter((fix) => Date.parse(fix.merged_at) <= range.now.getTime()).at(-1);
  return {
    fixes: await Promise.all(inRange.map((fix) => fixDto(finder, fix))),
    impact: withImpact && latest !== undefined ? await impactDto(repo, finder, latest, costing, range.now) : null,
  };
}
