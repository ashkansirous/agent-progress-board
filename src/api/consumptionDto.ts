import type { BoardConfig, SeriesColor } from "../config";
import type { Suggestion } from "../domain/suggestions";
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

export interface ConsumptionThreadDto {
  /** The thread key (`<project>/session-<id>`), or for a chat the environment it ran in. */
  key: string;
  kind: ThreadKind;
  /** The card title of the item with this key, else the key itself; for a chat, the environment's label. */
  name: string;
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

/** One optimiser suggestion with its weekly saving in points of the cap, derived at read (Slice 70); points are null (a dash) while the estimate is not ready or a model has no weight. */
export interface SuggestionDto extends Suggestion {
  points_per_week: number | null;
  /** The range of `points_per_week` across runs; null when there is no token spread. */
  points_spread: { low: number; high: number } | null;
}

export interface ConsumptionResponse {
  server_time: string;
  range: UsageRange;
  from: string;
  plan: string | null;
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
  /** The optimiser's suggestions with their weekly saving in points (Slice 70); empty when none were reported. The Worker always sends it; it is optional only so the page's e2e fixture (outside Slice 70's Touches) needs no change, and the slice that shows it reads `?? []`. */
  suggestions?: SuggestionDto[];
  measures: Record<Measure, ConsumptionSeriesDto[]>;
  time_zone: string | null;
  utc_offset_minutes: number;
  palette: SeriesColor[];
}

/** What the route sends: the answer plus the page colours from config, so the page needs no second request. */
export interface ConsumptionPageResponse extends ConsumptionResponse {
  palettes: BoardConfig["palettes"];
}
