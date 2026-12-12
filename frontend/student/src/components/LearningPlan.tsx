import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  ChevronDown,
  Plus,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { webClient } from "../../../../shared/auth/web-session";
import { LessonLibrary, TaskLearning } from "./TaskLearning";
import {
  aiUnavailable,
  categoryLabels,
  learningError,
  learningPlanApi,
  progressSummary,
  statusLabels,
  warningText,
} from "../../../../shared/learning-hub/client";
import {
  resolveSources,
  safeUrl,
  sourceName,
  weekStateLabels,
  weekSummaries,
  type LessonRouteContext,
} from "../../../../shared/learning-hub/lesson-view";
import type {
  LearningPlanState,
  LearningPlanTask,
  LearningPlanView,
  PlanTaskCategory,
  PlanTaskStatus,
} from "../../../../shared/contracts/learning-hub";

const CATEGORIES = Object.keys(categoryLabels) as PlanTaskCategory[];
const select = "mt-1 block w-full rounded-md border bg-background p-2 text-sm";
type TaskForm = {
  id?: string;
  week: number;
  title: string;
  description: string;
  category: PlanTaskCategory;
  dependsOn: string;
  estimatedHours: string;
  learningFocus: string;
};

/** Weekly Plan section of a Learning Hub workspace: draft, discussion, approval, progress and rescheduling. */
export function LearningPlan({
  workspaceId,
  archived,
  ar,
  focus,
  onOpenLesson,
}: {
  workspaceId: string;
  archived: boolean;
  ar: boolean;
  /** Week and task to restore when returning from a lesson. */
  focus?: { week?: number; taskId?: string };
  onOpenLesson: (context: LessonRouteContext) => void;
}) {
  const t = (en: string, arText: string) => (ar ? arText : en);
  const api = useMemo(
    () =>
      learningPlanApi(
        (path, method, body) => webClient(import.meta.env).authorizedRequest(path, method, body),
        workspaceId,
      ),
    [workspaceId],
  );
  const [state, setState] = useState<LearningPlanState | null>(null);
  const [view, setView] = useState<"approved" | "draft">("approved");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [instructions, setInstructions] = useState("");
  const [message, setMessage] = useState("");
  const [summary, setSummary] = useState("");
  const [form, setForm] = useState<TaskForm | null>(null);
  const [replaceStep, setReplaceStep] = useState<0 | 1 | 2>(0);
  const [replaceToken, setReplaceToken] = useState("");
  const [understood, setUnderstood] = useState(false);
  // Weeks are collapsed by default; the week a lesson was opened from is expanded again on return.
  const [openWeeks, setOpenWeeks] = useState<number[]>(focus?.week ? [focus.week] : []);
  useEffect(() => {
    if (focus?.week)
      setOpenWeeks((all) => (all.includes(focus.week!) ? all : [...all, focus.week!]));
  }, [focus?.week]);
  useEffect(() => {
    if (!state || !focus?.taskId) return;
    document.getElementById(`task-${focus.taskId}`)?.scrollIntoView?.({ block: "center" });
  }, [state, focus?.taskId, focus?.week]);

  const apply = useCallback((next: LearningPlanState) => {
    setState(next);
    setSummary(next.draft?.summary ?? "");
  }, []);
  useEffect(() => {
    let active = true;
    api.state().then(
      (next) => {
        if (!active) return;
        apply(next);
        setView(next.approved ? "approved" : "draft");
      },
      (e) => active && setError(learningError(e, ar)),
    );
    return () => {
      active = false;
    };
  }, [api, apply, ar]);

  // Keep shared team progress in sync while the approved plan is open (other members mark tasks too).
  useEffect(() => {
    if (view !== "approved" || busy) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible")
        api.state().then(
          (next) =>
            setState((current) => (current?.draft ? { ...next, draft: current.draft } : next)),
          () => undefined,
        );
    }, 30000);
    return () => window.clearInterval(timer);
  }, [api, view, busy]);

  const run = async (
    action: () => Promise<LearningPlanState>,
    after?: (next: LearningPlanState) => void,
  ) => {
    setBusy(true);
    setError("");
    try {
      const next = await action();
      apply(next);
      after?.(next);
      return true;
    } catch (e) {
      setError(learningError(e, ar));
      try {
        apply(await api.state());
      } catch {
        /* keep the current view */
      }
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!state)
    return (
      <section className="insight-paper" role={error ? "alert" : undefined}>
        <p>{error || t("Loading…", "جارٍ التحميل…")}</p>
      </section>
    );
  const { approved, draft, ai, requirements } = state;
  const shown = view === "draft" ? draft : approved;
  const canPlan = requirements.adopted && requirements.semester && !archived;

  const submitTask = async () => {
    if (!form || !draft) return;
    const input = {
      week: form.week,
      title: form.title.trim(),
      description: form.description,
      category: form.category,
      dependsOn: form.dependsOn
        .split(/[\s,]+/)
        .map((d) => d.trim().toUpperCase())
        .filter(Boolean),
      estimatedHours: form.estimatedHours ? Number(form.estimatedHours) : null,
      learningFocus: form.learningFocus,
    };
    const ok = await run(() =>
      form.id ? api.updateTask(draft.revision, form.id, input) : api.addTask(draft.revision, input),
    );
    if (ok) setForm(null);
  };

  return (
    <div className="space-y-4">
      <section className="insight-paper space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2>{t("Weekly plan", "الخطة الأسبوعية")}</h2>
          <div
            className="flex flex-wrap gap-2"
            role="group"
            aria-label={t("Plan version", "نسخة الخطة")}
          >
            {approved && (
              <Button
                size="sm"
                variant="ghost"
                aria-pressed={view === "approved"}
                className={
                  view === "approved"
                    ? "bg-mint text-mint-foreground hover:bg-mint"
                    : "text-muted-foreground"
                }
                onClick={() => setView("approved")}
              >
                {t("Approved plan", "الخطة المعتمدة")}
              </Button>
            )}
            {draft && (
              <Button
                size="sm"
                variant="ghost"
                aria-pressed={view === "draft"}
                className={
                  view === "draft"
                    ? "bg-mint text-mint-foreground hover:bg-mint"
                    : "text-muted-foreground"
                }
                onClick={() => setView("draft")}
              >
                {t("Draft", "المسودة")}
              </Button>
            )}
          </div>
        </div>
        {!requirements.adopted && (
          <p className="text-sm text-muted-foreground">
            {t(
              "Adopt an analyzed project in Overview before planning.",
              "اعتمد مشروعًا محللًا من النظرة العامة قبل التخطيط.",
            )}
          </p>
        )}
        {!requirements.semester && (
          <p className="text-sm text-muted-foreground">
            {t(
              "The Department Head has not set the semester dates yet.",
              "لم يحدد رئيس القسم مواعيد الفصل بعد.",
            )}
          </p>
        )}
        {!ai.available && (
          <p className="text-sm text-muted-foreground">{aiUnavailable(ai.reason, ar)}</p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {!draft && canPlan && (
          <div className="space-y-2">
            <Textarea
              aria-label={t(
                "Planning notes for the AI (optional)",
                "ملاحظات للمخطط الذكي (اختياري)",
              )}
              placeholder={t(
                "Optional: constraints, e.g. firmware first, exams in week 6",
                "اختياري: قيود، مثل البرمجة أولًا أو امتحانات في الأسبوع 6",
              )}
              value={instructions}
              maxLength={2000}
              onChange={(e) => setInstructions(e.target.value)}
            />
            <Button
              disabled={busy || !ai.available}
              onClick={() =>
                void run(
                  () => api.generate(undefined, instructions),
                  () => {
                    setInstructions("");
                    setView("draft");
                  },
                )
              }
            >
              <Sparkles size={15} />
              {busy
                ? t("Planning…", "جارٍ التخطيط…")
                : approved
                  ? t("Start a new draft", "بدء مسودة جديدة")
                  : t("Generate draft plan", "إنشاء مسودة الخطة")}
            </Button>
          </div>
        )}
        {!approved && !draft && !canPlan && (
          <p className="text-sm text-muted-foreground">{t("No plan yet.", "لا توجد خطة بعد.")}</p>
        )}
      </section>

      {shown && (
        <>
          {shown.status === "DRAFT" && !archived && (
            <section className="insight-paper space-y-3">
              <h2>{t("Discuss the draft", "ناقش المسودة")}</h2>
              <div className="max-h-64 space-y-2 overflow-y-auto">
                {shown.messages.map((m) => (
                  <p
                    key={m.id}
                    className={`glass-inset rounded-2xl p-3 text-sm ${m.role === "ASSISTANT" ? "" : "ms-8"}`}
                  >
                    <strong>
                      {m.role === "ASSISTANT" ? t("Planner", "المخطط") : m.author?.fullName}
                    </strong>
                    : {m.body}
                  </p>
                ))}
              </div>
              <div className="flex gap-2">
                <Input
                  aria-label={t("Message to the planner", "رسالة إلى المخطط")}
                  value={message}
                  maxLength={2000}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={t(
                    "e.g. Move firmware tasks one week earlier",
                    "مثال: قدّم مهام البرمجة أسبوعًا",
                  )}
                />
                <Button
                  disabled={busy || !message.trim() || !ai.available}
                  onClick={() =>
                    void run(
                      () => api.discuss(shown.revision, message),
                      () => setMessage(""),
                    )
                  }
                >
                  <Send size={15} />
                  {t("Send", "إرسال")}
                </Button>
              </div>
              <label className="block text-sm">
                {t("Summary", "الملخص")}
                <Textarea
                  className="mt-1"
                  value={summary}
                  maxLength={4000}
                  onChange={(e) => setSummary(e.target.value)}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy || summary === shown.summary}
                  onClick={() => void run(() => api.updateDraft(shown.revision, summary))}
                >
                  {t("Save summary", "حفظ الملخص")}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    setForm({
                      week: shown.currentWeek,
                      title: "",
                      description: "",
                      category: "HARDWARE",
                      dependsOn: "",
                      estimatedHours: "",
                      learningFocus: "",
                    })
                  }
                >
                  <Plus size={14} />
                  {t("Add task", "إضافة مهمة")}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy || !ai.available}
                  onClick={() => void run(() => api.generate(shown.revision))}
                >
                  <Sparkles size={14} />
                  {t("Regenerate", "إعادة الإنشاء")}
                </Button>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    approved
                      ? setReplaceStep(1)
                      : void run(
                          () => api.approve(shown.revision),
                          () => setView("approved"),
                        )
                  }
                >
                  <Check size={14} />
                  {t("Approve for the team", "اعتماد للفريق")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => api.discard(shown.revision),
                      (next) => setView(next.approved ? "approved" : "draft"),
                    )
                  }
                >
                  <Trash2 size={14} />
                  {t("Discard draft", "حذف المسودة")}
                </Button>
              </div>
            </section>
          )}

          {shown.status === "APPROVED" && (
            <section className="insight-paper space-y-2">
              <p className="text-sm text-muted-foreground">
                {t("Approved by", "اعتمدها")} {shown.approvedBy?.fullName} ·{" "}
                {shown.approvedAt?.slice(0, 10)} · {t("Week", "الأسبوع")} {shown.currentWeek}/
                {shown.weeks.length}
              </p>
              <div className="space-y-1" aria-label={t("Team progress", "تقدم الفريق")}>
                <div
                  className="h-2 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={shown.progress.percent}
                >
                  <span
                    className="block h-full rounded-full bg-[#526443]"
                    style={{ width: `${shown.progress.percent}%` }}
                  />
                </div>
                <p className="text-sm">{progressSummary(shown.progress, ar)}</p>
                <p className="text-xs text-muted-foreground">
                  {t(
                    "Progress is self-reported by the team; physical work is not verified.",
                    "التقدم يسجّله الفريق بنفسه؛ لا يتم التحقق من التنفيذ الفعلي.",
                  )}
                </p>
                {shown.progress.overdue > 0 && (
                  <p className="flex flex-wrap items-center gap-1 text-sm" role="status">
                    <AlertTriangle size={14} />
                    {t("Overdue", "متأخرة")}:
                    {shown.tasks
                      .filter((task) => task.overdue)
                      .map((task) => (
                        <a key={task.id} href={`#task-${task.id}`} className="underline">
                          {task.key}
                        </a>
                      ))}
                  </p>
                )}
              </div>
              {shown.summary && <p className="text-sm">{shown.summary}</p>}
              {shown.reschedule ? (
                <div className="glass-inset space-y-2 rounded-2xl p-3.5">
                  <strong>{t("Proposed rescheduling", "إعادة جدولة مقترحة")}</strong>
                  <p className="text-sm">{shown.reschedule.reason}</p>
                  {shown.reschedule.moves.length ? (
                    shown.reschedule.moves.map((m) => (
                      <p key={m.taskKey} className="text-sm">
                        {m.taskKey}: {t("week", "الأسبوع")} {m.fromWeek} → {m.toWeek}
                      </p>
                    ))
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {t("No changes proposed.", "لا تغييرات مقترحة.")}
                    </p>
                  )}
                  {!archived && (
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() => void run(() => api.applyReschedule(shown.revision))}
                      >
                        {t("Apply", "تطبيق")}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => void run(() => api.discardReschedule(shown.revision))}
                      >
                        {t("Discard", "تجاهل")}
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                !archived && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy || !ai.available}
                    onClick={() => void run(() => api.reschedule(shown.revision))}
                  >
                    <CalendarClock size={14} />
                    {t(
                      "Propose rescheduling of unfinished tasks",
                      "اقتراح إعادة جدولة المهام غير المنجزة",
                    )}
                  </Button>
                )
              )}
            </section>
          )}

          {shown.warnings.length > 0 && (
            <section
              className="insight-paper space-y-1"
              aria-label={t("Dependency warnings", "تنبيهات الاعتماديات")}
            >
              <h2 className="flex items-center gap-2">
                <AlertTriangle size={16} />
                {t("Dependency warnings", "تنبيهات الاعتماديات")}
              </h2>
              <p className="text-xs text-muted-foreground">
                {t(
                  "Warnings never block access to any week or task.",
                  "التنبيهات لا تمنع الوصول إلى أي أسبوع أو مهمة.",
                )}
              </p>
              {shown.warnings.map((w) => (
                <p key={`${w.taskKey}-${w.dependsOn}`} className="text-sm">
                  {warningText(w, ar)}
                </p>
              ))}
            </section>
          )}

          {shown.status === "APPROVED" && (
            <LessonLibrary workspaceId={workspaceId} ar={ar} onOpen={onOpenLesson} />
          )}

          {weekSummaries(shown).map((week) => {
            const open = openWeeks.includes(week.week);
            return (
              <details
                key={week.week}
                open={open}
                onToggle={(e) => {
                  const next = (e.currentTarget as HTMLDetailsElement).open;
                  if (next !== open)
                    setOpenWeeks((all) =>
                      next ? [...all, week.week] : all.filter((w) => w !== week.week),
                    );
                }}
                className="insight-paper space-y-2"
                aria-label={`${t("Week", "الأسبوع")} ${week.week}`}
              >
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <strong>
                        {t("Week", "الأسبوع")} {week.week}
                      </strong>
                      <span className="text-xs text-muted-foreground">
                        {week.startsOn} – {week.endsOn}
                      </span>
                      {week.current && (
                        <span className="rounded-full bg-[#526443] px-2 text-xs text-white">
                          {t("Now", "الآن")}
                        </span>
                      )}
                      {week.overdue > 0 && (
                        <span className="rounded-full bg-destructive px-2 text-xs text-white">
                          {week.overdue} {t("overdue", "متأخرة")}
                        </span>
                      )}
                      {!week.current && !week.overdue && (
                        <span className="text-xs text-muted-foreground">
                          {weekStateLabels[week.state][ar ? 1 : 0]}
                        </span>
                      )}
                    </span>
                    {week.goal && (
                      <span className="block truncate text-sm" dir="auto">
                        {week.goal}
                      </span>
                    )}
                  </span>
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span
                      className="h-1.5 w-20 overflow-hidden rounded-full bg-muted"
                      role="progressbar"
                      aria-valuenow={week.percent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={t("Week progress", "تقدم الأسبوع")}
                    >
                      <span
                        className="block h-full bg-[#526443]"
                        style={{ width: `${week.percent}%` }}
                      />
                    </span>
                    {week.done}/{week.total}
                    <ChevronDown size={14} className={open ? "rotate-180" : ""} />
                  </span>
                </summary>
                {open && (
                  <>
                    {week.milestone && (
                      <p className="text-sm font-semibold">
                        {t("Milestone", "محطة")}: {week.milestone}
                      </p>
                    )}
                    {shown.tasks
                      .filter((task) => task.week === week.week)
                      .map((task) => (
                        <TaskCard
                          key={task.id}
                          task={task}
                          plan={shown}
                          ar={ar}
                          busy={busy}
                          archived={archived}
                          workspaceId={workspaceId}
                          onOpenLesson={onOpenLesson}
                          onStatus={(status) =>
                            void run(() => api.setStatus(task.id, status, task.status))
                          }
                          onEdit={() =>
                            setForm({
                              id: task.id,
                              week: task.week,
                              title: task.title,
                              description: task.description,
                              category: task.category,
                              dependsOn: task.dependsOn.join(", "),
                              estimatedHours: task.estimatedHours?.toString() ?? "",
                              learningFocus: task.learningFocus,
                            })
                          }
                          onRemove={() => void run(() => api.removeTask(shown.revision, task.id))}
                        />
                      ))}
                  </>
                )}
              </details>
            );
          })}

          {shown.sources.length > 0 && (
            <section className="insight-paper space-y-1" aria-label={t("Sources", "المصادر")}>
              <h2>{t("Sources used", "المصادر المستخدمة")}</h2>
              {shown.sources.map((s) => (
                <p key={s.id} className="text-xs text-muted-foreground">
                  {safeUrl(s.url) ? (
                    <a
                      className="underline"
                      href={safeUrl(s.url)!}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {sourceName(s, ar)}
                    </a>
                  ) : (
                    sourceName(s, ar)
                  )}
                </p>
              ))}
            </section>
          )}
        </>
      )}

      <Dialog open={form !== null} onOpenChange={(open) => !open && setForm(null)}>
        <DialogContent className="glass-panel glass-strong">
          <DialogHeader>
            <DialogTitle>
              {form?.id ? t("Edit task", "تعديل المهمة") : t("Add task", "إضافة مهمة")}
            </DialogTitle>
            <DialogDescription>
              {t("Changes apply to the draft only.", "تنطبق التغييرات على المسودة فقط.")}
            </DialogDescription>
          </DialogHeader>
          {form && draft && (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                void submitTask();
              }}
            >
              <label className="block text-sm">
                {t("Title", "العنوان")}
                <Input
                  className="mt-1"
                  required
                  maxLength={200}
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                />
              </label>
              <label className="block text-sm">
                {t("Description", "الوصف")}
                <Textarea
                  className="mt-1"
                  maxLength={2000}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-sm">
                  {t("Week", "الأسبوع")}
                  <select
                    className={select}
                    value={form.week}
                    onChange={(e) => setForm({ ...form, week: Number(e.target.value) })}
                  >
                    {draft.weeks.map((w) => (
                      <option key={w.week} value={w.week}>
                        {w.week}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm">
                  {t("Category", "الفئة")}
                  <select
                    className={select}
                    value={form.category}
                    onChange={(e) =>
                      setForm({ ...form, category: e.target.value as PlanTaskCategory })
                    }
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {categoryLabels[c][ar ? 1 : 0]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm">
                  {t("Depends on (e.g. T1, T2)", "يعتمد على (مثل T1, T2)")}
                  <Input
                    className="mt-1"
                    value={form.dependsOn}
                    onChange={(e) => setForm({ ...form, dependsOn: e.target.value })}
                  />
                </label>
                <label className="text-sm">
                  {t("Hours", "الساعات")}
                  <Input
                    className="mt-1"
                    type="number"
                    min={0.5}
                    max={80}
                    step={0.5}
                    value={form.estimatedHours}
                    onChange={(e) => setForm({ ...form, estimatedHours: e.target.value })}
                  />
                </label>
              </div>
              <label className="block text-sm">
                {t("Learning focus", "محور التعلم")}
                <Textarea
                  className="mt-1"
                  maxLength={1000}
                  value={form.learningFocus}
                  onChange={(e) => setForm({ ...form, learningFocus: e.target.value })}
                />
              </label>
              <Button type="submit" disabled={busy || !form.title.trim()}>
                {t("Save task", "حفظ المهمة")}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={replaceStep > 0}
        onOpenChange={(open) => {
          if (!open) {
            setReplaceStep(0);
            setUnderstood(false);
          }
        }}
      >
        <DialogContent className="glass-panel glass-strong">
          <DialogHeader>
            <DialogTitle>
              {replaceStep === 1
                ? t("Replace the approved plan?", "استبدال الخطة المعتمدة؟")
                : t("Confirm replacement", "تأكيد الاستبدال")}
            </DialogTitle>
            <DialogDescription>
              {replaceStep === 1
                ? t(
                    "The team already follows an approved plan. Approving this draft replaces it for everyone.",
                    "يتبع الفريق خطة معتمدة. اعتماد هذه المسودة يستبدلها للجميع.",
                  )
                : t(
                    "The current approved plan and its task progress will be removed. There is no version history.",
                    "ستُحذف الخطة المعتمدة الحالية وتقدم مهامها. لا يوجد سجل نسخ.",
                  )}
            </DialogDescription>
          </DialogHeader>
          {replaceStep === 1 ? (
            <Button
              disabled={busy || !draft}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  const confirmation = await api.confirmReplacement(draft!.revision);
                  setReplaceToken(confirmation.replaceToken);
                  setReplaceStep(2);
                } catch (e) {
                  setError(learningError(e, ar));
                  setReplaceStep(0);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t("Continue", "متابعة")}
            </Button>
          ) : (
            <div className="space-y-3">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={understood}
                  onChange={(e) => setUnderstood(e.target.checked)}
                />
                {t(
                  "I understand the current plan will be replaced.",
                  "أفهم أن الخطة الحالية ستُستبدل.",
                )}
              </label>
              <Button
                disabled={busy || !understood || !draft}
                onClick={() =>
                  void run(
                    () => api.approve(draft!.revision, replaceToken),
                    () => {
                      setReplaceStep(0);
                      setUnderstood(false);
                      setView("approved");
                    },
                  )
                }
              >
                {t("Replace approved plan", "استبدال الخطة المعتمدة")}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function TaskCard({
  task,
  workspaceId,
  plan,
  ar,
  busy,
  archived,
  onStatus,
  onEdit,
  onRemove,
  onOpenLesson,
}: {
  task: LearningPlanTask;
  onOpenLesson: (context: LessonRouteContext) => void;
  workspaceId: string;
  plan: LearningPlanView;
  ar: boolean;
  busy: boolean;
  archived: boolean;
  onStatus: (status: PlanTaskStatus) => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const t = (en: string, arText: string) => (ar ? arText : en);
  const warnings = plan.warnings.filter((w) => w.taskKey === task.key);
  return (
    <article
      id={`task-${task.id}`}
      className="glass-inset space-y-1 rounded-2xl p-3.5"
      aria-label={`${task.key} ${task.title}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="text-sm">
          {task.key} · {task.title}
        </strong>
        <span className="text-xs text-muted-foreground">
          {task.overdue && (
            <span className="me-2 rounded-full bg-destructive px-2 text-white">
              {t("Overdue", "متأخرة")}
            </span>
          )}
          {categoryLabels[task.category][ar ? 1 : 0]}
          {task.estimatedHours ? ` · ${task.estimatedHours} ${t("h", "س")}` : ""}
        </span>
      </div>
      {task.description && <p className="text-sm">{task.description}</p>}
      {task.learningFocus && (
        <p className="text-xs text-muted-foreground">
          {t("Learn", "تعلّم")}: {task.learningFocus}
        </p>
      )}
      {task.dependsOn.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t("After", "بعد")}: {task.dependsOn.join(", ")}
        </p>
      )}
      {task.sourceRefs.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t("Sources", "المصادر")}:{" "}
          {resolveSources(task.sourceRefs, plan.sources)
            .map((s) => sourceName(s, ar))
            .join(" · ")}
        </p>
      )}
      {warnings.map((w) => (
        <p key={w.dependsOn} className="flex items-center gap-1 text-xs">
          <AlertTriangle size={12} />
          {warningText(w, ar)}
        </p>
      ))}
      {plan.status === "APPROVED" ? (
        <label className="flex items-center gap-2 text-xs">
          {t("Status", "الحالة")}
          <select
            className="rounded-md border bg-background p-1 text-xs"
            value={task.status}
            disabled={busy || archived}
            onChange={(e) => onStatus(e.target.value as PlanTaskStatus)}
          >
            {(Object.keys(statusLabels) as PlanTaskStatus[]).map((s) => (
              <option key={s} value={s}>
                {statusLabels[s][ar ? 1 : 0]}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            variant={task.status === "DONE" ? "ghost" : "default"}
            disabled={busy || archived}
            onClick={() => onStatus(task.status === "DONE" ? "TODO" : "DONE")}
          >
            <Check size={14} />{" "}
            {task.status === "DONE"
              ? t("Undo completion", "تراجع عن الإنجاز")
              : t("Mark done", "تم الإنجاز")}
          </Button>
          {task.completedBy && (
            <span className="text-muted-foreground">{task.completedBy.fullName}</span>
          )}
        </label>
      ) : null}
      {plan.status === "APPROVED" ? (
        <TaskLearning
          workspaceId={workspaceId}
          taskId={task.id}
          week={task.week}
          canStart={task.status === "TODO"}
          archived={archived}
          ar={ar}
          onStart={() => onStatus("IN_PROGRESS")}
          onOpen={onOpenLesson}
        />
      ) : (
        !archived && (
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" disabled={busy} onClick={onEdit}>
              {t("Edit", "تعديل")}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={onRemove}>
              {t("Remove", "إزالة")}
            </Button>
          </div>
        )
      )}
    </article>
  );
}
