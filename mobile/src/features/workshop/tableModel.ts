export function visibleAssignments<T extends { projectId: string | null }>(assignments: T[]): T[] {
  return assignments.filter(assignment => assignment.projectId !== null);
}

export function tableHighlighted(assignments: { highlighted: boolean }[]) {
  return assignments.some(assignment => assignment.highlighted);
}
