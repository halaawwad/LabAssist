import type { ProjectWorkspace } from "../contracts/project-work";
import { projectToday } from "./task-dates";
export function currentProjectTerm(project: ProjectWorkspace, today = projectToday()): boolean {
  const term = project.term;
  if (term.startsOn) return term.startsOn <= today && (!term.endsOn || term.endsOn >= today);
  return project.readOnly !== true && !["COMPLETED", "ARCHIVED"].includes(project.status);
}
export function projectReadOnly(project: ProjectWorkspace, today = projectToday()): boolean {
  return (
    project.readOnly === true ||
    ["COMPLETED", "ARCHIVED"].includes(project.status) ||
    !currentProjectTerm(project, today)
  );
}
export function supervisedTerms(projects: ProjectWorkspace[]) {
  return [...new Map(projects.map((project) => [project.term.id, project.term])).values()].sort(
    (a, b) => (b.startsOn ?? "").localeCompare(a.startsOn ?? "") || a.name.localeCompare(b.name),
  );
}
export function semesterProjects(
  projects: ProjectWorkspace[],
  selected: string,
  today = projectToday(),
) {
  return projects.filter((project) =>
    selected === "current" ? currentProjectTerm(project, today) : project.term.id === selected,
  );
}
