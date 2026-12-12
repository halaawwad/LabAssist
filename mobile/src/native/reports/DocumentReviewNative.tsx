import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { AppText, Button } from "@/components";
import { Disclosure } from "@/components/Disclosure";
import { kit, useCopy } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";
import type {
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
}: {
  projectId: string;
  kind: DocumentReviewKind;
  /** The editor has unsaved changes: the review would not include them. */
  dirty?: boolean;
  scenes?: () => ReviewSlideScene[];
}) {
  // Same language source as the host editors (useCopy), so the panel follows their language switch.
  const ar = useCopy()("en", "ar") === "ar";
  const t = (key: Parameters<typeof reviewText>[0], vars?: Record<string, string | number>) =>
    reviewText(key, ar, vars);
  const api = useMemo(() => documentReviewApi(request, projectId, kind), [projectId, kind]);
  const [state, setState] = useState<DocumentReviewState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api
      .state()
      .then((value) => active && setState(value))
      .catch((e) => active && setError(reviewError(e, ar)));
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
      setError(reviewError(e, ar));
    } finally {
      setBusy(false);
    }
  };
  const review = state?.review ?? null;
  return (
    <Disclosure title={t("title")}>
      <View style={kit.stack} testID="ai-review-panel">
        <AppText variant="caption" tone="muted">
          {t("intro")}
        </AppText>
        {state && !state.workspace && (
          <AppText variant="caption" tone="muted">
            {t("noWorkspace")}
          </AppText>
        )}
        {state && !state.ai?.available && (
          <AppText tone="muted">{t("unavailable")}</AppText>
        )}
        <AppText variant="caption" tone={dirty ? "danger" : "muted"}>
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
          <AppText tone="danger" accessibilityRole="alert">
            {error}
          </AppText>
        )}
        {!review && state && !error && <AppText tone="muted">{t("none")}</AppText>}
        {review && (
          <View style={kit.stack}>
            {review.stale && <AppText tone="danger">{t("stale")}</AppText>}
            <AppText variant="caption" tone="muted">
              {t("by", { name: review.requestedBy.fullName })} ·{" "}
              {new Date(review.createdAt).toLocaleString()}
            </AppText>
            <AppText>{review.summary}</AppText>
            <AppText weight="bold">
              {t("alignment")}: {ALIGNMENT[review.alignment.status][ar ? 1 : 0]}
            </AppText>
            <AppText variant="caption" tone="muted">
              {review.alignment.explanation}
            </AppText>
            {review.visual && (
              <AppText variant="caption" tone="muted">
                {review.visual.note}
              </AppText>
            )}
            {review.coverage.truncated && (
              <AppText variant="caption" tone="muted">
                {t("coverage", { r: review.coverage.reviewed, t: review.coverage.total })}
              </AppText>
            )}
            {review.policy.removedFindings > 0 && (
              <AppText variant="caption" tone="muted">
                {t("removed", { n: review.policy.removedFindings })}
              </AppText>
            )}
            {!review.findings.length && <AppText>{t("empty")}</AppText>}
            {sortedFindings(review.findings).map((f) => (
              <View
                key={f.id}
                style={{ gap: 4, paddingVertical: 10, borderTopWidth: 1, borderColor: "#e7ece2" }}
              >
                <AppText variant="caption" weight="bold">
                  {f.severity} · {REVIEW_CATEGORY[f.category][ar ? 1 : 0]} ·{" "}
                  {f.basis === "LAYOUT"
                    ? t("layout")
                    : f.certainty === "VERIFIED"
                      ? t("verified")
                      : t("uncertain")}
                </AppText>
                <AppText variant="caption">{findingLocation(f, ar)}</AppText>
                {!!f.quote && (
                  <AppText variant="caption" tone="muted">
                    “{f.quote}”
                  </AppText>
                )}
                <AppText>{f.issue}</AppText>
                {!!f.whyItMatters && (
                  <AppText variant="caption">
                    {t("why")}: {f.whyItMatters}
                  </AppText>
                )}
                <AppText variant="caption">
                  {t("how")}: {f.howToAddress}
                </AppText>
                {!!f.sources.length && (
                  <AppText variant="caption" tone="muted">
                    {t("sources")}: {f.sources.map((s) => s.title).join(" · ")}
                  </AppText>
                )}
              </View>
            ))}
          </View>
        )}
      </View>
    </Disclosure>
  );
}
