import { CheckCircleIcon, UsageIcon, WarningIcon } from "./icons";
import type { StringKey } from "./strings";
import { useUsageView } from "./usageView";
import { useView } from "./view";

const REASON_KEYS: Record<number, StringKey> = {
  401: "reason401",
  403: "reason403",
  404: "reason404",
  500: "reason500",
  502: "reason502",
  503: "reason503",
  504: "reason504",
};

/** One skeleton project: a title bar and two tiles side by side (StatesV2). */
function SkeletonBlock() {
  return (
    <div className="skeleton-block" aria-hidden="true">
      <div className="skeleton skeleton-title" />
      <div className="skeleton-pair">
        <div className="skeleton skeleton-tile" />
        <div className="skeleton skeleton-tile" />
      </div>
    </div>
  );
}

/** A bar for the question area, two skeleton projects and "Loading the board…"; shown only after the 500 ms wait. */
export function LoadingCard() {
  const { t } = useView();
  return (
    <section className="state-card" role="status" aria-label={t("loading")}>
      <div className="skeleton skeleton-strip" aria-hidden="true" />
      <SkeletonBlock />
      <SkeletonBlock />
      <p className="state-note">{t("loading")}</p>
    </section>
  );
}

export function EmptyCard() {
  const { t } = useView();
  return (
    <section className="state-card state-center">
      <CheckCircleIcon size={44} stroke="var(--success)" strokeWidth={1.6} />
      <p className="state-title">{t("emptyTitle")}</p>
      <p className="state-body state-body-wide">{t("emptyBody")}</p>
    </section>
  );
}

/** The Consumption page's states (ConsumptionStates mock). That page's view context is the usage one: words, layout, colour scheme and clock. */
const CONSUMPTION_TILES = 2;

/** Two tile blocks, a chart block and a table block, then "Loading consumption…"; shown only after the 500 ms wait. */
export function ConsumptionLoadingCard() {
  const { t } = useUsageView();
  return (
    <section className="state-card" role="status" aria-label={t("consLoading")}>
      <div className="usage-skeleton-tiles" style={{ gridTemplateColumns: `repeat(${CONSUMPTION_TILES}, minmax(0, 1fr))` }} aria-hidden="true">
        {Array.from({ length: CONSUMPTION_TILES }, (_, i) => (
          <div key={i} className="skeleton skeleton-usage-tile" />
        ))}
      </div>
      <div className="skeleton skeleton-usage-wide" aria-hidden="true" />
      <div className="skeleton skeleton-usage-short" aria-hidden="true" />
      <p className="state-note">{t("consLoading")}</p>
    </section>
  );
}

export function ConsumptionEmptyCard({ rangeName }: { rangeName: string }) {
  const { t } = useUsageView();
  return (
    <section className="state-card state-center">
      <UsageIcon size={44} stroke="var(--muted)" strokeWidth={1.6} />
      <p className="state-title">{t("consEmptyTitle")}</p>
      <p className="state-body state-body-wide">{t("consEmptyBody", { range: rangeName })}</p>
    </section>
  );
}

function useConsumptionFailedBody(status: number | null): string {
  const { t } = useUsageView();
  const reason = t(REASON_KEYS[status ?? 0] ?? "reasonOther");
  return status === null ? t("consFailedNetwork") : t("consFailedApi", { code: status, reason });
}

/** A refresh failed while the last answer is still on screen: the error card's title and text in a short alert above the old numbers. */
export function ConsumptionStaleNote({ status, onRetry }: { status: number | null; onRetry: () => void }) {
  const { t } = useUsageView();
  const body = useConsumptionFailedBody(status);
  return (
    <section className="state-card" role="alert" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: "6px 12px", padding: "10px 14px" }}>
      <WarningIcon size={18} stroke="var(--danger)" strokeWidth={1.6} />
      <span className="state-title" style={{ fontSize: 14 }}>
        {t("consFailedTitle")}
      </span>
      <span className="state-body">{body}</span>
      <button type="button" className="retry" onClick={onRetry}>
        {t("retry")}
      </button>
    </section>
  );
}

export function ConsumptionErrorCard({ status, onRetry }: { status: number | null; onRetry: () => void }) {
  const { t } = useUsageView();
  const body = useConsumptionFailedBody(status);
  return (
    <section className="state-card state-center" role="alert">
      <WarningIcon size={44} stroke="var(--danger)" strokeWidth={1.6} />
      <p className="state-title">{t("consFailedTitle")}</p>
      <p className="state-body state-body-wide">{body}</p>
      <button type="button" className="retry" onClick={onRetry}>
        {t("retry")}
      </button>
    </section>
  );
}

export function ErrorCard({ status, onRetry }: { status: number | null; onRetry: () => void }) {
  const { t } = useView();
  const reason = t(REASON_KEYS[status ?? 0] ?? "reasonOther");
  const body = status === null ? t("failedNetwork") : t("failedApi", { code: status, reason });
  return (
    <section className="state-card state-center" role="alert">
      <WarningIcon size={44} stroke="var(--danger)" strokeWidth={1.6} />
      <p className="state-title">{t("failedTitle")}</p>
      <p className="state-body state-body-wide">{body}</p>
      <button type="button" className="retry" onClick={onRetry}>
        {t("retry")}
      </button>
    </section>
  );
}
