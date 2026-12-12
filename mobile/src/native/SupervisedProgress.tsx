import { View } from "react-native";
import { AppText } from "@/components";
import { kit, useCopy } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";
import { useLanguage } from "@/i18n";
import { useNativeSession } from "@/state/NativeSession";
import { WebSupervisorPanels } from "@/features/supervisor/screens/WebSupervisorPanels";
import { currentProjectTerm } from "../../../shared/project-work/semesters";
import { useSupervisedProjects } from "../../../shared/project-work/useSupervisedProjects";
import { liveProgressEntry } from "../../../shared/learning-hub/supervision";
import { useSupervisedLearningPlans } from "../../../shared/learning-hub/useSupervisedLearningPlans";

/** Supervisor progress (API mode): the existing progress panels fed with authorized project and plan data. */
export function SupervisedProgress() {
  const copy = useCopy();
  const ar = useLanguage().language === "ar";
  const { account } = useNativeSession();
  const { projects, loading, failed } = useSupervisedProjects(authClient, account?.id);
  const { plans } = useSupervisedLearningPlans(authClient, !!account?.id);
  const entries = projects
    .filter((project) => currentProjectTerm(project))
    .map((project) => liveProgressEntry(project, plans[project.id], ar));
  if (!entries.length)
    return (
      <View style={kit.stack}>
        <AppText accessibilityRole={failed ? "alert" : "text"}>
          {loading
            ? copy("Loading projects…", "جارٍ تحميل المشاريع…")
            : failed
              ? copy("Could not load projects.", "تعذّر تحميل المشاريع.")
              : copy("No current supervised projects.", "لا توجد مشاريع حالية مُشرف عليها.")}
        </AppText>
      </View>
    );
  return <WebSupervisorPanels page="progress" liveProgress={entries} />;
}
