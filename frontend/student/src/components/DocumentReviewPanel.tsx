import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { webClient } from "../../../../shared/auth/web-session";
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
  webClient(import.meta.env).authorizedRequest<T>(path, method, body);
const isArabic = () =>
  typeof document !== "undefined" &&
  (document.documentElement.lang.startsWith("ar") || document.documentElement.dir === "rtl");

/**
 * Sprint 8 Batch 5: on-demand, reviewer-only AI feedback in a side panel over the existing editor.
 * It reads the saved draft's review and never edits the document; students make every correction themselves.
 */
export function DocumentReviewPanel({
  projectId,
  kind,
  scenes,
  trigger,
}: {
  projectId: string;
  kind: DocumentReviewKind;
  /** Presentation only: the slide layout exactly as the editor draws it. */
  scenes?: () => ReviewSlideScene[];
  /** Renders the opener in the host editor's own toolbar style; defaults to the shared secondary Button. */
  trigger?: (open: () => void, label: string) => ReactNode;
}) {
  const ar = isArabic();
  const t = (key: Parameters<typeof reviewText>[0], vars?: Record<string, string | number>) =>
    reviewText(key, ar, vars);
  const api = useMemo(() => documentReviewApi(request, projectId, kind), [projectId, kind]);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<DocumentReviewState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setState(await api.state());
      setError("");
    } catch (e) {
      setError(reviewError(e, ar));
    }
  }, [api, ar]);
  useEffect(() => {
    if (open) void load();
  }, [open, load]);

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
  const canRun = !!state?.ai?.available && !busy;
  return (
    <>
      {trigger ? (
        trigger(() => setOpen(true), t("title"))
      ) : (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setOpen(true)}
          data-testid="ai-review-open"
        >
          <Sparkles size={13} />
          {t("title")}
        </Button>
      )}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          className="document-review-sheet overflow-y-auto sm:max-w-md"
          dir={ar ? "rtl" : "ltr"}
        >
          <SheetHeader>
            <SheetTitle>{t("title")}</SheetTitle>
            <SheetDescription>{t("intro")}</SheetDescription>
          </SheetHeader>
          <div className="mt-4 flex flex-col gap-3 text-sm">
            {state && !state.workspace && (
              <p className="text-xs text-muted-foreground">{t("noWorkspace")}</p>
            )}
            {state && !state.ai?.available && <p role="note">{t("unavailable")}</p>}
            <p className="text-muted-foreground">{t("unsaved")}</p>
            <Button size="sm" disabled={!canRun} onClick={run} data-testid="ai-review-run">
              {busy ? t("running") : review ? t("rerun") : t("run")}
            </Button>
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            {!review && state && !error && <p className="text-muted-foreground">{t("none")}</p>}
            {review && (
              <section
                aria-label={t("title")}
                className="flex flex-col gap-3"
                data-testid="ai-review-result"
              >
                {review.stale && <p role="note">{t("stale")}</p>}
                <p className="text-xs text-muted-foreground">
                  {t("by", { name: review.requestedBy.fullName })} ·{" "}
                  {new Date(review.createdAt).toLocaleString()}
                </p>
                <p>{review.summary}</p>
                <div>
                  <strong>{t("alignment")}:</strong>{" "}
                  {ALIGNMENT[review.alignment.status][ar ? 1 : 0]}
                  <p className="text-muted-foreground">{review.alignment.explanation}</p>
                </div>
                {review.visual && (
                  <p className="text-xs text-muted-foreground">{review.visual.note}</p>
                )}
                {review.coverage.truncated && (
                  <p className="text-xs text-muted-foreground">
                    {t("coverage", { r: review.coverage.reviewed, t: review.coverage.total })}
                  </p>
                )}
                {review.policy.removedFindings > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {t("removed", { n: review.policy.removedFindings })}
                  </p>
                )}
                {!review.findings.length && <p>{t("empty")}</p>}
                <ol className="flex flex-col gap-3">
                  {sortedFindings(review.findings).map((f) => (
                    <li
                      key={f.id}
                      className="rounded-md border p-3"
                      data-testid="ai-review-finding"
                    >
                      <div className="mb-1 flex flex-wrap items-center gap-1">
                        <Badge variant={f.severity === "HIGH" ? "destructive" : "secondary"}>
                          {f.severity}
                        </Badge>
                        <Badge variant="outline">{REVIEW_CATEGORY[f.category][ar ? 1 : 0]}</Badge>
                        <Badge variant="outline">
                          {f.basis === "LAYOUT"
                            ? t("layout")
                            : f.certainty === "VERIFIED"
                              ? t("verified")
                              : t("uncertain")}
                        </Badge>
                      </div>
                      <p className="text-xs font-medium">{findingLocation(f, ar)}</p>
                      {f.quote && (
                        <blockquote
                          className="my-1 border-s-2 ps-2 text-muted-foreground"
                          dir="auto"
                        >
                          {f.quote}
                        </blockquote>
                      )}
                      <p>{f.issue}</p>
                      {f.whyItMatters && (
                        <p>
                          <strong>{t("why")}:</strong> {f.whyItMatters}
                        </p>
                      )}
                      <p>
                        <strong>{t("how")}:</strong> {f.howToAddress}
                      </p>
                      {!!f.sources.length && (
                        <p className="text-xs text-muted-foreground">
                          {t("sources")}: {f.sources.map((s) => s.title).join(" · ")}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
