import type { BoardConfig, SeriesColor } from "../config";
import type { Forecast } from "../domain/forecast";
import type { AppliedRead, Suggestion } from "../domain/suggestions";
import type { BucketUnit, UsageRange } from "../domain/usage";
import type { UsageBucketDto } from "./usageDto";

/** What `GET /api/consumption` returns (Slice 68); the page and the Worker share these shapes. */

export enum Measure {
  Points = "points",
  Tokens = "tokens",
}

export enum ThreadKind {
  /** A session that reports tokens. */
  Agent = "agent",
  /** A chat or Design session: it reports no tokens, so only its placed points are known. */
  Chat = "chat",
}

/** One helper under its thread (Slice 74): the thread's tokens are the sum of its own and its helpers'. */
export interface ConsumptionHelperDto {
  key: string;
  /** The agent type it reported; null when none was sent. */
  role: string | null;
  /** What its parent asked it to do, when the client sent it. */
  description: string | null;
  tokens: number;
  /** Share of the thread's tokens, 0 to 1. */
  share: number;
}

export interface ConsumptionThreadDto {
  /** The thread key (`<project>/session-<id>`), or for a chat the environment it ran in. Never shown as the name (it is the tooltip). */
  key: string;
  kind: ThreadKind;
  /** Slice 74 `threadNameOf`: the card it worked on, else its own card, else the label the client sent, else "Unnamed session" and a short id; for a chat, the session's title or environment label. */
  name: string;
  /** What it was, as the client sent it (a night driver's role, "headless session", "chat"); null for a chat thread and for older reports that sent none. */
  role: string | null;
  /** Its helpers, the biggest first; empty for a chat. */
  helpers: ConsumptionHelperDto[];
  /** The labels of the environments it ran in; the page says "several" for more than one. */
  environments: string[];
  /** null for a chat: it reports none, never 0. */
  tokens: number | null;
  /** Share of the tokens reported by every thread, 0 to 1; null for a chat. */
  share: number | null;
  /** Points of the cap; null while the estimate is not ready or some of its use is of a model with no fitted weight. */
  points: number | null;
  /** The place among the chart's drawn lines per measure; null: the thread is inside "Everything else" (or has no such line). */
  colors: Record<Measure, number | null>;
}

export interface ConsumptionSeriesDto {
  /** A thread key; null is "Everything else". */
  thread_key: string | null;
  color_index: number | null;
  /** One value per bucket; null where the cost is unknown. */
  values: (number | null)[];
}

/** A fix merged inside the range: one marker on the chart (Slice 69). */
export interface ConsumptionFixDto {
  key: string;
  /** GitHub's merge time, UTC ISO. */
  merged_at: string;
  link: string;
  title: string;
  /** The first target's name (a process key, or a finding's title): the marker says "Fix to {name} merged". */
  name: string;
  /** Every target's name, in order, for the marker's tooltip. */
  names: string[];
}

/** Cost per hour of the fix's process before and since the merge, in one measure; null where it cannot be told. */
export interface ConsumptionRatesDto {
  before: number | null;
  since: number | null;
  /** (since - before) / before: -0.74 is down 74%. */
  change: number | null;
}

/** The impact tile of the newest fix (Slice 69); absent until an hour of data since the merge, and on 30 days. */
export interface ConsumptionImpactDto {
  fix_key: string;
  name: string;
  merged_at: string;
  /** False: the process had no run in the "before" window ("no earlier runs to compare"). */
  has_earlier_runs: boolean;
  /** False: the process had no run since the merge ("no runs since the fix"), never a 100% drop. */
  has_runs_since: boolean;
  hours_of_data: number;
  /** Under 24 hours of data since the merge. */
  early_read: boolean;
  /** The title of the thread that used the process most; null when no run of it is stored. */
  top_thread: string | null;
  /** Either read (before or since the merge) had more runs than it takes, so its rate covers only the newest of them (the tile says so). */
  partial: boolean;
  rates: Record<Measure, ConsumptionRatesDto>;
}

/** One optimiser suggestion with its weekly saving in points of the cap, derived at read (Slice 70); points are null (a dash) while the estimate is not ready or a model has no weight. */
export interface SuggestionDto extends Suggestion {
  points_per_week: number | null;
  /** The range of `points_per_week` across runs; null when there is no token spread. */
  points_spread: { low: number; high: number } | null;
  /** Set when a merged fix named this suggestion's finding (Slice 72): predicted against measured, by `impactOf`; null otherwise. */
  applied: AppliedRead | null;
  /** The title of the thread whose evidence used the most ("mostly {thread}"); null when none can be named. */
  top_thread: string | null;
  /** The week of the report these came from, as its card key writes it ("2026-W48"); null when no fresh report card exists. The page builds "week of 23 Nov". */
  report_week: string | null;
}

export interface ConsumptionResponse {
  server_time: string;
  range: UsageRange;
  from: string;
  plan: string | null;
  /** Slice 86: the account filter as asked (null is all) and every account that reported. */
  account?: string | null;
  accounts?: string[];
  /** "pick_account" when several accounts report and none is chosen: the resets and live window are then empty on purpose. */
  cap_scope?: "account" | "pick_account";
  bucket_unit: BucketUnit;
  /** The Worker's own bucket list, oldest first; the page draws exactly this list. */
  buckets: UsageBucketDto[];
  /** The starts (UTC ISO) of the weekly windows that began inside the range; each is a "Reset" marker. */
  resets: string[];
  /** When the current weekly window of the plan resets, as its newest reading said; null when unknown. */
  window_resets_at: string | null;
  /** How many weekly windows the range touches (the 30 day tile says "summed over the K weekly windows"). */
  weekly_windows: number;
  /** The estimate behind every points figure is ready. */
  points_ready: boolean;
  totals: { tokens: number; points: number | null };
  /** Most tokens first, chats after the threads that report tokens. */
  threads: ConsumptionThreadDto[];
  /** The optimiser's suggestions with their weekly saving in points (Slice 70) and, once applied, their measured effect (Slice 72); empty when none were reported. */
  suggestions: SuggestionDto[];
  measures: Record<Measure, ConsumptionSeriesDto[]>;
  /** The fixes merged inside the range, oldest first (Slice 69). */
  fixes: ConsumptionFixDto[];
  impact: ConsumptionImpactDto | null;
  /** Where the current weekly window is heading (Slice 71), whatever the range; null while the plan has no weekly window that has not reset. */
  forecast: Forecast | null;
  time_zone: string | null;
  utc_offset_minutes: number;
  palette: SeriesColor[];
}

/** What the route sends: the answer plus the page colours from config, so the page needs no second request. */
export interface ConsumptionPageResponse extends ConsumptionResponse {
  palettes: BoardConfig["palettes"];
}
