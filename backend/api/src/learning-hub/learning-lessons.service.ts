import { ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Actor, Role } from "../common/security/identity";
import { Database } from "../database/database.service";
import type {
  LearningLessonContent,
  LearningLessonState,
  LearningLessonStatus,
  LearningLessonSummary,
  LearningSource,
  LearningTaskTopics,
  PlanTaskCategory,
} from "../../../../shared/contracts/learning-hub";
import { LearningAiGateway, learningAiConfig } from "./learning-ai";
import { LearningHubService } from "./learning-hub.service";
import { LearningRetrievalService, renderContext, sourceList } from "./learning-retrieval";
import { LESSON_SCHEMA, taskTopics, validateLesson } from "./lesson-rules";

type Tx = Prisma.TransactionClient;
type LessonRow = {
  id: string;
  topic_key: string;
  title: string;
  status: Exclude<LearningLessonStatus, "NONE">;
  content: LearningLessonContent | null;
  sources: LearningSource[];
  error_code: string | null;
  lease_live: boolean;
  generated_at: Date | null;
  requested_by: string;
  requested_name: string;
};

const SYSTEM_LESSON = `You are the LabAssist tutor for university graduation projects in hardware and embedded programming.
Write one focused, practical lesson on TOPIC that prepares the team for TASK in their project.
Teach what is relevant: the underlying concepts, the components involved and their role, how to wire them, and how to program them (embedded C/C++, Arduino or MicroPython, matching the project).
Rules:
- Base technical statements only on SOURCES and cite their ids in sourceRefs. Never state electrical values, pin numbers or specifications that do not appear in a source; write "check the datasheet" instead.
- Code must be short and illustrative; use named placeholders (e.g. RELAY_PIN) for pins not given in a source. Leave code empty when a section has none.
- Add a SAFETY section when the topic involves mains power, motors, batteries or heat.
- Stay within the hardware/embedded scope of this project. No quizzes or exercises to grade.
- Write in LANGUAGE.`;

const conflict = (code: string, message: string) => new ConflictException({ statusCode: 409, code, message });

/** On-demand topic lessons: offered per task, generated once per workspace topic and reused by every member. */
@Injectable()
export class LearningLessonService {
  constructor(
    private readonly db: Database,
    private readonly hub: LearningHubService,
    private readonly retrieval: LearningRetrievalService,
    private readonly ai: LearningAiGateway,
  ) {}

  private student(actor: Actor) {
    if (actor.role !== Role.STUDENT) throw new ForbiddenException("The Learning Hub is available to students only.");
  }

  /** The task must belong to the workspace's approved plan; topics are derived from it without any AI call. */
  private async taskTopics(tx: Tx, actor: Actor, workspaceId: string, taskId: string) {
    const w = await this.hub.workspace(tx, actor, workspaceId);
    const [task] = await tx.$queryRaw<{ title: string; description: string; category: PlanTaskCategory; learning_focus: string; source_refs: string[] }[]>`
      SELECT t.title,t.description,t.category,t.learning_focus,t.source_refs FROM labassist_student.learning_plan_tasks t
      JOIN labassist_student.learning_plans p ON p.id=t.plan_id AND p.status='APPROVED' WHERE t.id=${taskId}::uuid AND p.workspace_id=${workspaceId}::uuid`;
    if (!task) throw new NotFoundException("Task not found.");
    const snapshot = w.source_analysis_id
      ? ((await tx.$queryRaw<{ keys: string[] | null }[]>`SELECT ARRAY(SELECT jsonb_array_elements(adopted_snapshot->'snapshot'->'parts')->>'key') AS keys FROM labassist_student.learning_workspaces WHERE id=${workspaceId}::uuid`)[0]?.keys ?? [])
      : [];
    const parts = await tx.$queryRaw<{ key: string; name: string }[]>`
      SELECT c.key,c.name_en AS name FROM labassist_student.catalog_parts c WHERE c.active AND (c.key=ANY(${snapshot.filter(Boolean)}::text[])
        OR c.key IN (SELECT catalog_key FROM labassist_student.project_bom_items WHERE project_id=${w.project_id}::uuid AND is_needed AND catalog_key IS NOT NULL)) ORDER BY c.key LIMIT 40`;
    return {
      w,
      task,
      topics: taskTopics({ title: task.title, description: task.description, category: task.category, learningFocus: task.learning_focus, sourceRefs: task.source_refs }, parts),
    };
  }

  private rows(tx: Tx | Database, workspaceId: string, keys?: string[]) {
    return tx.$queryRaw<LessonRow[]>`
      SELECT l.id,l.topic_key,l.title,l.status,l.content,l.sources,l.error_code,(l.status='GENERATING' AND l.lease_expires_at>now()) AS lease_live,
        l.generated_at,l.requested_by,a.full_name AS requested_name
      FROM labassist_student.learning_topic_lessons l JOIN labassist_student.accounts a ON a.id=l.requested_by
      WHERE l.workspace_id=${workspaceId}::uuid AND (${keys ?? null}::text[] IS NULL OR l.topic_key=ANY(${keys ?? []}::text[]))`;
  }

  /** An expired generation lease reads as FAILED so it can be retried. */
  private status(row: LessonRow | undefined): LearningLessonStatus {
    if (!row) return "NONE";
    return row.status === "GENERATING" && !row.lease_live ? "FAILED" : row.status;
  }

  private state(topicKey: string, row: LessonRow | undefined): LearningLessonState {
    const status = this.status(row);
    return {
      topicKey,
      status,
      errorCode: status === "FAILED" ? (row?.error_code ?? "interrupted") : null,
      lesson:
        row && status === "READY"
          ? {
              id: row.id,
              topicKey: row.topic_key,
              title: row.title,
              content: row.content!,
              sources: row.sources,
              generatedAt: row.generated_at!.toISOString(),
              requestedBy: { id: row.requested_by, fullName: row.requested_name },
            }
          : null,
    };
  }

  async topics(actor: Actor, workspaceId: string, taskId: string): Promise<LearningTaskTopics> {
    this.student(actor);
    return this.db.$transaction(async (tx) => {
      const { topics } = await this.taskTopics(tx, actor, workspaceId, taskId);
      const rows = await this.rows(tx, workspaceId, topics.map((t) => t.key));
      const ai = this.ai.status();
      return {
        taskId,
        topics: topics.map((t) => ({ ...t, lesson: this.status(rows.find((r) => r.topic_key === t.key)) })),
        ai: { available: ai.available, reason: ai.reason },
      };
    });
  }

  /** Stored lessons of the workspace, for revisiting at any time (no AI involved). */
  async library(actor: Actor, workspaceId: string): Promise<LearningLessonSummary[]> {
    this.student(actor);
    return this.db.$transaction(async (tx) => {
      await this.hub.workspace(tx, actor, workspaceId);
      return tx.$queryRaw<LearningLessonSummary[]>`
        SELECT topic_key AS "topicKey",title,to_char(generated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "generatedAt"
        FROM labassist_student.learning_topic_lessons WHERE workspace_id=${workspaceId}::uuid AND status='READY' ORDER BY generated_at DESC,id`;
    });
  }

  async lesson(actor: Actor, workspaceId: string, topicKey: string): Promise<LearningLessonState> {
    this.student(actor);
    return this.db.$transaction(async (tx) => {
      await this.hub.workspace(tx, actor, workspaceId);
      const [row] = await this.rows(tx, workspaceId, [topicKey]);
      if (!row) throw new NotFoundException("Lesson not found.");
      return this.state(topicKey, row);
    });
  }

  /**
   * Returns the stored lesson when one exists (cached content is never gated by AI limits). Otherwise exactly one
   * request claims the topic with a lease and generates it; concurrent requests get GENERATING and poll.
   */
  async generate(actor: Actor, workspaceId: string, taskId: string, topicKey: string): Promise<LearningLessonState> {
    this.student(actor);
    const prepared = await this.db.$transaction(async (tx) => {
      const ctx = await this.taskTopics(tx, actor, workspaceId, taskId);
      const topic = ctx.topics.find((t) => t.key === topicKey);
      if (!topic) throw new NotFoundException("This topic is not offered for the task.");
      const [row] = await this.rows(tx, workspaceId, [topicKey]);
      return { ...ctx, topic, row };
    });
    const { topic, task, w } = prepared;
    const current = this.status(prepared.row);
    if (current === "READY" || current === "GENERATING") return this.state(topicKey, prepared.row);
    if (w.status !== "ACTIVE") throw conflict("archived", "Restore the workspace before generating new lessons.");
    this.ai.assertAvailable();

    const leaseSeconds = Math.ceil(learningAiConfig().timeoutMs / 1000) + 60;
    const [claim] = await this.db.$queryRaw<{ id: string; lease_token: string }[]>`
      INSERT INTO labassist_student.learning_topic_lessons(workspace_id,topic_key,title,status,lease_token,lease_expires_at,requested_by)
      VALUES(${workspaceId}::uuid,${topicKey},${topic.title},'GENERATING',gen_random_uuid(),now()+make_interval(secs=>${leaseSeconds}),${actor.id}::uuid)
      ON CONFLICT(workspace_id,topic_key) DO UPDATE SET status='GENERATING',lease_token=gen_random_uuid(),lease_expires_at=EXCLUDED.lease_expires_at,
        requested_by=EXCLUDED.requested_by,error_code=NULL,updated_at=now()
      WHERE learning_topic_lessons.status='FAILED' OR (learning_topic_lessons.status='GENERATING' AND learning_topic_lessons.lease_expires_at<=now())
      RETURNING id,lease_token`;
    if (!claim) return this.lesson(actor, workspaceId, topicKey);

    try {
      const question = `${topic.title}. ${task.title}. ${task.learning_focus}`;
      const retrieved = await this.retrieval.retrieve(workspaceId, question);
      const sourceText = retrieved.chunks.map((c) => `${c.title} ${c.text}`).join(" ");
      const arabic = /\p{Script=Arabic}/u.test(`${task.title} ${task.learning_focus} ${w.core_idea}`);
      const content = await this.ai.run<LearningLessonContent>(
        { workspaceId, accountId: actor.id, purpose: "LESSON_GENERATE" },
        {
          system: SYSTEM_LESSON,
          input: [
            `LANGUAGE: ${arabic ? "Arabic (keep component names and code identifiers in English)" : "English"}`,
            `TOPIC: ${topic.title}`,
            `TASK: [${task.category}] ${task.title}${task.description ? ` — ${task.description}` : ""}`,
            task.learning_focus ? `LEARNING FOCUS: ${task.learning_focus}` : "",
            `SOURCES:\n${renderContext(retrieved.chunks)}`,
          ].filter(Boolean).join("\n\n"),
          schemaName: "topic_lesson",
          schema: LESSON_SCHEMA,
          validate: (raw) => validateLesson(raw, { sourceIds: new Set(retrieved.chunks.map((c) => c.id)), sourceText }),
        },
      );
      const cited = new Set(content.sections.flatMap((s) => s.sourceRefs));
      const sources = sourceList(retrieved.chunks.filter((c) => cited.has(c.id)));
      await this.db.$executeRaw`UPDATE labassist_student.learning_topic_lessons SET status='READY',content=${JSON.stringify(content)}::jsonb,sources=${JSON.stringify(sources)}::jsonb,
        generated_at=now(),lease_token=NULL,lease_expires_at=NULL,error_code=NULL,updated_at=now() WHERE id=${claim.id}::uuid AND lease_token=${claim.lease_token}::uuid`;
    } catch (error) {
      const code = ((error as { getResponse?: () => { code?: string } }).getResponse?.()?.code ?? "failed").slice(0, 60);
      await this.db.$executeRaw`UPDATE labassist_student.learning_topic_lessons SET status='FAILED',error_code=${code},lease_token=NULL,lease_expires_at=NULL,updated_at=now()
        WHERE id=${claim.id}::uuid AND lease_token=${claim.lease_token}::uuid`;
      throw error;
    }
    return this.lesson(actor, workspaceId, topicKey);
  }
}
