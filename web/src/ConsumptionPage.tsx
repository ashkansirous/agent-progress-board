import { useCallback, useMemo, useState } from "react";
import { type ConsumptionPageResponse, Measure } from "../../src/api/consumptionDto";
import { offsetForZone, UsageRange } from "../../src/domain/usage";
import type { Environment } from "./BoardPage";
import { ConsumptionChart, formatPoints, formatTokens } from "./ConsumptionChart";
import { capText, ConsumptionTable } from "./ConsumptionTable";
import { withSuggestions } from "../../src/domain/forecast";
import { ForecastCard } from "./ForecastCard";
import { useBoardSnapshot } from "./hooks";
import { ImpactTile } from "./ImpactTile";
import { Route } from "./route";
import { SuggestionDrawer } from "./SuggestionDrawer";
import { SuggestionsColumn, tickedSavings } from "./SuggestionsColumn";
import { ConsumptionEmptyCard, ConsumptionErrorCard, ConsumptionLoadingCard, ConsumptionStaleNote } from "./StatePanels";
import type { StringKey } from "./strings";
import { paletteVars } from "./theme";
import { clockTime, UNKNOWN_TIME } from "./time";
import { clockAt, dayText, shifted } from "./usageFormat";
import { viewerOffsetAt, viewerOffsetMinutes } from "./usageApi";
import { AccountFilter, Segmented } from "./UsageControls";
import { UsageViewProvider, useUsageView, type UsageView } from "./usageView";
import { useConsumption } from "./useConsumption";
import { ViewTabs } from "./ViewTabs";

const PERCENT = 100;

const RANGE_LABELS: Record<UsageRange, StringKey> = {
  [UsageRange.Day]: "consRangeDay",
  [UsageRange.Window]: "consRangeWeek",
  [UsageRange.Month]: "consRangeMonth",
};

const RANGE_NAMES: Record<UsageRange, StringKey> = {
  [UsageRange.Day]: "consNameDay",
  [UsageRange.Window]: "consNameWeek",
  [UsageRange.Month]: "consNameMonth",
};

const card = { background: "var(--card)", border: "1px solid var(--hairline)", borderRadius: 14 } as const;

/** "Tue 24 08:00" in the viewer's time. */
function dateClock(iso: string, view: UsageView): string {
  return `${dayText(view.locale, shifted(iso, view.offsetAt))} ${clockAt(iso, view.offsetAt)}`;
}

/** "Thu 29 Oct" in the viewer's time. */
function dateMonth(iso: string, view: UsageView): string {
  const date = shifted(iso, view.offsetAt);
  return `${dayText(view.locale, date)} ${new Intl.DateTimeFormat(view.locale, { month: "short", timeZone: "UTC" }).format(date)}`;
}

/** The header's span: from the range start to now, naming the window's reset for this week; whole dates over 30 days. */
function spanText(data: ConsumptionPageResponse, view: UsageView): string {
  const { t } = view;
  if (data.range === UsageRange.Month) return t("consSpanDates", { from: dateMonth(data.from, view), to: dateMonth(data.server_time, view) });
  const from = dateClock(data.from, view);
  if (data.range === UsageRange.Window && data.window_resets_at !== null) {
    return t("consSpanSinceReset", { from, reset: `${dateMonth(data.window_resets_at, view)}, ${clockAt(data.window_resets_at, view.offsetAt)}` });
  }
  return t("consSpanSince", { from });
}

interface HeaderProps {
  range: UsageRange;
  onRange: (range: UsageRange) => void;
  data: ConsumptionPageResponse | null;
  updatedAt: Date | null;
  onAccount: (account: string | null) => void;
}

function ConsumptionHeader({ range, onRange, data, updatedAt, onAccount }: HeaderProps) {
  const view = useUsageView();
  const { t, phone } = view;
  const subtitle = [t("consSubtitle"), data ? spanText(data, view) : null, updatedAt ? t("usageUpdated", { time: clockTime(updatedAt) }) : null].filter(Boolean).join(" · ");
  const choices = Object.values(UsageRange).map((value) => ({ value, label: t(RANGE_LABELS[value]) }));
  const switcher = <Segmented label={t("rangeLabel")} choices={choices} value={range} onChange={onRange} />;
  // One account at a time: the Worker's pick (the newest reporting) is shown pressed until another is chosen.
  const account = <AccountFilter withAll={false} accounts={data?.accounts ?? []} value={data?.account ?? null} onChange={onAccount} />;
  if (phone) {
    return (
      <header className="header usage-header">
        <h1>{t("consTitle")}</h1>
        {switcher}
        {account}
      </header>
    );
  }
  return (
    <header className="header usage-header">
      <div className="header-text">
        <h1>{t("consTitle")}</h1>
        <p className="subtitle">{subtitle}</p>
      </div>
      <div className="usage-controls">
        {switcher}
        {account}
      </div>
    </header>
  );
}

interface TileProps {
  label: string;
  value: string;
  note: string;
  big: boolean;
}

function Tile({ label, value, note, big }: TileProps) {
  return (
    <div style={{ ...card, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 4 }}>
      <span style={{ fontSize: 13, color: "var(--muted)" }}>{label}</span>
      <span style={{ fontSize: big ? 32 : 20, fontWeight: 700, letterSpacing: big ? "-0.02em" : undefined, lineHeight: big ? 1.1 : 1.25, fontVariantNumeric: "tabular-nums" }}>{value}</span>
      <span style={{ fontSize: 13, color: "var(--sub)" }}>{note}</span>
    </div>
  );
}

/** The biggest thread by points of the cap, chats included, once every thread's points are known; else the most tokens (agents only: a chat has none). */
function biggestThread(data: ConsumptionPageResponse): ConsumptionPageResponse["threads"][number] | undefined {
  const known = data.threads.every((thread) => thread.points !== null);
  if (!data.points_ready || !known) return data.threads.find((thread) => thread.tokens !== null) ?? data.threads[0];
  return data.threads.reduce((best, thread) => ((thread.points ?? 0) > (best.points ?? 0) ? thread : best));
}

/** "Used in this range", "Biggest user" and, on the day and week ranges once a fix has an hour of data, the impact of the newest fix (Slice 69). */
function Totals({ data, measure }: { data: ConsumptionPageResponse; measure: Measure }) {
  const { t } = useUsageView();
  const month = data.range === UsageRange.Month;
  const points = data.totals.points;
  const pts = (n: number) => t("consPts", { n });
  const capName = t(data.range === UsageRange.Window ? "consCapThisWeek" : "consCapWeekly");
  const pointsLine = month
    ? t(data.weekly_windows === 1 ? "consPointsLineMonthOne" : "consPointsLineMonth", { points: points === null ? UNKNOWN_TIME : Math.round(points), windows: data.weekly_windows })
    : t("consPointsLine", { points: points === null ? UNKNOWN_TIME : formatPoints(points), cap: capName });
  const top = biggestThread(data);
  const topNote =
    top === undefined
      ? ""
      : top.tokens === null
        ? t("consBiggestLineChat", { points: capText(top.points, data.range, pts) })
        : t(month ? "consBiggestLineMonth" : "consBiggestLine", {
            tokens: formatTokens(top.tokens),
            share: `${Math.round((top.share ?? 0) * PERCENT)}%`,
            points: month ? (top.points === null ? UNKNOWN_TIME : Math.round(top.points)) : capText(top.points, data.range, pts),
          });
  return (
    <section aria-label={t("consTotalsLabel")} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
      <Tile label={t("consUsedTile")} value={formatTokens(data.totals.tokens)} note={pointsLine} big />
      <Tile label={t("consBiggestTile")} value={top?.name ?? ""} note={topNote} big={false} />
      {data.impact !== null && !month && <ImpactTile impact={data.impact} measure={measure} />}
    </section>
  );
}

interface ThreadsCardProps {
  data: ConsumptionPageResponse;
  measure: Measure;
  onMeasure: (measure: Measure) => void;
}

function ThreadsCard({ data, measure, onMeasure }: ThreadsCardProps) {
  const { t, phone } = useUsageView();
  const rangeName = t(RANGE_NAMES[data.range]);
  const unit = t(measure === Measure.Points ? "consUnitPoints" : "consUnitTokens", { bucket: t(bucketKey(data)) });
  const choices = [
    { value: Measure.Points, label: t("consMeasurePoints") },
    { value: Measure.Tokens, label: t("consMeasureTokens") },
  ];
  return (
    <section aria-labelledby="consumption-line-h" style={{ ...card, padding: phone ? "14px" : "18px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px 16px" }}>
        <h2 id="consumption-line-h" style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
          {t("consChartTitle")}
        </h2>
        <span style={{ fontSize: 13, color: "var(--muted)" }}>{unit}</span>
        <div style={{ marginLeft: "auto" }}>
          <Segmented small label={t("consMeasureLabel")} choices={choices} value={measure} onChange={onMeasure} />
        </div>
      </div>
      <ConsumptionChart data={data} measure={measure} rangeName={rangeName} />
      <ConsumptionTable data={data} measure={measure} rangeName={rangeName} />
    </section>
  );
}

const BUCKET_KEYS = { hour: "consBucketHour", six_hours: "consBucketSixHours", day: "consBucketDay" } as const;

function bucketKey(data: ConsumptionPageResponse): StringKey {
  return BUCKET_KEYS[data.bucket_unit];
}

/** What the page remembers about the suggestions: which are ticked for the forecast (page state only, never stored) and which one's details are open. */
export interface SuggestionState {
  ticked: ReadonlySet<string>;
  onToggle: (findingKey: string) => void;
  onOpen: (findingKey: string) => void;
}

/** The current week's forecast beside the optimiser's suggestions, whatever the range (Slice 71, 72). */
function WeekRow({ data, picks }: { data: ConsumptionPageResponse; picks: SuggestionState }) {
  const { t } = useUsageView();
  const { forecast, suggestions } = data;
  const withThem = forecast === null ? null : withSuggestions(forecast, tickedSavings(suggestions, picks.ticked));
  const canTick = forecast !== null && forecast.ready && forecast.pace !== null;
  return (
    <section aria-label={t("sugTitle")} style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
      {forecast !== null && (
        <div style={{ flex: "999 1 560px", minWidth: 0 }}>
          <ForecastCard forecast={forecast} nowAt={data.server_time} ticked={withThem} />
        </div>
      )}
      <SuggestionsColumn suggestions={suggestions} ticked={picks.ticked} canTick={canTick} onToggle={picks.onToggle} onOpen={picks.onOpen} />
    </section>
  );
}

interface BodyProps {
  state: ReturnType<typeof useConsumption>["state"];
  range: UsageRange;
  retry: () => void;
  measure: Measure;
  onMeasure: (measure: Measure) => void;
  picks: SuggestionState;
}

function Body({ state, range, retry, measure, onMeasure, picks }: BodyProps) {
  const { t } = useUsageView();
  if (state.data) {
    // The forecast is the current week, whatever the range: it stays below the empty card too (Slice 71, Decision 5); the suggestions sit beside it.
    const week = <WeekRow data={state.data} picks={picks} />;
    if (state.data.threads.length === 0) {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <ConsumptionEmptyCard rangeName={t(RANGE_NAMES[range])} />
          {week}
        </div>
      );
    }
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        {state.error && <ConsumptionStaleNote status={state.error.status} onRetry={retry} />}
        <Totals data={state.data} measure={measure} />
        <ThreadsCard data={state.data} measure={measure} onMeasure={onMeasure} />
        {week}
      </div>
    );
  }
  if (state.slow) return <ConsumptionLoadingCard />;
  if (state.error) return <ConsumptionErrorCard status={state.error.status} onRetry={retry} />;
  return null;
}

/** The Consumption view: what each thread used in a chosen range, as a chart over time and a table (Slice 68). */
export function ConsumptionPage({ env }: { env: Environment }) {
  const [range, setRange] = useState<UsageRange>(UsageRange.Window);
  const [measure, setMeasure] = useState<Measure>(Measure.Points);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [account, setAccount] = useState<string | null>(null);
  const { state, retry } = useConsumption(range, account);
  const onToggle = useCallback((key: string) => setTicked((was) => (was.has(key) ? new Set([...was].filter((k) => k !== key)) : new Set([...was, key]))), []);
  const onOpen = useCallback((key: string) => setOpen(key), []);
  const onClose = useCallback(() => setOpen(null), []);
  const listed = state.data?.suggestions;
  const [seen, setSeen] = useState(listed);
  if (listed !== seen) {
    // A suggestion that leaves the list takes its open drawer and its tick with it, so it does not come back on its own (adjusted in render, on a new list only).
    // An empty list is not pruned: a failed suggestions read gives `[]` (Slice 70 Decision 10), and one transient error must not wipe the ticks; they return with their keys.
    setSeen(listed);
    if (listed !== undefined && listed.length > 0) {
      const keys = new Set(listed.map((suggestion) => suggestion.finding_key));
      if (open !== null && !keys.has(open)) setOpen(null);
      if ([...ticked].some((key) => !keys.has(key))) setTicked(new Set([...ticked].filter((key) => keys.has(key))));
    }
  }
  const picks: SuggestionState = { ticked, onToggle, onOpen };
  const opened = state.data?.suggestions.find((suggestion) => suggestion.finding_key === open) ?? null;
  const activeCount = useBoardSnapshot().data?.working_count;
  const answered = state.data !== null;
  const zone = state.data?.time_zone ?? null;
  const fixedMinutes = state.data?.utc_offset_minutes ?? viewerOffsetMinutes();
  const view: UsageView = useMemo(
    () => ({ t: env.t, phone: env.phone, scheme: env.scheme, locale: env.locale, offsetAt: answered ? offsetForZone(zone, fixedMinutes) : viewerOffsetAt(fixedMinutes) }),
    [env, answered, zone, fixedMinutes],
  );
  return (
    <UsageViewProvider value={view}>
      <div className={env.phone ? "app phone" : "app"} style={paletteVars(state.palettes ? { palettes: state.palettes } : null, env.scheme)}>
        <div className="page usage-page" inert={opened !== null ? true : undefined}>
          <ViewTabs current={Route.Consumption} t={env.t} activeCount={activeCount} />
          <ConsumptionHeader range={range} onRange={setRange} data={state.data} updatedAt={state.updatedAt} onAccount={setAccount} />
          <div className="usage-body" aria-busy={state.loading}>
            <Body state={state} range={range} retry={retry} measure={measure} onMeasure={setMeasure} picks={picks} />
          </div>
        </div>
        {opened !== null && <SuggestionDrawer suggestion={opened} onClose={onClose} />}
      </div>
    </UsageViewProvider>
  );
}
