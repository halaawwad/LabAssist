export type SemesterType = "REGULAR" | "SUMMER";
export type SemesterSetting = {
  termId: string;
  termName: string;
  semesterType: SemesterType | null;
  startsOn: string | null;
  endsOn: string | null;
  updatedAt: string | null;
};
export type SemesterSettingInput = { semesterType: SemesterType; startsOn: string; endsOn: string };

export type LearningFocus = "HARDWARE" | "EMBEDDED" | "HARDWARE_EMBEDDED";
export type LearningWorkspaceStatus = "ACTIVE" | "ARCHIVED";
/** Navigation prepared in Batch 1; only Overview and Team carry content yet. */
export type LearningSection = "overview" | "weekly-plan" | "ai-mentor" | "notes" | "team";

export type LearningPerson = { id: string; fullName: string };
export type LearningSemester = { semesterType: SemesterType; startsOn: string; endsOn: string } | null;
export type LearningAnalysisOption = { id: string; title: string; description: string; active: boolean; createdAt: string };
export type LearningGroup = {
  projectId: string;
  name: string;
  termName: string;
  semester: LearningSemester;
  members: LearningPerson[];
  analyses: LearningAnalysisOption[];
};
export type LearningWorkspaceSummary = {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  focus: LearningFocus;
  status: LearningWorkspaceStatus;
  adopted: boolean;
  memberCount: number;
  updatedAt: string;
};
export type LearningInvitation = {
  id: string;
  workspaceId: string;
  workspaceTitle: string;
  projectName: string;
  inviter: LearningPerson;
  createdAt: string;
};
/** Learning Hub actions delivered through the shared notification pipeline (kind LEARNING_HUB). */
export type LearningNotificationAction =
  | "INVITED"
  | "INVITATION_ACCEPTED"
  | "INVITATION_DECLINED"
  | "INVITATION_CANCELLED"
  | "MEMBER_LEFT"
  | "WORKSPACE_ARCHIVED"
  | "WORKSPACE_RESTORED"
  | "PROJECT_ADOPTED"
  | "PLAN_APPROVED"
  | "PLAN_REPLACED"
  | "PLAN_RESCHEDULED"
  | "TASK_REMINDER_MORNING"
  | "TASK_REMINDER_EVENING";
export type LearningNotificationData = { action: LearningNotificationAction; workspaceId: string; message: string; taskKeys?: string[] };
export type LearningHubHome = {
  groups: LearningGroup[];
  workspaces: LearningWorkspaceSummary[];
  invitations: LearningInvitation[];
};
export type LearningWorkspaceDetail = LearningWorkspaceSummary & {
  coreIdea: string;
  implementationNotes: string;
  adoption: {
    analysisId: string;
    title: string;
    description: string;
    snapshot: unknown;
    adoptedAt: string;
    adoptedBy: LearningPerson;
  } | null;
  semester: LearningSemester;
  updatedBy: LearningPerson;
  archivedAt: string | null;
  members: (LearningPerson & { joinedAt: string })[];
  formerMembers: (LearningPerson & { leftAt: string })[];
  pendingInvitations: { id: string; invitee: LearningPerson; inviter: LearningPerson; createdAt: string }[];
  invitable: LearningPerson[];
  analyses: LearningAnalysisOption[];
  sections: { id: LearningSection; available: boolean }[];
};
export type CreateLearningWorkspaceInput = {
  projectId: string;
  title: string;
  focus: LearningFocus;
  analysisId?: string;
  coreIdea?: string;
};
export type UpdateLearningWorkspaceInput = {
  title?: string;
  focus?: LearningFocus;
  coreIdea?: string;
  implementationNotes?: string;
};

export type LearningSourceType =
  | "analysis"
  | "workspace"
  | "bom"
  | "catalog"
  | "datasheet"
  | "guide"
  | "lesson"
  | "resource"
  | "plan"
  | "wiring"
  | "team-lesson"
  | "note"
  | "conversation";
export type LearningSource = { id: string; type: LearningSourceType; title: string; url?: string };
export type PlanTaskCategory =
  | "DESIGN"
  | "PROCUREMENT"
  | "HARDWARE"
  | "FIRMWARE"
  | "INTEGRATION"
  | "TESTING"
  | "DEBUGGING"
  | "DOCUMENTATION"
  | "DEFENSE";
export type PlanTaskStatus = "TODO" | "IN_PROGRESS" | "DONE";
export type LearningPlanWeek = { week: number; startsOn: string; endsOn: string; goal: string; milestone: string };
export type LearningPlanTask = {
  id: string;
  key: string;
  week: number;
  title: string;
  description: string;
  category: PlanTaskCategory;
  dependsOn: string[];
  estimatedHours: number | null;
  learningFocus: string;
  sourceRefs: string[];
  status: PlanTaskStatus;
  completedAt: string | null;
  completedBy: LearningPerson | null;
  /** Unfinished and its week has ended (Palestine time); stays true until done or rescheduled. */
  overdue: boolean;
};
/** Shared, self-reported team progress of an approved plan. */
export type LearningPlanProgress = {
  today: string;
  currentWeek: number;
  weekCount: number;
  total: number;
  completed: number;
  remaining: number;
  overdue: number;
  percent: number;
  /** Calendar days until the semester (plan window) ends, 0 when over. */
  daysRemaining: number;
  /** Weeks not yet ended, the current one included. */
  weeksRemaining: number;
  /** Completion % at the end of each started week (the current week shows the live value). */
  weekly: number[];
};
export type PlanDependencyWarning = {
  taskKey: string;
  dependsOn: string;
  reason: "SCHEDULED_LATER" | "NOT_DONE" | "MISSING";
};
export type LearningRescheduleProposal = {
  reason: string;
  moves: { taskKey: string; fromWeek: number; toWeek: number }[];
  proposedBy: LearningPerson;
  proposedAt: string;
};
export type LearningPlanMessage = {
  id: string;
  role: "MEMBER" | "ASSISTANT";
  author: LearningPerson | null;
  body: string;
  createdAt: string;
};
export type LearningPlanView = {
  id: string;
  status: "DRAFT" | "APPROVED";
  summary: string;
  startsOn: string;
  endsOn: string;
  revision: number;
  currentWeek: number;
  weeks: LearningPlanWeek[];
  tasks: LearningPlanTask[];
  sources: LearningSource[];
  warnings: PlanDependencyWarning[];
  messages: LearningPlanMessage[];
  reschedule: LearningRescheduleProposal | null;
  progress: LearningPlanProgress;
  approvedBy: LearningPerson | null;
  approvedAt: string | null;
  updatedBy: LearningPerson;
  updatedAt: string;
};
export type LearningPlanState = {
  approved: LearningPlanView | null;
  draft: LearningPlanView | null;
  ai: { available: boolean; reason: string | null; provider: string; model: string };
  requirements: { adopted: boolean; semester: boolean; archived: boolean };
};
export type LearningPlanTaskInput = {
  week: number;
  title: string;
  description?: string;
  category: PlanTaskCategory;
  dependsOn?: string[];
  estimatedHours?: number | null;
  learningFocus?: string;
};

/** On-demand learning offered before a task; never required, never marks completion. */
export type LearningTopicKind = "concept" | "component" | "wiring" | "programming";
export type LearningLessonStatus = "NONE" | "GENERATING" | "READY" | "FAILED";
export type LearningTopic = {
  key: string;
  kind: LearningTopicKind;
  title: string;
  /** Arabic title when the topic is template-based; focus topics keep the plan's own wording. */
  titleAr: string | null;
  lesson: LearningLessonStatus;
};
export type LearningTaskTopics = {
  taskId: string;
  topics: LearningTopic[];
  ai: { available: boolean; reason: string | null };
};
export type LearningLessonSectionKind = "CONCEPT" | "COMPONENT" | "WIRING" | "PROGRAMMING" | "SAFETY";
export type LearningLessonContent = {
  overview: string;
  sections: { kind: LearningLessonSectionKind; heading: string; body: string; code: string; sourceRefs: string[] }[];
  keyPoints: string[];
};
export type LearningLesson = {
  id: string;
  topicKey: string;
  title: string;
  content: LearningLessonContent;
  sources: LearningSource[];
  generatedAt: string;
  requestedBy: LearningPerson;
};
export type LearningLessonState = {
  topicKey: string;
  status: LearningLessonStatus;
  lesson: LearningLesson | null;
  errorCode: string | null;
};
export type LearningLessonSummary = { topicKey: string; title: string; generatedAt: string };

/** Supervisor read-only view: approved plan structure and progress only (no drafts, discussions, lessons or notes). */
export type SupervisorLearningTask = {
  id: string;
  key: string;
  week: number;
  title: string;
  category: PlanTaskCategory;
  status: PlanTaskStatus;
  overdue: boolean;
  completedAt: string | null;
};
export type SupervisorLearningPlan = {
  projectId: string;
  workspaceId: string;
  workspaceTitle: string;
  archived: boolean;
  startsOn: string;
  endsOn: string;
  approvedAt: string;
  weeks: LearningPlanWeek[];
  tasks: SupervisorLearningTask[];
  progress: LearningPlanProgress;
};

/** AI mentor: general or task conversations, private by default; troubleshooting lives in the same history. */
export type MentorVisibility = "PRIVATE" | "SHARED";
export type MentorMode = "CHAT" | "TROUBLESHOOT";
export type MentorFindingCategory = "WIRING" | "POLARITY" | "VOLTAGE" | "CURRENT" | "COMPONENT" | "FIRMWARE" | "OTHER";
export type MentorFinding = {
  category: MentorFindingCategory;
  issue: string;
  evidence: string;
  correction: string;
  confidence: "LOW" | "MEDIUM" | "HIGH";
  sourceRefs: string[];
};
export type MentorAnalysis = {
  needsClarification: boolean;
  questions: string[];
  findings: MentorFinding[];
  outOfScope: boolean;
};
export type MentorMessage = {
  id: string;
  role: "MEMBER" | "ASSISTANT";
  author: LearningPerson | null;
  replyTo: string | null;
  mode: MentorMode;
  body: string;
  code: string;
  serialLog: string;
  analysis: MentorAnalysis | null;
  sources: LearningSource[];
  images: { id: string; name: string; mime: string }[];
  createdAt: string;
};
export type MentorConversationSummary = {
  id: string;
  title: string;
  visibility: MentorVisibility;
  owner: LearningPerson;
  task: { id: string | null; label: string } | null;
  messageCount: number;
  lastMessage: string;
  updatedAt: string;
};
export type MentorConversation = MentorConversationSummary & {
  messages: MentorMessage[];
  canPost: boolean;
  canShare: boolean;
  /** Member messages that have no stored answer yet (e.g. the AI was unavailable). */
  unanswered: string[];
};
export type MentorImageInput = { name: string; dataBase64: string };
export type MentorMessageInput = {
  clientKey: string;
  body: string;
  mode: MentorMode;
  code?: string;
  serialLog?: string;
  images?: MentorImageInput[];
};
export type LearningNote = {
  id: string;
  excerpt: string;
  sources: LearningSource[];
  visibility: MentorVisibility;
  owner: LearningPerson;
  conversation: { id: string; title: string } | null;
  createdAt: string;
  sharedAt: string | null;
};
