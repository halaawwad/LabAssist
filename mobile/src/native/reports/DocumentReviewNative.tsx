import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { ChevronDown, ChevronUp } from "lucide-react-native";
import { TouchTarget } from "@/components/TouchTarget";
import { AppText, Button } from "@/components";
import { Disclosure } from "@/components/Disclosure";
import { kit, useCopy } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";
import type {
  DocumentReviewFinding,
  DocumentReviewKind,
  DocumentReviewState,
  ReviewSlideScene,
} from "../../../../shared/contracts/learning-hub";
import {
  ALIGNMENT,
  REVIEW_CATEGORY,
  documentReviewApi,
  findingLocation,
  reviewError,
  reviewText,
  reviewDirection,
  reviewTextParts,
  reviewParagraphs,
  sortedFindings,
} from "../../../../shared/learning-hub/review";

const request = <T,>(path: string, method?: string, body?: unknown) =>
  authClient.authorizedRequest<T>(path, method, body);

/**
 * Sprint 8 Batch 5 (mobile parity): on-demand, reviewer-only AI feedback in a collapsible panel inside the existing
 * editor. Reads the saved draft's review only; it never edits the document.
 */
export function DocumentReviewNative({
  projectId,
  kind,
  dirty = false,
  scenes,
  locate,
  onNavigate,
}: {
  projectId: string;
  kind: DocumentReviewKind;
  locate?: (finding: DocumentReviewFinding, stale: boolean) => string | null;
  onNavigate?: (finding: DocumentReviewFinding, stale: boolean) => void;
  /** The editor has unsaved changes: the review would not include them. */
  dirty?: boolean;
  scenes?: () => ReviewSlideScene[];
}) {
  // Same language source as the host editors (useCopy), so the panel follows their language switch.
  const ar = useCopy()("en", "ar") === "ar";
  const t = (key: Parameters<typeof reviewText>[0], vars?: Record<string, string | number>) =>
    reviewText(key, false, vars);
  const api = useMemo(() => documentReviewApi(request, projectId, kind), [projectId, kind]);
  const [state, setState] = useState<DocumentReviewState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  useEffect(() => {
    let active = true;
    api
      .state()
      .then((value) => active && setState(value))
      .catch((e) => active && setError(reviewError(e, false)));
    return () => {
      active = false;
    };
  }, [api, ar]);

  const run = async () => {
    if (!state) return;
    setBusy(true);
    setError("");
    try {
      const fresh = await api.state();
      if (fresh.documentRevision === null) throw { status: 409 };
      const review = await api.run({
        expectedRevision: fresh.documentRevision,
        language: ar ? "ar" : "en",
        ...(scenes ? { scenes: scenes() } : {}),
      });
      setState({ ...fresh, review });
    } catch (e) {
      setError(reviewError(e, false));
    } finally {
      setBusy(false);
    }
  };
  const review = state?.review ?? null;
  const groups = (["HIGH", "MEDIUM", "LOW"] as const).map((severity) => ({
    severity, findings: sortedFindings(review?.findings ?? []).filter((f) => f.severity === severity),
  }));
  const styles = {
    HIGH: { backgroundColor: "#fbf2f1", borderColor: "#e8c7c7", accent: "#bd5d60" },
    MEDIUM: { backgroundColor: "#fbf7ec", borderColor: "#ead7b3", accent: "#b98135" },
    LOW: { backgroundColor: "#f2f6f8", borderColor: "#cfdae3", accent: "#68839b" },
  };
  return (
    <Disclosure title={t("title")}>
      <View style={[kit.stack, { direction: "ltr", minWidth: 0 }]} testID="ai-review-panel">
        <AppText language="en" variant="caption" tone="muted">
          {t("intro")}
        </AppText>
        {state && !state.workspace && (
          <AppText language="en" variant="caption" tone="muted">
            {t("noWorkspace")}
          </AppText>
        )}
        {state && !state.ai?.available && (
          <AppText language="en" tone="muted">{t("unavailable")}</AppText>
        )}
        <AppText language="en" variant="caption" tone={dirty ? "danger" : "muted"}>
          {t("unsaved")}
        </AppText>
        <Button
          title={busy ? t("running") : review ? t("rerun") : t("run")}
          variant="soft"
          loading={busy}
          disabled={busy || !state?.ai?.available}
          onPress={() => void run()}
        />
        {!!error && (
          <AppText language="en" tone="danger" accessibilityRole="alert">
            {error}
          </AppText>
        )}
        {!review && state && !error && <AppText language="en" tone="muted">{t("none")}</AppText>}
        {review && (
          <View style={kit.stack}>
            {review.stale && <AppText language="en" tone="danger">{t("stale")}</AppText>}
            <View testID="ai-review-summary" style={{ gap: 8, padding: 14, borderWidth: 1, borderColor: "#dce3db", borderRadius: 12, backgroundColor: "#f8faf7" }}>
              <AppText language="en" weight="bold">{t("summary")} · {t("findings")}: {review.findings.length}</AppText>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {groups.map(({ severity, findings }) => <View key={severity} style={{ backgroundColor: styles[severity].backgroundColor, borderColor: styles[severity].borderColor, borderWidth: 1, borderRadius: 16, paddingHorizontal: 9, paddingVertical: 4 }}><AppText language="en" variant="caption" weight="bold" style={{ color: "#35453b" }}>{severity} · {findings.length}</AppText></View>)}
              </View>
              <AppText language="en" variant="caption">{t("alignment")}: {ALIGNMENT[review.alignment.status][0]}</AppText>
              <AppText language="en" variant="caption" tone="muted">{t("by", { name: review.requestedBy.fullName })}</AppText>
              <AppText language="en" variant="caption" tone="muted">{t("created")}: {new Date(review.createdAt).toLocaleString()}</AppText>
            </View>
            <View style={{ gap: 5, padding: 12, backgroundColor: "#f7f9f5", borderRadius: 10 }}><AppText language="en" weight="bold">{t("feedback")}</AppText><Feedback text={review.summary} /></View>
            <View style={{ gap: 5, padding: 12, backgroundColor: "#f7f9f5", borderRadius: 10 }}><AppText language="en" weight="bold">{t("alignmentExplanation")}</AppText><Feedback text={review.alignment.explanation} /></View>
            {review.visual && (
              <Feedback text={review.visual.note} />
            )}
            {review.coverage.truncated && (
              <AppText language="en" variant="caption" tone="muted">
                {t("coverage", { r: review.coverage.reviewed, t: review.coverage.total })}
              </AppText>
            )}
            {review.policy.removedFindings > 0 && (
              <AppText language="en" variant="caption" tone="muted">
                {t("removed", { n: review.policy.removedFindings })}
              </AppText>
            )}
            {!review.findings.length && <AppText language="en">{t("empty")}</AppText>}
            {groups.filter((group) => group.findings.length > 0).map(({ severity, findings }) => (
              <View key={severity} style={{ gap: 8, minWidth: 0 }}>
                <View style={{ backgroundColor: styles[severity].backgroundColor, borderColor: styles[severity].borderColor, borderWidth: 1, borderRadius: 8, padding: 10 }}>
                  <AppText language="en" weight="bold">{severity} · {findings.length} {t("findings")}</AppText>
                </View>
                {findings.map((f) => {
                  const Icon = expanded[f.id] ? ChevronUp : ChevronDown;
                  return <View key={f.id} style={{ backgroundColor: "#fff", borderColor: styles[severity].borderColor, borderWidth: 1, borderLeftWidth: 3, borderLeftColor: styles[severity].accent, borderRadius: 10, minWidth: 0 }}>
                    <TouchTarget accessibilityRole="button" accessibilityState={{ expanded: !!expanded[f.id] }} onPress={() => setExpanded((previous) => ({ ...previous, [f.id]: !previous[f.id] }))} style={{ padding: 12, gap: 5 }}>
                      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                        <AppText language="en" variant="caption" weight="bold" style={{ flex: 1 }}>{REVIEW_CATEGORY[f.category][0]} · {f.certainty === "VERIFIED" ? t("verified") : t("uncertain")}{f.basis === "LAYOUT" ? ` · ${t("layout")}` : ""}</AppText>
                        <Icon size={18} color="#667b68" />
                      </View>
                      <AppText language="en" variant="caption" weight="semibold">{locate ? (locate(f, review.stale) ?? "Location unavailable") : findingLocation(f, false)}</AppText>
                      <Feedback text={f.issue} lines={2} />
                    </TouchTarget>
                    {expanded[f.id] && <View style={{ gap: 14, padding: 12, borderTopWidth: 1, borderColor: "#e6ebe5" }}>
                      {onNavigate && locate?.(f, review.stale) && <Button title={kind === "FINAL" ? "Go to issue" : "Go to slide"} variant="soft" onPress={() => onNavigate(f, review.stale)} />}
                      {!!f.quote && <View><AppText language="en" weight="bold">{t("quote")}</AppText><Feedback text={f.quote} quote /></View>}
                      <View><AppText language="en" weight="bold">{t("issue")}</AppText><Feedback text={f.issue} /></View>
                      {!!f.whyItMatters && <View><AppText language="en" weight="bold">{t("why")}</AppText><Feedback text={f.whyItMatters} /></View>}
                      <View><AppText language="en" weight="bold">{t("how")}</AppText><Feedback text={f.howToAddress} /></View>
                      {!!f.sources.length && <View style={{ gap: 4 }}><AppText language="en" weight="bold">{t("sources")}</AppText>{f.sources.map((source, index) => <Feedback key={`${source.id}-${index}`} text={source.title} />)}</View>}
                    </View>}
                  </View>;
                })}
              </View>
            ))}

          </View>
        )}
      </View>
    </Disclosure>
  );
}

function Feedback({ text, lines, quote = false }: { text: string; lines?: number; quote?: boolean }) {
  const paragraphs = lines || quote ? [text] : reviewParagraphs(text);
  return <View style={{ gap: 8, minWidth: 0 }}>{paragraphs.map((paragraph, index) => {
    const direction = reviewDirection(paragraph);
    const display = direction === "rtl" && !quote
      ? reviewTextParts(paragraph).map((part) => part.isolate ? `\u2066${part.text}\u2069` : part.text).join("")
      : paragraph;
    return <AppText key={index} language={direction === "rtl" ? "ar" : "en"} numberOfLines={lines} style={{ writingDirection: direction, textAlign: direction === "rtl" ? "right" : "left" }}>{display}</AppText>;
  })}</View>;
}
