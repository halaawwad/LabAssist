import { AppText, Button } from "@/components";
import { kit, useCopy } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";
import { useNativeSession } from "@/state/NativeSession";
import { View } from "react-native";
import { useSupervisedProjects } from "../../../shared/project-work/useSupervisedProjects";
import { WebSupervisorPanels } from "@/features/supervisor/screens/WebSupervisorPanels";
import type { SupervisedProject } from "@/domain/webSupervisor/projectsMockData";
export function SupervisedProjects() {
  const copy = useCopy();
  const { account } = useNativeSession();
  const { projects, loading, failed, reload } = useSupervisedProjects(authClient, account?.id);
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
      <AppText>
        {copy("No assigned projects this term.", "لا توجد مشاريع معيّنة لهذا الفصل.")}
      </AppText>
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
  return <WebSupervisorPanels page="projects" liveProjects={cards} />;
}
