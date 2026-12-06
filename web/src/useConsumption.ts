import { useCallback, useEffect, useReducer, useRef } from "react";
import type { ConsumptionPageResponse } from "../../src/api/consumptionDto";
import type { UsageRange } from "../../src/domain/usage";
import { LoadError } from "./api";
import { fetchConsumption } from "./consumptionApi";
import { REFRESH_EVERY_MS, SLOW_AFTER_MS } from "./hooks";

/** The Consumption page's load state. `data` is cleared when the range changes, and kept on a failed refresh. */
export interface ConsumptionState {
  data: ConsumptionPageResponse | null;
  /** The palettes of the last answer, kept while the data is gone so the loading and failed cards keep their colours. */
  palettes: ConsumptionPageResponse["palettes"] | null;
  /** The range and account the data answers (or the load running); a different one clears the data. */
  question: string | null;
  error: { status: number | null } | null;
  loading: boolean;
  /** True once a load has run past the 500 ms the page waits before it shows a loading state. */
  slow: boolean;
  updatedAt: Date | null;
}

export type ConsumptionAction =
  | { type: "start"; question: string }
  | { type: "slow" }
  | { type: "success"; data: ConsumptionPageResponse; at: Date }
  | { type: "failure"; status: number | null };

export const INITIAL_CONSUMPTION_STATE: ConsumptionState = { data: null, palettes: null, question: null, error: null, loading: true, slow: false, updatedAt: null };

export function consumptionReducer(state: ConsumptionState, action: ConsumptionAction): ConsumptionState {
  switch (action.type) {
    case "start":
      if (action.question === state.question) return { ...state, loading: true, slow: false };
      return { ...state, question: action.question, data: null, error: null, loading: true, slow: false };
    case "slow":
      return state.loading ? { ...state, slow: true } : state;
    case "success":
      return { ...state, data: action.data, palettes: action.data.palettes, error: null, loading: false, slow: false, updatedAt: action.at };
    case "failure":
      // A failed background refresh keeps the data on screen; only a first load shows the error card.
      return { ...state, error: { status: action.status }, loading: false, slow: false };
  }
}

/** Loads consumption for `range` (and `account`, null: the Worker picks the newest reporting one) now and every 60 s while the tab is visible; a newer load cancels the one still running. */
/** The key a load answers: a different range or account is a different question. */
export function questionOf(range: UsageRange, account: string | null): string {
  return `${range}|${account ?? ""}`;
}

export function useConsumption(range: UsageRange, account: string | null) {
  const [state, dispatch] = useReducer(consumptionReducer, INITIAL_CONSUMPTION_STATE);
  const running = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    dispatch({ type: "start", question: questionOf(range, account) });
    const slowTimer = setTimeout(() => dispatch({ type: "slow" }), SLOW_AFTER_MS);
    try {
      const data = await fetchConsumption(range, account, controller.signal);
      if (!controller.signal.aborted) dispatch({ type: "success", data, at: new Date() });
    } catch (error) {
      const status = error instanceof LoadError ? error.status : null;
      if (!controller.signal.aborted) dispatch({ type: "failure", status });
    } finally {
      clearTimeout(slowTimer);
    }
  }, [range, account]);

  useEffect(() => {
    void load();
    const refreshIfVisible = () => document.visibilityState === "visible" && void load();
    const timer = setInterval(refreshIfVisible, REFRESH_EVERY_MS);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshIfVisible);
      running.current?.abort();
    };
  }, [load]);

  return { state, retry: load };
}
