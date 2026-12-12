import { useState } from "react";
import {
  currentProjectTerm,
  projectReadOnly,
  semesterProjects,
  supervisedTerms,
} from "../../../shared/project-work/semesters";
import { Panel, SelectField } from "@/components/MobileKit";
import { AppText, Button } from "@/components";
import { kit, useCopy } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";
import { useNativeSession } from "@/state/NativeSession";
import { View } from "react-native";
import { useSupervisedProjects } from "../../../shared/project-work/useSupervisedProjects";
import { useSupervisedLearningPlans } from "../../../shared/learning-hub/useSupervisedLearningPlans";
import { WebSupervisorPanels } from "@/features/supervisor/screens/WebSupervisorPanels";
import type { SupervisedProject } from "@/domain/webSupervisor/projectsMockData";
export function SupervisedProjects() {
  const copy = useCopy();
  const { account } = useNativeSession();
  const {
    projects: allProjects,
    loading,
    failed,
    reload,
  } = useSupervisedProjects(authClient, account?.id);
  const { plans } = useSupervisedLearningPlans(authClient, !!account?.id);
  const [selection, setSelection] = useState({ owner: account?.id, term: "current" });
  const selectedTerm = selection.owner === account?.id ? selection.term : "current";
  const projects = semesterProjects(allProjects, selectedTerm);
  const terms = supervisedTerms(allProjects);
  const options = [
    { id: "current", label: copy("Current semester", "الفصل الحالي") },
    ...terms.filter(term=>!allProjects.some(project=>project.term.id===term.id && currentProjectTerm(project))).map((term) => ({
      id: term.id,
      label: term.name,
      detail: allProjects.some(
        (project) => project.term.id === term.id && currentProjectTerm(project),
      )
        ? copy("Current semester", "الفصل الحالي")
        : copy("Previous semester · Read only", "فصل سابق · للقراءة فقط"),
    })),
  ];
  const selector = (
    <Panel>
      <SelectField
        label={copy("Semester", "الفصل الدراسي")}
        value={selectedTerm}
        options={options}
        onChange={(term) => setSelection({ owner: account?.id, term })}
      />
    </Panel>
  );
  if (loading) return <AppText>{copy("Loading projects…", "جارٍ تحميل المشاريع…")}</AppText>;
  if (failed)
    return (
      <View style={kit.stack}>
        <AppText accessibilityRole="alert">
          {copy("Could not load projects.", "تعذر تحميل المشاريع.")}
        </AppText>
        <Button title={copy("Retry", "إعادة المحاولة")} onPress={() => void reload()} />
      </View>
    );
  if (!projects.length)
    return (
      <View style={kit.stack}>
        {selector}
        <AppText>
          {copy(
            "No assigned projects in the selected semester.",
            "لا توجد مشاريع معيّنة في الفصل المحدد.",
          )}
        </AppText>
      </View>
    );
  const cards: SupervisedProject[] = projects.map((project) => {
    const pending = project.tasks.filter((task) => task.status !== "DONE");
    const next = pending
      .filter((task) => task.dueOn)
      .sort((a, b) => a.dueOn!.localeCompare(b.dueOn!))[0];
    const today = new Date().toISOString().slice(0, 10);
    return {
      name: project.name || copy("Untitled project", "مشروع بلا اسم"),
      code: project.projectNumber || project.id,
      team: project.term.name,
      status: pending.some((task) => task.dueOn && task.dueOn < today)
        ? "Delayed"
        : project.status === "ON_HOLD" || pending.some((task) => task.needsHelp)
          ? "At Risk"
          : "On Track",
      progress: project.tasks.length
        ? Math.round((100 * (project.tasks.length - pending.length)) / project.tasks.length)
        : 0,
      weeklyChange: null,
      students: project.students.length,
      nextMilestone: next?.title ?? "—",
      milestoneDate: next?.dueOn ?? "—",
      openIssues: project.issues.filter((issue) => issue.status !== "RESOLVED").length,
      image: require("../../assets/web/supervisor-project-robot.png"),
    };
  });
  return (
    <View style={kit.stack}>
      {selector}
      {projects.every((project) => projectReadOnly(project)) && (
        <AppText accessibilityRole="status">
          {copy(
            "Previous or completed projects · Read only.",
            "مشاريع سابقة أو مكتملة · للقراءة فقط.",
          )}
        </AppText>
      )}
      <WebSupervisorPanels
        key={selectedTerm}
        page="projects"
        liveProjects={cards}
        livePlans={Object.fromEntries(
          projects.flatMap((project, i) =>
            plans[project.id] ? [[cards[i].code, plans[project.id]]] : [],
          ),
        )}
      />
    </View>
  );
}
