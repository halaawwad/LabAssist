import { ForbiddenException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Actor, Role } from "../common/security/identity";
import { Database } from "../database/database.service";
import type { PlanTaskCategory, PlanTaskStatus, SupervisorLearningPlan } from "../../../../shared/contracts/learning-hub";
import { ReminderSlot, reminderMessage, reminderSlots } from "./lesson-rules";
import { isOverdue, palestineDate, palestineParts, planProgress } from "./plan-rules";

/**
 * Read-only supervision of approved Learning Hub plans for supervised projects. Only plan structure, task
 * status and progress are exposed: no drafts, discussions, lessons, workspace notes or AI usage.
 */
@Injectable()
export class LearningSupervisionService {
  constructor(private readonly db: Database) {}

  async plans(actor: Actor, projectId?: string): Promise<SupervisorLearningPlan[]> {
    if (actor.role !== Role.SUPERVISOR) throw new ForbiddenException("Only supervisors can view supervised Learning Hub plans.");
    // One plan per project: the most recently approved plan of an active workspace, else of an archived one.
    const plans = await this.db.$queryRaw<{ project_id: string; workspace_id: string; title: string; ws_status: string; plan_id: string; starts: string; ends: string; approved_at: Date }[]>`
      SELECT DISTINCT ON (w.project_id) w.project_id,w.id AS workspace_id,w.title,w.status AS ws_status,p.id AS plan_id,p.starts_on::text AS starts,p.ends_on::text AS ends,p.approved_at
      FROM labassist_student.learning_workspaces w JOIN labassist_student.learning_plans p ON p.workspace_id=w.id AND p.status='APPROVED'
      WHERE labassist_student.project_supervisor(${actor.id}::uuid,w.project_id) AND (${projectId ?? null}::uuid IS NULL OR w.project_id=${projectId ?? null}::uuid)
      ORDER BY w.project_id,(w.status='ACTIVE') DESC,p.approved_at DESC`;
    if (!plans.length) return [];
    const ids = plans.map((p) => p.plan_id);
    const [weeks, tasks] = await Promise.all([
      this.db.$queryRaw<{ plan_id: string; week: number; startsOn: string; endsOn: string; goal: string; milestone: string }[]>`
        SELECT plan_id,week_number AS week,starts_on::text AS "startsOn",ends_on::text AS "endsOn",goal,milestone FROM labassist_student.learning_plan_weeks WHERE plan_id=ANY(${ids}::uuid[]) ORDER BY plan_id,week_number`,
      this.db.$queryRaw<{ plan_id: string; id: string; key: string; week: number; title: string; category: PlanTaskCategory; status: PlanTaskStatus; completed_at: Date | null }[]>`
        SELECT plan_id,id,task_key AS key,week_number AS week,title,category,status,completed_at FROM labassist_student.learning_plan_tasks
        WHERE plan_id=ANY(${ids}::uuid[]) ORDER BY plan_id,week_number,(substring(task_key FROM 2))::int`,
    ]);
    const today = palestineDate(new Date());
    return plans.map((p) => {
      const planWeeks = weeks.filter((w) => w.plan_id === p.plan_id).map(({ plan_id: _, ...w }) => w);
      const weekEnds = new Map(planWeeks.map((w) => [w.week, w.endsOn]));
      const planTasks = tasks.filter((t) => t.plan_id === p.plan_id);
      return {
        projectId: p.project_id,
        workspaceId: p.workspace_id,
        workspaceTitle: p.title,
        archived: p.ws_status !== "ACTIVE",
        startsOn: p.starts,
        endsOn: p.ends,
        approvedAt: p.approved_at.toISOString(),
        weeks: planWeeks,
        tasks: planTasks.map((t) => ({
          id: t.id,
          key: t.key,
          week: t.week,
          title: t.title,
          category: t.category,
          status: t.status,
          overdue: isOverdue(t, weekEnds, today),
          completedAt: t.completed_at ? t.completed_at.toISOString() : null,
        })),
        progress: planProgress(planWeeks, planTasks.map((t) => ({ week: t.week, status: t.status, completedOn: t.completed_at ? palestineDate(t.completed_at) : null })), today, p.ends),
      };
    });
  }
}

/**
 * Deterministic task reminders through the shared notification pipeline (no AI). Morning 08:00 Sunday–Thursday,
 * evening 21:00 Wednesday/Thursday, Palestine time; each member gets at most one reminder per workspace, slot and day
 * (unique event key), so restarts, catch-up runs and several API instances never duplicate them.
 */
@Injectable()
export class LearningReminderService {
  constructor(private readonly db: Database) {}

  async process(now = new Date()) {
    const local = palestineParts(now);
    let sent = 0;
    for (const slot of reminderSlots(local)) sent += await this.send(slot, local.date);
    return sent;
  }

  private async send(slot: ReminderSlot, date: string) {
    const plans = await this.db.$queryRaw<{ plan_id: string; workspace_id: string; title: string; approved_by: string }[]>`
      SELECT p.id AS plan_id,w.id AS workspace_id,w.title,p.approved_by FROM labassist_student.learning_plans p
      JOIN labassist_student.learning_workspaces w ON w.id=p.workspace_id
      WHERE p.status='APPROVED' AND w.status='ACTIVE' AND p.starts_on<=${date}::date AND p.ends_on>=${date}::date`;
    let sent = 0;
    for (const plan of plans) {
      sent += await this.db.$transaction(async (tx) => {
        // Current week and every earlier week: unfinished work stays in reminders until done or rescheduled.
        const tasks = await tx.$queryRaw<{ key: string; title: string; ends_on: string }[]>`
          SELECT t.task_key AS key,t.title,wk.ends_on::text AS ends_on FROM labassist_student.learning_plan_tasks t
          JOIN labassist_student.learning_plan_weeks wk ON wk.plan_id=t.plan_id AND wk.week_number=t.week_number
          WHERE t.plan_id=${plan.plan_id}::uuid AND t.status<>'DONE' AND wk.starts_on<=${date}::date
          ORDER BY t.week_number,(substring(t.task_key FROM 2))::int`;
        if (!tasks.length) return 0;
        // The shared pipeline forbids self-notifications, so each recipient gets an event whose actor is the plan
        // approver, or another official team member when the recipient approved the plan.
        const recipients = await tx.$queryRaw<{ id: string; actor: string | null }[]>`
          SELECT m.account_id AS id,CASE WHEN m.account_id<>${plan.approved_by}::uuid THEN ${plan.approved_by}::uuid
            ELSE (SELECT ps.student_id FROM labassist_student.project_students ps WHERE ps.project_id=w.project_id AND ps.student_id<>m.account_id ORDER BY ps.student_id LIMIT 1) END AS actor
          FROM labassist_student.learning_workspace_members m JOIN labassist_student.learning_workspaces w ON w.id=m.workspace_id
          WHERE m.workspace_id=${plan.workspace_id}::uuid AND m.left_at IS NULL AND labassist_student.team_member(m.account_id,w.project_id)`;
        const items = tasks.map((t) => ({ key: t.key, title: t.title, overdue: t.ends_on < date }));
        const data = JSON.stringify({ action: slot === "MORNING" ? "TASK_REMINDER_MORNING" : "TASK_REMINDER_EVENING", workspaceId: plan.workspace_id, message: reminderMessage(slot, plan.title, items), taskKeys: items.map((t) => t.key) });
        let created = 0;
        for (const r of recipients) {
          if (!r.actor) continue;
          const [event] = await tx.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.notification_events(event_key,kind,actor_id,learning_workspace_id,data)
            VALUES(${`learning-reminder:${plan.workspace_id}:${date}:${slot}:${r.id}`},'LEARNING_HUB',${r.actor}::uuid,${plan.workspace_id}::uuid,${data}::jsonb) ON CONFLICT(event_key) DO NOTHING RETURNING id`;
          if (!event) continue;
          await tx.$executeRaw`INSERT INTO labassist_student.notification_inbox(event_id,recipient_id) VALUES(${event.id}::uuid,${r.id}::uuid)`;
          created++;
        }
        return created;
      });
    }
    return sent;
  }
}

@Injectable()
export class LearningReminderWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running = false;
  private readonly logger = new Logger("LearningReminders");
  constructor(private readonly reminders: LearningReminderService) {}
  onModuleInit() {
    const enabled = process.env.LEARNING_REMINDERS_ENABLED ?? (process.env.NODE_ENV === "test" ? "false" : "true");
    if (enabled !== "true") return;
    const interval = Math.max(15000, Number(process.env.LEARNING_REMINDER_INTERVAL_MS) || 60000);
    this.timer = setInterval(() => void this.tick(), interval);
    this.timer.unref();
    void this.tick();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }
  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await this.reminders.process();
    } catch (error) {
      this.logger.warn(`Learning reminder processing failed: ${(error as Error).message}`);
    } finally {
      this.running = false;
    }
  }
}
