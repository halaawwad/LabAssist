import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Actor, Role, digest, secret } from "../common/security/identity";
import { Database } from "../database/database.service";
import type { LearningPlanState, LearningPlanTaskInput, LearningPlanView, PlanTaskStatus } from "../../../../shared/contracts/learning-hub";
import { LearningAiGateway } from "./learning-ai";
import { LearningHubService } from "./learning-hub.service";
import { LearningRetrievalService, renderContext, sourceList } from "./learning-retrieval";
import {
  CATEGORIES,
  DraftPlan,
  PLAN_SCHEMA,
  RESCHEDULE_SCHEMA,
  currentWeek,
  dependencyWarnings,
  findCycle,
  isOverdue,
  palestineDate,
  planProgress,
  planWeeks,
  validatePlan,
  validateReschedule,
} from "./plan-rules";

type Tx = Prisma.TransactionClient;
type PlanRow = { id: string; status: "DRAFT" | "APPROVED"; revision: number; starts_on: string; ends_on: string; reschedule_proposal: any; replace_token_hash: string | null; replace_token_expires_at: Date | null };
type Window = { startsOn: string; endsOn: string; weeks: { week: number; startsOn: string; endsOn: string }[] };

const SYSTEM_PLAN = `You are the LabAssist planning engine for university graduation projects in hardware and embedded programming only.
Produce a realistic weekly plan for the student team.
Rules:
- Use only weeks 1..N listed in PLAN WINDOW. Every task belongs to exactly one week; spread work across the window.
- Cover design, procurement, hardware assembly, firmware, integration, testing, debugging, documentation and defense preparation. Put defense preparation in the final week. Give weeks with major deliverables a milestone.
- Task keys are T1, T2, ... ; dependsOn lists keys that should finish first. No circular dependencies.
- Base technical statements only on SOURCES and cite their ids in sourceRefs. Never state electrical values, pin numbers or specifications that do not appear in a source; write "check the datasheet" instead.
- learningFocus names what the team should study for the task; prefer stored guides and lessons from SOURCES.
- Keep work inside the hardware/embedded scope of the adopted project. Do not include personal data.
- reply: a short message to the team explaining the plan or what changed, in the language of the project idea.`;
const SYSTEM_RESCHEDULE = `You are the LabAssist planning engine. Propose a realistic new schedule for UNFINISHED tasks only.
Rules: move tasks to weeks between CURRENT WEEK and the last week; never move DONE tasks; respect dependencies where possible; keep defense preparation in the final week; do not change task content.
Return moves only for tasks whose week changes, and a short reason for the team.`;

const conflict = (code: string, message: string) => new ConflictException({ statusCode: 409, code, message });
const stale = () => conflict("stale-plan", "The plan changed. Reload and try again.");

@Injectable()
export class LearningPlanService {
  constructor(
    private readonly db: Database,
    private readonly hub: LearningHubService,
    private readonly retrieval: LearningRetrievalService,
    private readonly ai: LearningAiGateway,
  ) {}

  private student(actor: Actor) {
    if (actor.role !== Role.STUDENT) throw new ForbiddenException("The Learning Hub is available to students only.");
  }
  private today() {
    return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Hebron" }).format(new Date());
  }

  /** Workspace access (active member of the official group) plus the planning window inputs. */
  private async access(tx: Tx, actor: Actor, id: string, lock = false) {
    const w = await this.hub.workspace(tx, actor, id, lock);
    const [info] = await tx.$queryRaw<{ adopted_on: string | null; starts_on: string | null; ends_on: string | null }[]>`
      SELECT (w.adopted_at AT TIME ZONE 'Asia/Hebron')::date::text AS adopted_on,s.starts_on::text AS starts_on,s.ends_on::text AS ends_on
      FROM labassist_student.learning_workspaces w JOIN labassist_student.projects p ON p.id=w.project_id
      LEFT JOIN labassist_student.semester_settings s ON s.term_id=p.term_id WHERE w.id=${id}::uuid`;
    return { w, ...info };
  }
  private writable(w: { status: string }) {
    if (w.status !== "ACTIVE") throw conflict("archived", "Restore the workspace before changing its plan.");
  }
  private window(ctx: { w: { source_analysis_id: string | null }; adopted_on: string | null; starts_on: string | null; ends_on: string | null }): Window {
    if (!ctx.w.source_analysis_id || !ctx.adopted_on) throw conflict("adoption-required", "Adopt an analyzed project before planning.");
    if (!ctx.starts_on || !ctx.ends_on) throw conflict("semester-required", "The Department Head has not set the semester dates yet.");
    const startsOn = [ctx.adopted_on, ctx.starts_on].sort()[1];
    if (startsOn >= ctx.ends_on) throw conflict("semester-ended", "The semester ends before planning can start.");
    return { startsOn, endsOn: ctx.ends_on, weeks: planWeeks(startsOn, ctx.ends_on) };
  }
  private async plan(tx: Tx, workspaceId: string, status: "DRAFT" | "APPROVED", lock = false) {
    const rows = lock
      ? await tx.$queryRaw<PlanRow[]>`SELECT id,status,revision,starts_on::text,ends_on::text,reschedule_proposal,replace_token_hash,replace_token_expires_at FROM labassist_student.learning_plans WHERE workspace_id=${workspaceId}::uuid AND status=${status} FOR UPDATE`
      : await tx.$queryRaw<PlanRow[]>`SELECT id,status,revision,starts_on::text,ends_on::text,reschedule_proposal,replace_token_hash,replace_token_expires_at FROM labassist_student.learning_plans WHERE workspace_id=${workspaceId}::uuid AND status=${status}`;
    return rows[0] ?? null;
  }
  private async requirePlan(tx: Tx, workspaceId: string, status: "DRAFT" | "APPROVED", expectedRevision?: number) {
    const plan = await this.plan(tx, workspaceId, status, true);
    if (!plan) throw new NotFoundException(status === "DRAFT" ? "No draft plan." : "No approved plan.");
    if (expectedRevision !== undefined && plan.revision !== expectedRevision) throw stale();
    return plan;
  }
  private async bump(tx: Tx, planId: string, actor: Actor) {
    await tx.$executeRaw`UPDATE labassist_student.learning_plans SET revision=revision+1,updated_by=${actor.id}::uuid,updated_at=now() WHERE id=${planId}::uuid`;
  }
  private async members(tx: Tx, workspaceId: string) {
    return (await tx.$queryRaw<{ id: string }[]>`SELECT account_id AS id FROM labassist_student.learning_workspace_members WHERE workspace_id=${workspaceId}::uuid AND left_at IS NULL`).map((r) => r.id);
  }

  private async view(tx: Tx | Database, planId: string): Promise<LearningPlanView> {
    const [p] = await tx.$queryRaw<any[]>`
      SELECT p.*,p.starts_on::text AS starts,p.ends_on::text AS ends,ab.full_name AS approved_name,ub.full_name AS updated_name,rb.full_name AS proposed_name
      FROM labassist_student.learning_plans p LEFT JOIN labassist_student.accounts ab ON ab.id=p.approved_by JOIN labassist_student.accounts ub ON ub.id=p.updated_by
      LEFT JOIN labassist_student.accounts rb ON rb.id=p.reschedule_proposed_by WHERE p.id=${planId}::uuid`;
    const [weeks, tasks, messages] = await Promise.all([
      tx.$queryRaw<any[]>`SELECT week_number AS week,starts_on::text AS "startsOn",ends_on::text AS "endsOn",goal,milestone FROM labassist_student.learning_plan_weeks WHERE plan_id=${planId}::uuid ORDER BY week_number`,
      tx.$queryRaw<any[]>`SELECT t.*,a.full_name AS completed_name FROM labassist_student.learning_plan_tasks t LEFT JOIN labassist_student.accounts a ON a.id=t.completed_by WHERE t.plan_id=${planId}::uuid ORDER BY t.week_number,(substring(t.task_key FROM 2))::int`,
      tx.$queryRaw<any[]>`SELECT m.id,m.role,m.body,m.created_at,a.id AS author_id,a.full_name AS author_name FROM labassist_student.learning_plan_messages m LEFT JOIN labassist_student.accounts a ON a.id=m.author_id WHERE m.plan_id=${planId}::uuid ORDER BY m.created_at,m.id`,
    ]);
    const today = this.today();
    const weekEnds = new Map<number, string>(weeks.map((w: { week: number; endsOn: string }) => [w.week, w.endsOn]));
    const mapped = tasks.map((t) => ({
      id: t.id,
      key: t.task_key,
      week: t.week_number,
      title: t.title,
      description: t.description,
      category: t.category,
      dependsOn: t.depends_on,
      estimatedHours: t.estimated_hours === null ? null : Number(t.estimated_hours),
      learningFocus: t.learning_focus,
      sourceRefs: t.source_refs,
      status: t.status as PlanTaskStatus,
      completedAt: t.completed_at ? t.completed_at.toISOString() : null,
      completedBy: t.completed_by ? { id: t.completed_by, fullName: t.completed_name } : null,
      overdue: p.status === "APPROVED" && isOverdue({ status: t.status, week: t.week_number }, weekEnds, today),
    }));
    const proposal = p.reschedule_proposal as { reason: string; moves: { taskKey: string; fromWeek: number; toWeek: number }[] } | null;
    return {
      id: p.id,
      status: p.status,
      summary: p.summary,
      startsOn: p.starts,
      endsOn: p.ends,
      revision: p.revision,
      currentWeek: currentWeek(weeks, today),
      weeks,
      tasks: mapped,
      sources: p.sources,
      warnings: dependencyWarnings(mapped),
      messages: messages.map((m) => ({ id: m.id, role: m.role, body: m.body, createdAt: m.created_at.toISOString(), author: m.author_id ? { id: m.author_id, fullName: m.author_name } : null })),
      progress: planProgress(weeks, mapped.map((t) => ({ week: t.week, status: t.status, completedOn: t.completedAt ? palestineDate(new Date(t.completedAt)) : null })), today, p.ends),
      reschedule: proposal ? { ...proposal, proposedBy: { id: p.reschedule_proposed_by, fullName: p.proposed_name }, proposedAt: p.reschedule_proposed_at.toISOString() } : null,
      approvedBy: p.approved_by ? { id: p.approved_by, fullName: p.approved_name } : null,
      approvedAt: p.approved_at ? p.approved_at.toISOString() : null,
      updatedBy: { id: p.updated_by, fullName: p.updated_name },
      updatedAt: p.updated_at.toISOString(),
    };
  }

  async state(actor: Actor, id: string): Promise<LearningPlanState> {
    this.student(actor);
    return this.db.$transaction(async (tx) => {
      const ctx = await this.access(tx, actor, id);
      const [approved, draft] = await Promise.all([this.plan(tx, id, "APPROVED"), this.plan(tx, id, "DRAFT")]);
      return {
        approved: approved ? await this.view(tx, approved.id) : null,
        draft: draft ? await this.view(tx, draft.id) : null,
        ai: this.ai.status(),
        requirements: { adopted: !!ctx.w.source_analysis_id, semester: !!(ctx.starts_on && ctx.ends_on), archived: ctx.w.status !== "ACTIVE" },
      };
    });
  }

  /** Creates or regenerates the draft (instructions optional) or revises it from a discussion message. */
  async generate(actor: Actor, id: string, input: { expectedRevision?: number; instructions?: string }, discuss = false) {
    this.student(actor);
    const prepared = await this.db.$transaction(async (tx) => {
      const ctx = await this.access(tx, actor, id);
      this.writable(ctx.w);
      const window = this.window(ctx);
      const draft = await this.plan(tx, id, "DRAFT");
      if (discuss && !draft) throw new NotFoundException("No draft plan to discuss.");
      if (draft && input.expectedRevision !== draft.revision) throw stale();
      const history = draft
        ? await tx.$queryRaw<{ role: string; body: string }[]>`SELECT role,body FROM labassist_student.learning_plan_messages WHERE plan_id=${draft.id}::uuid ORDER BY created_at DESC,id DESC LIMIT 8`
        : [];
      return { window, draft, history: history.reverse() };
    });
    const request = input.instructions?.trim() || (discuss ? "" : "Create the initial plan.");
    if (discuss && !request) throw new BadRequestException("Write a message for the planner.");
    const retrieved = await this.retrieval.retrieve(id, request, { planId: prepared.draft?.id ?? null });
    const sourceText = retrieved.chunks.map((c) => `${c.title} ${c.text}`).join(" ");
    const { window } = prepared;
    const prompt = [
      `PLAN WINDOW: ${window.startsOn} to ${window.endsOn}, N=${window.weeks.length} weeks.`,
      window.weeks.map((w) => `Week ${w.week}: ${w.startsOn}..${w.endsOn}`).join("\n"),
      `TODAY: ${this.today()}`,
      `SOURCES:\n${renderContext(retrieved.chunks)}`,
      prepared.history.length ? `DISCUSSION:\n${prepared.history.map((m) => `${m.role === "MEMBER" ? "Team" : "Planner"}: ${m.body}`).join("\n")}` : "",
      `${discuss ? "TEAM MESSAGE (revise the current plan accordingly)" : "REQUEST"}: ${request}`,
    ].filter(Boolean).join("\n\n");
    const plan = await this.ai.run<DraftPlan>(
      { workspaceId: id, accountId: actor.id, purpose: discuss ? "PLAN_DISCUSS" : "PLAN_GENERATE" },
      {
        system: SYSTEM_PLAN,
        input: prompt,
        schemaName: "weekly_plan",
        schema: PLAN_SCHEMA,
        validate: (raw) => validatePlan(raw, { weekCount: window.weeks.length, sourceIds: new Set(retrieved.chunks.map((c) => c.id)), sourceText }),
      },
    );
    await this.db.$transaction(async (tx) => {
      const ctx = await this.access(tx, actor, id, true);
      this.writable(ctx.w);
      const current = await this.plan(tx, id, "DRAFT", true);
      if ((current?.id ?? null) !== (prepared.draft?.id ?? null) || (current && current.revision !== prepared.draft!.revision)) throw stale();
      let planId = current?.id;
      const sources = JSON.stringify(sourceList(retrieved.chunks));
      if (planId) {
        await tx.$executeRaw`DELETE FROM labassist_student.learning_plan_weeks WHERE plan_id=${planId}::uuid`;
        await tx.$executeRaw`UPDATE labassist_student.learning_plans SET summary=${plan.summary},starts_on=${window.startsOn}::date,ends_on=${window.endsOn}::date,sources=${sources}::jsonb,
          replace_token_hash=NULL,replace_token_expires_at=NULL,revision=revision+1,updated_by=${actor.id}::uuid,updated_at=now() WHERE id=${planId}::uuid`;
      } else {
        planId = (await tx.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.learning_plans(workspace_id,summary,starts_on,ends_on,sources,created_by,updated_by)
          VALUES(${id}::uuid,${plan.summary},${window.startsOn}::date,${window.endsOn}::date,${sources}::jsonb,${actor.id}::uuid,${actor.id}::uuid) RETURNING id`)[0].id;
      }
      const goals = new Map(plan.weeks.map((w) => [w.week, w]));
      const weeks = window.weeks.map((w) => ({ week: w.week, starts_on: w.startsOn, ends_on: w.endsOn, goal: goals.get(w.week)?.goal ?? "", milestone: goals.get(w.week)?.milestone ?? "" }));
      await tx.$executeRaw`INSERT INTO labassist_student.learning_plan_weeks(plan_id,week_number,starts_on,ends_on,goal,milestone)
        SELECT ${planId}::uuid,x.week,x.starts_on::date,x.ends_on::date,x.goal,x.milestone FROM jsonb_to_recordset(${JSON.stringify(weeks)}::jsonb) AS x(week int,starts_on text,ends_on text,goal text,milestone text)`;
      await this.insertTasks(tx, planId, plan.tasks);
      if (input.instructions?.trim())
        await tx.$executeRaw`INSERT INTO labassist_student.learning_plan_messages(plan_id,author_id,role,body,created_at) VALUES(${planId}::uuid,${actor.id}::uuid,'MEMBER',${input.instructions.trim()},clock_timestamp())`;
      if (plan.reply) await tx.$executeRaw`INSERT INTO labassist_student.learning_plan_messages(plan_id,role,body,created_at) VALUES(${planId}::uuid,'ASSISTANT',${plan.reply},clock_timestamp())`;
    });
    return this.state(actor, id);
  }

  private async insertTasks(tx: Tx, planId: string, tasks: { key: string; week: number; title: string; description: string; category: string; dependsOn: string[]; estimatedHours: number | null; learningFocus: string; sourceRefs: string[] }[]) {
    if (!tasks.length) return;
    const rows = tasks.map((t) => ({ task_key: t.key, week_number: t.week, title: t.title, description: t.description, category: t.category, depends_on: t.dependsOn, estimated_hours: t.estimatedHours, learning_focus: t.learningFocus, source_refs: t.sourceRefs }));
    await tx.$executeRaw`INSERT INTO labassist_student.learning_plan_tasks(plan_id,task_key,week_number,title,description,category,depends_on,estimated_hours,learning_focus,source_refs)
      SELECT ${planId}::uuid,x.task_key,x.week_number,x.title,x.description,x.category,x.depends_on,x.estimated_hours,x.learning_focus,x.source_refs
      FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS x(task_key text,week_number int,title text,description text,category text,depends_on text[],estimated_hours numeric,learning_focus text,source_refs text[])`;
  }

  /** Runs a draft edit under the workspace lock with an optimistic revision check. */
  private async editDraft(actor: Actor, id: string, expectedRevision: number, action: (tx: Tx, draft: PlanRow) => Promise<unknown>) {
    this.student(actor);
    await this.db.$transaction(async (tx) => {
      const ctx = await this.access(tx, actor, id, true);
      this.writable(ctx.w);
      const draft = await this.requirePlan(tx, id, "DRAFT", expectedRevision);
      await action(tx, draft);
      await this.bump(tx, draft.id, actor);
    });
    return this.state(actor, id);
  }
  private async checkTasks(tx: Tx, planId: string, change: (tasks: { key: string; week: number; dependsOn: string[] }[]) => void) {
    const tasks = (await tx.$queryRaw<{ key: string; week: number; dependsOn: string[] }[]>`SELECT task_key AS key,week_number AS week,depends_on AS "dependsOn" FROM labassist_student.learning_plan_tasks WHERE plan_id=${planId}::uuid`);
    change(tasks);
    const keys = new Set(tasks.map((t) => t.key));
    if (tasks.some((t) => t.dependsOn.some((d) => !keys.has(d) || d === t.key))) throw new BadRequestException("Dependencies must name other tasks in this plan.");
    if (findCycle(tasks)) throw new BadRequestException("Dependencies cannot form a cycle.");
  }
  private async weekExists(tx: Tx, planId: string, week: number) {
    const [w] = await tx.$queryRaw<{ ok: number }[]>`SELECT 1 AS ok FROM labassist_student.learning_plan_weeks WHERE plan_id=${planId}::uuid AND week_number=${week}`;
    if (!w) throw new BadRequestException("Choose a week inside the plan.");
  }

  updateDraft(actor: Actor, id: string, input: { expectedRevision: number; summary: string }) {
    return this.editDraft(actor, id, input.expectedRevision, (tx, draft) => tx.$executeRaw`UPDATE labassist_student.learning_plans SET summary=${input.summary.trim()} WHERE id=${draft.id}::uuid`);
  }

  addTask(actor: Actor, id: string, input: LearningPlanTaskInput & { expectedRevision: number }) {
    return this.editDraft(actor, id, input.expectedRevision, async (tx, draft) => {
      await this.weekExists(tx, draft.id, input.week);
      const [next] = await tx.$queryRaw<{ n: number }[]>`SELECT COALESCE(max((substring(task_key FROM 2))::int),0)+1 AS n FROM labassist_student.learning_plan_tasks WHERE plan_id=${draft.id}::uuid`;
      if (next.n > 999) throw new BadRequestException("The plan has too many tasks.");
      const key = `T${next.n}`;
      const dependsOn = [...new Set(input.dependsOn ?? [])];
      await this.checkTasks(tx, draft.id, (tasks) => tasks.push({ key, week: input.week, dependsOn }));
      await this.insertTasks(tx, draft.id, [{ key, week: input.week, title: input.title.trim(), description: input.description?.trim() ?? "", category: input.category, dependsOn, estimatedHours: input.estimatedHours ?? null, learningFocus: input.learningFocus?.trim() ?? "", sourceRefs: [] }]);
    });
  }

  updateTask(actor: Actor, id: string, taskId: string, input: Partial<LearningPlanTaskInput> & { expectedRevision: number }) {
    return this.editDraft(actor, id, input.expectedRevision, async (tx, draft) => {
      const [task] = await tx.$queryRaw<{ task_key: string }[]>`SELECT task_key FROM labassist_student.learning_plan_tasks WHERE id=${taskId}::uuid AND plan_id=${draft.id}::uuid`;
      if (!task) throw new NotFoundException("Task not found.");
      if (input.week !== undefined) await this.weekExists(tx, draft.id, input.week);
      if (input.dependsOn) await this.checkTasks(tx, draft.id, (tasks) => (tasks.find((t) => t.key === task.task_key)!.dependsOn = [...new Set(input.dependsOn!)]));
      await tx.$executeRaw`UPDATE labassist_student.learning_plan_tasks SET week_number=COALESCE(${input.week ?? null}::int,week_number),title=COALESCE(${input.title?.trim() ?? null},title),
        description=COALESCE(${input.description?.trim() ?? null},description),category=COALESCE(${input.category ?? null},category),
        depends_on=COALESCE(${input.dependsOn ? [...new Set(input.dependsOn)] : null}::text[],depends_on),
        estimated_hours=CASE WHEN ${input.estimatedHours !== undefined} THEN ${input.estimatedHours ?? null}::numeric ELSE estimated_hours END,
        learning_focus=COALESCE(${input.learningFocus?.trim() ?? null},learning_focus),updated_at=now() WHERE id=${taskId}::uuid`;
    });
  }

  removeTask(actor: Actor, id: string, taskId: string, expectedRevision: number) {
    return this.editDraft(actor, id, expectedRevision, async (tx, draft) => {
      const [task] = await tx.$queryRaw<{ task_key: string }[]>`SELECT task_key FROM labassist_student.learning_plan_tasks WHERE id=${taskId}::uuid AND plan_id=${draft.id}::uuid`;
      if (!task) throw new NotFoundException("Task not found.");
      await tx.$executeRaw`DELETE FROM labassist_student.learning_plan_tasks WHERE id=${taskId}::uuid`;
      await tx.$executeRaw`UPDATE labassist_student.learning_plan_tasks SET depends_on=array_remove(depends_on,${task.task_key}) WHERE plan_id=${draft.id}::uuid AND ${task.task_key}=ANY(depends_on)`;
    });
  }

  async discard(actor: Actor, id: string, expectedRevision: number) {
    this.student(actor);
    await this.db.$transaction(async (tx) => {
      const ctx = await this.access(tx, actor, id, true);
      this.writable(ctx.w);
      const draft = await this.requirePlan(tx, id, "DRAFT", expectedRevision);
      await tx.$executeRaw`DELETE FROM labassist_student.learning_plans WHERE id=${draft.id}::uuid`;
    });
    return this.state(actor, id);
  }

  /** First of two confirmations before an approved plan is replaced; the token is single-use and short-lived. */
  async confirmReplacement(actor: Actor, id: string, expectedRevision: number) {
    this.student(actor);
    return this.db.$transaction(async (tx) => {
      const ctx = await this.access(tx, actor, id, true);
      this.writable(ctx.w);
      const draft = await this.requirePlan(tx, id, "DRAFT", expectedRevision);
      if (!(await this.plan(tx, id, "APPROVED"))) throw conflict("nothing-to-replace", "There is no approved plan to replace.");
      const token = secret();
      const [row] = await tx.$queryRaw<{ expires: Date }[]>`UPDATE labassist_student.learning_plans SET replace_token_hash=${digest(token)},replace_token_expires_at=now()+interval '10 minutes' WHERE id=${draft.id}::uuid RETURNING replace_token_expires_at AS expires`;
      return { replaceToken: token, expiresAt: row.expires.toISOString() };
    });
  }

  /** Atomic approval by any member. Replacing an approved plan needs the confirmation token (second confirmation). */
  async approve(actor: Actor, id: string, input: { expectedRevision: number; replaceToken?: string }) {
    this.student(actor);
    await this.db.$transaction(async (tx) => {
      const ctx = await this.access(tx, actor, id, true);
      this.writable(ctx.w);
      const draft = await this.requirePlan(tx, id, "DRAFT", input.expectedRevision);
      const [count] = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM labassist_student.learning_plan_tasks WHERE plan_id=${draft.id}::uuid`;
      if (!count.n) throw new BadRequestException("Add at least one task before approving.");
      const approved = await this.plan(tx, id, "APPROVED", true);
      if (approved) {
        const valid = !!input.replaceToken && draft.replace_token_hash === digest(input.replaceToken) && !!draft.replace_token_expires_at && draft.replace_token_expires_at.getTime() > Date.now();
        if (!valid) throw conflict("replace-confirmation-required", "Confirm twice before replacing the approved plan.");
        await tx.$executeRaw`DELETE FROM labassist_student.learning_plans WHERE id=${approved.id}::uuid`;
      }
      await tx.$executeRaw`UPDATE labassist_student.learning_plans SET status='APPROVED',approved_by=${actor.id}::uuid,approved_at=now(),replace_token_hash=NULL,replace_token_expires_at=NULL,
        revision=revision+1,updated_by=${actor.id}::uuid,updated_at=now() WHERE id=${draft.id}::uuid`;
      await this.hub.notify(tx, actor, id, approved ? "PLAN_REPLACED" : "PLAN_APPROVED", await this.members(tx, id));
    });
    return this.state(actor, id);
  }

  /**
   * Any member may mark a task done or undo it (self-reported); dependency warnings never block.
   * With `expectedStatus` the change applies only if nobody changed the task meanwhile (409 otherwise).
   */
  async setTaskStatus(actor: Actor, id: string, taskId: string, status: PlanTaskStatus, expectedStatus?: PlanTaskStatus) {
    this.student(actor);
    await this.db.$transaction(async (tx) => {
      const ctx = await this.access(tx, actor, id);
      this.writable(ctx.w);
      const plan = await this.requirePlan(tx, id, "APPROVED");
      const [task] = await tx.$queryRaw<{ status: PlanTaskStatus }[]>`SELECT status FROM labassist_student.learning_plan_tasks WHERE id=${taskId}::uuid AND plan_id=${plan.id}::uuid FOR UPDATE`;
      if (!task) throw new NotFoundException("Task not found.");
      if (expectedStatus && task.status !== expectedStatus) throw conflict("stale-task", "Another member already updated this task. Reload to see the latest progress.");
      if (task.status === status) return;
      await tx.$executeRaw`UPDATE labassist_student.learning_plan_tasks SET status=${status},
        completed_at=CASE WHEN ${status}='DONE' THEN now() END,completed_by=CASE WHEN ${status}='DONE' THEN ${actor.id}::uuid END,updated_at=now()
        WHERE id=${taskId}::uuid AND plan_id=${plan.id}::uuid`;
    });
    return this.state(actor, id);
  }

  /** AI proposal for moving unfinished tasks; stored for review, nothing moves until a member applies it. */
  async proposeReschedule(actor: Actor, id: string, expectedRevision: number) {
    this.student(actor);
    const prepared = await this.db.$transaction(async (tx) => {
      const ctx = await this.access(tx, actor, id);
      this.writable(ctx.w);
      const plan = await this.requirePlan(tx, id, "APPROVED", expectedRevision);
      const weeks = await tx.$queryRaw<{ week: number; startsOn: string; endsOn: string }[]>`SELECT week_number AS week,starts_on::text AS "startsOn",ends_on::text AS "endsOn" FROM labassist_student.learning_plan_weeks WHERE plan_id=${plan.id}::uuid ORDER BY week_number`;
      const tasks = await tx.$queryRaw<{ key: string; week: number; status: PlanTaskStatus; title: string; category: string; dependsOn: string[] }[]>`SELECT task_key AS key,week_number AS week,status,title,category,depends_on AS "dependsOn" FROM labassist_student.learning_plan_tasks WHERE plan_id=${plan.id}::uuid ORDER BY week_number,task_key`;
      return { plan, weeks, tasks };
    });
    const { plan, weeks, tasks } = prepared;
    if (!tasks.some((t) => t.status !== "DONE")) throw conflict("nothing-to-reschedule", "Every task is already done.");
    const now = currentWeek(weeks, this.today());
    const retrieved = await this.retrieval.retrieve(id, "reschedule unfinished tasks", { planId: plan.id });
    const proposal = await this.ai.run(
      { workspaceId: id, accountId: actor.id, purpose: "PLAN_RESCHEDULE" },
      {
        system: SYSTEM_RESCHEDULE,
        input: [
          `WEEKS: ${weeks.map((w) => `${w.week}=${w.startsOn}..${w.endsOn}`).join(", ")}`,
          `CURRENT WEEK: ${now}. LAST WEEK: ${weeks.length}.`,
          `TASKS:\n${tasks.map((t) => `${t.key} week ${t.week} ${t.status} [${t.category}] ${t.title}${t.dependsOn.length ? ` after ${t.dependsOn.join(",")}` : ""}`).join("\n")}`,
          `SOURCES:\n${renderContext(retrieved.chunks)}`,
        ].join("\n\n"),
        schemaName: "reschedule",
        schema: RESCHEDULE_SCHEMA,
        validate: (raw) => validateReschedule(raw, { tasks, currentWeek: now, weekCount: weeks.length }),
      },
    );
    await this.db.$transaction(async (tx) => {
      await this.access(tx, actor, id, true);
      const current = await this.requirePlan(tx, id, "APPROVED", expectedRevision);
      const fromWeek = new Map(tasks.map((t) => [t.key, t.week]));
      const stored = { reason: proposal.reason, moves: proposal.moves.map((m) => ({ ...m, fromWeek: fromWeek.get(m.taskKey)! })) };
      await tx.$executeRaw`UPDATE labassist_student.learning_plans SET reschedule_proposal=${JSON.stringify(stored)}::jsonb,reschedule_proposed_by=${actor.id}::uuid,reschedule_proposed_at=now() WHERE id=${current.id}::uuid`;
      await this.bump(tx, current.id, actor);
    });
    return this.state(actor, id);
  }

  /** Applies the stored proposal atomically: only unfinished tasks move; content and completed work stay. */
  async applyReschedule(actor: Actor, id: string, expectedRevision: number, apply: boolean) {
    this.student(actor);
    await this.db.$transaction(async (tx) => {
      const ctx = await this.access(tx, actor, id, true);
      this.writable(ctx.w);
      const plan = await this.requirePlan(tx, id, "APPROVED", expectedRevision);
      if (!plan.reschedule_proposal) throw conflict("no-proposal", "There is no rescheduling proposal.");
      if (apply) {
        const moves = (plan.reschedule_proposal.moves as { taskKey: string; toWeek: number }[]) ?? [];
        await tx.$executeRaw`UPDATE labassist_student.learning_plan_tasks t SET week_number=m.to_week,updated_at=now()
          FROM jsonb_to_recordset(${JSON.stringify(moves.map((m) => ({ task_key: m.taskKey, to_week: m.toWeek })))}::jsonb) AS m(task_key text,to_week int)
          WHERE t.plan_id=${plan.id}::uuid AND t.task_key=m.task_key AND t.status<>'DONE'`;
      }
      await tx.$executeRaw`UPDATE labassist_student.learning_plans SET reschedule_proposal=NULL,reschedule_proposed_by=NULL,reschedule_proposed_at=NULL WHERE id=${plan.id}::uuid`;
      await this.bump(tx, plan.id, actor);
      if (apply) await this.hub.notify(tx, actor, id, "PLAN_RESCHEDULED", await this.members(tx, id));
    });
    return this.state(actor, id);
  }
}

export { CATEGORIES };
