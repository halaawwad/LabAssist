import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Actor, Role } from "../common/security/identity";
import { Database } from "../database/database.service";
import type {
  LearningAnalysisOption,
  LearningHubHome,
  LearningNotificationAction,
  LearningPerson,
  LearningSection,
  LearningSemester,
  LearningWorkspaceDetail,
  LearningWorkspaceSummary,
  SemesterSetting,
} from "../../../../shared/contracts/learning-hub";
import { AdoptProjectDto, CreateWorkspaceDto, SemesterSettingDto, UpdateWorkspaceDto } from "./learning-hub.dto";

type Tx = Prisma.TransactionClient;
type WorkspaceRow = {
  id: string;
  project_id: string;
  title: string;
  focus: string;
  status: string;
  core_idea: string;
  implementation_notes: string;
  source_analysis_id: string | null;
  updated_at: Date;
};
/** Member actions; task reminders are sent by the reminder service with their own templates. */
type NotificationKind = Exclude<LearningNotificationAction, "TASK_REMINDER_MORNING" | "TASK_REMINDER_EVENING">;

const NOTIFICATION_TEXT: Record<NotificationKind, [string, string]> = {
  INVITED: ["invited you to", "دعاك إلى"],
  INVITATION_ACCEPTED: ["joined", "انضم إلى"],
  INVITATION_DECLINED: ["declined the invitation to", "رفض الدعوة إلى"],
  INVITATION_CANCELLED: ["cancelled your invitation to", "ألغى دعوتك إلى"],
  MEMBER_LEFT: ["left", "غادر"],
  WORKSPACE_ARCHIVED: ["archived", "أرشف"],
  WORKSPACE_RESTORED: ["restored", "استعاد"],
  PROJECT_ADOPTED: ["adopted an analyzed project in", "اعتمد مشروعًا محللًا في"],
  PLAN_APPROVED: ["approved the weekly plan of", "اعتمد الخطة الأسبوعية في"],
  PLAN_REPLACED: ["replaced the approved weekly plan of", "استبدل الخطة الأسبوعية المعتمدة في"],
  PLAN_RESCHEDULED: ["rescheduled unfinished tasks in", "أعاد جدولة المهام غير المكتملة في"],
};
const SECTIONS: { id: LearningSection; available: boolean }[] = [
  { id: "overview", available: true },
  { id: "weekly-plan", available: true },
  { id: "ai-mentor", available: true },
  { id: "notes", available: true },
  { id: "team", available: true },
];
const iso = (value: Date | string) => (value instanceof Date ? value.toISOString() : value);
const semester = (row: { semester_type: string | null; starts_on: string | null; ends_on: string | null }): LearningSemester =>
  row.semester_type && row.starts_on && row.ends_on
    ? { semesterType: row.semester_type as "REGULAR" | "SUMMER", startsOn: row.starts_on, endsOn: row.ends_on }
    : null;

@Injectable()
export class SemesterSettingsService {
  constructor(private readonly db: Database) {}

  list(): Promise<SemesterSetting[]> {
    return this.db.$queryRaw<SemesterSetting[]>`
      SELECT t.id AS "termId",t.name AS "termName",s.semester_type AS "semesterType",s.starts_on::text AS "startsOn",s.ends_on::text AS "endsOn",s.updated_at AS "updatedAt"
      FROM labassist_student.academic_terms t LEFT JOIN labassist_student.semester_settings s ON s.term_id=t.id
      WHERE (${process.env.NODE_ENV !== "production"} OR NOT t.is_demo)
      ORDER BY t.starts_on DESC,t.id`;
  }

  async save(actor: Actor, termId: string, input: SemesterSettingDto): Promise<SemesterSetting> {
    if (input.endsOn <= input.startsOn) throw new BadRequestException("The semester must end after it starts.");
    if ((Date.parse(input.endsOn) - Date.parse(input.startsOn)) / 86400000 > 366)
      throw new BadRequestException("A semester cannot be longer than one year.");
    const [term] = await this.db.$queryRaw<{ id: string }[]>`SELECT id FROM labassist_student.academic_terms WHERE id=${termId}::uuid AND (${process.env.NODE_ENV !== "production"} OR NOT is_demo)`;
    if (!term) throw new NotFoundException("Academic term not found.");
    const [row] = await this.db.$queryRaw<SemesterSetting[]>`
      WITH saved AS (
        INSERT INTO labassist_student.semester_settings(term_id,semester_type,starts_on,ends_on,updated_by)
        VALUES(${termId}::uuid,${input.semesterType},${input.startsOn}::date,${input.endsOn}::date,${actor.id}::uuid)
        ON CONFLICT(term_id) DO UPDATE SET semester_type=EXCLUDED.semester_type,starts_on=EXCLUDED.starts_on,ends_on=EXCLUDED.ends_on,updated_by=EXCLUDED.updated_by,updated_at=now()
        RETURNING *)
      SELECT s.term_id AS "termId",t.name AS "termName",s.semester_type AS "semesterType",s.starts_on::text AS "startsOn",s.ends_on::text AS "endsOn",s.updated_at AS "updatedAt"
      FROM saved s JOIN labassist_student.academic_terms t ON t.id=s.term_id`;
    return row;
  }
}

@Injectable()
export class LearningHubService {
  constructor(private readonly db: Database) {}

  private student(actor: Actor) {
    if (actor.role !== Role.STUDENT) throw new ForbiddenException("The Learning Hub is available to students only.");
  }

  private async run<T>(action: (tx: Tx) => Promise<T>): Promise<T> {
    try {
      return await this.db.$transaction(action);
    } catch (error: any) {
      const code = error?.meta?.code ?? error?.code;
      if (code === "23505" || code === "P2002") throw new ConflictException("A pending invitation already exists for this student.");
      throw error;
    }
  }

  /** Active member of the workspace who still belongs to its official graduation group. */
  async workspace(tx: Tx, actor: Actor, id: string, lock = false): Promise<WorkspaceRow> {
    const rows = lock
      ? await tx.$queryRaw<WorkspaceRow[]>`SELECT w.* FROM labassist_student.learning_workspaces w JOIN labassist_student.learning_workspace_members m ON m.workspace_id=w.id AND m.account_id=${actor.id}::uuid AND m.left_at IS NULL WHERE w.id=${id}::uuid AND labassist_student.team_member(${actor.id}::uuid,w.project_id) FOR UPDATE OF w`
      : await tx.$queryRaw<WorkspaceRow[]>`SELECT w.* FROM labassist_student.learning_workspaces w JOIN labassist_student.learning_workspace_members m ON m.workspace_id=w.id AND m.account_id=${actor.id}::uuid AND m.left_at IS NULL WHERE w.id=${id}::uuid AND labassist_student.team_member(${actor.id}::uuid,w.project_id)`;
    if (!rows[0]) throw new NotFoundException("Learning workspace not found.");
    return rows[0];
  }

  private active(row: WorkspaceRow) {
    if (row.status !== "ACTIVE") throw new ConflictException("Restore the workspace before changing it.");
  }

  /** One shared notification event (kind LEARNING_HUB) with an inbox row per recipient. */
  async notify(tx: Tx, actor: Actor, workspaceId: string, kind: NotificationKind, recipients: string[], _invitationId: string | null = null) {
    const unique = [...new Set(recipients)].filter((id) => id !== actor.id);
    if (!unique.length) return;
    const [ctx] = await tx.$queryRaw<{ title: string; name: string }[]>`SELECT w.title,a.full_name AS name FROM labassist_student.learning_workspaces w,labassist_student.accounts a WHERE w.id=${workspaceId}::uuid AND a.id=${actor.id}::uuid`;
    const [en, ar] = NOTIFICATION_TEXT[kind];
    const data = { action: kind, workspaceId, message: `${ctx.name} ${en} “${ctx.title}” · ${ctx.name} ${ar} «${ctx.title}»` };
    const [event] = await tx.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.notification_events(event_key,kind,actor_id,learning_workspace_id,data)
      VALUES('learning:'||gen_random_uuid(),'LEARNING_HUB',${actor.id}::uuid,${workspaceId}::uuid,${JSON.stringify(data)}::jsonb) RETURNING id`;
    await tx.$executeRaw`INSERT INTO labassist_student.notification_inbox(event_id,recipient_id) SELECT ${event.id}::uuid,r FROM unnest(${unique}::uuid[]) r`;
  }

  private async otherMembers(tx: Tx, workspaceId: string, actor: Actor) {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT account_id AS id FROM labassist_student.learning_workspace_members WHERE workspace_id=${workspaceId}::uuid AND left_at IS NULL AND account_id<>${actor.id}::uuid`;
    return rows.map((r) => r.id);
  }

  private analyses(tx: Tx | Database, projectIds: string[]) {
    return tx.$queryRaw<(LearningAnalysisOption & { projectId: string })[]>`
      SELECT id,project_id AS "projectId",title,original_description AS description,active,created_at AS "createdAt"
      FROM labassist_student.project_ai_analyses WHERE project_id=ANY(${projectIds}::uuid[])
      ORDER BY active DESC,created_at DESC,id DESC`;
  }

  async home(actor: Actor): Promise<LearningHubHome> {
    this.student(actor);
    const groups = await this.db.$queryRaw<{ projectId: string; name: string; termName: string; semester_type: string | null; starts_on: string | null; ends_on: string | null }[]>`
      SELECT p.id AS "projectId",p.name,t.name AS "termName",s.semester_type,s.starts_on::text AS starts_on,s.ends_on::text AS ends_on
      FROM labassist_student.project_students m JOIN labassist_student.projects p ON p.id=m.project_id
      JOIN labassist_student.academic_terms t ON t.id=p.term_id LEFT JOIN labassist_student.semester_settings s ON s.term_id=t.id
      WHERE m.student_id=${actor.id}::uuid AND m.left_at IS NULL ORDER BY t.starts_on DESC,p.id`;
    const ids = groups.map((g) => g.projectId);
    const [members, analyses, workspaces, invitations] = await Promise.all([
      this.db.$queryRaw<(LearningPerson & { projectId: string })[]>`
        SELECT m.project_id AS "projectId",a.id,a.full_name AS "fullName" FROM labassist_student.project_students m JOIN labassist_student.accounts a ON a.id=m.student_id
        WHERE m.project_id=ANY(${ids}::uuid[]) AND m.left_at IS NULL ORDER BY a.full_name,a.id`,
      this.analyses(this.db, ids),
      this.summaries(actor),
      this.db.$queryRaw<any[]>`
        SELECT i.id,i.workspace_id AS "workspaceId",w.title AS "workspaceTitle",p.name AS "projectName",i.created_at AS "createdAt",a.id AS "inviterId",a.full_name AS "inviterName"
        FROM labassist_student.learning_workspace_invitations i JOIN labassist_student.learning_workspaces w ON w.id=i.workspace_id
        JOIN labassist_student.projects p ON p.id=w.project_id JOIN labassist_student.accounts a ON a.id=i.inviter_id
        WHERE i.invitee_id=${actor.id}::uuid AND i.status='PENDING' AND w.status='ACTIVE' AND labassist_student.team_member(${actor.id}::uuid,w.project_id)
        ORDER BY i.created_at DESC`,
    ]);
    return {
      groups: groups.map((g) => ({
        projectId: g.projectId,
        name: g.name,
        termName: g.termName,
        semester: semester(g),
        members: members.filter((m) => m.projectId === g.projectId).map(({ id, fullName }) => ({ id, fullName })),
        analyses: analyses.filter((a) => a.projectId === g.projectId).map(({ projectId: _p, ...a }) => ({ ...a, createdAt: iso(a.createdAt) })),
      })),
      workspaces,
      invitations: invitations.map((i) => ({
        id: i.id,
        workspaceId: i.workspaceId,
        workspaceTitle: i.workspaceTitle,
        projectName: i.projectName,
        inviter: { id: i.inviterId, fullName: i.inviterName },
        createdAt: iso(i.createdAt),
      })),
    };
  }

  private async summaries(actor: Actor, id?: string): Promise<LearningWorkspaceSummary[]> {
    const rows = await this.db.$queryRaw<any[]>`
      SELECT w.id,w.project_id AS "projectId",p.name AS "projectName",w.title,w.focus,w.status,w.source_analysis_id IS NOT NULL AS adopted,w.updated_at AS "updatedAt",
        (SELECT count(*)::int FROM labassist_student.learning_workspace_members x WHERE x.workspace_id=w.id AND x.left_at IS NULL) AS "memberCount"
      FROM labassist_student.learning_workspaces w JOIN labassist_student.projects p ON p.id=w.project_id
      JOIN labassist_student.learning_workspace_members m ON m.workspace_id=w.id AND m.account_id=${actor.id}::uuid AND m.left_at IS NULL
      WHERE labassist_student.team_member(${actor.id}::uuid,w.project_id) AND (${id ?? null}::uuid IS NULL OR w.id=${id ?? null}::uuid)
      ORDER BY w.status,w.updated_at DESC,w.id`;
    return rows.map((r) => ({ ...r, updatedAt: iso(r.updatedAt) }));
  }

  async detail(actor: Actor, id: string): Promise<LearningWorkspaceDetail> {
    this.student(actor);
    return this.db.$transaction(async (tx) => {
      const w = await this.workspace(tx, actor, id);
      const [[summary], [extra], people, pending, invitable, analyses] = await Promise.all([
        this.summaries(actor, id),
        tx.$queryRaw<any[]>`
          SELECT w.adopted_snapshot AS snapshot,w.adopted_at AS "adoptedAt",w.archived_at AS "archivedAt",ad.id AS "adoptedById",ad.full_name AS "adoptedByName",
            up.id AS "updatedById",up.full_name AS "updatedByName",s.semester_type,s.starts_on::text AS starts_on,s.ends_on::text AS ends_on
          FROM labassist_student.learning_workspaces w JOIN labassist_student.projects p ON p.id=w.project_id
          LEFT JOIN labassist_student.semester_settings s ON s.term_id=p.term_id
          LEFT JOIN labassist_student.accounts ad ON ad.id=w.adopted_by JOIN labassist_student.accounts up ON up.id=w.updated_by
          WHERE w.id=${id}::uuid`,
        tx.$queryRaw<any[]>`SELECT a.id,a.full_name AS "fullName",m.joined_at AS "joinedAt",m.left_at AS "leftAt" FROM labassist_student.learning_workspace_members m JOIN labassist_student.accounts a ON a.id=m.account_id WHERE m.workspace_id=${id}::uuid ORDER BY m.joined_at,a.id`,
        tx.$queryRaw<any[]>`SELECT i.id,i.created_at AS "createdAt",e.id AS "inviteeId",e.full_name AS "inviteeName",r.id AS "inviterId",r.full_name AS "inviterName" FROM labassist_student.learning_workspace_invitations i JOIN labassist_student.accounts e ON e.id=i.invitee_id JOIN labassist_student.accounts r ON r.id=i.inviter_id WHERE i.workspace_id=${id}::uuid AND i.status='PENDING' ORDER BY i.created_at`,
        tx.$queryRaw<LearningPerson[]>`SELECT a.id,a.full_name AS "fullName" FROM labassist_student.project_students s JOIN labassist_student.accounts a ON a.id=s.student_id
          WHERE s.project_id=${w.project_id}::uuid AND s.left_at IS NULL
          AND NOT EXISTS(SELECT 1 FROM labassist_student.learning_workspace_members m WHERE m.workspace_id=${id}::uuid AND m.account_id=a.id AND m.left_at IS NULL)
          AND NOT EXISTS(SELECT 1 FROM labassist_student.learning_workspace_invitations i WHERE i.workspace_id=${id}::uuid AND i.invitee_id=a.id AND i.status='PENDING')
          ORDER BY a.full_name,a.id`,
        this.analyses(tx, [w.project_id]),
      ]);
      const snapshot = extra.snapshot as { title?: string; description?: string; snapshot?: unknown } | null;
      return {
        ...summary,
        coreIdea: w.core_idea,
        implementationNotes: w.implementation_notes,
        adoption:
          w.source_analysis_id && snapshot
            ? {
                analysisId: w.source_analysis_id,
                title: snapshot.title ?? "",
                description: snapshot.description ?? "",
                snapshot: snapshot.snapshot ?? null,
                adoptedAt: iso(extra.adoptedAt),
                adoptedBy: { id: extra.adoptedById, fullName: extra.adoptedByName },
              }
            : null,
        semester: semester(extra),
        updatedBy: { id: extra.updatedById, fullName: extra.updatedByName },
        archivedAt: extra.archivedAt ? iso(extra.archivedAt) : null,
        members: people.filter((p) => !p.leftAt).map((p) => ({ id: p.id, fullName: p.fullName, joinedAt: iso(p.joinedAt) })),
        formerMembers: people.filter((p) => p.leftAt).map((p) => ({ id: p.id, fullName: p.fullName, leftAt: iso(p.leftAt) })),
        pendingInvitations: pending.map((i) => ({
          id: i.id,
          createdAt: iso(i.createdAt),
          invitee: { id: i.inviteeId, fullName: i.inviteeName },
          inviter: { id: i.inviterId, fullName: i.inviterName },
        })),
        invitable: invitable.filter((p) => p.id !== actor.id),
        analyses: analyses.map(({ projectId: _p, ...a }) => ({ ...a, createdAt: iso(a.createdAt) })),
        sections: SECTIONS,
      };
    });
  }

  private async adoptInto(tx: Tx, actor: Actor, workspaceId: string, projectId: string, analysisId: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      UPDATE labassist_student.learning_workspaces w SET source_analysis_id=a.id,core_idea=left(a.original_description,4000),
        adopted_snapshot=jsonb_build_object('title',a.title,'description',a.original_description,'snapshot',a.snapshot),
        adopted_at=now(),adopted_by=${actor.id}::uuid,updated_by=${actor.id}::uuid,updated_at=now()
      FROM labassist_student.project_ai_analyses a
      WHERE w.id=${workspaceId}::uuid AND a.id=${analysisId}::uuid AND a.project_id=${projectId}::uuid AND w.source_analysis_id IS NULL
      RETURNING w.id`;
    if (!rows.length) throw new NotFoundException("Analyzed project not found for this group.");
  }

  async create(actor: Actor, input: CreateWorkspaceDto) {
    this.student(actor);
    const id = await this.run(async (tx) => {
      const [member] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT labassist_student.team_member(${actor.id}::uuid,${input.projectId}::uuid) AS ok`;
      if (!member?.ok) throw new NotFoundException("Graduation group not found.");
      const [row] = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO labassist_student.learning_workspaces(project_id,title,focus,core_idea,created_by,updated_by)
        VALUES(${input.projectId}::uuid,${input.title.trim()},${input.focus},${input.analysisId ? "" : (input.coreIdea ?? "").trim()},${actor.id}::uuid,${actor.id}::uuid) RETURNING id`;
      await tx.$executeRaw`INSERT INTO labassist_student.learning_workspace_members(workspace_id,account_id) VALUES(${row.id}::uuid,${actor.id}::uuid)`;
      if (input.analysisId) await this.adoptInto(tx, actor, row.id, input.projectId, input.analysisId);
      return row.id;
    });
    return this.detail(actor, id);
  }

  async update(actor: Actor, id: string, input: UpdateWorkspaceDto) {
    this.student(actor);
    await this.run(async (tx) => {
      const w = await this.workspace(tx, actor, id, true);
      this.active(w);
      if (input.expectedUpdatedAt && Date.parse(input.expectedUpdatedAt) !== w.updated_at.getTime())
        throw new ConflictException("Another member changed this workspace. Reload and try again.");
      if (input.coreIdea !== undefined && w.source_analysis_id && input.coreIdea !== w.core_idea)
        throw new ConflictException("The adopted project's core idea is preserved. Record changes as implementation adjustments.");
      await tx.$executeRaw`UPDATE labassist_student.learning_workspaces SET
        title=COALESCE(${input.title?.trim() ?? null},title),focus=COALESCE(${input.focus ?? null},focus),
        core_idea=CASE WHEN source_analysis_id IS NULL THEN COALESCE(${input.coreIdea?.trim() ?? null},core_idea) ELSE core_idea END,
        implementation_notes=COALESCE(${input.implementationNotes ?? null},implementation_notes),
        updated_by=${actor.id}::uuid,updated_at=now() WHERE id=${id}::uuid`;
    });
    return this.detail(actor, id);
  }

  async adopt(actor: Actor, id: string, input: AdoptProjectDto) {
    this.student(actor);
    await this.run(async (tx) => {
      const w = await this.workspace(tx, actor, id, true);
      this.active(w);
      if (w.source_analysis_id) throw new ConflictException("This workspace already adopted a project.");
      await this.adoptInto(tx, actor, id, w.project_id, input.analysisId);
      await this.notify(tx, actor, id, "PROJECT_ADOPTED", await this.otherMembers(tx, id, actor));
    });
    return this.detail(actor, id);
  }

  async setArchived(actor: Actor, id: string, archived: boolean) {
    this.student(actor);
    await this.run(async (tx) => {
      const w = await this.workspace(tx, actor, id, true);
      if ((w.status === "ARCHIVED") === archived) throw new ConflictException(archived ? "The workspace is already archived." : "The workspace is already active.");
      await tx.$executeRaw`UPDATE labassist_student.learning_workspaces SET status=${archived ? "ARCHIVED" : "ACTIVE"},
        archived_at=CASE WHEN ${archived} THEN now() END,archived_by=CASE WHEN ${archived} THEN ${actor.id}::uuid END,
        updated_by=${actor.id}::uuid,updated_at=now() WHERE id=${id}::uuid`;
      await this.notify(tx, actor, id, archived ? "WORKSPACE_ARCHIVED" : "WORKSPACE_RESTORED", await this.otherMembers(tx, id, actor));
    });
    return this.detail(actor, id);
  }

  async invite(actor: Actor, id: string, inviteeId: string) {
    this.student(actor);
    await this.run(async (tx) => {
      const w = await this.workspace(tx, actor, id, true);
      this.active(w);
      if (inviteeId === actor.id) throw new BadRequestException("You are already a member.");
      const [check] = await tx.$queryRaw<{ eligible: boolean; member: boolean }[]>`
        SELECT labassist_student.team_member(${inviteeId}::uuid,${w.project_id}::uuid) AS eligible,
        EXISTS(SELECT 1 FROM labassist_student.learning_workspace_members WHERE workspace_id=${id}::uuid AND account_id=${inviteeId}::uuid AND left_at IS NULL) AS member`;
      if (!check.eligible) throw new ForbiddenException("Only members of the official graduation group can be invited.");
      if (check.member) throw new ConflictException("This student is already a workspace member.");
      const [row] = await tx.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.learning_workspace_invitations(workspace_id,invitee_id,inviter_id) VALUES(${id}::uuid,${inviteeId}::uuid,${actor.id}::uuid) RETURNING id`;
      await this.notify(tx, actor, id, "INVITED", [inviteeId], row.id);
    });
    return this.detail(actor, id);
  }

  async cancelInvitation(actor: Actor, id: string, invitationId: string) {
    this.student(actor);
    await this.run(async (tx) => {
      const w = await this.workspace(tx, actor, id, true);
      this.active(w);
      const [row] = await tx.$queryRaw<{ invitee_id: string }[]>`UPDATE labassist_student.learning_workspace_invitations SET status='CANCELLED',responded_at=now() WHERE id=${invitationId}::uuid AND workspace_id=${id}::uuid AND status='PENDING' RETURNING invitee_id`;
      if (!row) throw new NotFoundException("Pending invitation not found.");
      await this.notify(tx, actor, id, "INVITATION_CANCELLED", [row.invitee_id], invitationId);
    });
    return this.detail(actor, id);
  }

  async respond(actor: Actor, invitationId: string, accept: boolean) {
    this.student(actor);
    const workspaceId = await this.run(async (tx) => {
      const [inv] = await tx.$queryRaw<{ workspace_id: string; inviter_id: string; status: string; project_id: string }[]>`
        SELECT i.workspace_id,i.inviter_id,w.status,w.project_id FROM labassist_student.learning_workspace_invitations i
        JOIN labassist_student.learning_workspaces w ON w.id=i.workspace_id
        WHERE i.id=${invitationId}::uuid AND i.invitee_id=${actor.id}::uuid AND i.status='PENDING' FOR UPDATE OF w,i`;
      if (!inv) throw new NotFoundException("Invitation not found.");
      const [member] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT labassist_student.team_member(${actor.id}::uuid,${inv.project_id}::uuid) AS ok`;
      if (!member.ok) throw new ForbiddenException("Only members of the official graduation group can join.");
      if (accept && inv.status !== "ACTIVE") throw new ConflictException("This workspace is archived.");
      await tx.$executeRaw`UPDATE labassist_student.learning_workspace_invitations SET status=${accept ? "ACCEPTED" : "DECLINED"},responded_at=now() WHERE id=${invitationId}::uuid`;
      if (accept) {
        await tx.$executeRaw`INSERT INTO labassist_student.learning_workspace_members(workspace_id,account_id) VALUES(${inv.workspace_id}::uuid,${actor.id}::uuid)
          ON CONFLICT(workspace_id,account_id) DO UPDATE SET left_at=NULL,joined_at=now()`;
        await this.notify(tx, actor, inv.workspace_id, "INVITATION_ACCEPTED", await this.otherMembers(tx, inv.workspace_id, actor), invitationId);
      } else await this.notify(tx, actor, inv.workspace_id, "INVITATION_DECLINED", [inv.inviter_id], invitationId);
      return inv.workspace_id;
    });
    return accept ? this.detail(actor, workspaceId) : { id: invitationId, status: "DECLINED" as const };
  }

  async leave(actor: Actor, id: string) {
    this.student(actor);
    await this.run(async (tx) => {
      await this.workspace(tx, actor, id, true);
      const others = await this.otherMembers(tx, id, actor);
      if (!others.length) throw new ConflictException("You are the last member. Archive the workspace instead of leaving it.");
      await tx.$executeRaw`UPDATE labassist_student.learning_workspace_members SET left_at=now() WHERE workspace_id=${id}::uuid AND account_id=${actor.id}::uuid`;
      await this.notify(tx, actor, id, "MEMBER_LEFT", others);
    });
    return { id, left: true };
  }

}
