import type {
  CreateLearningWorkspaceInput,
  LearningFocus,
  LearningHubHome,
  LearningLessonSectionKind,
  LearningLessonState,
  LearningLessonSummary,
  LearningPlanProgress,
  LearningPlanState,
  LearningTaskTopics,
  LearningTopicKind,
  LearningPlanTaskInput,
  PlanDependencyWarning,
  PlanTaskCategory,
  PlanTaskStatus,
  LearningSection,
  LearningWorkspaceDetail,
  SemesterSetting,
  SemesterSettingInput,
  SemesterType,
  SupervisorLearningPlan,
  UpdateLearningWorkspaceInput,
  LearningNote,
  MentorConversation,
  MentorConversationSummary,
  MentorFindingCategory,
  MentorMessageInput,
  MentorMode,
} from "../contracts/learning-hub";

/** Matches SessionClient.authorizedRequest on web and mobile. */
export type LearningRequest = <T>(path: string, method?: string, body?: unknown) => Promise<T>;
type Pair = readonly [en: string, ar: string];

export function learningHubApi(request: LearningRequest) {
  const ws = (id: string) => `/learning-hub/workspaces/${encodeURIComponent(id)}`;
  return {
    home: () => request<LearningHubHome>("/learning-hub"),
    workspace: (id: string) => request<LearningWorkspaceDetail>(ws(id)),
    create: (input: CreateLearningWorkspaceInput) =>
      request<LearningWorkspaceDetail>("/learning-hub/workspaces", "POST", input),
    update: (id: string, input: UpdateLearningWorkspaceInput & { expectedUpdatedAt?: string }) =>
      request<LearningWorkspaceDetail>(ws(id), "PATCH", input),
    adopt: (id: string, analysisId: string) =>
      request<LearningWorkspaceDetail>(`${ws(id)}/adopt`, "POST", { analysisId }),
    archive: (id: string) => request<LearningWorkspaceDetail>(`${ws(id)}/archive`, "POST"),
    restore: (id: string) => request<LearningWorkspaceDetail>(`${ws(id)}/restore`, "POST"),
    leave: (id: string) => request<{ id: string; left: true }>(`${ws(id)}/leave`, "POST"),
    invite: (id: string, accountId: string) =>
      request<LearningWorkspaceDetail>(`${ws(id)}/invitations`, "POST", { accountId }),
    cancelInvitation: (id: string, invitationId: string) =>
      request<LearningWorkspaceDetail>(
        `${ws(id)}/invitations/${encodeURIComponent(invitationId)}/cancel`,
        "POST",
      ),
    accept: (invitationId: string) =>
      request<LearningWorkspaceDetail>(
        `/learning-hub/invitations/${encodeURIComponent(invitationId)}/accept`,
        "POST",
      ),
    decline: (invitationId: string) =>
      request<{ id: string }>(
        `/learning-hub/invitations/${encodeURIComponent(invitationId)}/decline`,
        "POST",
      ),
  };
}

/** Weekly plan endpoints; every mutation returns the full plan state. */
export function learningPlanApi(request: LearningRequest, workspaceId: string) {
  const base = `/learning-hub/workspaces/${encodeURIComponent(workspaceId)}/plan`;
  const post = (path: string, body: unknown = {}) =>
    request<LearningPlanState>(base + path, "POST", body);
  const task = (id: string) => `/draft/tasks/${encodeURIComponent(id)}`;
  return {
    state: () => request<LearningPlanState>(base),
    generate: (expectedRevision?: number, instructions?: string) =>
      post("/draft/generate", {
        expectedRevision,
        ...(instructions?.trim() ? { instructions } : {}),
      }),
    discuss: (expectedRevision: number, message: string) =>
      post("/draft/messages", { expectedRevision, message }),
    updateDraft: (expectedRevision: number, summary: string) =>
      request<LearningPlanState>(base + "/draft", "PATCH", { expectedRevision, summary }),
    addTask: (expectedRevision: number, input: LearningPlanTaskInput) =>
      post("/draft/tasks", { expectedRevision, ...input }),
    updateTask: (expectedRevision: number, taskId: string, input: Partial<LearningPlanTaskInput>) =>
      request<LearningPlanState>(base + task(taskId), "PATCH", { expectedRevision, ...input }),
    removeTask: (expectedRevision: number, taskId: string) =>
      post(task(taskId) + "/remove", { expectedRevision }),
    discard: (expectedRevision: number) => post("/draft/discard", { expectedRevision }),
    confirmReplacement: (expectedRevision: number) =>
      request<{ replaceToken: string; expiresAt: string }>(
        base + "/draft/replace-confirmation",
        "POST",
        { expectedRevision },
      ),
    approve: (expectedRevision: number, replaceToken?: string) =>
      post("/draft/approve", { expectedRevision, ...(replaceToken ? { replaceToken } : {}) }),
    /** `expectedStatus` makes the change conflict (409) if another member changed the task meanwhile. */
    setStatus: (taskId: string, status: PlanTaskStatus, expectedStatus?: PlanTaskStatus) =>
      request<LearningPlanState>(`${base}/tasks/${encodeURIComponent(taskId)}/status`, "PATCH", {
        status,
        ...(expectedStatus ? { expectedStatus } : {}),
      }),
    reschedule: (expectedRevision: number) => post("/reschedule", { expectedRevision }),
    applyReschedule: (expectedRevision: number) => post("/reschedule/apply", { expectedRevision }),
    discardReschedule: (expectedRevision: number) =>
      post("/reschedule/discard", { expectedRevision }),
  };
}

/** Optional, on-demand learning for plan tasks; lessons are stored once per workspace topic and shared. */
export function learningLessonsApi(request: LearningRequest, workspaceId: string) {
  const ws = `/learning-hub/workspaces/${encodeURIComponent(workspaceId)}`;
  const task = (id: string) => `${ws}/plan/tasks/${encodeURIComponent(id)}`;
  return {
    topics: (taskId: string) => request<LearningTaskTopics>(task(taskId) + "/topics"),
    open: (taskId: string, topicKey: string) =>
      request<LearningLessonState>(
        `${task(taskId)}/topics/${encodeURIComponent(topicKey)}/lesson`,
        "POST",
        {},
      ),
    lesson: (topicKey: string) =>
      request<LearningLessonState>(`${ws}/lessons/${encodeURIComponent(topicKey)}`),
    library: () => request<LearningLessonSummary[]>(`${ws}/lessons`),
  };
}

/** AI mentor conversations and notes. Every mutation returns the refreshed conversation or note list. */
export function mentorApi(request: LearningRequest, workspaceId: string) {
  const ws = `/learning-hub/workspaces/${encodeURIComponent(workspaceId)}`;
  const conv = (id: string) => `${ws}/mentor/conversations/${encodeURIComponent(id)}`;
  return {
    list: (q?: string, taskId?: string) => {
      const params = new URLSearchParams();
      if (q?.trim()) params.set("q", q.trim());
      if (taskId) params.set("taskId", taskId);
      const query = params.toString();
      return request<MentorConversationSummary[]>(`${ws}/mentor/conversations${query ? `?${query}` : ""}`);
    },
    create: (input: { title?: string; taskId?: string }) =>
      request<MentorConversation>(`${ws}/mentor/conversations`, "POST", input),
    get: (id: string) => request<MentorConversation>(conv(id)),
    send: (id: string, input: MentorMessageInput) =>
      request<MentorConversation>(conv(id) + "/messages", "POST", input),
    retry: (id: string, messageId: string) =>
      request<MentorConversation>(`${conv(id)}/messages/${encodeURIComponent(messageId)}/answer`, "POST", {}),
    share: (id: string, expectedMessageCount: number) =>
      request<MentorConversation>(conv(id) + "/share", "POST", {
        confirmHistoryVisible: true,
        expectedMessageCount,
      }),
    photoPath: (fileId: string) => `${ws}/mentor/photos/${encodeURIComponent(fileId)}`,
    notes: (q?: string) =>
      request<LearningNote[]>(`${ws}/notes${q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`),
    saveNote: (messageId: string, excerpt: string, shared = false) =>
      request<LearningNote[]>(`${ws}/notes`, "POST", { messageId, excerpt, shared }),
    shareNote: (noteId: string) =>
      request<LearningNote[]>(`${ws}/notes/${encodeURIComponent(noteId)}/share`, "POST", {}),
  };
}
/** Idempotency key for one send attempt (retries of the same attempt reuse it). */
export const newClientKey = () =>
  `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
export const mentorModeLabels: Record<MentorMode, Pair> = {
  CHAT: ["Ask", "سؤال"],
  TROUBLESHOOT: ["Troubleshoot", "تشخيص مشكلة"],
};
export const findingLabels: Record<MentorFindingCategory, Pair> = {
  WIRING: ["Wiring", "التوصيل"],
  POLARITY: ["Polarity", "القطبية"],
  VOLTAGE: ["Voltage", "الجهد"],
  CURRENT: ["Current", "التيار"],
  COMPONENT: ["Component", "المكوّن"],
  FIRMWARE: ["Firmware", "البرنامج المدمج"],
  OTHER: ["Other", "أخرى"],
};
export const confidenceLabels: Record<"LOW" | "MEDIUM" | "HIGH", Pair> = {
  LOW: ["Possible", "محتمل"],
  MEDIUM: ["Likely", "مرجّح"],
  HIGH: ["Clear from evidence", "واضح من الأدلة"],
};
/** Shown with every troubleshooting answer; deterministic, never generated. */
export const safetyNotice: Pair = [
  "The mentor cannot see or verify your circuit and does not guarantee electrical safety. Disconnect power before changing wiring and check values in the datasheet.",
  "لا يستطيع المرشد رؤية دائرتك أو التحقق منها ولا يضمن السلامة الكهربائية. افصل التغذية قبل تعديل التوصيل وتحقق من القيم في ورقة البيانات.",
];
export const shareHistoryWarning = (count: number, ar = false) =>
  ar
    ? `ستصبح المحادثة كاملة (${count} رسالة) مرئية لجميع أعضاء المساحة، ويمكنهم المشاركة فيها. لا يمكن إرجاعها خاصة.`
    : `The entire conversation (${count} messages) becomes visible to every workspace member, who can also post in it. It cannot be made private again.`;

/** Read-only supervisor view of approved plans (no drafts, discussions, lessons or notes). */
export const supervisedLearningPlans = (request: LearningRequest, projectId?: string) =>
  request<SupervisorLearningPlan[]>(
    "/learning-hub/supervision/plans" +
      (projectId ? `?projectId=${encodeURIComponent(projectId)}` : ""),
  );

export const topicKindLabels: Record<LearningTopicKind, Pair> = {
  concept: ["Concept", "مفهوم"],
  component: ["Component", "مكوّن"],
  wiring: ["Wiring", "توصيل"],
  programming: ["Programming", "برمجة"],
};
export const lessonSectionLabels: Record<LearningLessonSectionKind, Pair> = {
  CONCEPT: ["Concept", "المفهوم"],
  COMPONENT: ["Component", "المكوّن"],
  WIRING: ["Wiring", "التوصيل"],
  PROGRAMMING: ["Embedded programming", "البرمجة المدمجة"],
  SAFETY: ["Safety", "السلامة"],
};
/** One-line summary of shared plan progress, used by student and supervisor views on web and mobile. */
export function progressSummary(p: LearningPlanProgress, ar = false) {
  return ar
    ? `الأسبوع ${p.currentWeek} من ${p.weekCount} · ${p.completed}/${p.total} منجزة · ${p.remaining} متبقية · ${p.overdue} متأخرة · ${p.percent}% · ${p.daysRemaining} يومًا حتى نهاية الفصل`
    : `Week ${p.currentWeek} of ${p.weekCount} · ${p.completed}/${p.total} done · ${p.remaining} remaining · ${p.overdue} overdue · ${p.percent}% · ${p.daysRemaining} days left in the semester`;
}
/** Supervisor progress page stage (proposal, circuit, prototype, testing, final) from the earliest unfinished task. */
const STAGE: Record<PlanTaskCategory, number> = {
  DESIGN: 0,
  PROCUREMENT: 1,
  HARDWARE: 1,
  FIRMWARE: 2,
  INTEGRATION: 2,
  TESTING: 3,
  DEBUGGING: 3,
  DOCUMENTATION: 4,
  DEFENSE: 4,
};
export function planStage(plan: SupervisorLearningPlan) {
  const next = plan.tasks.find((t) => t.status !== "DONE");
  return next ? STAGE[next.category] : 4;
}
/** Tasks a reader needs now: the current week plus anything overdue. */
export const currentAndOverdue = <T extends { week: number; overdue: boolean }>(
  tasks: T[],
  currentWeek: number,
) => tasks.filter((t) => t.week === currentWeek || t.overdue);

export function semesterSettingsApi(request: LearningRequest) {
  return {
    list: () => request<SemesterSetting[]>("/department/semester-settings"),
    save: (termId: string, input: SemesterSettingInput) =>
      request<SemesterSetting>(
        `/department/semester-settings/${encodeURIComponent(termId)}`,
        "PUT",
        input,
      ),
  };
}

export const focusLabels: Record<LearningFocus, Pair> = {
  HARDWARE: ["Hardware", "عتاد"],
  EMBEDDED: ["Embedded programming", "برمجة مدمجة"],
  HARDWARE_EMBEDDED: ["Hardware + embedded", "عتاد + برمجة مدمجة"],
};
export const semesterLabels: Record<SemesterType, Pair> = {
  REGULAR: ["Regular semester", "فصل عادي"],
  SUMMER: ["Summer semester", "فصل صيفي"],
};
export const sectionLabels: Record<LearningSection, Pair> = {
  overview: ["Overview", "نظرة عامة"],
  "weekly-plan": ["Weekly Plan", "الخطة الأسبوعية"],
  "ai-mentor": ["AI Mentor", "المرشد الذكي"],
  notes: ["Notes", "الملاحظات"],
  team: ["Team", "الفريق"],
};
export const categoryLabels: Record<PlanTaskCategory, Pair> = {
  DESIGN: ["Design", "تصميم"],
  PROCUREMENT: ["Procurement", "توفير القطع"],
  HARDWARE: ["Hardware", "عتاد"],
  FIRMWARE: ["Firmware", "برمجة مدمجة"],
  INTEGRATION: ["Integration", "دمج"],
  TESTING: ["Testing", "اختبار"],
  DEBUGGING: ["Debugging", "تتبع الأخطاء"],
  DOCUMENTATION: ["Documentation", "توثيق"],
  DEFENSE: ["Defense preparation", "التحضير للمناقشة"],
};
export const statusLabels: Record<PlanTaskStatus, Pair> = {
  TODO: ["To do", "للتنفيذ"],
  IN_PROGRESS: ["In progress", "قيد التنفيذ"],
  DONE: ["Done", "منجزة"],
};
export function warningText(w: PlanDependencyWarning, ar = false) {
  const text: Record<PlanDependencyWarning["reason"], Pair> = {
    SCHEDULED_LATER: [
      `${w.taskKey} depends on ${w.dependsOn}, which is scheduled later.`,
      `${w.taskKey} يعتمد على ${w.dependsOn} المجدولة لاحقًا.`,
    ],
    NOT_DONE: [
      `${w.taskKey} started before ${w.dependsOn} was done.`,
      `بدأت ${w.taskKey} قبل إنجاز ${w.dependsOn}.`,
    ],
    MISSING: [
      `${w.taskKey} depends on a missing task ${w.dependsOn}.`,
      `${w.taskKey} تعتمد على مهمة غير موجودة ${w.dependsOn}.`,
    ],
  };
  return text[w.reason][ar ? 1 : 0];
}
const aiUnavailableText: Record<string, Pair> = {
  disabled: ["AI planning is not configured.", "التخطيط الذكي غير مُعد."],
  "paid-requests-disabled": [
    "AI planning is off until paid requests are approved.",
    "التخطيط الذكي متوقف حتى تتم الموافقة على الطلبات المدفوعة.",
  ],
  "budget-not-configured": [
    "AI planning has no budget configured.",
    "لا توجد ميزانية مُعدة للتخطيط الذكي.",
  ],
  "pricing-not-configured": [
    "AI planning has no model pricing configured.",
    "لا توجد تسعيرة مُعدة لنموذج التخطيط.",
  ],
};
export const aiUnavailable = (reason: string | null, ar = false) =>
  (aiUnavailableText[reason ?? "disabled"] ?? [
    "AI planning is not configured.",
    "التخطيط الذكي غير مُعد.",
  ])[ar ? 1 : 0];
export const upcomingSection: Pair = [
  "This section opens in a later release.",
  "سيتوفر هذا القسم في إصدار لاحق.",
];

/** The session client does not expose server messages, so map status codes to actionable text. */
export function learningError(error: unknown, ar = false): string {
  const status = (error as { status?: number } | null)?.status;
  const pick = (pair: Pair) => (ar ? pair[1] : pair[0]);
  if (status === 0)
    return pick(["Connection unavailable. Try again.", "الاتصال غير متاح. حاول مرة أخرى."]);
  if (status === 400) return pick(["Check the entered values.", "تحقق من القيم المدخلة."]);
  if (status === 403)
    return pick(["You do not have permission for this action.", "لا تملك صلاحية لهذا الإجراء."]);
  if (status === 404)
    return pick(["Not found, or you are no longer a member.", "غير موجود، أو لم تعد عضوًا."]);
  if (status === 429)
    return pick([
      "The AI usage limit was reached. Try again later.",
      "تم بلوغ حد استخدام الذكاء الاصطناعي. حاول لاحقًا.",
    ]);
  if (status === 503)
    return pick([
      "The AI planner is unavailable. Nothing was changed; try again.",
      "المخطط الذكي غير متاح. لم يتغير شيء؛ حاول مجددًا.",
    ]);
  if (status === 409)
    return pick([
      "This change conflicts with the current state (archived, already adopted, already invited, or last member). Reload and try again.",
      "يتعارض هذا التغيير مع الحالة الحالية (مؤرشف، أو معتمد مسبقًا، أو مدعو مسبقًا، أو آخر عضو). أعد التحميل وحاول مجددًا.",
    ]);
  return pick(["The request could not be completed.", "تعذر إكمال الطلب."]);
}
