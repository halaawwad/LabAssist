import { LiveProjectReports } from "@/native/reports/liveProjectReports";
import {
  LiveWeeklyStudent,
  LiveWeeklySupervisor,
  type LiveReportsData,
} from "@/native/reports/liveWeekly";
import { demoMode } from "@/features/auth/client";
import { TouchTarget as Pressable } from "@/components/TouchTarget";
import { MobileModal as Modal } from "@/components/MobileModal";
import { PresentationEditor } from "@/native/reports/PresentationEditor";
import { useState } from "react";
import { ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { X } from "lucide-react-native";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import Svg, { Rect, Ellipse, Text as SvgText } from "react-native-svg";
import { AppText, Button } from "@/components";
import { Chips, Field, Panel, SelectField, kit, useCopy } from "@/components/MobileKit";
import { useWorkspace } from "@/state/WorkspaceProvider";
import { useStatusLabel } from "@/features/shared/reportLabels";
import type { Report, ReportKind } from "@/domain/workspace";
import { colors } from "@/theme";
import templates from "../../../assets/data/templates.json";
import { FinalReportEditor } from "@/native/reports/FinalReportEditor";
import { Disclosure } from "@/components/Disclosure";
import { WeeklyReportEditor } from "@/native/reports/WeeklyReportEditor";

const labels: Record<string, [string, string]> = {
  progressPercent: [
    "Project progress (%)",
    "\u0646\u0633\u0628\u0629 \u062a\u0642\u062f\u0645 \u0627\u0644\u0645\u0634\u0631\u0648\u0639 (%)",
  ],
  hasDelays: ["Delays reported", "\u0627\u0644\u062a\u0623\u062e\u064a\u0631\u0627\u062a"],
  recovery: [
    "Recovery plan",
    "\u062e\u0637\u0629 \u0627\u0644\u0645\u0639\u0627\u0644\u062c\u0629",
  ],
  completed: ["Completed work", "العمل المنجز"],
  progress: ["Progress", "التقدم"],
  tasks: ["Tasks completed", "المهام المنجزة"],
  delays: ["Delays", "التأخير"],
  problems: ["Problems", "المشاكل"],
  plan: ["Next week plan", "خطة الأسبوع القادم"],
};
const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
export function ReportsPanel({
  supervisor = false,
  onlyFinal = false,
  liveData,
  initialKind,
  onKindChange,
  semesterFilter,
  onSemesterFilterChange,
  chosenGroup,
  onGroupChange,
}: {
  chosenGroup?: string | null;
  onGroupChange?: (id: string) => void;
  semesterFilter?: string;
  onSemesterFilterChange?: (semester: string) => void;
  onKindChange?: (kind: ReportKind) => void;
  liveData?: LiveReportsData;
  initialKind?: ReportKind;
  supervisor?: boolean;
  onlyFinal?: boolean;
}) {
  const local = useWorkspace();
  const state = liveData ? { ...local.state, ...liveData.state } : local.state;
  const actorId = liveData?.actorId ?? local.actorId,
    act = liveData?.act ?? local.act;
  const t = useCopy();
  const statusLabel = useStatusLabel();
  const [kind, setLocalKind] = useState<ReportKind>(
    initialKind ?? (onlyFinal ? "final" : "weekly"),
  );
  const setKind = (next: ReportKind) => {
    setLocalKind(next);
    onKindChange?.(next);
  };
  const [selected, setSelected] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string> | null>(null);
  const [feedback, setFeedback] = useState("");
  const [section, setSection] = useState("");
  const [preview, setPreview] = useState(false);
  const [slide, setSlide] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [showDrafts, setShowDrafts] = useState(false);
  const [changingWindow, setChangingWindow] = useState<string | null>(null);
  const [localChosenProject, setLocalChosenProject] = useState<string | null>(null);
  const chosenProject = chosenGroup !== undefined ? chosenGroup : localChosenProject;
  const setChosenProject = (id: string) => {
    setLocalChosenProject(id);
    onGroupChange?.(id);
  };
  const [localSemester, setLocalSemester] = useState("current");
  const semester = semesterFilter ?? localSemester;
  const setSemester = (value: string) => {
    setLocalSemester(value);
    onSemesterFilterChange?.(value);
  };
  const semesterProjects = state.projects.filter((p) =>
    semester === "current" ? p.currentTerm !== false : p.termId === semester,
  );
  const previousTerms = [
    ...new Map(
      state.projects
        .filter((p) => p.currentTerm === false && p.termId)
        .map((p) => [p.termId!, p.termName || t("Previous semester", "الفصل السابق")]),
    ).entries(),
  ];
  const semesterPicker = supervisor && (
    <Panel>
      <SelectField
        label={t("Semester", "الفصل الدراسي")}
        value={semester}
        options={[
          { id: "current", label: t("Current semester", "الفصل الحالي") },
          ...previousTerms.map(([id, label]) => ({
            id,
            label,
            detail: t("Read only", "للقراءة فقط"),
          })),
        ]}
        onChange={(value) => {
          setSemester(value);
          setSelected(null);
          setFields(null);
        }}
      />
      {semester !== "current" && (
        <AppText tone="muted">
          {t("Previous semester · Read only", "فصل سابق · للقراءة فقط")}
        </AppText>
      )}
    </Panel>
  );
  const assignedGroups = semesterProjects.filter((p) => p.supervisorIds.includes(actorId));
  const activeGroup = assignedGroups.find((p) => p.id === chosenProject) ?? assignedGroups[0];
  const groupPicker = supervisor && kind !== "weekly" && assignedGroups.length > 0 && (
    <Panel>
      {liveData?.refreshReports && (
        <Button
          title={t("Refresh reports", "تحديث التقارير")}
          variant="ghost"
          size="sm"
          onPress={liveData.refreshReports}
        />
      )}
      <SelectField
        label={t("Project group", "المجموعة / المشروع")}
        value={activeGroup?.id ?? ""}
        options={assignedGroups.map((p) => ({ id: p.id, label: p.title }))}
        onChange={(id) => {
          setChosenProject(id);
          setSelected(null);
          setFields(null);
        }}
      />
    </Panel>
  );
  const windowControls = supervisor && kind !== "weekly" && liveData?.setReportWindow && (
    <Panel tint={colors.primaryWash}>
      <AppText variant="heading">{t("Submission settings", "فتح وإغلاق التسليم")}</AppText>
      <AppText tone="muted">
        {kind === "final" ? t("Final report", "التقرير النهائي") : t("Presentation", "البرزنتيشن")}
      </AppText>
      {assignedGroups
        .filter((p) => p.id === activeGroup?.id)
        .map((project) => {
          const isOpen = kind === "final" ? project.finalOpen : project.presentationOpen;
          return (
            <View
              key={project.id}
              style={{ gap: 10, paddingVertical: 12, borderTopWidth: 1, borderTopColor: "#d7e0cc" }}
            >
              <AppText weight="semibold">{project.title}</AppText>
              <AppText tone="muted">
                {project.readOnly
                  ? t("Archived · Read only", "مؤرشف · للقراءة فقط")
                  : isOpen
                    ? t("Open for editing and submission", "مفتوح للتعديل والتسليم")
                    : t("Editing and submission closed", "التعديل والتسليم مغلقان")}
              </AppText>
              {!project.readOnly && (
                <Button
                  title={
                    isOpen
                      ? t("Close submissions", "إغلاق التسليم")
                      : t("Open submissions", "فتح التسليم")
                  }
                  variant={isOpen ? "soft" : "primary"}
                  loading={changingWindow === project.id}
                  disabled={changingWindow !== null}
                  onPress={async () => {
                    setChangingWindow(project.id);
                    try {
                      await liveData.setReportWindow!(project.id, !isOpen);
                    } finally {
                      setChangingWindow(null);
                    }
                  }}
                />
              )}
            </View>
          );
        })}
      {!!liveData.error && (
        <AppText accessibilityRole="alert" tone="danger">
          {liveData.error}
        </AppText>
      )}
    </Panel>
  );
  const reports = state.reports.filter(
    (r) =>
      r.kind === kind &&
      (!supervisor || kind === "weekly" || r.projectId === activeGroup?.id) &&
      semesterProjects.some(
        (p) =>
          p.id === r.projectId &&
          (supervisor ? p.supervisorIds.includes(actorId) : p.studentIds.includes(actorId)),
      ) &&
      (!supervisor || r.status !== "draft"),
  );
  const report = reports.find((r) => r.id === selected);
  const draft = fields ?? report?.fields ?? {};
  const title = state.projects.find((p) => p.id === report?.projectId)?.title ?? "";
  const [template, setTemplate] = useState("margin");
  const [color, setColor] = useState("#526443");
  const open = async (r: Report) => {
    setSelected(r.id);
    setFields(null);
    setFeedback("");
    setSection("");
    setTemplate(r.template);
    setColor(r.color);
    if (supervisor) await act({ type: "report.view", id: r.id });
  };
  async function save() {
    if (!report) return false;
    return await act({ type: "report.save", id: report.id, fields: draft, template, color });
  }
  async function exportPDF() {
    setExporting(true);
    setExportError("");
    try {
      const html = `<html><head><meta charset="UTF-8"><style>body{font:16px sans-serif;color:#0d1528;padding:32px}h1,h2{color:${color}}section{margin:24px 0;break-inside:avoid}p{white-space:pre-wrap}</style></head><body><h1>${escapeHtml(title)}</h1>${Object.entries(
        draft,
      )
        .map(
          ([k, v]) =>
            `<section><h2>${escapeHtml(labels[k]?.[0] ?? k)}</h2><p dir="auto">${escapeHtml(v)}</p></section>`,
        )
        .join("")}</body></html>`;
      const file = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync())
        await Sharing.shareAsync(file.uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf" });
      else
        setExportError(
          t("Sharing is unavailable on this device.", "المشاركة غير متاحة على هذا الجهاز."),
        );
    } catch {
      setExportError(
        t("Could not export the PDF. Please retry.", "تعذر تصدير PDF. يرجى المحاولة مجددًا."),
      );
    } finally {
      setExporting(false);
    }
  }
  const hero = !supervisor && (
    <View style={{ gap: 4 }}>
      <AppText variant="caption" tone="muted">
        {t(
          "Weekly updates, final report and presentation.",
          "\u062a\u0642\u0627\u0631\u064a\u0631 \u0623\u0633\u0628\u0648\u0639\u064a\u0629 \u0648\u062a\u0642\u0631\u064a\u0631 \u0646\u0647\u0627\u0626\u064a \u0648\u0639\u0631\u0636 \u062a\u0642\u062f\u064a\u0645\u064a.",
        )}
      </AppText>
    </View>
  );
  if (liveData?.loading)
    return (
      <Panel>
        <AppText>{t("Loading reports…", "جارٍ تحميل التقارير…")}</AppText>
      </Panel>
    );
  if (kind !== "weekly" && !demoMode && !liveData) {
    return (
      <LiveProjectReports
        kind={kind}
        selectedProject={chosenProject}
        selectedSemester={semester}
        render={(data) => (
          <ReportsPanel
            key={kind}
            supervisor={supervisor}
            liveData={data}
            chosenGroup={chosenProject}
            onGroupChange={setChosenProject}
            semesterFilter={semester}
            onSemesterFilterChange={setSemester}
            initialKind={kind}
            onKindChange={setKind}
          />
        )}
      />
    );
  }
  if (kind === "weekly" && !demoMode && !liveData) {
    if (supervisor)
      return (
        <LiveWeeklySupervisor
          render={(data) => (
            <ReportsPanel
              supervisor
              liveData={data}
              onKindChange={setKind}
              chosenGroup={chosenProject}
              onGroupChange={setChosenProject}
              semesterFilter={semester}
              onSemesterFilterChange={setSemester}
            />
          )}
        />
      );
    return (
      <View style={kit.stack}>
        {hero}
        {semesterPicker}
        {groupPicker}
        {windowControls}
        <Chips
          options={[
            { id: "weekly", label: t("Weekly", "أسبوعي") },
            { id: "final", label: t("Final report", "النهائي") },
            { id: "presentation", label: t("Presentation", "العرض") },
          ]}
          value={kind}
          onChange={(v) => setKind(v as ReportKind)}
        />
        {supervisor ? (
          <LiveWeeklySupervisor
            render={(data) => (
              <ReportsPanel
                supervisor
                liveData={data}
                onKindChange={setKind}
                chosenGroup={chosenProject}
                onGroupChange={setChosenProject}
                semesterFilter={semester}
                onSemesterFilterChange={setSemester}
              />
            )}
          />
        ) : (
          <LiveWeeklyStudent />
        )}
      </View>
    );
  }
  if (kind === "weekly" && !supervisor && reports.length) {
    const weeklyReport = report ?? [...reports].sort((a, b) => b.week - a.week)[0];
    return (
      <View style={kit.stack}>
        {hero}
        {semesterPicker}
        {groupPicker}
        {windowControls}
        {!!liveData?.error && (
          <AppText accessibilityRole="alert" tone="danger">
            {liveData.error}
          </AppText>
        )}
        <Chips
          options={[
            { id: "weekly", label: t("Weekly", "أسبوعي") },
            { id: "final", label: t("Final report", "النهائي") },
            { id: "presentation", label: t("Presentation", "العرض") },
          ]}
          value={kind}
          onChange={(v) => {
            setKind(v as ReportKind);
            setSelected(null);
          }}
        />
        <WeeklyReportEditor key={weeklyReport.id} report={weeklyReport} onSelect={setSelected} />
      </View>
    );
  }
  if (kind === "presentation" && reports.length) {
    const deckReport = report ?? reports[0];
    return (
      <View style={kit.stack}>
        {semesterPicker}
        {groupPicker}
        {windowControls}
        <Chips
          value={kind}
          onChange={(v) => {
            setKind(v as ReportKind);
            setSelected(null);
          }}
          options={[
            { id: "weekly", label: t("Weekly", "أسبوعي") },
            { id: "final", label: t("Final report", "النهائي") },
            { id: "presentation", label: t("Presentation", "العرض") },
          ]}
        />
        <PresentationEditor
          key={deckReport.id}
          report={deckReport}
          supervisor={supervisor}
          onClose={() => {
            setKind("weekly");
            setSelected(null);
          }}
        />
      </View>
    );
  }
  if (kind === "final" && reports.length) {
    const finalReport = report ?? reports[0];
    return (
      <View style={kit.stack}>
        {hero}
        {semesterPicker}
        {groupPicker}
        {windowControls}
        {!!liveData?.error && (
          <AppText accessibilityRole="alert" tone="danger">
            {liveData.error}
          </AppText>
        )}
        <Chips
          options={[
            { id: "weekly", label: t("Weekly", "أسبوعي") },
            { id: "final", label: t("Final report", "النهائي") },
            { id: "presentation", label: t("Presentation", "العرض") },
          ]}
          value={kind}
          onChange={(v) => {
            setKind(v as ReportKind);
            setSelected(null);
          }}
        />
        <FinalReportEditor
          key={finalReport.id}
          report={finalReport}
          supervisor={supervisor}
          onClose={() => {
            setKind("weekly");
            setSelected(null);
          }}
        />
      </View>
    );
  }
  return (
    <View style={kit.stack}>
      {hero}
      {semesterPicker}
      {groupPicker}
      {windowControls}
      {!!liveData?.error && (
        <AppText accessibilityRole="alert" tone="danger">
          {liveData.error}
        </AppText>
      )}
      <Chips
        options={[
          { id: "weekly", label: t("Weekly", "أسبوعي") },
          { id: "final", label: t("Final report", "النهائي") },
          { id: "presentation", label: t("Presentation", "العرض") },
        ]}
        value={kind}
        onChange={(v) => {
          setKind(v as ReportKind);
          setSelected(null);
          setFields(null);
        }}
      />
      {!supervisor && kind === "weekly" && !report && (
        <Button
          title={t("Start next weekly report", "بدء التقرير الأسبوعي التالي")}
          variant="soft"
          onPress={async () => {
            const project = state.projects.find((p) => p.studentIds.includes(actorId));
            if (!project) return;
            const week =
              Math.max(
                0,
                ...state.reports
                  .filter((r) => r.projectId === project.id && r.kind === "weekly")
                  .map((r) => r.week),
              ) + 1;
            await act({ type: "weekly.create", projectId: project.id, week });
            setShowDrafts(true);
          }}
        />
      )}
      {!supervisor && !report && (
        <Button
          title={`${t("Saved Drafts", "المسودات المحفوظة")} (${reports.filter((x) => x.status === "draft").length})`}
          variant="soft"
          onPress={() => setShowDrafts(!showDrafts)}
        />
      )}
      {!report &&
        supervisor &&
        semesterProjects
          .filter((p) => reports.some((r) => r.projectId === p.id))
          .map((project) => (
            <Panel key={project.id}>
              <AppText variant="heading">{project.title}</AppText>
              <AppText tone="muted">{project.termName}</AppText>
              <Disclosure
                title={`${t("Reports", "التقارير")} · ${reports.filter((r) => r.projectId === project.id).length}`}
              >
                {reports
                  .filter((r) => r.projectId === project.id)
                  .sort((a, b) => b.week - a.week)
                  .map((r) => (
                    <View
                      key={r.id}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 12,
                        paddingVertical: 10,
                        borderTopWidth: 1,
                        borderTopColor: "#e3e8db",
                      }}
                    >
                      <View style={{ flex: 1, gap: 4 }}>
                        <AppText weight="semibold">
                          {t(`Week ${r.week}`, `الأسبوع ${r.week}`)}
                        </AppText>
                        <AppText variant="caption" tone="muted">
                          {statusLabel(r.status)}
                        </AppText>
                      </View>
                      <Button
                        title={t("Open", "فتح")}
                        variant="soft"
                        size="sm"
                        onPress={async () => await open(r)}
                      />
                    </View>
                  ))}
              </Disclosure>
            </Panel>
          ))}
      {!report &&
        !supervisor &&
        reports
          .filter((r) => r.status !== "draft" || showDrafts)
          .map((r) => (
            <Panel key={r.id}>
              <AppText variant="heading">
                {state.projects.find((p) => p.id === r.projectId)?.title}
              </AppText>
              <AppText tone="muted">
                {t(`Week ${r.week}`, `الأسبوع ${r.week}`)} · {statusLabel(r.status)}
              </AppText>
              <Button title={t("Open", "فتح")} variant="soft" onPress={async () => await open(r)} />
            </Panel>
          ))}
      {!report && !reports.length && (
        <Panel>
          <AppText>
            {t(
              activeGroup && kind !== "weekly"
                ? `No ${kind === "final" ? "final report PDF" : "presentation"} has been submitted by ${activeGroup.title} yet.`
                : "No submitted work to review yet.",
              activeGroup && kind !== "weekly"
                ? `لم تسلّم مجموعة ${activeGroup.title} ${kind === "final" ? "ملف التقرير النهائي" : "البرزنتيشن"} بعد.`
                : "لا توجد تسليمات للمراجعة حاليًا.",
            )}
          </AppText>
        </Panel>
      )}
      {report && (
        <>
          <Button
            title={t("All reports", "كل التقارير")}
            variant="ghost"
            onPress={() => {
              setSelected(null);
              setFields(null);
            }}
          />
          <Panel tint={colors.primaryWash}>
            <AppText variant="heading">{title}</AppText>
            <AppText>{statusLabel(report.status)}</AppText>
            {report.submittedAt && (
              <AppText variant="caption" tone="muted">
                {new Date(report.submittedAt).toLocaleString()}
              </AppText>
            )}
          </Panel>
          {kind === "presentation" && !supervisor && report.status === "draft" && (
            <>
              <AppText variant="heading">{t("Layout template", "قالب التصميم")}</AppText>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 12 }}
              >
                {templates.map((p) => (
                  <Pressable
                    key={p.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: template === p.id }}
                    onPress={() => setTemplate(p.id)}
                    style={[
                      s.template,
                      template === p.id && { borderColor: color, borderWidth: 2 },
                    ]}
                  >
                    <TemplatePreview
                      template={p.id}
                      title={t("Your project", "مشروعك")}
                      body={t("Your ideas, clearly presented.", "أفكارك بوضوح.")}
                      color={color}
                    />
                    <AppText variant="caption">{p.name}</AppText>
                  </Pressable>
                ))}
              </ScrollView>
              <AppText variant="label">{t("Accent color", "لون القالب")}</AppText>
              <Chips
                value={color}
                options={["#526443", "#547a9d", "#86629a", "#a05272", "#387f7d", "#394253"].map(
                  (c) => ({ id: c, label: c }),
                )}
                onChange={setColor}
              />
            </>
          )}
          <Panel>
            {Object.entries(draft).map(([key, value]) => (
              <View
                key={key}
                style={{
                  paddingVertical: 12,
                  gap: 8,
                  borderBottomWidth: 1,
                  borderColor: "#e5eadf",
                }}
              >
                {!supervisor && report.status === "draft" ? (
                  <Field
                    label={labels[key] ? t(...labels[key]) : key}
                    value={value}
                    multiline
                    onChangeText={(text) => setFields({ ...draft, [key]: text })}
                  />
                ) : (
                  <>
                    <AppText variant="heading">{labels[key] ? t(...labels[key]) : key}</AppText>
                    <AppText>{value || "—"}</AppText>
                  </>
                )}
              </View>
            ))}
          </Panel>
          {!supervisor && report.status === "draft" && (
            <View style={kit.wrap}>
              <Button title={t("Save draft", "حفظ المسودة")} onPress={save} />
              <Button
                title={t("Review before submitting", "مراجعة قبل التسليم")}
                variant="soft"
                onPress={async () => {
                  if (await save()) setPreview(true);
                }}
              />
            </View>
          )}
          {(!supervisor || report.status !== "draft") && (
            <Button
              title={
                kind === "presentation"
                  ? t("Present full screen", "عرض بملء الشاشة")
                  : t("Paper preview", "معاينة الورقة")
              }
              variant="soft"
              onPress={() => {
                setSlide(0);
                setPreview(true);
              }}
            />
          )}
          {!supervisor &&
            report.kind === "weekly" &&
            report.status === "submitted" &&
            !report.openedBy.length && (
              <Button
                title={t("Withdraw and edit", "سحب للتعديل")}
                variant="ghost"
                onPress={async () => await act({ type: "report.withdraw", id: report.id })}
              />
            )}
          {report.feedback.map((f) => (
            <Panel key={f.id} tint={colors.softBlue}>
              <AppText weight="semibold">
                {state.users.find((u) => u.id === f.authorId)?.name}
              </AppText>
              <AppText variant="caption" tone="muted">
                {f.section || t("General feedback", "ملاحظات عامة")}
              </AppText>
              <AppText>{f.body}</AppText>
            </Panel>
          ))}
          {supervisor && !state.projects.find((p) => p.id === report.projectId)?.readOnly && (
            <Panel title={t("Supervisor feedback", "ملاحظات المشرف")}>
              <Field
                label={t("Section / slide (optional)", "القسم / السلايد (اختياري)")}
                value={section}
                onChangeText={setSection}
              />
              <Field
                label={t("Your feedback", "الملاحظات")}
                multiline
                value={feedback}
                onChangeText={setFeedback}
              />
              <View style={kit.wrap}>
                <Button
                  title={t("Reviewed", "تمت المراجعة")}
                  disabled={!feedback.trim()}
                  onPress={async () => {
                    if (
                      await act({
                        type: "report.review",
                        submissionId: report.history?.at(-1)?.id ?? "",
                        id: report.id,
                        body: feedback,
                        section,
                        status: "reviewed",
                      })
                    )
                      setFeedback("");
                  }}
                />
                <Button
                  title={t("Needs changes", "بحاجة تعديلات")}
                  variant="soft"
                  disabled={!feedback.trim()}
                  onPress={async () => {
                    if (
                      await act({
                        type: "report.review",
                        submissionId: report.history?.at(-1)?.id ?? "",
                        id: report.id,
                        body: feedback,
                        section,
                        status: "changes",
                      })
                    )
                      setFeedback("");
                  }}
                />
              </View>
              {report.kind !== "weekly" && (
                <Button
                  title={t("Reopen for this team", "إعادة الفتح لهذا الفريق")}
                  variant="ghost"
                  onPress={async () => {
                    if (await act({ type: "report.reopen", id: report.id })) setSelected(null);
                  }}
                />
              )}
            </Panel>
          )}
          <Button
            title={t("Export PDF", "تصدير PDF")}
            variant="ghost"
            loading={exporting}
            onPress={exportPDF}
          />
          {exportError && <AppText tone="danger">{exportError}</AppText>}
          <Modal
            visible={preview}
            animationType="slide"
            presentationStyle="fullScreen"
            onRequestClose={() => setPreview(false)}
          >
            <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }}>
              <View style={[kit.row, { padding: 16 }]}>
                <AppText variant="heading" style={kit.grow}>
                  {title}
                </AppText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("Close preview", "إغلاق المعاينة")}
                  onPress={() => setPreview(false)}
                  style={kit.iconButton}
                >
                  <X color={colors.text} />
                </Pressable>
              </View>
              <ScrollView
                automaticallyAdjustKeyboardInsets
                keyboardDismissMode="on-drag"
                contentContainerStyle={{ padding: 20, gap: 20 }}
              >
                {kind === "presentation" ? (
                  <>
                    <TemplatePreview
                      template={template}
                      color={color}
                      title={Object.keys(draft)[slide] ?? ""}
                      body={Object.values(draft)[slide] ?? ""}
                    />
                    <AppText align="center">
                      {slide + 1} / {Object.keys(draft).length}
                    </AppText>
                    <View style={kit.wrap}>
                      <Button
                        title={t("Previous", "السابق")}
                        disabled={slide === 0}
                        onPress={() => setSlide((s) => s - 1)}
                      />
                      <Button
                        title={t("Next", "التالي")}
                        disabled={slide >= Object.keys(draft).length - 1}
                        onPress={() => setSlide((s) => s + 1)}
                      />
                    </View>
                  </>
                ) : (
                  Object.entries(draft).map(([k, v]) => (
                    <View key={k} style={s.paper}>
                      <AppText variant="heading">{labels[k] ? t(...labels[k]) : k}</AppText>
                      <AppText>{v || "—"}</AppText>
                    </View>
                  ))
                )}
                {!supervisor && report.status === "draft" && (
                  <Button
                    title={t("Confirm submission", "تأكيد التسليم")}
                    onPress={async () => {
                      if (await act({ type: "report.submit", id: report.id })) {
                        setPreview(false);
                        setFields(null);
                      }
                    }}
                  />
                )}
              </ScrollView>
            </SafeAreaView>
          </Modal>
        </>
      )}
    </View>
  );
}
export function TemplatePreview({
  template,
  title,
  body,
  color,
}: {
  template: string;
  title: string;
  body: string;
  color: string;
}) {
  const c = (templates.find((t) => t.id === template) ?? templates[0]).composition;
  const { width } = useWindowDimensions();
  const accent = (fill: string) => (fill === "#526443" ? color : fill);
  return (
    <Svg
      viewBox="0 0 960 540"
      width="100%"
      height={(Math.min(width - 70, 500) * 540) / 960}
      accessibilityLabel={title}
    >
      <Rect width={960} height={540} fill={c.background} />
      {c.shapes.map((s, i) =>
        s.kind === "ellipse" ? (
          <Ellipse
            key={i}
            cx={s.x + s.w / 2}
            cy={s.y + s.h / 2}
            rx={s.w / 2}
            ry={s.h / 2}
            fill={accent(s.fill)}
            stroke={s.stroke}
          />
        ) : (
          <Rect
            key={i}
            x={s.x}
            y={s.y}
            width={s.w}
            height={s.h}
            rx={s.radius}
            fill={accent(s.fill)}
            stroke={s.stroke}
          />
        ),
      )}
      {c.texts.map((text, i) => (
        <SvgText
          key={i}
          x={text.x}
          y={text.y + text.size}
          fontSize={text.size}
          fontWeight={text.bold ? "bold" : "normal"}
          fill={accent(text.color)}
        >
          {(text.role === "title" ? title : text.role === "body" ? body : text.text).slice(
            0,
            text.role === "body" ? 110 : 70,
          )}
        </SvgText>
      ))}
    </Svg>
  );
}
const s = StyleSheet.create({
  template: {
    width: 210,
    padding: 10,
    gap: 8,
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
  },
  paper: { padding: 20, gap: 16, borderBottomWidth: 1, borderBottomColor: colors.line },
});
