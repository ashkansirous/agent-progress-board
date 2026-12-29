import type {
  AgentKindDto,
  CapCostDto,
  CapCostEnvironmentDto,
  CapCostModelDto,
  CapLineDto,
  ModelTotalsDto,
  OtherTasksDto,
  RoomLeftAccountDto,
  RoomLeftDto,
  TaskCostDto,
  UsageEnvironmentDto,
  UsageResponse,
  UsageSeriesDto,
} from "../api/usageDto";
import type { CapCostConfig, UsageConfig } from "../config";
import {
  type CapEvaluation,
  type CapReading,
  evaluateAll,
  newestPlan,
  planAt,
  plansOf,
  SHORT_WINDOW,
  SHORT_WINDOW_HOURS,
  WEEKLY_WINDOW,
} from "../domain/cap";
import {
  buildStretches,
  type CapCostFit,
  chooseMixWindow,
  costByKey,
  FitMode,
  environmentIdentity,
  environmentKey,
  fitCapCost,
  fitOwnCap,
  fromFitStart,
  type ModelFit,
  MixSource,
  ownCapKinds,
  costedModels,
  MultiplierState,
  MAX_PLACE_WINDOWS,
  placeInWindows,
  tokensPerPercent,
  totalCost,
  unexplainedStretches,
  unexplainedTotals,
} from "../domain/capCost";
import { windowResetMs } from "../domain/forecast";
import { DomainError } from "../domain/upsert";
import {
  accountOf,
  addTotals,
  BucketUnit,
  type Bucket,
  bucketIndexAt,
  bucketsBetween,
  busiestEnvironment,
  DEFAULT_ACCOUNT,
  daysBefore,
  environmentTotals,
  rankTasks,
  Split,
  splitByBucket,
  TOKEN_KINDS,
  TokenKind,
  type TokenTotals,
  tokensByKey,
  totalOf,
  totalsByModel,
  offsetForZone,
  offsetOf,
  zoneOffsetAt,
  type UsageDelta,
  UsageRange,
  type UsageSample,
  foldedKind,
  kindOfSample,
  useBetween,
  usageDeltas,
  withBaseEnvironment,
  zeroTotals,
} from "../domain/usage";
import { storedKey, type Clock } from "./board";
import { SeriesKind, type ItemRepository, type SeriesName, type SessionWindow, type UsageRepository } from "./ports";

const RANGE_DAYS: Record<UsageRange, number> = { [UsageRange.Day]: 1, [UsageRange.Window]: 7, [UsageRange.Month]: 30 };
/** The cap readings are read this far back at least, so a window's state is known (and never fewer than keepDays). */
const MIN_READING_DAYS = 30;
const MAX_RANGE_DAYS = Math.max(...Object.values(RANGE_DAYS));
const MAX_UTC_OFFSET_MINUTES = 14 * 60;
const MAX_TIME_ZONE_LENGTH = 64;
/** Placed growth below this many points is not listed as an environment's cost. */
const NO_PLACED_POINTS = 0.05;

export interface ReportUsageInput {
  agent_key: string;
  model: string;
  record_at: string;
  input_tokens: number;
  cache_write_tokens: number;
  cache_read_tokens: number;
  output_tokens: number;
  task_key?: string;
  agent_kind?: string;
  step?: string;
  label?: string;
  environment?: string;
  /** Slice 86: the Claude account; absent is `default`. */
  account?: string;
}

export interface ReportCapInput {
  taken_at: string;
  plan: string;
  windows: { kind: string; percent: number; reset_at?: string }[];
  source?: string;
  account?: string;
}

export interface UsageQuery {
  range: UsageRange;
  /** null: the plan of the newest accepted reading. */
  plan: string | null;
  /** null: all environments. */
  environment: string | null;
  /** Slice 86: null is all accounts (one series per account plus the combined block). */
  account: string | null;
  utcOffsetMinutes: number;
  /** An IANA time zone name (Slice 35 #1): buckets then use its offset at each moment, daylight saving included; null: the fixed offset above. */
  timeZone: string | null;
}

function normalizeTime(field: string, value: string): string {
  const time = Date.parse(value);
  if (Number.isNaN(time)) throw new DomainError(field, `field ${field}: not a valid time`);
  return new Date(time).toISOString();
}

/** Stores one sample of running totals; the same report again stores nothing new. */
export async function reportUsage(
  repo: UsageRepository & ItemRepository,
  input: ReportUsageInput,
  clock: Clock,
): Promise<{ stored: boolean }> {
  // The card a sample belongs to is found by exact key, so it is read the way a report's key is (`storedKey`).
  const taskKey = input.task_key ? await storedKey(repo, input.task_key) : null;
  const sample: UsageSample = {
    agentKey: input.agent_key,
    model: input.model,
    environment: input.environment ?? null,
    recordAt: normalizeTime("record_at", input.record_at),
    totals: {
      input: input.input_tokens,
      cache_write: input.cache_write_tokens,
      cache_read: input.cache_read_tokens,
      output: input.output_tokens,
    },
    taskKey,
    agentKind: input.agent_kind ?? null,
    step: input.step ?? null,
    label: input.label ?? null,
    account: input.account ?? DEFAULT_ACCOUNT,
  };
  return { stored: await repo.saveUsage(sample, clock.now().toISOString()) };
}

/** Stores one raw reading per window; which ones count is decided when read. */
export async function reportCap(repo: UsageRepository, input: ReportCapInput): Promise<{ stored: number; windows: number }> {
  const takenAt = normalizeTime("taken_at", input.taken_at);
  const readings: CapReading[] = input.windows.map((window) => ({
    takenAt,
    plan: input.plan,
    windowKind: window.kind,
    percent: window.percent,
    resetAt: window.reset_at === undefined ? null : normalizeTime("reset_at", window.reset_at),
    source: input.source ?? null,
    account: input.account ?? DEFAULT_ACCOUNT,
  }));
  return { stored: await repo.saveCapReadings(readings), windows: readings.length };
}

/** The cron's second job: thin samples older than the keep-time; returns how many were deleted. */
export async function thinOldUsage(repo: UsageRepository, keepDays: number, clock: Clock): Promise<number> {
  return repo.thinUsage(daysBefore(clock.now(), keepDays));
}

export function parseUsageQuery(params: URLSearchParams): UsageQuery {
  const range = params.get("range") ?? UsageRange.Window;
  if (!(Object.values(UsageRange) as string[]).includes(range)) {
    throw new DomainError("range", `field range: one of ${Object.values(UsageRange).join(", ")}`);
  }
  return {
    range: range as UsageRange,
    plan: params.get("plan") || null,
    environment: params.get("environment") || null,
    account: params.get("account") || null,
    utcOffsetMinutes: parseOffset(params.get("utc_offset")),
    timeZone: parseTimeZone(params.get("time_zone")),
  };
}

function parseTimeZone(raw: string | null): string | null {
  if (raw === null || raw === "") return null;
  if (raw.length > MAX_TIME_ZONE_LENGTH || zoneOffsetAt(raw) === null) {
    throw new DomainError("time_zone", "field time_zone: an IANA time zone name such as Europe/Berlin");
  }
  return raw;
}

function parseOffset(raw: string | null): number {
  if (raw === null || raw === "") return 0;
  const minutes = Number(raw);
  if (!Number.isInteger(minutes) || Math.abs(minutes) > MAX_UTC_OFFSET_MINUTES) {
    throw new DomainError("utc_offset", `field utc_offset: whole minutes from UTC, at most ${MAX_UTC_OFFSET_MINUTES} either way`);
  }
  return minutes;
}

/** One account's cap readings, evaluated on their own, with the plan in force for it (Slice 86). */
export interface AccountCap {
  account: string;
  readings: CapReading[];
  evaluation: CapEvaluation;
  plan: string | null;
}

/**
 * The cap the page reads. `readings`, `evaluation` and `plan` are those of the chosen account, or of the only account;
 * with several accounts and no filter (`perAccount`) they are empty and each account is read from `accounts`.
 */
export interface CapState {
  readings: CapReading[];
  evaluation: CapEvaluation;
  plan: string | null;
  /** The account filter as asked; null is all. */
  account: string | null;
  accounts: AccountCap[];
  /** Every account name that has cap readings, whatever the filter. */
  names: string[];
  perAccount: boolean;
}

/** Which account's cap the response's `plan`, `cap` and `cap_cost` hold: one account's, or none until one is picked. */
export const CapScope = { Account: "account", PickAccount: "pick_account" } as const;
export type CapScopeValue = (typeof CapScope)[keyof typeof CapScope];

export function capScopeOf(cap: Pick<CapState, "perAccount">): CapScopeValue {
  return cap.perAccount ? CapScope.PickAccount : CapScope.Account;
}

/** Every account that reported anything: cap readings or samples, never narrowed by the filter. */
export function accountNames(cap: Pick<CapState, "names">, samples: UsageSample[]): string[] {
  return [...new Set([...cap.names, ...samples.map(accountOf)])].sort();
}

const NO_EVALUATION: CapEvaluation = { windows: [], verdicts: [] };

/** The whole usage answer for one request: tokens worked out from samples, caps from raw readings. */
export async function readUsage(
  repo: UsageRepository,
  query: UsageQuery,
  config: UsageConfig,
  clock: Clock,
): Promise<UsageResponse> {
  const now = clock.now();
  const cap = await loadCap(repo, query, config, now);
  const from = clampedStart(rangeStart(query.range, now, cap), now);
  const samples = await repo.usageSamplesFrom(historyStart(from, now, config));
  const history = usageDeltas(inAccount(samples, query.account));
  // One base for the page and the fit: the busiest environment of the whole history, never of the range.
  const base = config.baseEnvironment ?? busiestEnvironment(history);
  const knownHistory = withBaseEnvironment(history, base);
  const known = rangeDeltas(knownHistory, cap, from, now.toISOString(), query.range);
  const shown = query.environment === null ? known : known.filter(({ sample }) => sample.environment === query.environment);
  const fitted = fitFor(cap, knownHistory, config, base);
  const [order, sessionWindows] = await Promise.all([
    repo.seriesNames(),
    fitted.fit === null ? Promise.resolve([]) : repo.sessionWindowsFrom(historyStart(from, now, config), MAX_PLACE_WINDOWS),
  ]);
  const costing = placeChatGrowth(fitted, knownHistory, order, windowsInFilter(sessionWindows, query.environment), from);
  const tasks = await taskCosts(repo, shown, config.topTasks, costing);
  const unit = query.range === UsageRange.Day ? BucketUnit.Hour : BucketUnit.Day;
  // Built once per request: the same rule as the page's (`offsetForZone`), and its per-hour lookups are cached.
  const offset = offsetForZone(query.timeZone, query.utcOffsetMinutes);
  const buckets = bucketsBetween(Date.parse(from), now.getTime(), offset, unit);
  return {
    server_time: now.toISOString(),
    range: query.range,
    from,
    plan: cap.plan,
    plans: plansOf(cap.accounts.flatMap((a) => a.readings)),
    account: query.account,
    accounts: accountNames(cap, samples),
    cap_scope: capScopeOf(cap),
    account_caps: cap.accounts.map((a) => ({ account: a.account, plan: a.plan, weekly: capLine(a, WEEKLY_WINDOW, from), short: capLine(a, SHORT_WINDOW, from) })),
    room_left: roomLeft(cap.accounts, now),
    environment: query.environment,
    environments: environmentList(known, order, config),
    base_environment: base,
    utc_offset_minutes: offsetOf(offset, now.getTime()),
    time_zone: query.timeZone,
    palette: config.series,
    bucket_unit: unit,
    buckets: buckets.map(({ key, startMs, endMs }) => ({
      key,
      start: new Date(startMs).toISOString(),
      end: new Date(endMs).toISOString(),
    })),
    splits: buildSplits(shown, buckets, order, config),
    totals_by_model: modelTotals(shown, order),
    totals_by_token_kind: kindTotals(shown, now.toISOString()),
    top_tasks: tasks.top,
    other_tasks: tasks.other,
    agent_kinds: agentKinds(shown, order, costing),
    cap: { weekly: capLine(cap, WEEKLY_WINDOW, from), short: capLine(cap, SHORT_WINDOW, from) },
    cap_cost: capCostDto(costing, { known, shown, order, config, from, lastMix: lastWindowDeltas(cap, knownHistory, now) }),
  };
}

/** Slice 26: the use inside the last full window when the current one is too young for its own mix. */
function lastWindowDeltas(cap: CapState, history: UsageDelta[], now: Date): UsageDelta[] | null {
  if (cap.perAccount) return null;
  const choice = chooseMixWindow(cap.evaluation.windows, cap.plan, now);
  if (choice.source !== MixSource.LastFull || choice.from === null || choice.to === null) return null;
  const to = choice.to;
  return rangeDeltas(history, cap, choice.from, to).filter(({ sample }) => sample.recordAt < to);
}

/** The history the fit reads: as far back as the cap readings are, and never later than the range. */
export function historyStart(from: string, now: Date, config: UsageConfig): string {
  const earliest = daysBefore(now, Math.max(MIN_READING_DAYS, config.keepDays));
  return from < earliest ? from : earliest;
}

/** The account whose cap reading is the newest (ties go to the first name), or null when nothing reported. */
function newestReportingAccount(readings: CapReading[]): string | null {
  const newest = readings.reduce<CapReading | null>((best, r) => (best === null || Date.parse(r.takenAt) > Date.parse(best.takenAt) ? r : best), null);
  return newest === null ? null : accountOf(newest);
}

/**
 * The cap of the request. With `defaultToNewest` (the Consumption page, which prices one account) several accounts and no
 * filter resolve to the account that reported most recently; otherwise they are read side by side (`perAccount`).
 */
export async function loadCap(repo: UsageRepository, query: UsageQuery, config: UsageConfig, now: Date, defaultToNewest = false): Promise<CapState> {
  const all = await repo.capReadingsFrom(daysBefore(now, Math.max(MIN_READING_DAYS, config.keepDays)));
  const names = [...new Set(all.map(accountOf))].sort();
  const chosenAccount = query.account ?? (defaultToNewest && names.length > 1 ? newestReportingAccount(all) : null);
  const perAccount = chosenAccount === null && names.length > 1;
  // With several accounts side by side each keeps its own newest plan; a plan filter then applies to a chosen account only.
  const accountCap = (account: string): AccountCap => {
    const readings = all.filter((r) => accountOf(r) === account);
    const evaluation = evaluateAll(readings, config.lowMarkPercent);
    // A chosen plan this account never read (picked on another account) falls back to the account's newest plan.
    const chosen = perAccount || !readings.some((r) => r.plan === query.plan) ? null : query.plan;
    return { account, readings, evaluation, plan: chosen ?? newestPlan(evaluation.verdicts) };
  };
  const accounts = names.filter((name) => chosenAccount === null || name === chosenAccount).map(accountCap);
  const focus = perAccount ? undefined : accounts[0];
  return {
    readings: focus?.readings ?? [],
    evaluation: focus?.evaluation ?? NO_EVALUATION,
    // Per-account mode: the single-account fields are explicitly empty (no plan, no cap line, no fit); `cap_scope` says why.
    plan: perAccount ? null : (focus?.plan ?? query.plan),
    account: chosenAccount,
    accounts,
    names,
    perAccount,
  };
}

function currentWeeklyStart(cap: Pick<AccountCap, "evaluation" | "plan">): string | null {
  const windows = cap.evaluation.windows.filter((w) => w.plan === cap.plan && w.windowKind === WEEKLY_WINDOW);
  return windows[windows.length - 1]?.startedAt ?? null;
}

/** `window` starts where the plan's current weekly window starts (with several accounts, the earliest of theirs); with no weekly reading, 7 days back. */
export function rangeStart(range: UsageRange, now: Date, cap: CapState): string {
  if (range === UsageRange.Window) {
    const starts = (cap.perAccount ? cap.accounts : [cap]).flatMap((c) => currentWeeklyStart(c) ?? []);
    const earliest = starts.sort((a, b) => Date.parse(a) - Date.parse(b))[0];
    if (earliest !== undefined) return earliest;
  }
  return daysBefore(now, RANGE_DAYS[range]);
}

/** The range never starts earlier than the longest range, so a stray reading time cannot make the bucket list huge. */
export function clampedStart(from: string, now: Date): string {
  const earliest = daysBefore(now, MAX_RANGE_DAYS);
  // Compared as moments, not as text: a stored time without milliseconds sorts wrong against one with them (Slice 47 7d).
  // An unreadable `from` would compare as NaN and pass unclamped: it gets the earliest moment instead (review #6).
  const start = Date.parse(from);
  return Number.isNaN(start) || start < Date.parse(earliest) ? earliest : from;
}

/** Deltas of the range, only those that fall in the chosen plan's time (no readings: every plan). */
export function rangeDeltas(history: UsageDelta[], cap: CapState, from: string, to: string, range: UsageRange | null = null): UsageDelta[] {
  return history.filter(({ sample }) => {
    if (sample.recordAt < from || sample.recordAt > to) return false;
    if (cap.perAccount) {
      const own = cap.accounts.find((a) => a.account === accountOf(sample));
      if (own === undefined) return true;
      // `from` is only the chart's axis (the earliest window start): each account counts from its own window's start.
      const ownStart = range === UsageRange.Window ? currentWeeklyStart(own) : null;
      if (ownStart !== null && Date.parse(sample.recordAt) < Date.parse(ownStart)) return false;
      return own.plan === null || planAt(own.readings, sample.recordAt) === own.plan;
    }
    if (cap.account !== null && accountOf(sample) !== cap.account) return false;
    // An account that reads no cap has no plan history: its tokens count whatever another account's plan was.
    if (!cap.names.includes(accountOf(sample))) return true;
    return cap.plan === null || planAt(cap.readings, sample.recordAt) === cap.plan;
  });
}

function colorIndexer(order: SeriesName[], kind: SeriesKind): (value: string | null) => number {
  const own = order.filter((entry) => entry.kind === kind).map((entry) => entry.value);
  const names = kind === SeriesKind.AgentKind ? [...new Set(own.map(foldedKind))] : own;
  return (value) => (value === null || !names.includes(value) ? names.length : names.indexOf(value));
}

function environmentList(deltas: UsageDelta[], order: SeriesName[], config: UsageConfig): UsageEnvironmentDto[] {
  const indexOf = colorIndexer(order, SeriesKind.Environment);
  return [...environmentTotals(deltas).entries()]
    .sort(([a], [b]) => indexOf(a) - indexOf(b) || a.localeCompare(b))
    .map(([value, { tokens, reports }]) => ({ value, label: config.environmentLabels[value] ?? value, tokens, reports }));
}

function buildSplits(
  deltas: UsageDelta[],
  buckets: Bucket[],
  order: SeriesName[],
  config: UsageConfig,
): Record<Split, UsageSeriesDto[]> {
  // Each delta's bucket is worked out once, not once per split: the bucket holding its moment, by real time.
  const bucketsOfDeltas = new Map<UsageDelta, string>();
  const bucketOf = (delta: UsageDelta): string => {
    const known = bucketsOfDeltas.get(delta);
    if (known !== undefined) return known;
    const key = buckets[bucketIndexAt(Date.parse(delta.sample.recordAt), buckets)]?.key ?? "";
    bucketsOfDeltas.set(delta, key);
    return key;
  };
  const indexers: Record<Split, (name: string | null) => number> = {
    [Split.Model]: colorIndexer(order, SeriesKind.Model),
    [Split.AgentKind]: colorIndexer(order, SeriesKind.AgentKind),
    [Split.Environment]: colorIndexer(order, SeriesKind.Environment),
    [Split.TokenKind]: (name) => TOKEN_KINDS.indexOf(name as TokenKind),
  };
  const build = (split: Split): UsageSeriesDto[] =>
    splitByBucket(deltas, buckets.map(({ key }) => key), bucketOf, split)
      .map(({ name, values }) => ({
        name,
        label: split === Split.Environment && name !== null ? (config.environmentLabels[name] ?? name) : name,
        color_index: indexers[split](name),
        values,
      }))
      .sort((a, b) => a.color_index - b.color_index || String(a.name).localeCompare(String(b.name)));
  return {
    [Split.Model]: build(Split.Model),
    [Split.TokenKind]: build(Split.TokenKind),
    [Split.AgentKind]: build(Split.AgentKind),
    [Split.Environment]: build(Split.Environment),
  };
}

function modelTotals(deltas: UsageDelta[], order: SeriesName[]): ModelTotalsDto[] {
  const indexOf = colorIndexer(order, SeriesKind.Model);
  return [...totalsByModel(deltas).entries()]
    .map(([model, totals]) => ({ model, color_index: indexOf(model), ...totals, total: totalOf(totals) }))
    .sort((a, b) => a.color_index - b.color_index || a.model.localeCompare(b.model));
}

/** The use of the shown deltas up to `to`, by the one use rule (domain/usage.ts). */
function kindTotals(deltas: UsageDelta[], to: string): UsageResponse["totals_by_token_kind"] {
  const used = useBetween(deltas, null, to);
  return { ...used, total: totalOf(used) };
}

function agentKinds(deltas: UsageDelta[], order: SeriesName[], costing: Costing): AgentKindDto[] {
  const indexOf = colorIndexer(order, SeriesKind.AgentKind);
  const points = costsBy(deltas, costing, ({ sample }) => kindOfSample(sample));
  return [...tokensByKey(deltas, ({ sample }) => kindOfSample(sample)).entries()]
    .map(([name, tokens]) => ({ name, color_index: indexOf(name), tokens, cap_points: points?.get(name) ?? null }))
    .sort((a, b) => b.tokens - a.tokens || a.name.localeCompare(b.name));
}

async function taskCosts(
  repo: UsageRepository,
  deltas: UsageDelta[],
  limit: number,
  costing: Costing,
): Promise<{ top: TaskCostDto[]; other: OtherTasksDto | null }> {
  const points = costsBy(deltas, costing, ({ sample }) => sample.taskKey);
  const pointsOf = (key: string): number | null => points?.get(key) ?? null;
  const ranked = rankTasks(tokensByKey(deltas, ({ sample }) => sample.taskKey), limit);
  const infos = new Map((await repo.taskInfo([...ranked.top, ...ranked.rest].map(([key]) => key))).map((i) => [i.key, i]));
  const describe = ([key, tokens]: [string, number]): TaskCostDto => ({
    key,
    title: infos.get(key)?.title ?? key,
    project: infos.get(key)?.project ?? projectOfKey(key),
    tokens,
    cap_points: pointsOf(key),
  });
  const rest = ranked.rest.map(describe);
  const other =
    rest.length === 0
      ? null
      : {
          tokens: rest.reduce((sum, t) => sum + t.tokens, 0),
          projects: new Set(rest.map((t) => t.project)).size,
          cap_points: rest.some((t) => t.cap_points === null) ? null : rest.reduce((sum, t) => sum + (t.cap_points ?? 0), 0),
        };
  return { top: ranked.top.map(describe), other };
}

/** A key with no item: its project is the part before the first slash, else the key. */
function projectOfKey(key: string): string {
  const slash = key.indexOf("/");
  return slash > 0 ? key.slice(0, slash) : key;
}

/** The samples of one account; null keeps every account's. */
export function inAccount(samples: UsageSample[], account: string | null): UsageSample[] {
  return account === null ? samples : samples.filter((sample) => accountOf(sample) === account);
}

/** When a window of this kind resets: the reported time, else its start plus the kind's own length (5 h short, a week otherwise). */
function resetMsOf(kind: string, startedAt: string, resetAt: string | null): number {
  if (resetAt !== null || kind !== SHORT_WINDOW) return windowResetMs(startedAt, resetAt);
  return Date.parse(startedAt) + SHORT_WINDOW_HOURS * 3_600_000;
}

/**
 * The combined "room left" (Slice 86): per window kind, the sum over accounts of 100 minus the newest accepted reading's
 * percent, with each account's plan and reset beside it. Never one blended percentage: 1% of one plan is not 1% of another.
 */
export function roomLeft(accounts: AccountCap[], now: Date): RoomLeftDto[] {
  return [WEEKLY_WINDOW, SHORT_WINDOW].flatMap((kind) => {
    const rows = accounts.flatMap(({ account, plan, evaluation }): RoomLeftAccountDto[] => {
      const windows = evaluation.windows.filter((w) => w.plan === plan && w.windowKind === kind);
      const newest = windows[windows.length - 1];
      const last = newest?.readings[newest.readings.length - 1];
      if (newest === undefined || last === undefined) return [];
      // A window whose reset has passed holds nothing used any more: the account has its full room back.
      // The reset time is the one rule of the forecast: the reported one, else the window's start plus its length.
      const reset = resetMsOf(kind, newest.startedAt, newest.resetAt) <= now.getTime();
      const used = reset ? 0 : last.percent;
      return [{ account, plan: plan ?? last.plan, used_percent: used, left_percent: 100 - used, reset_at: newest.resetAt, ...(reset ? { projected: true } : {}) }];
    });
    if (rows.length === 0) return [];
    return [{ window: kind, room_left_percent: rows.reduce((sum, row) => sum + row.left_percent, 0), accounts: rows }];
  });
}

/** One window kind of the chosen plan: accepted readings per window, dropped ones with what they lost to. */
function capLine(cap: Pick<CapState, "evaluation" | "plan">, kind: string, from: string): CapLineDto {
  const windows = cap.evaluation.windows.filter((w) => w.plan === cap.plan && w.windowKind === kind);
  const inRange = windows
    .map((w) => ({ w, readings: w.readings.filter((r) => r.takenAt >= from) }))
    .filter(({ readings }) => readings.length > 0);
  const dropped = cap.evaluation.verdicts.filter(
    (v) => !v.accepted && v.reading.plan === cap.plan && v.reading.windowKind === kind && v.reading.takenAt >= from,
  );
  const newest = windows[windows.length - 1];
  const last = newest?.readings[newest.readings.length - 1];
  return {
    windows: inRange.map(({ w, readings }) => ({
      started_at: w.startedAt,
      reset_at: w.resetAt,
      readings: readings.map((r) => ({ taken_at: r.takenAt, percent: r.percent })),
    })),
    dropped: dropped.map((v) => ({ taken_at: v.reading.takenAt, percent: v.reading.percent, stored_percent: v.lostTo ?? 0 })),
    latest: last ? { taken_at: last.takenAt, percent: last.percent, reset_at: newest?.resetAt ?? null } : null,
  };
}

/** The fit of the chosen plan, or none while it has too few stretches; the count is kept either way. */
export interface Costing {
  fit: CapCostFit | null;
  /** The shared cap's fit is ready (Slice 67): own-cap model fits may exist while it is not. */
  sharedReady: boolean;
  /** At least one own-cap model has its own fitted result. */
  ownReady: boolean;
  stretches: number;
  base: string | null;
  minStretches: number;
  /** Points of cap growth put against environments that report no tokens, from their reported work windows (Slice 16). */
  placed: Map<string, number>;
}

/**
 * Slice 16: cap growth no token report explains, inside the reported work of a session whose
 * environment sends no token numbers (a chat, Claude Design), is put against that environment.
 * An environment that does report tokens is fitted like any other and has no window here.
 */
export function placeChatGrowth(costing: Costing, history: UsageDelta[], order: SeriesName[], sessionWindows: SessionWindow[], rangeFrom: string): Costing {
  if (costing.fit === null || !costing.sharedReady) return costing;
  const reporting = new Set([
    ...history.map(({ sample }) => environmentIdentity(environmentKey(sample.environment, costing.base))),
    ...order.filter((entry) => entry.kind === SeriesKind.Environment).map((entry) => environmentIdentity(entry.value)),
  ]);
  const windows = sessionWindows.filter((w) => !reporting.has(environmentIdentity(w.environment)));
  const placed = placeInWindows(costing.fit, windows, rangeFrom);
  return { ...costing, fit: placed.fit, placed: placed.byEnvironment };
}

/** An environment filter narrows the placed work windows too: only the filtered environment's own windows count. */
function windowsInFilter(windows: SessionWindow[], environment: string | null): SessionWindow[] {
  if (environment === null) return windows;
  const wanted = environmentIdentity(environment);
  return windows.filter((w) => environmentIdentity(w.environment) === wanted);
}

export function fitFor(cap: CapState, history: UsageDelta[], config: UsageConfig, base: string | null): Costing {
  const plan = cap.plan;
  // Slice 67: the fit starts at `fitFrom` (older rows stay stored), and a model with a cap of its own is fitted on that window.
  const start = fromFitStart(cap.evaluation.windows, history, config.capCost.fitFrom);
  const owns = plan === null ? new Map<string, string>() : ownCapKinds(start.windows, plan, [...new Set(start.deltas.map(({ sample }) => sample.model))]);
  const shared = start.deltas.filter(({ sample }) => !owns.has(sample.model));
  const stretches = plan === null ? [] : buildStretches(start.windows, plan, shared, config.capCost, base);
  const sharedFit = stretches.length >= config.capCost.minStretches ? fitCapCost(stretches, base, config.capCost) : null;
  // Own-cap fits stand on their own windows, so they run even while the shared fit is not ready.
  const fit = plan === null ? sharedFit : withOwnCaps(sharedFit, config.capCost, base, owns, (models, kind) => fitOwnCap(start.windows, plan, start.deltas, config.capCost, base, models, kind));
  const ownReady = fit !== null && fit.models.some((m) => m.ownCap !== null && m.enough);
  return { fit, sharedReady: sharedFit !== null, ownReady, stretches: stretches.length, base, minStretches: config.capCost.minStretches, placed: new Map() };
}

/** The shared fit (an empty one while it is not ready) with each own-cap model's own fit added after the models of the shared cap. */
function withOwnCaps(fit: CapCostFit | null, config: CapCostConfig, base: string | null, owns: Map<string, string>, fitKind: (models: string[], kind: string) => ModelFit[]): CapCostFit | null {
  const byKind = new Map<string, string[]>();
  for (const [model, kind] of owns) byKind.set(kind, [...(byKind.get(kind) ?? []), model]);
  const own = [...byKind.entries()].flatMap(([kind, models]) => fitKind(models.sort(), kind)).sort((a, b) => a.model.localeCompare(b.model));
  if (own.length === 0) return fit;
  const shared = fit ?? fitCapCost([], base, config);
  return { ...shared, models: [...shared.models, ...own] };
}

/** Points of the cap per key; null while the estimate is not ready. */
export function costsBy(deltas: UsageDelta[], costing: Costing, keyOf: (delta: UsageDelta) => string | null): Map<string, number | null> | null {
  return costing.fit && costing.sharedReady ? costByKey(deltas, costing.fit, costing.base, keyOf) : null;
}

interface CapCostContext {
  known: UsageDelta[];
  shown: UsageDelta[];
  order: SeriesName[];
  config: UsageConfig;
  from: string;
  /** The last full window's use (before its end) while the current window is under a day old (Slice 26); null otherwise. */
  lastMix: UsageDelta[] | null;
}

function capCostDto(costing: Costing, context: CapCostContext): CapCostDto {
  const { fit } = costing;
  const head = { ready: false, stretches: costing.stretches, min_stretches: costing.minStretches, own_cap_ready: costing.ownReady, price_anchored: fit?.priceAnchored ?? false };
  const { known, shown, order, config, from, lastMix } = context;
  const modelIndex = colorIndexer(order, SeriesKind.Model);
  const mixes: ModelMixes = { current: totalsByModel(known), last: lastMix === null ? null : totalsByModel(lastMix) };
  if (fit === null || !costing.sharedReady) {
    // The shared estimate is not ready: the page keeps its not-ready card, and shows own-cap models beside it only when they have a fit of their own.
    const own = fit !== null && costing.ownReady ? fit.models.filter((m) => m.ownCap !== null).map((m) => modelDto(fit, m.model, mixes, modelIndex, config.capCost.priceFactorShown)) : [];
    return { ...head, models: own, environments: [], untracked_per_day: null, unexplained: null, unexplained_stretches: [], steps: [] };
  }
  const totals = unexplainedTotals(fit, from);
  return {
    ...head,
    ready: true,
    models: fit.models.map((model) => modelDto(fit, model.model, mixes, modelIndex, config.capCost.priceFactorShown)),
    environments: environmentCosts(costing, fit, known, order, config),
    untracked_per_day: fit.untrackedPerDay,
    unexplained: { points: totals.points, growth_points: totals.growthPoints, share: totals.share },
    unexplained_stretches: unexplainedStretches(fit, from, config.capCost.unexplainedStretches).map((s) => ({
      start: s.start,
      end: s.end,
      points: s.points,
      growth_points: s.growthPoints,
      explained_points: s.explainedPoints,
    })),
    steps: stepCosts(shown, costing),
  };
}

function stepCosts(deltas: UsageDelta[], costing: Costing): { step: string; cap_points: number | null }[] {
  const points = costsBy(deltas, costing, ({ sample }) => sample.step) ?? new Map<string, number | null>();
  return [...points.entries()]
    .map(([step, cap_points]) => ({ step, cap_points }))
    .sort((a, b) => (b.cap_points ?? -1) - (a.cap_points ?? -1) || a.step.localeCompare(b.step));
}

const UNIT_MIX: TokenTotals = { input: 1, cache_write: 1, cache_read: 1, output: 1 };

/** A factor under this prints as "0.00x" (two decimals): it is never named. */
const MIN_NAMED_FACTOR = 0.005;

function perKindValues(make: (kind: TokenKind) => number | null): Record<TokenKind, number | null> {
  return {
    input: make(TokenKind.Input),
    cache_write: make(TokenKind.CacheWrite),
    cache_read: make(TokenKind.CacheRead),
    output: make(TokenKind.Output),
  };
}

/** The weights with every kind the filter rejects set to 0, so a reference is never picked from a dashed cell. */
function perTokenOfUsed(perToken: TokenTotals, usedKind: (kind: TokenKind) => boolean): TokenTotals {
  const kept = { ...perToken };
  for (const kind of TOKEN_KINDS) if (!usedKind(kind)) kept[kind] = 0;
  return kept;
}

/** Fresh input, unless the fit gave it no weight (it is never negative); then the kind that weighs the most. */
export function ratioReference(perToken: TokenTotals): TokenKind | null {
  if (perToken.input > 0) return TokenKind.Input;
  const heaviest = TOKEN_KINDS.reduce((best, kind) => (perToken[kind] > perToken[best] ? kind : best), TokenKind.Input);
  return perToken[heaviest] > 0 ? heaviest : null;
}

/** Each model's use in the range and, while the window is young, in the last full window (Slice 26); computed once per request. */
interface ModelMixes {
  current: Map<string, TokenTotals>;
  last: Map<string, TokenTotals> | null;
}

/** The mix that weights a model's "all kinds" figure, and whose it is: last week's only for a model that used something then. */
function mixOf(fit: CapCostFit, name: string, mixes: ModelMixes): { mix: TokenTotals; source: MixSource } {
  const last = mixes.last?.get(name);
  if (last && totalOf(last) > 0) return { mix: last, source: MixSource.LastFull };
  const own = mixes.current.get(name);
  return { mix: own && totalOf(own) > 0 ? own : stretchMix(fit, name), source: MixSource.Current };
}

/** The factor is named when it is further than `shown` from 1 on a ratio scale (0.5 is as far as 2: |ln f| > ln(1 + shown) is 1.5x either way) and rounds to a figure that is not 0.00. */
function isFactorShown(factor: number | null, shown: number): boolean {
  if (factor === null || !(factor >= MIN_NAMED_FACTOR)) return false;
  return Math.abs(Math.log(factor)) > Math.log(1 + shown);
}

function modelDto(fit: CapCostFit, name: string, mixes: ModelMixes, indexOf: (value: string | null) => number, factorShown: number): CapCostModelDto {
  const model = fit.models.find((m) => m.model === name) as CapCostFit["models"][number];
  const { mix, source } = mixOf(fit, name, mixes);
  // The reference is a kind whose cell is shown: a kind the model never used is a dash, so it cannot be the one the others are compared with.
  const used = stretchMix(fit, name);
  const usedKind = (kind: TokenKind): boolean => used[kind] > 0;
  const reference = ratioReference(perTokenOfUsed(model.perToken, usedKind));
  const ratio = (kind: TokenKind): number | null => (reference === null ? null : model.perToken[kind] / model.perToken[reference]);
  // Slice 67: a number the fit cannot back is a dash, never a figure.
  const shown = model.enough;
  const perKind = shown && model.mode === FitMode.PerKind;
  // A kind the model never used has no figure, even where its price gives it a weight: a dash, never a list-price number as if measured.
  return {
    model: name,
    color_index: indexOf(name),
    mode: model.mode,
    not_enough: !shown,
    own_cap: model.ownCap,
    price_factor: shown && isFactorShown(model.priceFactor, factorShown) ? model.priceFactor : null,
    tokens_per_percent: perKindValues((kind) => (shown && usedKind(kind) && model.perToken[kind] > 0 ? 1 / model.perToken[kind] : null)),
    all_kinds_tokens_per_percent: shown ? tokensPerPercent(model.perToken, mix) : null,
    mix_source: source,
    kind_ratios: perKind ? perKindValues((kind) => (usedKind(kind) ? ratio(kind) : null)) : null,
    kind_ratio_reference: perKind ? reference : null,
    how_sure: model.howSure,
    stretches: model.stretches,
    finer_at: model.finerAt,
  };
}

/** The model's use inside the stretches, summed: the mix when the range holds none of it. */
function stretchMix(fit: CapCostFit, name: string): TokenTotals {
  const uses = fit.stretches.flatMap((s) => s.uses).filter((use) => use.model === name);
  const mix = uses.reduce((sum, use) => addTotals(sum, use.totals), zeroTotals());
  return totalOf(mix) > 0 ? mix : UNIT_MIX;
}

function environmentCosts(costing: Costing, fit: CapCostFit, known: UsageDelta[], order: SeriesName[], config: UsageConfig): CapCostEnvironmentDto[] {
  const weighted = costedModels(fit);
  const reporting = environmentList(known, order, config).map((environment) => {
    const fitted = fit.environments.find((e) => e.environment === environment.value);
    const own = known.filter(({ sample }) => sample.environment === environment.value);
    return {
      ...environment,
      cap_points: own.some(({ sample }) => !weighted.has(sample.model)) ? null : totalCost(own, fit, costing.base),
      multiplier: fitted?.multiplier ?? 1,
      state: fitted?.state ?? (environment.value === costing.base ? MultiplierState.Base : MultiplierState.NotEnough),
      how_sure: fitted?.howSure ?? null,
      stretches: fitted?.stretches ?? 0,
    };
  });
  return [...reporting, ...placedEnvironments(costing, config)];
}

/** Environments with no token reports whose reported work windows hold cap growth: tokens unknown (null, never 0), points placed. */
function placedEnvironments(costing: Costing, config: UsageConfig): CapCostEnvironmentDto[] {
  return [...costing.placed.entries()]
    .filter(([, points]) => points >= NO_PLACED_POINTS)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([value, points]) => ({
      value,
      label: config.environmentLabels[value] ?? value,
      tokens: null,
      reports: 0,
      cap_points: points,
      multiplier: null,
      state: MultiplierState.NotEnough,
      how_sure: null,
      stretches: 0,
    }));
}
