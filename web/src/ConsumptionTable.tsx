import { type ConsumptionPageResponse, type ConsumptionThreadDto, Measure, ThreadKind } from "../../src/api/consumptionDto";
import { UsageRange } from "../../src/domain/usage";
import { useState } from "react";
import { formatPoints, formatTokens, roleText } from "./ConsumptionChart";
import type { Translate } from "./strings";
import { UNKNOWN_TIME } from "./time";
import { seriesColor, useUsageView } from "./usageView";

const PERCENT = 100;
const cell = { padding: "9px 12px", borderBottom: "1px solid var(--rowLine)" } as const;
const head = { fontWeight: 500, padding: "8px 12px", borderBottom: "1px solid var(--hairline)" } as const;

/** The "Of the cap" text: points over a week or a day, summed points ("N pts") over 30 days, never a percent above 100; a dash while unknown. */
export function capText(points: number | null, range: UsageRange, pts: (n: number) => string): string {
  if (points === null) return UNKNOWN_TIME;
  return range === UsageRange.Month ? pts(Math.round(points)) : formatPoints(points);
}

function SharePart({ thread, color }: { thread: ConsumptionThreadDto; color: string }) {
  if (thread.share === null) return <span>{UNKNOWN_TIME}</span>;
  const percent = Math.round(thread.share * PERCENT);
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "flex-end" }}>
      <span aria-hidden="true" style={{ flex: 1, maxWidth: 120, height: 6, borderRadius: 3, background: "var(--track)", overflow: "hidden", display: "flex" }}>
        <span style={{ display: "block", height: "100%", width: `${percent}%`, background: color }} />
      </span>
      <span style={{ minWidth: 44, textAlign: "right", fontWeight: 600 }}>{`${percent}%`}</span>
    </span>
  );
}

/** The line under a thread's name: its role and the environment it ran in. */
function detailText(thread: ConsumptionThreadDto, t: Translate): string {
  const environment = thread.environments.length > 1 ? t("consSeveral") : (thread.environments[0] ?? "");
  return [roleText(thread, t) ?? "", environment].filter((part) => part !== "").join(" · ");
}

function HelperRows({ thread }: { thread: ConsumptionThreadDto }) {
  const { t } = useUsageView();
  return (
    <>
      {thread.helpers.map((helper) => (
        <tr key={helper.key} data-helper={helper.key} style={{ color: "var(--muted)" }}>
          <th scope="row" style={{ ...cell, textAlign: "left", fontWeight: 400, paddingLeft: 18, fontSize: 12 }}>
            <span style={{ display: "flex", flexDirection: "column" }}>
              <span>{helper.role ?? t("consRoleHelper")}</span>
              {helper.description !== null && <span>{helper.description}</span>}
            </span>
          </th>
          <td style={{ ...cell, textAlign: "right", fontSize: 12 }}>{formatTokens(helper.tokens)}</td>
          <td style={{ ...cell, textAlign: "right", fontSize: 12 }}>{t("consHelperShare", { percent: Math.round(helper.share * PERCENT) })}</td>
          <td style={cell} />
        </tr>
      ))}
    </>
  );
}

function ThreadRow({ thread, data, measure }: { thread: ConsumptionThreadDto; data: ConsumptionPageResponse; measure: Measure }) {
  const { t, scheme } = useUsageView();
  const [open, setOpen] = useState(false);
  const place = thread.colors[measure];
  const color = place === null ? "var(--otherC)" : seriesColor(data.palette, place, scheme);
  const detail = detailText(thread, t);
  const count = thread.helpers.length;
  return (
    <>
      <tr data-thread={thread.key}>
        <th scope="row" title={thread.key} style={{ ...cell, textAlign: "left", fontWeight: 500, paddingLeft: 0 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 2, background: color, flex: "none" }} />
            <span style={{ display: "flex", flexDirection: "column" }}>
              <span>{thread.name}</span>
              {detail !== "" && <span style={{ fontSize: 12, fontWeight: 400, color: "var(--muted)" }}>{detail}</span>}
              {count > 0 && (
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setOpen(!open)}
                  style={{ background: "none", border: 0, padding: 0, font: "inherit", textAlign: "left", cursor: "pointer", fontSize: 12, fontWeight: 400, color: "var(--muted)", textDecoration: "underline" }}
                >
                  {t(count === 1 ? "consHelpersOne" : "consHelpers", { n: count })}
                </button>
              )}
            </span>
          </span>
        </th>
        <td style={{ ...cell, textAlign: "right" }}>{thread.tokens === null ? UNKNOWN_TIME : formatTokens(thread.tokens)}</td>
        <td style={cell}>
          <SharePart thread={thread} color={color} />
        </td>
        <td style={{ ...cell, textAlign: "right", paddingRight: 0, fontWeight: 600 }}>{capText(thread.points, data.range, (n) => t("consPts", { n }))}</td>
      </tr>
      {open && <HelperRows thread={thread} />}
    </>
  );
}

interface TableProps {
  data: ConsumptionPageResponse;
  measure: Measure;
  rangeName: string;
}

/** Every thread of the range, the most tokens first, and a last row for all of them; the numbers behind the chart. */
export function ConsumptionTable({ data, measure, rangeName }: TableProps) {
  const { t } = useUsageView();
  const hasChat = data.threads.some((thread) => thread.kind === ThreadKind.Chat);
  const total = { fontWeight: 700 } as const;
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, fontVariantNumeric: "tabular-nums" }}>
        <caption style={{ textAlign: "left", fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)", padding: "4px 0 8px" }}>
          {t("consTableCaption", { range: rangeName })}
        </caption>
        <thead>
          <tr style={{ color: "var(--muted)" }}>
            <th scope="col" style={{ ...head, textAlign: "left", paddingLeft: 0 }}>{t("consColThread")}</th>
            <th scope="col" style={{ ...head, textAlign: "right" }}>{t("consColTokens")}</th>
            <th scope="col" style={{ ...head, textAlign: "right" }}>{t("consColShare")}</th>
            <th scope="col" style={{ ...head, textAlign: "right", paddingRight: 0, fontWeight: 600, color: "var(--text)" }}>{t("consColCap")}</th>
          </tr>
        </thead>
        <tbody>
          {data.threads.map((thread) => (
            <ThreadRow key={thread.key} thread={thread} data={data} measure={measure} />
          ))}
          <tr>
            <th scope="row" style={{ textAlign: "left", padding: "9px 12px 9px 0", ...total }}>{t("consAllThreads")}</th>
            <td style={{ textAlign: "right", padding: "9px 12px", ...total }}>{formatTokens(data.totals.tokens)}</td>
            <td style={{ textAlign: "right", padding: "9px 12px", ...total }}>{data.totals.tokens > 0 ? `${PERCENT}%` : UNKNOWN_TIME}</td>
            <td style={{ textAlign: "right", padding: "9px 0 9px 12px", ...total }}>{capText(data.totals.points, data.range, (n) => t("consPts", { n }))}</td>
          </tr>
        </tbody>
      </table>
      {hasChat && <p style={{ margin: "8px 0 0", fontSize: 12, color: "var(--muted)" }}>{t("consChatNote")}</p>}
    </div>
  );
}
