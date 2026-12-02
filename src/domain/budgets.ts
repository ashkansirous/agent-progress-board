import type { BudgetsConfig, ProcessBudget } from "../config";
import { isShownCost } from "./stepRuns";
import { type Breach, BreachKind, type Step, type StepCost, StepState, TimeSource } from "./stepTypes";

const MS_PER_MINUTE = 60_000;

/** The limits that apply to a step: its process's own, when it has a process key the config names. */
function budgetOf(step: Step, budgets: BudgetsConfig): ProcessBudget {
  // Own keys only: a process named `constructor` or `__proto__` must not read an inherited property.
  if (!step.process || !Object.hasOwn(budgets.processes, step.process)) return {};
  return budgets.processes[step.process] as ProcessBudget; // own key, so defined
}

/**
 * A board-stamped time is the weakest source (`betterTime`): it is never timed, running or finished, so a late report
 * cannot show an over-budget line that vanishes when the step is done. The one stamped rule for both branches.
 */
function isStamped(source: TimeSource | null | undefined): boolean {
  return source === TimeSource.Stamped;
}

/**
 * How long a step ran, in ms: a running step from its start to the read time, but only on a live card (a crashed or stale
 * card's active step is not still running); a done step by its cost row's duration, else done_at minus started_at.
 * A board-stamped start (or end) is never timed.
 */
function ranMsOf(step: Step, now: Date, live: boolean): number | null {
  if (step.state === StepState.Active) {
    if (!live || step.started_at === null || isStamped(step.started_source)) return null;
    return now.getTime() - Date.parse(step.started_at);
  }
  if (step.state !== StepState.Done) return null;
  const cost = shownCostOf(step);
  if (cost) return cost.duration_seconds * 1000;
  if (step.started_at === null || step.done_at === null) return null;
  if (isStamped(step.started_source) || isStamped(step.done_source)) return null;
  return Date.parse(step.done_at) - Date.parse(step.started_at);
}

/** The step's cost row only when its times are trusted (`isShownCost`); an untrusted row drives no breach. */
function shownCostOf(step: Step): StepCost | null {
  return step.cost && isShownCost(step.cost) ? step.cost : null;
}

/**
 * A step's compaction count, one source for every breach: the shown cost row's, else the hook's count; an active step with a running cost
 * on a live card takes the larger of that and the running cost's (a count only grows, as `keptCompactions` rules).
 */
function compactionsOf(step: Step, live: boolean): number {
  const recorded = shownCostOf(step)?.compactions ?? step.compactions ?? 0;
  if (step.state === StepState.Active && live && step.running_cost) return Math.max(recorded, step.running_cost.compactions);
  return recorded;
}

/** A step's time breach: it has a minutes budget and ran longer than it (`used` is rounded up to whole minutes); a finished step keeps it. */
function timeBreach(step: Step, minutes: number | undefined, now: Date, live: boolean): Breach | null {
  if (minutes === undefined) return null;
  const ranMs = ranMsOf(step, now, live);
  if (ranMs === null || !(ranMs > minutes * MS_PER_MINUTE)) return null;
  const compacted = compactionsOf(step, live) > 0;
  return { kind: BreachKind.Time, used: Math.ceil(ranMs / MS_PER_MINUTE), budget: minutes, compacted };
}

/**
 * The figures a step's cost budgets read (Slice 62): a running step's own running cost, only on a live card (a crashed or stale card's
 * active step is not still using context); any other step its shown cost row.
 */
function costFiguresOf(step: Step, live: boolean): Pick<StepCost, "total_tokens" | "peak_context" | "compactions"> | null {
  if (step.state === StepState.Active) return live ? (step.running_cost ?? null) : null;
  return shownCostOf(step);
}

/** A step with cost figures: over its peak-context budget (the process's, else the default), else over its tokens budget. */
function costBreach(step: Step, budget: ProcessBudget, budgets: BudgetsConfig, live: boolean): Breach | null {
  const cost = costFiguresOf(step, live);
  if (!cost) return null;
  const compacted = compactionsOf(step, live) > 0;
  const contextBudget = budget.peakContext ?? budgets.defaultPeakContext;
  if (cost.peak_context > contextBudget) return { kind: BreachKind.Context, used: cost.peak_context, budget: contextBudget, compacted };
  if (budget.tokens !== undefined && cost.total_tokens > budget.tokens) {
    return { kind: BreachKind.Tokens, used: cost.total_tokens, budget: budget.tokens, compacted };
  }
  return null;
}

/**
 * Whether one step is over its budget now (Slice 56), worked out at read from the step and the read time; never stored.
 * A running step is checked on a live card for time and, from its running cost (Slice 62), peak context and tokens; a finished step keeps its
 * time breach (shown cost row's duration, else done_at minus started_at when neither time is stamped); a board-stamped
 * start is never timed, running or finished; a step with a shown
 * cost row is checked for peak context and tokens. One line per step: peak context, then tokens, then time. null when it is
 * within its budgets.
 */
export function breachOf(step: Step, budgets: BudgetsConfig, now: Date, live = true): Breach | null {
  const budget = budgetOf(step, budgets);
  return costBreach(step, budget, budgets, live) ?? timeBreach(step, budget.minutes, now, live);
}

/** The steps with each one's breach set (a copy; the stored tree is not touched); a step within its budgets keeps no `breach` key. */
export function withBreaches(steps: Step[] | null | undefined, budgets: BudgetsConfig, now: Date, live: boolean): Step[] | null {
  if (!steps) return null;
  return steps.map((step) => {
    const breach = breachOf(step, budgets, now, live);
    const children = withBreaches(step.children, budgets, now, live) ?? [];
    return breach ? { ...step, children, breach } : { ...step, children };
  });
}
