import type { SuggestionDto } from "../../src/api/consumptionDto";
import type { SuggestionEvidence } from "../../src/domain/suggestions";
import { formatTokens } from "./ConsumptionChart";
import { useDialogFocus } from "./Detail";
import { CloseIcon } from "./icons";
import { appliedLines, basisLine, detectorName, saveLine } from "./SuggestionsColumn";
import { useUsageView, type UsageView } from "./usageView";

const SECONDS_PER_MINUTE = 60;

const heading = { margin: 0, fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)" } as const;

/** One run of the evidence: its card key, step, time and tokens, whichever of them the report carried. */
export function evidenceLine(row: SuggestionEvidence, view: UsageView): string {
  const minutes = row.seconds === null ? null : view.t("sugMinutes", { n: Math.round(row.seconds / SECONDS_PER_MINUTE) });
  return [row.item_key, row.label, minutes, row.tokens === null ? null : view.t("sugEvidenceTokens", { n: formatTokens(row.tokens) })].filter((part) => part !== null && part !== "").join(" · ");
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <h3 style={heading}>{title}</h3>
      {children}
    </div>
  );
}

/** The saving box: the saving (or, once applied, predicted against measured) and the basis. */
function SavingBox({ suggestion, view }: { suggestion: SuggestionDto; view: UsageView }) {
  const lines = appliedLines(suggestion, view);
  const applied = lines !== null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, background: applied ? "var(--goodBg)" : "var(--findBg)", border: `1px solid ${applied ? "var(--goodBd)" : "var(--findBd)"}`, borderRadius: 10, padding: "12px 14px" }}>
      <span style={{ fontSize: 14, fontWeight: 700, color: applied ? "var(--doneFg)" : "var(--findFg)" }}>{saveLine(suggestion, view)}</span>
      <span style={{ fontSize: 13, color: "var(--sub)" }}>{basisLine(suggestion, view)}</span>
      {lines !== null && <span style={{ fontSize: 13, color: "var(--sub)" }}>{`${lines.predicted}. ${lines.measured}`}</span>}
    </div>
  );
}

/**
 * One suggestion's details (Slice 72): a side panel over the page on desktop, a sheet on the phone, closing on Escape, the
 * scrim or the close button, with the focus kept as the board's own drawer does (`useDialogFocus`). Nothing in it changes anything.
 */
export function SuggestionDrawer({ suggestion, onClose }: { suggestion: SuggestionDto; onClose: () => void }) {
  const view = useUsageView();
  const { t, phone } = view;
  const closeRef = useDialogFocus(onClose);
  return (
    <div className="overlay">
      <button type="button" className="scrim" aria-label={t("sugCloseDetails")} onClick={onClose} style={{ border: 0, cursor: "pointer" }} tabIndex={-1} />
      <aside className={phone ? "panel sheet" : "panel"} role="dialog" aria-modal="true" aria-label={t("sugDetailsLabel")} data-testid="suggestion-drawer">
        {phone && <div className="grab" aria-hidden="true" />}
        <div className="detail-top">
          <span style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", padding: "3px 10px", borderRadius: 999, background: "var(--findBg)", color: "var(--findFg)" }}>{detectorName(view, suggestion.detector)}</span>
          <span style={{ fontSize: 12, color: "var(--muted)" }}>{suggestion.process}</span>
          <button type="button" className="icon-button close-button" aria-label={t("close")} onClick={onClose} ref={closeRef}>
            <CloseIcon size={16} stroke="currentColor" />
          </button>
        </div>
        <h2 style={{ margin: 0, fontSize: 21, fontWeight: 700, lineHeight: 1.3 }}>{suggestion.title}</h2>
        <SavingBox suggestion={suggestion} view={view} />
        <Section title={t("sugProposed")}>
          <p style={{ margin: 0 }}>{suggestion.proposal}</p>
        </Section>
        <Section title={t("sugHow")}>
          <p style={{ margin: 0, fontSize: 13, color: "var(--sub)" }}>{t("sugHowText")}</p>
        </Section>
        <Section title={t("sugEvidence", { n: suggestion.runs })}>
          {suggestion.evidence.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: "var(--sub)" }}>{t("sugEvidenceNone")}</p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
              {suggestion.evidence.map((row, index) => (
                // The report's own order is kept; two runs can read alike, so the place is part of the key.
                <li key={`${index}|${row.item_key}|${row.label ?? ""}`}>{evidenceLine(row, view)}</li>
              ))}
            </ul>
          )}
        </Section>
        <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>{t("sugDrawerFooter")}</p>
      </aside>
    </div>
  );
}
