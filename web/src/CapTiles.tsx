import type { CapLineDto, UsageResponse } from "../../src/api/usageDto";
import { shareText } from "./capCostFormat";
import { clockAt, longReset, percentText, timeUntil, weekdayClock } from "./usageFormat";
import { useUsageView, type UsageView } from "./usageView";

const MAX_PERCENT = 100;
const NO_VALUE = "–";

interface TileProps {
  label: string;
  percent: number | null;
  note: string;
  /** Text shown instead of the percent (the unexplained share), with no bar. */
  valueText?: string;
}

function CapTile({ label, percent, note, valueText }: TileProps) {
  const width = Math.min(MAX_PERCENT, Math.max(0, percent ?? 0));
  const shown = valueText ?? (percent === null ? NO_VALUE : percentText(percent));
  return (
    <div className="cap-tile">
      <span className="cap-label">{label}</span>
      <span className="cap-value">{shown}</span>
      {valueText === undefined && (
        <span className="cap-bar" aria-hidden="true">
          <span style={{ width: `${width}%` }} />
        </span>
      )}
      <span className="cap-note">{note}</span>
    </div>
  );
}

/** The third tile: the share of the cap's growth no report explains (Slice 9); none while the estimate is not ready. */
function UnexplainedTile({ data }: { data: UsageResponse }) {
  const { t, locale } = useUsageView();
  const unexplained = data.cap_cost.unexplained;
  if (!unexplained) return null;
  const points = (n: number) => new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n);
  return (
    <CapTile
      label={t("unexplainedLabel")}
      percent={null}
      valueText={shareText(unexplained.share)}
      note={t("unexplainedNote", { a: points(unexplained.points), b: points(unexplained.growth_points) })}
    />
  );
}

function weeklyNote(line: CapLineDto, view: UsageView): string {
  const { t, locale, offsetAt } = view;
  const latest = line.latest;
  if (!latest) return t("noReading");
  const resets = latest.reset_at ? t("resetsAt", { when: longReset(locale, latest.reset_at, offsetAt) }) : null;
  return [resets, t("readingTaken", { time: clockAt(latest.taken_at, offsetAt) })].filter(Boolean).join(" · ");
}

function shortNote(line: CapLineDto, serverTime: string, view: UsageView): string {
  const { t, locale, offsetAt } = view;
  const latest = line.latest;
  if (!latest?.reset_at) return latest ? t("readingTaken", { time: clockAt(latest.taken_at, offsetAt) }) : "";
  const left = timeUntil(latest.reset_at, serverTime);
  if (left) return t("resetsIn", { h: left.hours, m: left.minutes });
  return t("resetsAt", { when: longReset(locale, latest.reset_at, offsetAt) });
}

/** The weekly tile, and the shorter-window tile when a shorter window was reported. */
export function CapTiles({ data }: { data: UsageResponse }) {
  const view = useUsageView();
  const { t } = view;
  const short = data.cap.short.latest;
  return (
    <section className="cap-tiles" aria-label={t("capSection")}>
      <CapTile label={t("capWeekly")} percent={data.cap.weekly.latest?.percent ?? null} note={weeklyNote(data.cap.weekly, view)} />
      {short && <CapTile label={t("capShort")} percent={short.percent} note={shortNote(data.cap.short, data.server_time, view)} />}
      <UnexplainedTile data={data} />
    </section>
  );
}

/** Slice 86: every account's own tiles side by side, then the combined room left per window (a sum of what each account has left, never one blended percentage). */
export function AccountCaps({ data }: { data: UsageResponse }) {
  const view = useUsageView();
  const { t, locale, offsetAt } = view;
  const tiles = data.account_caps.flatMap((cap) => {
    const label = (window: string) => t("accountTileLabel", { account: cap.account, plan: cap.plan ?? NO_VALUE, window });
    return [
      <CapTile key={`${cap.account}-weekly`} label={label(t("capWeekly"))} percent={cap.weekly.latest?.percent ?? null} note={weeklyNote(cap.weekly, view)} />,
      ...(cap.short.latest ? [<CapTile key={`${cap.account}-short`} label={label(t("capShort"))} percent={cap.short.latest.percent} note={shortNote(cap.short, data.server_time, view)} />] : []),
    ];
  });
  const rooms = data.room_left.map((room) => {
    const note = room.accounts
      .map((row) => {
        const base = t("accountRoomLeftNote", { account: row.account, plan: row.plan, pct: percentText(row.left_percent) });
        return row.reset_at ? `${base} · ${t("resetsAt", { when: longReset(locale, row.reset_at, offsetAt) })}` : base;
      })
      .join("; ");
    return <CapTile key={`room-${room.window}`} label={t("accountRoomLeft", { window: room.window })} percent={null} valueText={percentText(room.room_left_percent)} note={note} />;
  });
  return (
    <section className="cap-tiles" aria-label={t("capSection")}>
      {tiles}
      {rooms}
    </section>
  );
}

/** The phone's one card: the weekly value and, in its line, the reset and the shorter window. */
export function PhoneCapCard({ data }: { data: UsageResponse }) {
  const { t, locale, offsetAt } = useUsageView();
  const weekly = data.cap.weekly.latest;
  const short = data.cap.short.latest;
  const parts = [
    weekly?.reset_at ? t("resetsAt", { when: weekdayClock(locale, weekly.reset_at, offsetAt) }) : null,
    short ? t("shorterWindow", { pct: percentText(short.percent) }) : null,
    data.cap_cost.unexplained ? t("unexplainedPhone", { pct: shareText(data.cap_cost.unexplained.share) }) : null,
  ].filter(Boolean);
  const note = parts.length > 0 ? parts.join(" · ") : t("noReading");
  return (
    <section className="cap-tiles" aria-label={t("capSection")}>
      <CapTile label={t("capWeekly")} percent={weekly?.percent ?? null} note={note} />
    </section>
  );
}
