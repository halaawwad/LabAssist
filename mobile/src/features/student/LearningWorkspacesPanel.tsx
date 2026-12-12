import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { AppText, Button } from "@/components";
import { Chips, Field, Panel, kit, useCopy } from "@/components/MobileKit";
import { authClient, demoMode } from "@/features/auth/client";
import { LearningPlanPanel } from "./LearningPlanPanel";
import { LessonScreen } from "./TaskLearningPanel";
import type { LessonRouteContext } from "../../../../shared/learning-hub/lesson-view";
import { LearningMentorPanel, LearningNotesPanel } from "./LearningMentorPanel";
import { useLanguage } from "@/i18n";
import { colors } from "@/theme";
import { router, type Href } from "@/native/router";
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

const api = learningHubApi((path, method, body) =>
  authClient.authorizedRequest(path, method, body),
);
const day = (value: string) =>
  new Date(value.length === 10 ? value + "T00:00:00" : value).toLocaleDateString();

function useAr() {
  return useLanguage().language === "ar";
}

function Semester({ semester }: { semester: LearningSemester }) {
  const t = useCopy();
  const ar = useAr();
  return (
    <AppText tone="muted">
      {semester
        ? `${semesterLabels[semester.semesterType][ar ? 1 : 0]} · ${day(semester.startsOn)} – ${day(semester.endsOn)}`
        : t("Semester dates are not set yet.", "لم تحدد مواعيد الفصل بعد.")}
    </AppText>
  );
}

/** Learning Hub workspaces linked to the student's official graduation group. */
export function LearningWorkspacesPanel() {
  const t = useCopy();
  const ar = useAr();
  const [home, setHome] = useState<LearningHubHome | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      setHome(await api.home());
      setError("");
    } catch (e) {
      setError(learningError(e, ar));
    }
  }, [ar]);
  useEffect(() => {
    if (demoMode) return;
    let active = true;
    api.home().then(
      (value) => {
        if (active) setHome(value);
      },
      (e) => {
        if (active) setError(learningError(e, ar));
      },
    );
    return () => {
      active = false;
    };
  }, [ar]);

  const act = async (action: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setError("");
    try {
      await action();
      after?.();
      await load();
    } catch (e) {
      setError(learningError(e, ar));
    } finally {
      setBusy(false);
    }
  };

  if (demoMode)
    return (
      <Panel>
        <AppText>
          {t("Workspaces need a signed-in account.", "تحتاج المساحات إلى حساب مسجل الدخول.")}
        </AppText>
      </Panel>
    );
  if (selected)
    return <WorkspaceDetail id={selected} onBack={() => setSelected(null)} onChanged={load} />;
  if (!home)
    return (
      <Panel>
        <AppText tone={error ? "danger" : "muted"}>
          {error || t("Loading…", "جارٍ التحميل…")}
        </AppText>
        {!!error && (
          <Button
            title={t("Retry", "إعادة المحاولة")}
            variant="secondary"
            onPress={() => void load()}
          />
        )}
      </Panel>
    );
  return (
    <View style={kit.stack}>
      {!!error && (
        <View style={kit.error}>
          <AppText tone="danger">{error}</AppText>
        </View>
      )}
      {home.groups.map((g) => (
        <Panel key={g.projectId} title={g.name || t("Graduation group", "مجموعة التخرج")}>
          <AppText>{g.termName}</AppText>
          <Semester semester={g.semester} />
          <AppText tone="muted">{g.members.map((m) => m.fullName).join(" · ")}</AppText>
        </Panel>
      ))}
      {!home.groups.length && (
        <Panel>
          <AppText>
            {t(
              "You are not a member of an official graduation group yet.",
              "لست عضوًا في مجموعة تخرج رسمية بعد.",
            )}
          </AppText>
        </Panel>
      )}
      {home.invitations.map((i) => (
        <Panel key={i.id} tint={colors.primaryWash}>
          <AppText>
            {i.inviter.fullName} {t("invited you to", "دعاك إلى")} {i.workspaceTitle} (
            {i.projectName})
          </AppText>
          <View style={kit.wrap}>
            <Button
              title={t("Accept", "قبول")}
              size="sm"
              disabled={busy}
              onPress={() =>
                void act(
                  () => api.accept(i.id),
                  () => setSelected(i.workspaceId),
                )
              }
            />
            <Button
              title={t("Decline", "رفض")}
              size="sm"
              variant="secondary"
              disabled={busy}
              onPress={() => void act(() => api.decline(i.id))}
            />
          </View>
        </Panel>
      ))}
      <Panel title={t("Your workspaces", "مساحات عملك")}>
        {!home.workspaces.length && (
          <AppText tone="muted">{t("No workspaces yet.", "لا توجد مساحات بعد.")}</AppText>
        )}
        {home.workspaces.map((w) => (
          <Button
            key={w.id}
            variant="secondary"
            title={`${w.title} · ${focusLabels[w.focus][ar ? 1 : 0]}${w.status === "ARCHIVED" ? ` · ${t("Archived", "مؤرشف")}` : ""}`}
            onPress={() => setSelected(w.id)}
          />
        ))}
        {home.groups.length > 0 && !creating && (
          <Button title={t("New workspace", "مساحة جديدة")} onPress={() => setCreating(true)} />
        )}
      </Panel>
      {creating && (
        <CreateWorkspace
          home={home}
          onCancel={() => setCreating(false)}
          onCreated={async (id) => {
            setCreating(false);
            await load();
            setSelected(id);
          }}
        />
      )}
    </View>
  );
}

function CreateWorkspace({
  home,
  onCancel,
  onCreated,
}: {
  home: LearningHubHome;
  onCancel: () => void;
  onCreated: (id: string) => Promise<void>;
}) {
  const t = useCopy();
  const ar = useAr();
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
      const created = await api.create({
        projectId,
        title: title.trim(),
        focus,
        ...(analysisId ? { analysisId } : { coreIdea: coreIdea.trim() }),
      });
      await onCreated(created.id);
    } catch (e) {
      setError(learningError(e, ar));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Panel title={t("New learning workspace", "مساحة تعلم جديدة")}>
      {home.groups.length > 1 && (
        <Chips
          accessibilityLabel={t("Graduation group", "مجموعة التخرج")}
          value={projectId}
          onChange={(id) => {
            setProjectId(id);
            setAnalysisId("");
          }}
          options={home.groups.map((g) => ({ id: g.projectId, label: g.name || g.termName }))}
        />
      )}
      <Field label={t("Title", "العنوان")} value={title} maxLength={120} onChangeText={setTitle} />
      <AppText variant="heading">{t("Focus", "المجال")}</AppText>
      <Chips
        accessibilityLabel={t("Focus", "المجال")}
        value={focus}
        onChange={(id) => setFocus(id as LearningFocus)}
        options={(Object.keys(focusLabels) as LearningFocus[]).map((f) => ({
          id: f,
          label: focusLabels[f][ar ? 1 : 0],
        }))}
      />
      <AppText variant="heading">{t("Adopt an analyzed project", "اعتماد مشروع محلل")}</AppText>
      <Chips
        accessibilityLabel={t("Adopt an analyzed project", "اعتماد مشروع محلل")}
        value={analysisId || "none"}
        onChange={(id) => setAnalysisId(id === "none" ? "" : id)}
        options={[
          { id: "none", label: t("Without adopting", "دون اعتماد") },
          ...(group?.analyses ?? []).map((a) => ({ id: a.id, label: a.title })),
        ]}
      />
      {!analysisId && (
        <Field
          label={t("Core idea", "الفكرة الأساسية")}
          value={coreIdea}
          maxLength={4000}
          multiline
          onChangeText={setCoreIdea}
        />
      )}
      {!!error && <AppText tone="danger">{error}</AppText>}
      <View style={kit.wrap}>
        <Button
          title={t("Create workspace", "إنشاء المساحة")}
          disabled={saving || !title.trim() || !projectId}
          onPress={() => void submit()}
        />
        <Button title={t("Cancel", "إلغاء")} variant="tertiary" onPress={onCancel} />
      </View>
    </Panel>
  );
}

function WorkspaceDetail({
  id,
  onBack,
  onChanged,
}: {
  id: string;
  onBack: () => void;
  onChanged: () => Promise<void>;
}) {
  const t = useCopy();
  const ar = useAr();
  const [detail, setDetail] = useState<LearningWorkspaceDetail | null>(null);
  const [section, setSection] = useState<LearningSection>("overview");
  // Lesson screen over the plan; `planFocus` restores the week and task on Back.
  const [lesson, setLesson] = useState<LessonRouteContext | null>(null);
  const [planFocus, setPlanFocus] = useState<{ week?: number; taskId?: string }>({});
  const [mentorContext, setMentorContext] = useState<{ taskId?: string; title: string } | null>(null);
  const [notes, setNotes] = useState("");
  const [coreIdea, setCoreIdea] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const apply = useCallback((value: LearningWorkspaceDetail) => {
    setDetail(value);
    setNotes(value.implementationNotes);
    setCoreIdea(value.coreIdea);
  }, []);
  useEffect(() => {
    api.workspace(id).then(apply, (e) => setError(learningError(e, ar)));
  }, [id, apply, ar]);
  const run = async (action: () => Promise<unknown>, leave = false) => {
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

  if (!detail)
    return (
      <Panel>
        <AppText tone={error ? "danger" : "muted"}>
          {error || t("Loading…", "جارٍ التحميل…")}
        </AppText>
        <Button title={t("Back", "رجوع")} variant="secondary" onPress={onBack} />
      </Panel>
    );
  const archived = detail.status === "ARCHIVED";
  const available = detail.sections.find((s) => s.id === section)?.available;
  return (
    <View style={kit.stack}>
      <Panel tint={colors.primaryWash}>
        <Button
          title={t("All workspaces", "كل المساحات")}
          variant="tertiary"
          size="sm"
          onPress={onBack}
        />
        <AppText variant="title">{detail.title}</AppText>
        <AppText tone="muted">
          {detail.projectName} · {focusLabels[detail.focus][ar ? 1 : 0]}
          {archived ? ` · ${t("Archived", "مؤرشف")}` : ""}
        </AppText>
        <Semester semester={detail.semester} />
        <Button
          title={archived ? t("Restore", "استعادة") : t("Archive", "أرشفة")}
          variant={archived ? "primary" : "secondary"}
          size="sm"
          disabled={busy}
          onPress={() => void run(() => (archived ? api.restore(id) : api.archive(id)))}
        />
      </Panel>
      <Chips
        accessibilityLabel={t("Workspace sections", "أقسام المساحة")}
        value={section}
        onChange={(value) => {
          setLesson(null);
          setSection(value as LearningSection);
        }}
        options={detail.sections.map((s) => ({
          id: s.id,
          label: `${sectionLabels[s.id][ar ? 1 : 0]}${s.available ? "" : ` · ${t("Soon", "قريبًا")}`}`,
        }))}
      />
      {!!error && (
        <View style={kit.error}>
          <AppText tone="danger">{error}</AppText>
        </View>
      )}
      {!available ? (
        <Panel title={sectionLabels[section][ar ? 1 : 0]}>
          <AppText tone="muted">{upcomingSection[ar ? 1 : 0]}</AppText>
        </Panel>
      ) : section === "weekly-plan" ? (
        <>
          {lesson && (
            <LessonScreen
              key={lesson.topicKey}
              workspaceId={id}
              context={lesson}
              archived={archived}
              onBack={() => {
                setPlanFocus({ ...(lesson.week ? { week: lesson.week } : {}), ...(lesson.taskId ? { taskId: lesson.taskId } : {}) });
                setLesson(null);
              }}
              onAskMentor={(input) => {
                setMentorContext(input);
                setLesson(null);
                setSection("ai-mentor");
              }}
            />
          )}
          {/* Kept mounted under the lesson screen so expanded weeks and loaded data survive Back. */}
          <View style={{ display: lesson ? "none" : "flex" }}>
            <LearningPlanPanel workspaceId={id} archived={archived} focus={planFocus} onOpenLesson={setLesson} />
          </View>
        </>
      ) : section === "ai-mentor" ? (
        <LearningMentorPanel workspaceId={id} archived={archived} initial={mentorContext} />
      ) : section === "notes" ? (
        <LearningNotesPanel workspaceId={id} />
      ) : section === "overview" ? (
        <Panel title={t("Project idea", "فكرة المشروع")}>
          {detail.adoption ? (
            <>
              <AppText variant="heading">{detail.adoption.title}</AppText>
              <AppText>{detail.coreIdea}</AppText>
              <AppText tone="muted">
                {t("Adopted by", "اعتمده")} {detail.adoption.adoptedBy.fullName} ·{" "}
                {t("The core idea is preserved.", "الفكرة الأساسية محفوظة.")}
              </AppText>
            </>
          ) : (
            <>
              <Field
                label={t("Core idea", "الفكرة الأساسية")}
                value={coreIdea}
                multiline
                maxLength={4000}
                editable={!archived}
                onChangeText={setCoreIdea}
              />
              {!archived &&
                detail.analyses.map((a) => (
                  <Button
                    key={a.id}
                    size="sm"
                    variant="secondary"
                    title={`${t("Adopt", "اعتماد")}: ${a.title}`}
                    disabled={busy}
                    onPress={() => void run(() => api.adopt(id, a.id))}
                  />
                ))}
            </>
          )}
          <Field
            label={t("Implementation adjustments", "تعديلات التنفيذ")}
            value={notes}
            multiline
            maxLength={8000}
            editable={!archived}
            onChangeText={setNotes}
          />
          <AppText tone="muted">
            {t("Last updated by", "آخر تعديل بواسطة")} {detail.updatedBy.fullName} ·{" "}
            {day(detail.updatedAt)}
          </AppText>
          {!archived && (
            <Button
              title={t("Save changes", "حفظ التغييرات")}
              disabled={
                busy ||
                (notes === detail.implementationNotes &&
                  (!!detail.adoption || coreIdea === detail.coreIdea))
              }
              onPress={() =>
                void run(() =>
                  api.update(id, {
                    expectedUpdatedAt: detail.updatedAt,
                    implementationNotes: notes,
                    ...(detail.adoption ? {} : { coreIdea }),
                  }),
                )
              }
            />
          )}
          <AppText variant="heading">{t("Report & presentation", "التقرير والعرض التقديمي")}</AppText>
          <AppText variant="caption" tone="muted">
            {t(
              "Open your team's existing editors. Each has an AI Review that points out problems; you make the corrections yourself.",
              "افتح محرري الفريق الحاليين. في كل منهما مراجعة ذكية تشير إلى المشكلات، وأنت من يجري التصحيحات.",
            )}
          </AppText>
          <View style={kit.wrap}>
            <Button
              title={t("Final report", "التقرير النهائي")}
              variant="soft"
              onPress={() => router.push("/student/reports?kind=final" as Href)}
            />
            <Button
              title={t("Presentation", "العرض التقديمي")}
              variant="soft"
              onPress={() => router.push("/student/reports?kind=presentation" as Href)}
            />
          </View>
        </Panel>
      ) : (
        <Panel title={t("Team", "الفريق")}>
          <AppText tone="muted">
            {t("All members have equal permissions.", "لجميع الأعضاء صلاحيات متساوية.")}
          </AppText>
          {detail.members.map((m) => (
            <AppText key={m.id}>{m.fullName}</AppText>
          ))}
          {detail.pendingInvitations.map((i) => (
            <View key={i.id} style={kit.row}>
              <AppText tone="muted" style={{ flex: 1 }}>
                {i.invitee.fullName} · {t("invited", "مدعو")}
              </AppText>
              {!archived && (
                <Button
                  title={t("Cancel", "إلغاء")}
                  size="sm"
                  variant="tertiary"
                  disabled={busy}
                  onPress={() => void run(() => api.cancelInvitation(id, i.id))}
                />
              )}
            </View>
          ))}
          {!archived &&
            detail.invitable.map((p) => (
              <Button
                key={p.id}
                size="sm"
                variant="secondary"
                title={`${t("Invite", "دعوة")} ${p.fullName}`}
                disabled={busy}
                onPress={() => void run(() => api.invite(id, p.id))}
              />
            ))}
          {detail.formerMembers.length > 0 && (
            <>
              <AppText variant="heading">{t("Former members", "أعضاء سابقون")}</AppText>
              <AppText tone="muted">
                {t("Their contributions stay in the workspace.", "تبقى مساهماتهم في المساحة.")}
              </AppText>
              {detail.formerMembers.map((m) => (
                <AppText key={m.id} tone="muted">
                  {m.fullName}
                </AppText>
              ))}
            </>
          )}
          <Button
            title={t("Leave workspace", "مغادرة المساحة")}
            variant="tertiary"
            disabled={busy || detail.members.length < 2}
            onPress={() => void run(() => api.leave(id), true)}
          />
        </Panel>
      )}
    </View>
  );
}
