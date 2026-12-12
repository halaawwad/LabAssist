import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Sparkles } from "lucide-react";
import "./document-review.css";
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
  locate,
  onNavigate,
}: {
  projectId: string;
  kind: DocumentReviewKind;
  locate?: (finding: DocumentReviewFinding, stale: boolean) => string | null;
  onNavigate?: (finding: DocumentReviewFinding, stale: boolean) => void;
  /** Presentation only: the slide layout exactly as the editor draws it. */
  scenes?: () => ReviewSlideScene[];
  /** Renders the opener in the host editor's own toolbar style; defaults to the shared secondary Button. */
  trigger?: (open: () => void, label: string) => ReactNode;
}) {
  const ar = isArabic();
  const t = (key: Parameters<typeof reviewText>[0], vars?: Record<string, string | number>) =>
    reviewText(key, false, vars);
  const api = useMemo(() => documentReviewApi(request, projectId, kind), [projectId, kind]);
  const [open, setOpen] = useState(false);
  const [away, setAway] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const savedScroll = useRef(0);
  const navigating = useRef(false);
  const [state, setState] = useState<DocumentReviewState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    try {
      setState(await api.state());
      setError("");
    } catch (e) {
      setError(reviewError(e, false));
    }
  }, [api]);
  useEffect(() => {
    if (open) {
      void load();
      requestAnimationFrame(() => {
        if (sheetRef.current) sheetRef.current.scrollTop = savedScroll.current;
      });
    }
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
      setError(reviewError(e, false));
    } finally {
      setBusy(false);
    }
  };

  const review = state?.review ?? null;
  const canRun = !!state?.ai?.available && !busy;
  const groups = (["HIGH", "MEDIUM", "LOW"] as const).map((severity) => ({
    severity,
    findings: sortedFindings(review?.findings ?? []).filter((f) => f.severity === severity),
  }));
  const styles = { HIGH: "high", MEDIUM: "medium", LOW: "low" };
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
      {away && !open && (
        <Button type="button" className="review-return-button" onClick={() => setOpen(true)}>
          Back to AI Review
        </Button>
      )}
      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!next && sheetRef.current) savedScroll.current = sheetRef.current.scrollTop;
          setOpen(next);
        }}
      >
        <SheetContent
          side="right"
          ref={sheetRef}
          onScroll={(event) => {
            savedScroll.current = event.currentTarget.scrollTop;
          }}
          onCloseAutoFocus={(event) => {
            if (navigating.current) {
              event.preventDefault();
              navigating.current = false;
            }
          }}
          className="document-review-sheet overflow-y-auto text-left"
          dir="ltr"
        >
          <SheetHeader className="text-left sm:text-left">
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
                <div
                  className="rounded-xl border bg-muted/30 p-4 space-y-3"
                  data-testid="ai-review-summary"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong>{t("summary")}</strong>
                    <span className="text-sm font-semibold">
                      {t("findings")}: {review.findings.length}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {groups.map(({ severity, findings }) => (
                      <span key={severity} className={`review-count review-${styles[severity]}`}>
                        {severity} · {findings.length}
                      </span>
                    ))}
                  </div>
                  <div className="space-y-1 text-xs text-muted-foreground">
                    <p>
                      <strong>{t("alignment")}:</strong> {ALIGNMENT[review.alignment.status][0]}
                    </p>
                    <p>{t("by", { name: review.requestedBy.fullName })}</p>
                    <p>
                      {t("created")}: {new Date(review.createdAt).toLocaleString()}
                    </p>
                  </div>
                </div>
                <div className="review-text-section">
                  <h3>{t("feedback")}</h3>
                  <Feedback text={review.summary} />
                </div>
                <div className="review-text-section">
                  <h3>{t("alignmentExplanation")}</h3>
                  <Feedback text={review.alignment.explanation} />
                </div>
                {review.visual && <Feedback text={review.visual.note} />}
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
                {groups
                  .filter((group) => group.findings.length > 0)
                  .map(({ severity, findings }) => (
                    <section
                      key={severity}
                      className="review-group"
                      aria-label={`${severity} · ${findings.length}`}
                    >
                      <h3 className={`review-group-heading review-${styles[severity]}`}>
                        <span>{severity}</span>
                        <span>
                          {findings.length} {t("findings")}
                        </span>
                      </h3>
                      {findings.map((f) => (
                        <details
                          key={f.id}
                          open={!!expanded[f.id]}
                          onToggle={(event) => {
                            const value = event.currentTarget.open;
                            setExpanded((previous) =>
                              previous[f.id] === value ? previous : { ...previous, [f.id]: value },
                            );
                          }}
                          className={`review-finding review-${styles[severity]}`}
                          data-testid="ai-review-finding"
                        >
                          <summary className="review-finding-trigger">
                            <span className="review-finding-heading">
                              <span className="review-tags">
                                <Badge variant="outline">{REVIEW_CATEGORY[f.category][0]}</Badge>
                                <Badge variant="outline">
                                  {f.certainty === "VERIFIED" ? t("verified") : t("uncertain")}
                                </Badge>
                                {f.basis === "LAYOUT" && (
                                  <Badge variant="outline">{t("layout")}</Badge>
                                )}
                              </span>
                              <ChevronDown
                                aria-hidden="true"
                                size={18}
                                className="review-chevron"
                              />
                            </span>
                            <span className="review-location" dir="ltr">
                              {locate
                                ? (locate(f, review.stale) ?? "Location unavailable")
                                : findingLocation(f, false)}
                            </span>
                            <Feedback text={f.issue} compact />
                          </summary>
                          <div className="review-finding-details">
                            {onNavigate && locate?.(f, review.stale) && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  if (sheetRef.current)
                                    savedScroll.current = sheetRef.current.scrollTop;
                                  navigating.current = true;
                                  setAway(true);
                                  setOpen(false);
                                  onNavigate(f, review.stale);
                                }}
                              >
                                {kind === "FINAL" ? "Go to issue" : "Go to slide"}
                              </Button>
                            )}
                            {f.quote && (
                              <div>
                                <h4>{t("quote")}</h4>
                                <blockquote dir={reviewDirection(f.quote)} className="review-quote">
                                  {f.quote}
                                </blockquote>
                              </div>
                            )}
                            <div>
                              <h4>{t("issue")}</h4>
                              <Feedback text={f.issue} />
                            </div>
                            {f.whyItMatters && (
                              <div>
                                <h4>{t("why")}</h4>
                                <Feedback text={f.whyItMatters} />
                              </div>
                            )}
                            <div>
                              <h4>{t("how")}</h4>
                              <Feedback text={f.howToAddress} />
                            </div>
                            {!!f.sources.length && (
                              <div>
                                <h4>{t("sources")}</h4>
                                <ul className="review-sources">
                                  {f.sources.map((source, index) => (
                                    <li key={`${source.id}-${index}`} dir="auto">
                                      {source.title}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        </details>
                      ))}
                    </section>
                  ))}
              </section>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

function Feedback({ text, compact = false }: { text: string; compact?: boolean }) {
  const paragraphs = compact ? [text] : reviewParagraphs(text);
  return (
    <div className={compact ? undefined : "review-feedback-paragraphs"}>
      {paragraphs.map((paragraph, index) => {
        const direction = reviewDirection(paragraph);
        return (
          <p
            key={index}
            dir={direction}
            lang={direction === "rtl" ? "ar" : "en"}
            className={`review-feedback${compact ? " review-feedback-compact" : ""}`}
          >
            {direction === "rtl"
              ? reviewTextParts(paragraph).map((part, i) =>
                  part.isolate ? (
                    <bdi dir="ltr" key={i}>
                      {part.text}
                    </bdi>
                  ) : (
                    part.text
                  ),
                )
              : paragraph}
          </p>
        );
      })}
    </div>
  );
}
