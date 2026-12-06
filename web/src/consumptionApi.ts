import type { ConsumptionPageResponse } from "../../src/api/consumptionDto";
import type { UsageRange } from "../../src/domain/usage";
import { LoadError } from "./api";
import { viewerOffsetMinutes, viewerTimeZone } from "./usageApi";

export const CONSUMPTION_URL = "/api/consumption";
const REQUEST_TIMEOUT_MS = 15_000;

/** The query string of `GET /api/consumption`: the range, the viewer's offset from UTC in minutes and, when known, their time zone. */
export function consumptionQuery(range: UsageRange, offsetMinutes: number, timeZone: string | null = null, account: string | null = null): string {
  const query = new URLSearchParams({ range, utc_offset: String(offsetMinutes) });
  if (timeZone !== null) query.set("time_zone", timeZone);
  if (account !== null) query.set("account", account);
  return query.toString();
}

export async function fetchConsumption(range: UsageRange, account: string | null, signal: AbortSignal): Promise<ConsumptionPageResponse> {
  let response: Response;
  try {
    response = await fetch(`${CONSUMPTION_URL}?${consumptionQuery(range, viewerOffsetMinutes(), viewerTimeZone(), account)}`, {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
    });
  } catch {
    throw new LoadError(null);
  }
  if (!response.ok) throw new LoadError(response.status);
  try {
    return (await response.json()) as ConsumptionPageResponse;
  } catch {
    throw new LoadError(null);
  }
}
