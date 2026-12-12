export type ProjectMember = {
  id: string;
  name: string;
  universityNumber?: string | null;
  employeeNumber?: string | null;
};

export type ProjectTaskStatus = "TODO" | "IN_PROGRESS" | "DONE";
export type ProjectIssueStatus = "OPEN" | "MONITORING" | "RESOLVED";
export type ProjectIssuePriority = "LOW" | "MEDIUM" | "HIGH";

export type ProjectTask = {
  createdOn?: string;
  id: string;
  assignedTo: string;
  title: string;
  description: string;
  dueOn: string | null;
  status: ProjectTaskStatus;
  needsHelp: boolean;
  revision: number;
};

export type ProjectIssue = {
  id: string;
  title: string;
  description: string;
  priority: ProjectIssuePriority;
  status: ProjectIssueStatus;
  resolution: string;
  revision: number;
};

export type ProjectWorkspace = {
  id: string;
  projectNumber?: string | null;
  name: string;
  subtitle: string;
  abstract: string;
  status: "DRAFT" | "IN_PROGRESS" | "ON_HOLD" | "COMPLETED" | "ARCHIVED";
  updatedAt: string;
  term: { id: string; name: string; startsOn?: string; endsOn?: string | null };
  originalDocuments?: { kind: string; name: string; pages: number }[];
  readOnly?: boolean;
  students: ProjectMember[];
  supervisors: ProjectMember[];
  activity?: {
    id: string;
    actorId: string;
    actorName: string;
    kind: "TASK" | "ISSUE";
    action: string;
    title: string;
    status: string;
    createdAt: string;
  }[];
  tasks: ProjectTask[];
  issues: ProjectIssue[];
};
export type ProjectGroupRecord = {
  id: string;
  title: string;
  projectNumber: string;
  termId: string;
  termName: string;
  status: ProjectWorkspace["status"];
  updatedAt: string;
  studentIds: string[];
  supervisorIds: string[];
  studentSupervisors: { studentId: string; supervisorId: string | null }[];
};

export type ProjectGroupList = {
  terms?: {
    id: string;
    name: string;
    startsOn: string;
    endsOn: string | null;
    readOnly: boolean;
  }[];
  roster?: { termId: string; accountId: string; leftAt: string | null }[];
  groups: ProjectGroupRecord[];
  openTerms: { id: string; name: string }[];
};

export type ProjectGroupInput = {
  title: string;
  projectNumber: string;
  termId: string;
  studentIds: string[];
  supervisorIds: string[];
  studentSupervisors: { studentId: string; supervisorId: string }[];
  confirmedTransfer: boolean;
  expectedUpdatedAt?: string;
};
