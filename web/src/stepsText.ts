import type { BoardItemDto } from "../../src/api/boardDto";
import { SliceState } from "../../src/domain/boardGroups";
import { ItemStatus } from "../../src/domain/item";
import { pillText } from "./planningText";
import { BreachKind, leavesOf, ownerBlockedSteps, type Step, StepState, TimeSource } from "../../src/domain/stepTypes";
import { type StringKey, type Translate, translator } from "./strings";
import { clockTime } from "./time";
import { isShownCost } from "../../src/domain/stepRuns";
import { tokenText } from "./usageFormat";
const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const MINUTE_DIGITS = 2;

/** A slice with open checks and no steps: its bar and count come from the checks alone (Slice 59 item 2). */
export function isChecksOnly(item: BoardItemDto): boolean {
  return (item.progress?.open_checks ?? 0) > 0 && (item.steps ?? []).length === 0;
}

/** The Built pill text exactly when the Worker listed the item as Built (`built`: `groupBoard`, steps or not; Slice 59 Decision 10); null for any other item. The page never decides Built itself. */
export function builtStatusText(item: BoardItemDto, built: ReadonlySet<string>, t: Translate): string | null {
  return built.has(item.key) ? pillText(SliceState.Built, t) : null;
}

const STEPS_CHECKS_LEFT_ONE = "stepsChecksLeftOne";
const STEPS_CHECKS_LEFT_MANY = "stepsChecksLeft";

/** "Done" for a finished task; "N running" for several running leaves; the running leaf's label; "Waiting for the next step" once something is done; else "Starting". A checks-only slice names its open checks. */
export function currentStepText(item: BoardItemDto, t: Translate): string {
  if (isChecksOnly(item)) {
    const n = item.progress?.open_checks ?? 0;
    return t(t.plural(n, STEPS_CHECKS_LEFT_ONE, STEPS_CHECKS_LEFT_MANY), { n });
  }
  if (item.status === ItemStatus.Done) return t("stepDone");
  const progress = item.progress;
  if (progress && progress.running > 1) return t("stepsRunning", { n: progress.running });
  if (progress?.current) return progress.current;
  return progress && progress.done > 0 ? t("stepsWaiting") : t("stepStarting");
}

export function progressText(item: BoardItemDto, t: Translate): string {
  const progress = item.progress;
  if (!progress) return "";
  return t("stepsProgress", { done: progress.done, total: progress.total, pct: progress.percent });
}

const WORD_KEYS: Record<StepState, StringKey> = {
  [StepState.Done]: "stepDone",
  [StepState.Active]: "stepNow",
  [StepState.Pending]: "stepLater",
  [StepState.Blocked]: "stepBlocked",
};

export interface StepWord {
  state: StepState;
  key: StringKey;
}

/** The state word of each step: Done, Now, Next (the first pending one) or Later. */
export function stepWords(steps: Step[], finished: boolean): StepWord[] {
  let seenNext = false;
  return steps.map((step) => {
    const state = shownState(step, finished);
    if (state === StepState.Pending && !seenNext) {
      seenNext = true;
      return { state, key: "stepNext" };
    }
    return { state, key: state === StepState.Blocked ? blockedKey(step) : WORD_KEYS[state] };
  });
}

/** "8 min" or "1 h 02 min": whole minutes, at least 1. */
export function durationText(ms: number, t: Translate): string {
  const minutes = Math.max(1, Math.floor(ms / MS_PER_MINUTE));
  if (minutes < MINUTES_PER_HOUR) return t("durMin", { n: minutes });
  const rest = String(minutes % MINUTES_PER_HOUR).padStart(MINUTE_DIGITS, "0");
  return t("durHourMin", { h: Math.floor(minutes / MINUTES_PER_HOUR), m: rest });
}

/** What a step reads as: done for every step of a finished task; a parent with a running leaf below it reads running; else its own state. */
export function shownState(step: Step, finished: boolean): StepState {
  if (finished) return StepState.Done;
  const leaves = step.children.length > 0 ? leavesOf(step.children) : [];
  if (leaves.some((leaf) => leaf.state === StepState.Active)) return StepState.Active;
  return leaves.some((leaf) => leaf.state === StepState.Blocked) ? StepState.Blocked : step.state;
}

export interface LeafCounts {
  done: number;
  total: number;
  running: number;
}

/** The leaves of one step's whole subtree: done, all, and running (a leaf step counts itself). */
export function leafCounts(step: Step, finished: boolean): LeafCounts {
  const leaves = leavesOf([step]);
  const states = leaves.map((leaf) => shownState(leaf, finished));
  return {
    done: states.filter((state) => state === StepState.Done).length,
    total: leaves.length,
    running: states.filter((state) => state === StepState.Active).length,
  };
}

/** A parent's second line: "X of Y sub-steps done · N running · note"; a leaf's is its note (null when none). */
export function secondLine(step: Step, finished: boolean, t: Translate): string | null {
  if (step.children.length === 0) return step.note;
  const counts = leafCounts(step, finished);
  const parts = [t("stepSubsDone", { done: counts.done, total: counts.total })];
  if (counts.running > 0) parts.push(t("stepsRunning", { n: counts.running }));
  if (step.note) parts.push(step.note);
  return parts.join(" · ");
}

export interface StepClock {
  finished: boolean;
  nowMs: number;
}

/** The word for where a stored time came from: "seen by hook", "reported" or "guessed". */
export function sourceWord(source: TimeSource | null, t: Translate): string {
  if (source === TimeSource.Observed) return t("srcObserved");
  return source === TimeSource.Reported ? t("srcReported") : t("srcStamped");
}

/** A step's whole duration in ms, only when both ends were seen by a hook or reported (a stamped time is the server's guess: no duration); null otherwise. */
export function trueDuration(step: Step): number | null {
  if (!step.started_at || !step.done_at) return null;
  if (step.started_source !== TimeSource.Observed && step.started_source !== TimeSource.Reported) return null;
  if (step.done_source !== TimeSource.Observed && step.done_source !== TimeSource.Reported) return null;
  return Date.parse(step.done_at) - Date.parse(step.started_at);
}

/** The weaker of a step's two time sources, for the one word that names them. */
function weakerSource(step: Step): TimeSource | null {
  return step.started_source === TimeSource.Observed && step.done_source === TimeSource.Observed ? TimeSource.Observed : TimeSource.Reported;
}

const since = (iso: string | null, endMs: number): number | null => (iso === null ? null : endMs - Date.parse(iso));

/** The right-hand state text: "Done · 8 min", "Running · 1 h 02 min", "Next" or "Later". `isNext` marks the first waiting step among its siblings. */
export function stateText(step: Step, clock: StepClock, isNext: boolean, t: Translate): string {
  const state = shownState(step, clock.finished);
  if (state === StepState.Pending) return t(isNext ? "stepNext" : "stepLater");
  if (state === StepState.Blocked) return t(blockedKey(step));
  if (state === StepState.Active) {
    const ran = since(step.started_at, clock.nowMs);
    return ran === null ? t("stepNow") : t("stepStateRunning", { dur: durationText(ran, t) });
  }
  const took = trueDuration(step);
  return took === null ? t("stepDone") : t("stepStateDoneSrc", { dur: durationText(took, t), src: sourceWord(weakerSource(step), t) });
}

/** Whether the step reads red: it, or a step below it, is blocked on the owner (`ownerBlockedSteps`). */
export function isOwnerBlocked(step: Step): boolean {
  return ownerBlockedSteps([step]).length > 0;
}

/** The red "Waiting on you" for a step blocked on the owner, else the orange "Blocked". */
function blockedKey(step: Step): StringKey {
  return isOwnerBlocked(step) ? "stepWaitsOwner" : "stepBlocked";
}

const PAGE_LOCALE = "en-US";
/** The one separator between the segments of the cost line. */
const COST_SEPARATOR = " · ";

/**
 * A done step's cost line (Slice 54): "8 min · model-mid · 300 k tokens · peak context 300 k", with "· N compactions" when the
 * context was compacted. null when the step is not done, has no cost, or a time came from the server's own clock (no cost is
 * shown for a guess).
 */
export function costText(step: Step, t: Translate): string | null {
  const cost = step.cost;
  if (step.state !== StepState.Done || !cost || !isShownCost(cost)) return null;
  const segments = [
    durationText(cost.duration_seconds * MS_PER_SECOND, t),
    cost.models.map((model) => model.model).join(", "),
    t("stepCostTokens", { tokens: tokenText(cost.total_tokens, PAGE_LOCALE) }),
    t("stepCostPeak", { peak: tokenText(cost.peak_context, PAGE_LOCALE) }),
  ];
  if (cost.compactions > 0) segments.push(t(cost.compactions === 1 ? "stepCostCompaction" : "stepCostCompactions", { n: cost.compactions }));
  return segments.join(COST_SEPARATOR);
}

/** A step's over-budget line (Slice 56), built from the Worker's `breach` data; null when the step has none. */
export function breachText(step: Step, t: Translate): string | null {
  const breach = step.breach;
  if (!breach) return null;
  if (breach.kind === BreachKind.Time) return t("breachTime", { used: breach.used, budget: breach.budget });
  const sizes = { used: tokenText(breach.used, PAGE_LOCALE), budget: tokenText(breach.budget, PAGE_LOCALE) };
  if (breach.kind === BreachKind.Tokens) return t("breachTokens", sizes);
  if (breach.kind !== BreachKind.Context) return null;
  return t(breach.compacted ? "breachContext" : "breachContextNoCompaction", sizes);
}

/** A breach of a kind this page can word; a newer Worker's unknown kind is skipped so a later real breach still shows. */
function hasShownBreach(step: Step, t: Translate): boolean {
  return breachText(step, t) !== null;
}

/** The first step in the tree (parents before their children) that is over its budget and, when `running`, still active. */
function findBreach(steps: readonly Step[], running: boolean, t: Translate): Step | null {
  for (const step of steps) {
    if (hasShownBreach(step, t) && (!running || step.state === StepState.Active)) return step;
    const inside = findBreach(step.children, running, t);
    if (inside) return inside;
  }
  return null;
}

/** The step over its budget for the tile and the card's own line: a running step's breach first, else the first in tree order. */
export function firstBreach(steps: readonly Step[]): Step | null {
  const t = translator();
  return findBreach(steps, true, t) ?? findBreach(steps, false, t);
}

/**
 * "Blocked since": the time the step entered blocked, `blocked_at` (stamped by the server, so it shows no source word),
 * else `started_at` with its source for a step stored before that field (Slice 59 Decision 5), the same time the card shows.
 */
function blockedTimesText(step: Step, t: Translate): string {
  if (step.blocked_at) return t("stepTimesBlockedStamped", { start: clockTime(step.blocked_at) });
  if (!step.started_at) return t("stepBlocked");
  return t("stepTimesBlocked", { start: clockTime(step.started_at), src: sourceWord(step.started_source, t) });
}

/** The open box's times line, as the mock words it. */
export function timesText(step: Step, clock: StepClock, t: Translate): string {
  const state = shownState(step, clock.finished);
  if (state === StepState.Pending) return t("stepNotStarted");
  if (state === StepState.Blocked) return blockedTimesText(step, t);
  if (!step.started_at) return t(state === StepState.Done ? "stepDone" : "stepNow");
  const start = clockTime(step.started_at);
  if (state === StepState.Active) {
    return t("stepTimesRunning", { start, dur: durationText(clock.nowMs - Date.parse(step.started_at), t) });
  }
  if (!step.done_at) return t("stepDone");
  const took = trueDuration(step);
  if (took === null) return t("stepTimesGuessed", { start, end: clockTime(step.done_at), src: sourceWord(step.done_source, t) });
  return t("stepTimesDone", { start, end: clockTime(step.done_at), dur: durationText(took, t), src: sourceWord(weakerSource(step), t) });
}
