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
  /** Catalog part the topic is about (component, wiring and programming topics), for 3D Lab access. */
  partKey?: string | null;
};
export type LearningTaskTopics = {
  taskId: string;
  topics: LearningTopic[];
  ai: { available: boolean; reason: string | null };
};
export type LearningLessonSectionKind = "CONCEPT" | "COMPONENT" | "WIRING" | "PROGRAMMING" | "SAFETY";
/**
 * Structured illustration stored with a lesson and rendered as SVG on web and mobile (no image APIs, no 3D assets).
 * `evidence` is decided by the server: "verified" only when every physical pin it shows appears in a cited
 * catalog guide or wiring source; anything else is "illustrative" and uses role labels instead of physical pins.
 */
export type LessonDiagramKind = "component" | "pinout" | "wiring" | "block" | "waveform" | "concept";
export type LessonDiagramColor = "red" | "black" | "yellow" | "green" | "blue" | "orange" | "white" | "purple" | "gray";
export type LessonDiagramNode = {
  id: string;
  label: string;
  sublabel?: string;
  role: "controller" | "sensor" | "actuator" | "power" | "module" | "passive" | "concept";
  pins: { id: string; label: string; function?: string }[];
};
export type LessonDiagramEdge = {
  from: string;
  to: string;
  label?: string;
  color: LessonDiagramColor;
  style: "solid" | "dashed";
  arrow: boolean;
};
export type LessonDiagram = {
  kind: LessonDiagramKind;
  title: string;
  caption: string;
  evidence: "verified" | "illustrative";
  nodes: LessonDiagramNode[];
  /** Endpoints are a node id or `nodeId.pinId`. */
  edges: LessonDiagramEdge[];
  /** Waveforms only: digital levels (0/1) per time step. */
  signals: { label: string; levels: number[] }[];
  legend: { color: LessonDiagramColor; label: string }[];
  sourceRefs: string[];
};
export type LessonWiringRow = { from: string; to: string; wire: LessonDiagramColor | null; note: string };
export type LessonCheck = { question: string; options: string[]; answer: number; explanation: string };
export type LearningLessonContent = {
  overview: string;
  sections: { kind: LearningLessonSectionKind; heading: string; body: string; code: string; sourceRefs: string[] }[];
  keyPoints: string[];
  /* Fields below were added after the first Sprint 8 lessons; stored lessons without them stay valid. */
  topicKind?: LearningTopicKind;
  /** Catalog parts the lesson is about, resolved by the server from the catalog (never by the model). */
  parts?: { key: string; name: string }[];
  pins?: { pin: string; function: string; sourceRefs: string[] }[];
  wiring?: { evidence: "verified" | "illustrative"; rows: LessonWiringRow[]; sourceRefs: string[] } | null;
  steps?: string[];
  testCode?: { language: string; code: string; expectedOutput: string } | null;
  mistakes?: string[];
  safety?: string[];
  checklist?: string[];
  checks?: LessonCheck[];
  /** Ids of retrieved sources recommended for further study (readable names come from `sources`). */
  resources?: string[];
  diagrams?: LessonDiagram[];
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
  /** Added later; older messages have neither. Validated like lesson diagrams. */
  diagrams?: LessonDiagram[];
  checklist?: string[];
};
export type MentorCircuitSnapshot={revisionKey:string;graphHash:string;engineVersion:string;knowledgeVersion:string;status:'issues_found'|'needs_information'|'no_detected_issue';parts:number;wires:number};
export type MentorCircuitInput={revisionKey:string;data:import('./circuits').ArchiveData;analysisConditions?:import('./circuit-advisory').ElectricalAnalysisConditions};
export type MentorMessage = {
  circuitContext?:MentorCircuitSnapshot;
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
  circuit?:MentorCircuitInput;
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

/* Sprint 8 Batch 5: reviewer-only AI feedback for the existing report and presentation editors. */
export type DocumentReviewKind = "FINAL" | "PRESENTATION";
export type DocumentReviewCategory =
  | "TECHNICAL"
  | "SCIENTIFIC"
  | "CONTRADICTION"
  | "MISSING_INFORMATION"
  | "WEAK_EXPLANATION"
  | "LANGUAGE"
  | "ORGANIZATION"
  | "PROJECT_ALIGNMENT"
  | "CLARITY"
  | "VISUAL_DESIGN";
export type DocumentReviewSeverity = "HIGH" | "MEDIUM" | "LOW";
/** VERIFIED: the quoted text exists at the cited location and, for technical claims, project sources were cited. */
export type DocumentReviewCertainty = "VERIFIED" | "UNCERTAIN";
/** AI: model observation validated by the server. LAYOUT: measured by the server from the editor's slide layout. */
export type DocumentReviewBasis = "AI" | "LAYOUT";
export type DocumentReviewFinding = {
  id: string;
  category: DocumentReviewCategory;
  severity: DocumentReviewSeverity;
  certainty: DocumentReviewCertainty;
  basis: DocumentReviewBasis;
  /** Report section id and title (FINAL) or 1-based slide number (PRESENTATION). */
  sectionId: string | null;
  sectionTitle: string | null;
  slideNumber: number | null;
  quote: string;
  issue: string;
  whyItMatters: string;
  howToAddress: string;
  sources: LearningSource[];
};
export type DocumentReviewAlignment = {
  status: "ALIGNED" | "PARTIAL" | "MISMATCH" | "UNCERTAIN";
  explanation: string;
  sources: LearningSource[];
};
export type DocumentReview = {
  id: string;
  kind: DocumentReviewKind;
  documentRevision: number;
  /** True when the document was saved again after this review. */
  stale: boolean;
  createdAt: string;
  requestedBy: LearningPerson;
  /** Learning Hub workspace whose plan and notes were included, or null when the review used project context only. */
  workspace: { id: string; title: string } | null;
  summary: string;
  alignment: DocumentReviewAlignment;
  findings: DocumentReviewFinding[];
  /** Visual review is based on slide layout data only; rendered pixels and picture contents are never inspected. */
  visual: { inspected: "LAYOUT" | "NONE"; renderedPixels: false; note: string } | null;
  coverage: { reviewed: number; total: number; truncated: boolean };
  /** Model findings removed by the server because they rewrote content, graded, or lacked a valid location. */
  policy: { removedFindings: number };
};
export type DocumentReviewState = {
  kind: DocumentReviewKind;
  workspace: { id: string; title: string } | null;
  ai: { available: boolean; reason: string | null };
  documentRevision: number | null;
  review: DocumentReview | null;
};
/** Slide layout as drawn by the editor (slideScene); text is checked against the saved deck by the server. */
export type ReviewSceneObject = {
  kind: "text" | "image" | "shape";
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
  size?: number;
  color?: string;
  fill?: string;
  font?: string;
  bold?: boolean;
  hidden?: boolean;
};
export type ReviewSlideScene = { width: number; height: number; background: string; objects: ReviewSceneObject[] };
export type DocumentReviewInput = { expectedRevision: number; scenes?: ReviewSlideScene[]; language?: "en" | "ar" };
