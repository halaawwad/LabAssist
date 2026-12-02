import type { ProjectWorkspace } from "../contracts/project-work";
export function projectActivity(
  project: ProjectWorkspace | null | undefined,
  memberIds: string[],
  language = "en",
) {
  return (project?.activity ?? []).map((event) => ({
    id: event.id,
    owner: memberIds.indexOf(event.actorId),
    actorName: event.actorName,
    text: `${language === "ar" ? (event.action === "CREATED" ? "أضاف" : "حدّث") : event.action === "CREATED" ? "Created" : "Updated"} ${event.title}${event.status ? ` · ${event.status}` : ""}`,
    time: new Date(event.createdAt).toLocaleString(language === "ar" ? "ar-PS" : "en-GB", {
      timeZone: "Asia/Hebron",
      dateStyle: "short",
      timeStyle: "short",
    }),
  }));
}
export function projectDeadlines(project: ProjectWorkspace | null | undefined) {
  return (project?.tasks ?? [])
    .filter((task) => task.dueOn && task.status !== "DONE")
    .sort((a, b) => a.dueOn!.localeCompare(b.dueOn!))
    .map((task) => {
      const date = new Date(task.dueOn! + "T12:00:00Z");
      return {
        name: task.title,
        date: task.dueOn!,
        day: task.dueOn!.slice(8),
        month: date
          .toLocaleString("en-GB", { month: "short", timeZone: "Asia/Hebron" })
          .toUpperCase(),
        owner:
          project?.students.find((student) => student.id === task.assignedTo)?.name ??
          "Former teammate",
        type: "Task",
        tone: "blue",
      };
    });
}
