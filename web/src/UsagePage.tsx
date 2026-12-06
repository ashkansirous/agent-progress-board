import { useMemo, useState } from "react";
import type { UsagePageResponse } from "../../src/api/usageDto";
import { offsetForZone, UsageRange } from "../../src/domain/usage";
import { AgentKindCost } from "./AgentKindCost";
import type { Environment } from "./BoardPage";
import { CapCostSection } from "./CapCostSection";
import { CapLine } from "./CapLine";
import { AccountCaps, CapTiles, PhoneCapCard } from "./CapTiles";
import { Route } from "./route";
import { SourcesSection } from "./SourcesSection";
import { TaskCost } from "./TaskCost";
import { TokenChart } from "./TokenChart";
import { paletteVars } from "./theme";
import { AccountFilter, EnvironmentFilter, PlanPicker, RangeSwitch } from "./UsageControls";
import { UsageEmptyCard, UsageErrorCard, UsageLoadingCard } from "./UsageStates";
import { clockTime } from "./time";
import { viewerOffsetAt, viewerOffsetMinutes } from "./usageApi";
import type { UsageParams } from "./usageQuery";
import type { UsageControls } from "./usageState";
import { useUsageView, UsageViewProvider, type UsageView } from "./usageView";
import { useUsage } from "./useUsage";
import { useBoardSnapshot } from "./hooks";
import { ViewTabs } from "./ViewTabs";

interface HeaderProps {
  controls: UsageControls | null;
  params: UsageParams;
  shownPlan: string | null;
  /** False while accounts are side by side: the plan is each account's own, so one picker would change nothing. */
  planPickable: boolean;
  updatedAt: Date | null;
  onChange: (params: UsageParams) => void;
}

function UsageHeader({ controls, params, shownPlan, planPickable, updatedAt, onChange }: HeaderProps) {
  const { t, phone } = useUsageView();
  const subtitle = [t("usageSubtitle"), updatedAt ? t("usageUpdated", { time: clockTime(updatedAt) }) : null].filter(Boolean).join(" · ");
  const plan = !planPickable ? null : (
    <PlanPicker plans={controls?.plans ?? []} value={shownPlan} onChange={(value) => onChange({ ...params, plan: value })} />
  );
  const range = <RangeSwitch value={params.range} onChange={(value) => onChange({ ...params, range: value })} />;
  const environment = (
    <EnvironmentFilter
      environments={controls?.environments ?? []}
      value={params.environment}
      onChange={(value) => onChange({ ...params, environment: value })}
    />
  );
  const account = (
    <AccountFilter accounts={controls?.accounts ?? []} value={params.account ?? null} onChange={(value) => onChange({ ...params, account: value, plan: null })} />
  );
  if (phone) {
    return (
      <header className="header usage-header">
        <div className="usage-title-row">
          <h1>{t("usageTitle")}</h1>
          {plan}
        </div>
        {range}
        {account}
        {environment}
      </header>
    );
  }
  return (
    <header className="header usage-header">
      <div className="header-text">
        <h1>{t("usageTitle")}</h1>
        <p className="subtitle">{subtitle}</p>
      </div>
      <div className="usage-controls">
        {range}
        {account}
        {environment}
        {plan}
      </div>
    </header>
  );
}

/** Nothing to draw: no tokens and no cap reading, accepted or dropped, in the range. */
function hasNothing(data: UsagePageResponse): boolean {
  const lines = [data.cap.weekly, data.cap.short, ...data.account_caps.flatMap((a) => [a.weekly, a.short])];
  const readings = lines.some((line) => line.windows.length > 0 || line.dropped.length > 0);
  return data.totals_by_token_kind.total === 0 && !readings;
}

function Sections({ data }: { data: UsagePageResponse }) {
  const { phone, t } = useUsageView();
  // Several accounts side by side: each has its own tiles; the cap line and the estimate belong to one account.
  const sideBySide = data.cap_scope === "pick_account";
  return (
    <>
      {sideBySide ? <AccountCaps data={data} /> : phone ? <PhoneCapCard data={data} /> : <CapTiles data={data} />}
      {sideBySide ? <p className="cap-note">{t("accountPickForCost")}</p> : <CapLine data={data} />}
      <TokenChart data={data} />
      {!sideBySide && <CapCostSection data={data} />}
      <SourcesSection data={data} />
      <div className="cost-row">
        <TaskCost data={data} />
        <AgentKindCost data={data} />
      </div>
    </>
  );
}

interface BodyProps {
  state: ReturnType<typeof useUsage>["state"];
  retry: () => void;
}

function Body({ state, retry }: BodyProps) {
  if (state.data) return hasNothing(state.data) ? <UsageEmptyCard /> : <Sections data={state.data} />;
  if (state.slow) return <UsageLoadingCard />;
  if (state.error) return <UsageErrorCard status={state.error.status} onRetry={retry} />;
  return null;
}

/** The usage view: header and filters, the cap tiles, the cap line, tokens per day and cost per task. */
export function UsagePage({ env }: { env: Environment }) {
  const [params, setParams] = useState<UsageParams>({ range: UsageRange.Window, plan: null, environment: null, account: null });
  const { state, retry } = useUsage(params);
  // The tab bar's Active work count comes from the shared board's last answer (read once, never polled from here); a failed read just leaves the pill out.
  const activeCount = useBoardSnapshot().data?.working_count;
  const answered = state.data !== null;
  const zone = state.data?.time_zone ?? null;
  const fixedMinutes = state.data?.utc_offset_minutes ?? viewerOffsetMinutes();
  const view: UsageView = useMemo(
    () => {
      // The zone the Worker bucketed by, so the bars and every label agree; before the first answer, the viewer's own.
      const offsetAt = answered ? offsetForZone(zone, fixedMinutes) : viewerOffsetAt(fixedMinutes);
      return { t: env.t, phone: env.phone, scheme: env.scheme, locale: env.locale, offsetAt };
    },
    [env, answered, zone, fixedMinutes],
  );
  return (
    <UsageViewProvider value={view}>
      <div className={env.phone ? "app phone" : "app"} style={paletteVars(state.controls, env.scheme)}>
        <div className="page usage-page">
          {/* The same bar at the top on every page and both layouts (the PhoneV2 and ActiveV3Phone mocks). */}
          <ViewTabs current={Route.Usage} t={env.t} activeCount={activeCount} />
          <UsageHeader
            controls={state.controls}
            params={params}
            shownPlan={params.plan ?? state.data?.plan ?? null}
            planPickable={state.data?.cap_scope !== "pick_account"}
            updatedAt={state.updatedAt}
            onChange={setParams}
          />
          <div className="usage-body" aria-busy={state.loading}>
            <Body state={state} retry={retry} />
          </div>
        </div>
      </div>
    </UsageViewProvider>
  );
}
