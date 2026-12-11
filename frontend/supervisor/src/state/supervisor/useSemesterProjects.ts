import { useSearchParams } from "react-router-dom";
import { apiMode, webClient } from "../../../../../shared/auth/web-session";
import { useSupervisedProjects } from "../../../../../shared/project-work/useSupervisedProjects";
import { semesterProjects } from "../../../../../shared/project-work/semesters";
export function useSemesterProjects() {
  const client = webClient(import.meta.env),
    real = apiMode(import.meta.env);
  const live = useSupervisedProjects(client, real ? client.account?.id : undefined);
  const [params] = useSearchParams();
  const term = params.get("term") || "current";
  return {
    ...live,
    real,
    term,
    allProjects: live.projects,
    projects: semesterProjects(live.projects, term),
  };
}
