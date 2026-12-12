import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Archive, ArchiveRestore, Check, LogOut, Menu, Plus, UserPlus, X } from "lucide-react";
import { WorkspaceSidebar } from "@/components/WorkspaceSidebar";
import { LearningPlan } from "@/components/LearningPlan";
import { LearningMentor } from "@/components/LearningMentor";
import { LessonScreen } from "@/components/TaskLearning";
import type { LessonRouteContext } from "../../../../shared/learning-hub/lesson-view";
import { LearningNotes } from "@/components/LearningNotes";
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
import {
  focusLabels,
  learningError,
  learningHubApi,
  sectionLabels,
  semesterLabels,
  upcomingSection,
} from "../../../../shared/learning-hub/client";
import type {
  LearningFocus,
  LearningHubHome,
  LearningSection,
  LearningSemester,
  LearningWorkspaceDetail,
} from "../../../../shared/contracts/learning-hub";

export const Route = createFileRoute("/learning-hub")({
  head: () => ({ meta: [{ title: "Learning Hub | LabAssist" }] }),
  // `lesson` opens the dedicated lesson screen; `task` and `week` restore the plan context on Back.
  validateSearch: (search: Record<string, unknown>): LearningHubSearch => {
    const week = Number(search["week"]);
    return {
      ...(typeof search["workspace"] === "string" ? { workspace: search["workspace"] } : {}),
      ...(typeof search["lesson"] === "string" ? { lesson: search["lesson"] } : {}),
      ...(typeof search["task"] === "string" ? { task: search["task"] } : {}),
      ...(Number.isInteger(week) && week > 0 ? { week } : {}),
    };
  },
  component: LearningHubPage,
});

type LearningHubSearch = { workspace?: string; lesson?: string; task?: string; week?: number };
const api = () =>
  learningHubApi((path, method, body) =>
    webClient(import.meta.env).authorizedRequest(path, method, body),
  );
const isArabic = () =>
  typeof document !== "undefined" &&
  (document.documentElement.lang.startsWith("ar") || document.documentElement.dir === "rtl");
const date = (value: string) =>
  new Date(value.length === 10 ? value + "T00:00:00" : value).toLocaleDateString();

function SemesterLine({ semester, ar }: { semester: LearningSemester; ar: boolean }) {
  if (!semester)
    return (
      <p className="text-sm text-muted-foreground">
        {ar
          ? "لم يحدد رئيس القسم مواعيد الفصل بعد."
          : "Semester dates are not set by the Department Head yet."}
      </p>
    );
  return (
    <p className="text-sm text-muted-foreground">
      {semesterLabels[semester.semesterType][ar ? 1 : 0]} · {date(semester.startsOn)} –{" "}
      {date(semester.endsOn)}
    </p>
  );
}

function LearningHubPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const selected = search.workspace;
  const ar = isArabic();
  const t = (en: string, arText: string) => (ar ? arText : en);
  const [menu, setMenu] = useState(false);
  const [home, setHome] = useState<LearningHubHome | null>(null);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setLoadError("");
    try {
      setHome(await api().home());
    } catch (error) {
      setLoadError(learningError(error, isArabic()));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const act = async (action: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setNotice("");
    try {
      await action();
      after?.();
      await load();
      return true;
    } catch (error) {
      setNotice(learningError(error, ar));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const open = (id?: string) =>
    navigate({ to: "/learning-hub", search: id ? { workspace: id } : {} });

  return (
    <div
      className="dashboard-background student-dashboard-theme min-h-screen"
      dir={ar ? "rtl" : "ltr"}
    >
      <div className="insight-shell">
        {menu && (
          <button
            className="fixed inset-0 z-30 bg-foreground/20 lg:hidden"
            aria-label="Close navigation overlay"
            onClick={() => setMenu(false)}
          />
        )}
        <WorkspaceSidebar
          active="Learning Hub"
          open={menu}
          onClose={() => setMenu(false)}
          onSelect={(label) => {
            if (label === "Dashboard") navigate({ to: "/" });
            else if (label === "My Project") navigate({ to: "/project" });
            else if (label === "3D Lab") navigate({ to: "/lab" });
            else if (label === "Component Catalog") navigate({ to: "/catalog" });
            else if (label === "Reports") navigate({ to: "/project", search: { tab: "reports" } });
          }}
          className="lg:sticky lg:top-4 lg:h-[calc(100vh-32px)]"
        />
        <main className="insight-main">
          <header className="project-page-heading">
            <div className="flex items-center gap-3">
              <button className="lg:hidden" aria-label="Open menu" onClick={() => setMenu(true)}>
                <Menu />
              </button>
              <div>
                <p className="insight-eyebrow">{t("HARDWARE · EMBEDDED", "عتاد · برمجة مدمجة")}</p>
                <h1>{t("Learning Hub", "مركز التعلم")}</h1>
              </div>
            </div>
            {!selected && home && home.groups.length > 0 && (
              <Button onClick={() => setCreating(true)} disabled={busy}>
                <Plus size={15} />
                {t("New workspace", "مساحة جديدة")}
              </Button>
            )}
          </header>
          {notice && (
            <p role="alert" className="insight-paper text-sm">
              {notice}
            </p>
          )}
          {loadError ? (
            <section className="insight-paper" role="alert">
              <p>{loadError}</p>
              <Button variant="secondary" onClick={() => void load()}>
                {t("Retry", "إعادة المحاولة")}
              </Button>
            </section>
          ) : !home ? (
            <section className="insight-paper">
              <p>{t("Loading…", "جارٍ التحميل…")}</p>
            </section>
          ) : selected ? (
            <WorkspaceView
              id={selected}
              ar={ar}
              onBack={() => open()}
              onChanged={load}
              lesson={
                search.lesson
                  ? {
                      topicKey: search.lesson,
                      ...(search.task ? { taskId: search.task } : {}),
                      ...(search.week ? { week: search.week } : {}),
                    }
                  : null
              }
              planFocus={{
                ...(search.week ? { week: search.week } : {}),
                ...(search.task ? { taskId: search.task } : {}),
              }}
              onLesson={(context) =>
                navigate({
                  to: "/learning-hub",
                  search: {
                    workspace: selected,
                    ...(context?.topicKey ? { lesson: context.topicKey } : {}),
                    ...(context?.taskId ? { task: context.taskId } : {}),
                    ...(context?.week ? { week: context.week } : {}),
                  },
                })
              }
            />
          ) : (
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
              <section
                className="insight-paper space-y-3"
                aria-label={t("Workspaces", "مساحات العمل")}
              >
                <h2>{t("Your workspaces", "مساحات عملك")}</h2>
                {!home.groups.length && (
                  <p className="text-sm text-muted-foreground">
                    {t(
                      "You are not a member of an official graduation group yet. Workspaces open once the department assigns your group.",
                      "لست عضوًا في مجموعة تخرج رسمية بعد. تتوفر المساحات بعد أن يعين القسم مجموعتك.",
                    )}
                  </p>
                )}
                {home.groups.length > 0 && !home.workspaces.length && (
                  <p className="text-sm text-muted-foreground">
                    {t(
                      "No workspaces yet. Create one or accept an invitation.",
                      "لا توجد مساحات بعد. أنشئ مساحة أو اقبل دعوة.",
                    )}
                  </p>
                )}
                {home.workspaces.map((w) => (
                  <button
                    key={w.id}
                    className="glass-inset block w-full rounded-2xl p-3.5 text-start"
                    onClick={() => open(w.id)}
                  >
                    <strong>{w.title}</strong>
                    <p className="text-sm text-muted-foreground">
                      {w.projectName} · {focusLabels[w.focus][ar ? 1 : 0]} · {w.memberCount}{" "}
                      {t("members", "أعضاء")}
                      {w.adopted ? ` · ${t("Adopted project", "مشروع معتمد")}` : ""}
                      {w.status === "ARCHIVED" ? ` · ${t("Archived", "مؤرشف")}` : ""}
                    </p>
                  </button>
                ))}
              </section>
              <aside className="space-y-4">
                <section
                  className="insight-paper space-y-3"
                  aria-label={t("Invitations", "الدعوات")}
                >
                  <h2>{t("Invitations", "الدعوات")}</h2>
                  {!home.invitations.length && (
                    <p className="text-sm text-muted-foreground">
                      {t("No pending invitations.", "لا توجد دعوات معلقة.")}
                    </p>
                  )}
                  {home.invitations.map((i) => (
                    <article key={i.id} className="glass-inset space-y-2 rounded-2xl p-3.5">
                      <p className="text-sm">
                        <strong>{i.inviter.fullName}</strong> {t("invited you to", "دعاك إلى")}{" "}
                        <strong>{i.workspaceTitle}</strong> ({i.projectName})
                      </p>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          disabled={busy}
                          onClick={() =>
                            void act(
                              () => api().accept(i.id),
                              () => open(i.workspaceId),
                            )
                          }
                        >
                          <Check size={14} />
                          {t("Accept", "قبول")}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => void act(() => api().decline(i.id))}
                        >
                          <X size={14} />
                          {t("Decline", "رفض")}
                        </Button>
                      </div>
                    </article>
                  ))}
                </section>
                {home.groups.map((g) => (
                  <section
                    key={g.projectId}
                    className="insight-paper space-y-1"
                    aria-label={g.name}
                  >
                    <h2>{g.name || t("Graduation group", "مجموعة التخرج")}</h2>
                    <p className="text-sm">{g.termName}</p>
                    <SemesterLine semester={g.semester} ar={ar} />
                    <p className="text-sm text-muted-foreground">
                      {g.members.map((m) => m.fullName).join(" · ")}
                    </p>
                  </section>
                ))}
              </aside>
            </div>
          )}
        </main>
      </div>
      {home && (
        <CreateWorkspaceDialog
          open={creating}
          home={home}
          ar={ar}
          onClose={() => setCreating(false)}
          onCreated={async (id) => {
            setCreating(false);
            await load();
            open(id);
          }}
        />
      )}
    </div>
  );
}

function CreateWorkspaceDialog({
  open,
  home,
  ar,
  onClose,
  onCreated,
}: {
  open: boolean;
  home: LearningHubHome;
  ar: boolean;
  onClose: () => void;
  onCreated: (id: string) => Promise<void>;
}) {
  const t = (en: string, arText: string) => (ar ? arText : en);
  const [projectId, setProjectId] = useState(home.groups[0]?.projectId ?? "");
  const [title, setTitle] = useState("");
  const [focus, setFocus] = useState<LearningFocus>("HARDWARE_EMBEDDED");
  const [analysisId, setAnalysisId] = useState("");
  const [coreIdea, setCoreIdea] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const group = home.groups.find((g) => g.projectId === projectId);
  const submit = async () => {
    setSaving(true);
    setError("");
    try {
      const created = await api().create({
        projectId,
        title: title.trim(),
        focus,
        ...(analysisId ? { analysisId } : { coreIdea: coreIdea.trim() }),
      });
      setTitle("");
      setCoreIdea("");
      setAnalysisId("");
      await onCreated(created.id);
    } catch (e) {
      setError(learningError(e, ar));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent className="glass-panel glass-strong">
        <DialogHeader>
          <DialogTitle>{t("New learning workspace", "مساحة تعلم جديدة")}</DialogTitle>
          <DialogDescription>
            {t(
              "Only members of your official graduation group can join.",
              "يمكن لأعضاء مجموعة التخرج الرسمية فقط الانضمام.",
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {home.groups.length > 1 && (
            <label className="block text-sm">
              {t("Graduation group", "مجموعة التخرج")}
              <select
                className="mt-1 w-full rounded-md border bg-background p-2"
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  setAnalysisId("");
                }}
              >
                {home.groups.map((g) => (
                  <option key={g.projectId} value={g.projectId}>
                    {g.name} · {g.termName}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block text-sm">
            {t("Title", "العنوان")}
            <Input
              className="mt-1"
              value={title}
              maxLength={120}
              required
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label className="block text-sm">
            {t("Focus", "المجال")}
            <select
              className="mt-1 w-full rounded-md border bg-background p-2"
              value={focus}
              onChange={(e) => setFocus(e.target.value as LearningFocus)}
            >
              {(Object.keys(focusLabels) as LearningFocus[]).map((f) => (
                <option key={f} value={f}>
                  {focusLabels[f][ar ? 1 : 0]}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            {t("Adopt an analyzed project (optional)", "اعتماد مشروع محلل (اختياري)")}
            <select
              className="mt-1 w-full rounded-md border bg-background p-2"
              value={analysisId}
              onChange={(e) => setAnalysisId(e.target.value)}
            >
              <option value="">{t("Start without adopting", "البدء دون اعتماد")}</option>
              {group?.analyses.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                  {a.active ? "" : ` (${t("earlier", "سابق")})`}
                </option>
              ))}
            </select>
          </label>
          {!analysisId && (
            <label className="block text-sm">
              {t("Core idea", "الفكرة الأساسية")}
              <Textarea
                className="mt-1"
                value={coreIdea}
                maxLength={4000}
                onChange={(e) => setCoreIdea(e.target.value)}
              />
            </label>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" disabled={saving || !title.trim() || !projectId}>
            {t("Create workspace", "إنشاء المساحة")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function WorkspaceView({
  id,
  ar,
  onBack,
  onChanged,
  lesson,
  planFocus,
  onLesson,
}: {
  id: string;
  ar: boolean;
  onBack: () => void;
  onChanged: () => Promise<void>;
  lesson: LessonRouteContext | null;
  planFocus: { week?: number; taskId?: string };
  /** Opens a lesson screen, or (with only task/week) returns to the plan at that week and task. */
  onLesson: (context: Partial<LessonRouteContext> | null) => void;
}) {
  const t = (en: string, arText: string) => (ar ? arText : en);
  const [detail, setDetail] = useState<LearningWorkspaceDetail | null>(null);
  const [section, setSection] = useState<LearningSection>(
    lesson || planFocus.week ? "weekly-plan" : "overview",
  );
  const [mentorContext, setMentorContext] = useState<{ taskId?: string; title: string } | null>(
    null,
  );
  const lessonKey = lesson?.topicKey;
  useEffect(() => {
    if (lessonKey) {
      setSection("weekly-plan");
      window.scrollTo?.({ top: 0 });
    }
  }, [lessonKey]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState("");
  const [coreIdea, setCoreIdea] = useState("");
  const [invitee, setInvitee] = useState("");
  const [adoptId, setAdoptId] = useState("");

  const apply = useCallback((value: LearningWorkspaceDetail) => {
    setDetail(value);
    setNotes(value.implementationNotes);
    setCoreIdea(value.coreIdea);
  }, []);
  useEffect(() => {
    setDetail(null);
    setError("");
    api()
      .workspace(id)
      .then(apply, (e) => setError(learningError(e, isArabic())));
  }, [id, apply]);

  const run = async (action: () => Promise<LearningWorkspaceDetail | unknown>, leave = false) => {
    setBusy(true);
    setError("");
    try {
      const result = await action();
      if (leave) onBack();
      else if (result && typeof result === "object" && "sections" in result)
        apply(result as LearningWorkspaceDetail);
      await onChanged();
    } catch (e) {
      setError(learningError(e, ar));
    } finally {
      setBusy(false);
    }
  };
  const archived = detail?.status === "ARCHIVED";
  const dirty = useMemo(
    () =>
      !!detail &&
      (notes !== detail.implementationNotes || (!detail.adoption && coreIdea !== detail.coreIdea)),
    [detail, notes, coreIdea],
  );

  if (!detail)
    return (
      <section className="insight-paper space-y-2" role={error ? "alert" : undefined}>
        <p>{error || t("Loading…", "جارٍ التحميل…")}</p>
        <Button variant="secondary" onClick={onBack}>
          {t("Back to workspaces", "العودة إلى المساحات")}
        </Button>
      </section>
    );
  return (
    <div className="space-y-4">
      <section className="insight-paper space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <button className="text-sm text-muted-foreground underline" onClick={onBack}>
              {t("All workspaces", "كل المساحات")}
            </button>
            <h2 className="text-lg">{detail.title}</h2>
            <p className="text-sm text-muted-foreground">
              {detail.projectName} · {focusLabels[detail.focus][ar ? 1 : 0]}
              {archived ? ` · ${t("Archived", "مؤرشف")}` : ""}
            </p>
            <SemesterLine semester={detail.semester} ar={ar} />
          </div>
          {archived ? (
            <Button disabled={busy} onClick={() => void run(() => api().restore(id))}>
              <ArchiveRestore size={15} />
              {t("Restore", "استعادة")}
            </Button>
          ) : (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void run(() => api().archive(id))}
            >
              <Archive size={15} />
              {t("Archive", "أرشفة")}
            </Button>
          )}
        </div>
        <nav className="flex flex-wrap gap-2" aria-label={t("Workspace sections", "أقسام المساحة")}>
          {detail.sections.map((s) => (
            <Button
              key={s.id}
              size="sm"
              variant="ghost"
              className={
                section === s.id
                  ? "bg-mint text-mint-foreground hover:bg-mint"
                  : "text-muted-foreground"
              }
              aria-pressed={section === s.id}
              onClick={() => {
                if (lesson) onLesson(null);
                setSection(s.id);
              }}
            >
              {sectionLabels[s.id][ar ? 1 : 0]}
              {!s.available && <span className="text-xs opacity-70"> · {t("Soon", "قريبًا")}</span>}
            </Button>
          ))}
        </nav>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </section>

      {!detail.sections.find((s) => s.id === section)?.available ? (
        <section className="insight-paper">
          <h2>{sectionLabels[section][ar ? 1 : 0]}</h2>
          <p className="text-sm text-muted-foreground">{upcomingSection[ar ? 1 : 0]}</p>
        </section>
      ) : section === "weekly-plan" ? (
        <>
          {lesson && (
            <LessonScreen
              key={lesson.topicKey}
              workspaceId={id}
              context={lesson}
              archived={archived}
              ar={ar}
              onBack={() =>
                onLesson({
                  ...(lesson.taskId ? { taskId: lesson.taskId } : {}),
                  ...(lesson.week ? { week: lesson.week } : {}),
                })
              }
              onAskMentor={(input) => {
                setMentorContext(input);
                onLesson(null);
                setSection("ai-mentor");
              }}
            />
          )}
          {/* The plan stays mounted under the lesson screen so expanded weeks and data survive Back. */}
          <div hidden={!!lesson}>
            <LearningPlan
              workspaceId={id}
              archived={archived}
              ar={ar}
              focus={lesson ? {} : planFocus}
              onOpenLesson={(context) => onLesson(context)}
            />
          </div>
        </>
      ) : section === "ai-mentor" ? (
        <LearningMentor workspaceId={id} archived={archived} ar={ar} initial={mentorContext} />
      ) : section === "notes" ? (
        <LearningNotes
          workspaceId={id}
          ar={ar}
          accountId={webClient(import.meta.env).account?.id}
        />
      ) : section === "overview" ? (
        <section className="insight-paper space-y-3">
          <h2>{t("Project idea", "فكرة المشروع")}</h2>
          {detail.adoption ? (
            <div className="glass-inset space-y-1 rounded-2xl p-3.5">
              <strong>{detail.adoption.title}</strong>
              <p className="whitespace-pre-wrap text-sm">{detail.coreIdea}</p>
              <p className="text-xs text-muted-foreground">
                {t("Adopted by", "اعتمده")} {detail.adoption.adoptedBy.fullName} ·{" "}
                {date(detail.adoption.adoptedAt)} ·{" "}
                {t("The core idea is preserved.", "الفكرة الأساسية محفوظة.")}
              </p>
            </div>
          ) : (
            <>
              <Textarea
                aria-label={t("Core idea", "الفكرة الأساسية")}
                value={coreIdea}
                maxLength={4000}
                disabled={archived || busy}
                onChange={(e) => setCoreIdea(e.target.value)}
              />
              {!archived && detail.analyses.length > 0 && (
                <div className="flex flex-wrap items-end gap-2">
                  <label className="text-sm">
                    {t("Adopt an analyzed project", "اعتماد مشروع محلل")}
                    <select
                      className="mt-1 block rounded-md border bg-background p-2"
                      value={adoptId}
                      onChange={(e) => setAdoptId(e.target.value)}
                    >
                      <option value="">{t("Choose…", "اختر…")}</option>
                      {detail.analyses.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Button
                    size="sm"
                    disabled={!adoptId || busy}
                    onClick={() => void run(() => api().adopt(id, adoptId))}
                  >
                    {t("Adopt", "اعتماد")}
                  </Button>
                </div>
              )}
            </>
          )}
          <h2>{t("Implementation adjustments", "تعديلات التنفيذ")}</h2>
          <Textarea
            aria-label={t("Implementation adjustments", "تعديلات التنفيذ")}
            value={notes}
            maxLength={8000}
            disabled={archived || busy}
            onChange={(e) => setNotes(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {t("Last updated by", "آخر تعديل بواسطة")} {detail.updatedBy.fullName} ·{" "}
            {date(detail.updatedAt)}
          </p>
          {!archived && (
            <Button
              disabled={!dirty || busy}
              onClick={() =>
                void run(() =>
                  api().update(id, {
                    expectedUpdatedAt: detail.updatedAt,
                    implementationNotes: notes,
                    ...(detail.adoption ? {} : { coreIdea }),
                  }),
                )
              }
            >
              {t("Save changes", "حفظ التغييرات")}
            </Button>
          )}
          <h2>{t("Report & presentation", "التقرير والعرض التقديمي")}</h2>
          <p className="text-xs text-muted-foreground">
            {t(
              "Open your team's existing editors. Each has an AI Review that points out problems; you make the corrections yourself.",
              "افتح محرري الفريق الحاليين. في كل منهما مراجعة ذكية تشير إلى المشكلات، وأنت من يجري التصحيحات.",
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="secondary" size="sm">
              <Link to="/reports" search={{ type: "final" }}>
                {t("Final report", "التقرير النهائي")}
              </Link>
            </Button>
            <Button asChild variant="secondary" size="sm">
              <Link to="/reports" search={{ type: "presentation" }}>
                {t("Presentation", "العرض التقديمي")}
              </Link>
            </Button>
          </div>
        </section>
      ) : (
        <section className="insight-paper space-y-3">
          <h2>{t("Members", "الأعضاء")}</h2>
          <p className="text-xs text-muted-foreground">
            {t("All members have equal permissions.", "لجميع الأعضاء صلاحيات متساوية.")}
          </p>
          {detail.members.map((m) => (
            <p key={m.id} className="text-sm">
              {m.fullName} · {t("joined", "انضم")} {date(m.joinedAt)}
            </p>
          ))}
          {detail.pendingInvitations.length > 0 && (
            <h2>{t("Pending invitations", "دعوات معلقة")}</h2>
          )}
          {detail.pendingInvitations.map((i) => (
            <div key={i.id} className="flex items-center justify-between gap-2 text-sm">
              <span>
                {i.invitee.fullName} · {t("invited by", "دعاه")} {i.inviter.fullName}
              </span>
              {!archived && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void run(() => api().cancelInvitation(id, i.id))}
                >
                  {t("Cancel", "إلغاء")}
                </Button>
              )}
            </div>
          ))}
          {!archived && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-sm">
                {t("Invite a group member", "دعوة عضو من المجموعة")}
                <select
                  className="mt-1 block rounded-md border bg-background p-2"
                  value={invitee}
                  onChange={(e) => setInvitee(e.target.value)}
                >
                  <option value="">
                    {detail.invitable.length
                      ? t("Choose…", "اختر…")
                      : t("Everyone is already here", "الجميع هنا بالفعل")}
                  </option>
                  {detail.invitable.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                size="sm"
                disabled={!invitee || busy}
                onClick={() =>
                  void run(() =>
                    api()
                      .invite(id, invitee)
                      .then((r) => (setInvitee(""), r)),
                  )
                }
              >
                <UserPlus size={14} />
                {t("Invite", "دعوة")}
              </Button>
            </div>
          )}
          {detail.formerMembers.length > 0 && (
            <>
              <h2>{t("Former members", "أعضاء سابقون")}</h2>
              <p className="text-xs text-muted-foreground">
                {t("Their contributions stay in the workspace.", "تبقى مساهماتهم في المساحة.")}
              </p>
              {detail.formerMembers.map((m) => (
                <p key={m.id} className="text-sm text-muted-foreground">
                  {m.fullName} · {t("left", "غادر")} {date(m.leftAt)}
                </p>
              ))}
            </>
          )}
          <Button
            variant="ghost"
            disabled={busy || detail.members.length < 2}
            title={
              detail.members.length < 2
                ? t("The last member archives instead of leaving.", "آخر عضو يؤرشف بدل المغادرة.")
                : undefined
            }
            onClick={() => void run(() => api().leave(id), true)}
          >
            <LogOut size={14} />
            {t("Leave workspace", "مغادرة المساحة")}
          </Button>
        </section>
      )}
    </div>
  );
}
