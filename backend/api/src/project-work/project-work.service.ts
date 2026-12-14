import { matchCatalogItem } from "./catalog-match";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { ProjectWorkspace } from "../../../../shared/contracts/project-work";
import { Actor, Role } from "../common/security/identity";
import { ProjectFinanceService } from "../project-finance/project-finance.service";
import { Database } from "../database/database.service";
import {
  CreateAnalysisDto, UpdateAnalysisDto,
  CreateProjectIssueDto,
  CreateProjectTaskDto,
  ProjectDetailsDto,
  SaveBomSuggestionsDto,
  UpdateBomItemDto,
  UpdateProjectIssueDto,
  UpdateProjectTaskDto,
} from "./project-work.dto";
@Injectable()
export class ProjectWorkService {
  constructor(
    private readonly db: Database,
    private readonly finance: ProjectFinanceService,
  ) {}

  async read(actor: Actor, projectId: string | null) {
    const [project] = await this.readVisible(actor, projectId);
    if (!project) throw new NotFoundException("Project workspace not found.");
    return project;
  }

  supervised(actor: Actor) {
    if (actor.role !== Role.SUPERVISOR) {
      throw new ForbiddenException("A supervisor session is required.");
    }
    return this.readVisible(actor, null, true);
  }

  private async readVisible(actor: Actor, projectId: string | null, allAssigned = false) {
    if (actor.role !== Role.STUDENT && actor.role !== Role.SUPERVISOR) {
      throw new ForbiddenException("A project member session is required.");
    }

    const rows = await this.db.$queryRaw<{ workspace: ProjectWorkspace }[]>`
      WITH visible_project AS (
        SELECT p.*, term.name AS term_name, term.starts_on AS term_starts_on, term.ends_on AS term_ends_on
        FROM labassist_student.projects p
        JOIN labassist_student.academic_terms term ON term.id = p.term_id
        WHERE (
          (${actor.role} = 'STUDENT' AND labassist_student.team_member(${actor.id}::uuid, p.id))
          OR (${actor.role} = 'SUPERVISOR' AND labassist_student.project_supervisor(${actor.id}::uuid, p.id))
        ) AND (
          p.id = ${projectId}::uuid
          OR (
            ${projectId}::uuid IS NULL AND (${actor.role} = 'STUDENT' OR ${allAssigned})
            AND (${allAssigned} OR ${actor.role} = 'STUDENT' OR p.status <> 'ARCHIVED')
            AND (${allAssigned} OR ${actor.role} = 'STUDENT' OR (
              term.starts_on <= (now() AT TIME ZONE 'Asia/Hebron')::date
              AND (term.ends_on IS NULL OR term.ends_on >= (now() AT TIME ZONE 'Asia/Hebron')::date)
            ))
          )
        )
        ORDER BY (term.starts_on <= (now() AT TIME ZONE 'Asia/Hebron')::date AND (term.ends_on IS NULL OR term.ends_on >= (now() AT TIME ZONE 'Asia/Hebron')::date)) DESC, term.starts_on DESC, term.created_at DESC, p.id
        LIMIT CASE WHEN ${allAssigned} THEN NULL ELSE 1 END
      )
      SELECT jsonb_build_object(
        'id', p.id, 'projectNumber', p.project_number, 'name', p.name, 'subtitle', p.subtitle, 'abstract', p.abstract,
        'status', p.status, 'updatedAt', p.updated_at,
        'originalDocuments',COALESCE((SELECT jsonb_agg(jsonb_build_object('kind',sd.kind,'name',sd.original_name,'pages',sd.page_count)) FROM (SELECT kind,original_name,page_count FROM labassist_student.project_source_documents WHERE project_id=p.id UNION ALL SELECT i.kind,i.original_name,i.page_count FROM labassist_student.report_imports i JOIN labassist_student.report_documents d ON d.project_id=i.project_id AND d.kind=i.kind WHERE i.project_id=p.id AND i.id::text=CASE WHEN ${actor.role}='STUDENT' THEN d.draft_content->>'importedSourceId' ELSE (SELECT v.content->>'importedSourceId' FROM labassist_student.report_submissions s JOIN labassist_student.report_versions v ON v.id=s.version_id WHERE s.document_id=d.id AND s.state='SUBMITTED' ORDER BY s.submitted_at DESC LIMIT 1) END) sd),'[]'::jsonb),
        'term', jsonb_build_object('id', p.term_id, 'name', p.term_name, 'startsOn', p.term_starts_on, 'endsOn', p.term_ends_on),
        'readOnly', (p.status IN ('COMPLETED','ARCHIVED') OR p.term_starts_on>(now() AT TIME ZONE 'Asia/Hebron')::date OR (p.term_ends_on IS NOT NULL AND p.term_ends_on<(now() AT TIME ZONE 'Asia/Hebron')::date)),
        'students', COALESCE((
          SELECT jsonb_agg(jsonb_build_object('id', a.id, 'name', a.full_name,'universityNumber',a.university_number,'employeeNumber',a.employee_number) ORDER BY a.full_name, a.id)
          FROM labassist_student.project_students m
          JOIN labassist_student.accounts a ON a.id = m.student_id
          WHERE m.project_id = p.id AND m.left_at IS NULL
        ), '[]'::jsonb),
        'supervisors', COALESCE((
          SELECT jsonb_agg(jsonb_build_object('id', a.id, 'name', a.full_name,'universityNumber',a.university_number,'employeeNumber',a.employee_number) ORDER BY a.full_name, a.id)
          FROM labassist_student.project_supervisors m
          JOIN labassist_student.accounts a ON a.id = m.supervisor_id
          WHERE m.project_id = p.id
        ), '[]'::jsonb),
        'activity', COALESCE((
          SELECT jsonb_agg(e.item ORDER BY e.created_at DESC, e.id DESC) FROM (
            SELECT w.id,w.created_at,jsonb_build_object('id',w.id::text,'actorId',w.actor_id,
              'actorName',a.full_name,'kind',CASE WHEN w.task_id IS NOT NULL THEN 'TASK' ELSE 'ISSUE' END,
              'action',w.event_key,'title',w.after_state->>'title','status',w.after_state->>'status',
              'createdAt',w.created_at) AS item
            FROM labassist_student.project_work_events w JOIN labassist_student.accounts a ON a.id=w.actor_id
            WHERE w.project_id=p.id ORDER BY w.created_at DESC,w.id DESC LIMIT 50
          ) e
        ),'[]'::jsonb),
        'tasks', COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'id', t.id, 'assignedTo', t.assigned_to, 'title', t.title, 'description', t.description,
            'createdOn', (t.created_at AT TIME ZONE 'Asia/Hebron')::date, 'dueOn', t.due_on, 'status', t.status, 'needsHelp', t.needs_help, 'revision', t.revision
          ) ORDER BY t.created_at, t.id)
          FROM labassist_student.project_tasks t WHERE t.project_id = p.id
        ), '[]'::jsonb),
        'issues', COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'id', i.id, 'title', i.title, 'description', i.description, 'priority', i.priority,
            'status', i.status, 'resolution', i.resolution, 'revision', i.revision
          ) ORDER BY i.created_at, i.id)
          FROM labassist_student.project_issues i WHERE i.project_id = p.id
        ), '[]'::jsonb)
      ) AS workspace FROM visible_project p
    `;
    return rows.map(({ workspace }) => workspace);
  }

  private write<T>(
    actor: Actor,
    id: string,
    action: (tx: Prisma.TransactionClient) => Promise<T>,
    locksAllocation = false,
  ) {
    if (actor.role !== Role.STUDENT) throw new ForbiddenException("A student session is required.");
    return this.db.$transaction(async (tx) => {
      if (locksAllocation) await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(25102701)`;
      if (!(await this.lockMember(tx, id, actor.id))) {
        throw new NotFoundException("Project workspace not found.");
      }
      return action(tx);
    });
  }

  private async lockMember(tx: Prisma.TransactionClient, projectId: string, studentId: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM labassist_student.project_students
      WHERE project_id = ${projectId}::uuid AND student_id = ${studentId}::uuid AND left_at IS NULL
      FOR SHARE
    `;
    return rows.length > 0;
  }

  private bomAccess<T>(
    actor: Actor,
    id: string,
    write: boolean,
    action: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    return this.finance.member(actor, id, write, action);
  }

  analyses(actor: Actor, id: string) {
    return this.finance.member(actor, id, false, tx => tx.$queryRaw`SELECT id, title, original_description AS description, snapshot, created_at AS "createdAt" FROM labassist_student.project_ai_analyses WHERE project_id=${id}::uuid AND active ORDER BY created_at DESC, id DESC`);
  }
  createAnalysis(actor: Actor, id: string, input: CreateAnalysisDto) {
    const title = input.description.trim().split(/\s+/u).slice(0, 10).join(" ").slice(0, 100) || "Project analysis";
    return this.finance.member(actor, id, true, async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'project-analysis:' + id},0))`;
      await tx.$executeRaw`UPDATE labassist_student.project_ai_analyses SET active=false WHERE project_id=${id}::uuid AND active`;
      const [row] = await tx.$queryRaw<any[]>`INSERT INTO labassist_student.project_ai_analyses(project_id, created_by, title, original_description, original_snapshot, snapshot) VALUES (${id}::uuid, ${actor.id}::uuid, ${title}, ${input.description}, ${JSON.stringify(input.snapshot)}::jsonb, ${JSON.stringify(input.snapshot)}::jsonb) RETURNING id, title, original_description AS description, snapshot, created_at AS "createdAt"`;
      return row;
    });
  }
  updateAnalysis(actor: Actor, id: string, analysisId: string, input: UpdateAnalysisDto) {
    return this.finance.member(actor, id, true, async tx => {
      const rows = await tx.$queryRaw<any[]>`UPDATE labassist_student.project_ai_analyses SET snapshot=${JSON.stringify(input.snapshot)}::jsonb, updated_at=now() WHERE id=${analysisId}::uuid AND project_id=${id}::uuid AND active AND original_description=${input.description} RETURNING id`;
      if (!rows.length) throw new NotFoundException("Analysis not found.");
      return rows[0];
    });
  }
  analysisDraft(actor: Actor, id: string) {
    return this.finance.member(actor, id, false, async tx => {
      const [row] = await tx.$queryRaw<{description:string}[]>`SELECT description FROM labassist_student.project_ai_analysis_drafts WHERE project_id=${id}::uuid AND student_id=${actor.id}::uuid`;
      return row ? { ...row, exists: true } : { description: "", exists: false };
    });
  }
  saveAnalysisDraft(actor: Actor, id: string, description: string) {
    return this.finance.member(actor, id, true, async tx => {
      await tx.$executeRaw`INSERT INTO labassist_student.project_ai_analysis_drafts(project_id, student_id, description) VALUES (${id}::uuid, ${actor.id}::uuid, ${description}) ON CONFLICT (project_id, student_id) DO UPDATE SET description=EXCLUDED.description, updated_at=now()`;
      return { saved: true };
    });
  }

  bom(actor: Actor, id: string) {
    return this.bomAccess(actor, id, false, async (tx) => {
      const rows = await tx.$queryRaw<
        {
          id: string;
          catalogKey: string | null;
          name: string;
          quantity: number;
          revision: number;
          notes: string;
        }[]
      >`SELECT b.id, COALESCE(b.catalog_key, (SELECT min(c.key) FROM labassist_student.catalog_parts c WHERE c.active AND (lower(btrim(c.name_en))=lower(btrim(b.name)) OR lower(btrim(c.name_ar))=lower(btrim(b.name)) OR lower(c.key)=lower(btrim(b.name))) HAVING count(*)=1)) AS "catalogKey", b.name, b.quantity_required AS quantity, b.revision, b.notes FROM labassist_student.project_bom_items b WHERE b.project_id = ${id}::uuid AND b.is_needed ORDER BY b.created_at, b.id`;
      if (rows.every((row) => row.catalogKey)) return rows;
      const candidates = await tx.catalog_parts.findMany({
        where: { active: true },
        select: { key: true, name_en: true, name_ar: true },
      });
      return rows.map((row) => ({
        ...row,
        catalogKey: row.catalogKey ?? matchCatalogItem(row.name, candidates),
      }));
    });
  }
  updateBomItem(actor: Actor, id: string, itemId: string, input: UpdateBomItemDto) {
    if ((input.quantity === undefined) === (input.remove !== true))
      throw new BadRequestException("Choose a quantity or remove the item.");
    return this.bomAccess(actor, id, true, async (tx) => {
      const rows = await tx.$queryRaw<
        { id: string }[]
      >`UPDATE labassist_student.project_bom_items SET quantity_required = COALESCE(${input.quantity ?? null}::int, quantity_required), is_needed = ${input.remove !== true}, not_needed_reason = ${input.remove ? "Removed from BOM" : ""}, updated_by = ${actor.id}::uuid WHERE id = ${itemId}::uuid AND project_id = ${id}::uuid AND is_needed AND revision = ${input.expectedRevision} RETURNING id`;
      if (!rows.length)
        throw new ConflictException("BOM item changed or was not found. Reload and try again.");
      return rows[0];
    });
  }
  saveBomSuggestions(actor: Actor, id: string, input: SaveBomSuggestionsDto) {
    return this.bomAccess(actor, id, true, async (tx) => {
      await tx.$queryRaw`SELECT id FROM labassist_student.projects WHERE id = ${id}::uuid FOR UPDATE`;
      const keys = input.items.map((item) => item.catalogKey).filter((key): key is string => !!key);
      if (new Set(keys).size !== keys.length)
        throw new BadRequestException("Duplicate catalog component.");
      const catalog = await tx.catalog_parts.findMany({
        where: { key: { in: keys }, active: true },
        select: { key: true, name_en: true },
      });
      if (catalog.length !== keys.length)
        throw new BadRequestException("A catalog component is no longer available.");
      const names = new Map(catalog.map((item) => [item.key, item.name_en]));
      const budget = await tx.$queryRaw<
        { project_id: string }[]
      >`SELECT project_id FROM labassist_student.project_budgets WHERE project_id=${id}::uuid`;
      if (!budget.length)
        throw new BadRequestException("Set the project budget and currency first.");
      for (const item of input.items) {
        const name = item.catalogKey ? names.get(item.catalogKey)! : item.name.trim();
        const notes = JSON.stringify({ role: item.role.trim(), reason: item.reason.trim(), ...(item.identity?.trim() ? { identity: item.identity.trim() } : {}) });
        const key = item.catalogKey || null;
        const existing = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM labassist_student.project_bom_items WHERE project_id = ${id}::uuid AND is_needed AND ((${key}::text IS NOT NULL AND catalog_key = ${key}) OR (${key}::text IS NULL AND catalog_key IS NULL AND lower(name) = lower(${name}))) ORDER BY created_at LIMIT 1 FOR UPDATE`;
        if (existing.length)
          await tx.$executeRaw`UPDATE labassist_student.project_bom_items SET quantity_required = ${item.quantity}, notes = CASE WHEN notes = '' THEN ${notes} WHEN notes = ${notes} THEN notes ELSE notes || E'\\n' || ${notes} END, updated_by = ${actor.id}::uuid WHERE id = ${existing[0].id}::uuid`;
        else
          await tx.$executeRaw`INSERT INTO labassist_student.project_bom_items(project_id, catalog_key, name, quantity_required, notes, created_by, updated_by) VALUES (${id}::uuid, ${key}, ${name}, ${item.quantity}, ${notes}, ${actor.id}::uuid, ${actor.id}::uuid)`;
      }
      return { saved: input.items.length };
    });
  }

  updateDetails(actor: Actor, id: string, input: ProjectDetailsDto) {
    return this.write(
      actor,
      id,
      async (tx) => {
        const [updated] = await tx.$queryRaw<{ updatedAt: string }[]>`
        UPDATE labassist_student.projects
        SET name = ${input.name.trim()}, subtitle = ${input.subtitle.trim()},
            abstract = ${input.abstract.trim()},
            updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 microsecond')
        WHERE id = ${id}::uuid AND updated_at = ${input.expectedUpdatedAt}::timestamptz
        RETURNING to_jsonb(updated_at) #>> '{}' AS "updatedAt"
      `;
        if (!updated) throw new ConflictException("Project changed. Reload and try again.");
        return updated;
      },
      true,
    );
  }

  createTask(actor: Actor, id: string, input: CreateProjectTaskDto) {
    return this.write(actor, id, async (tx) => {
      if (input.dueOn) {
        const [deadline] = await tx.$queryRaw<{ valid: boolean }[]>`
          SELECT ${input.dueOn}::date >= (now() AT TIME ZONE 'Asia/Hebron')::date AS valid
        `;
        if (!deadline.valid)
          throw new BadRequestException("Choose today or a future task deadline.");
      }
      if (!(await this.lockMember(tx, id, input.assignedTo))) {
        throw new BadRequestException("Choose a student on your team.");
      }
      const [result] = await tx.$queryRaw<{ id: string; revision: number }[]>`
        INSERT INTO labassist_student.project_tasks
          (project_id, created_by, updated_by, assigned_to, title, description, due_on)
        VALUES (${id}::uuid, ${actor.id}::uuid, ${actor.id}::uuid, ${input.assignedTo}::uuid,
          ${input.title.trim()}, ${input.description.trim()}, ${input.dueOn ?? null}::date)
        RETURNING id, revision
      `;
      return result;
    });
  }

  updateTask(actor: Actor, id: string, taskId: string, input: UpdateProjectTaskDto) {
    return this.write(actor, id, async (tx) => {
      const [task] = await tx.$queryRaw<{ assigned_to: string; revision: number }[]>`
        SELECT assigned_to, revision FROM labassist_student.project_tasks
        WHERE project_id = ${id}::uuid AND id = ${taskId}::uuid FOR UPDATE
      `;
      if (!task) throw new NotFoundException("Task not found.");
      if (task.assigned_to !== actor.id) {
        throw new ForbiddenException("Only the assignee may update this task.");
      }
      if (task.revision !== input.expectedRevision) {
        throw new ConflictException("Task changed. Reload and try again.");
      }
      const [result] = await tx.$queryRaw<{ id: string; revision: number }[]>`
        SELECT id, revision FROM labassist_student.set_project_task_status(
          ${actor.id}::uuid, ${taskId}::uuid, ${input.expectedRevision}::int,
          ${input.status}, ${input.needsHelp}
        )
      `;
      return result;
    });
  }

  createIssue(actor: Actor, id: string, input: CreateProjectIssueDto) {
    return this.write(actor, id, async (tx) => {
      const [result] = await tx.$queryRaw<{ id: string; revision: number }[]>`
        INSERT INTO labassist_student.project_issues
          (project_id, created_by, updated_by, title, description, priority)
        VALUES (${id}::uuid, ${actor.id}::uuid, ${actor.id}::uuid, ${input.title.trim()},
          ${input.description.trim()}, ${input.priority})
        RETURNING id, revision
      `;
      return result;
    });
  }

  updateIssue(actor: Actor, id: string, issueId: string, input: UpdateProjectIssueDto) {
    const resolution = input.resolution.trim();
    if (input.status === "RESOLVED" && !resolution) {
      throw new BadRequestException("Enter a resolution before resolving the issue.");
    }
    return this.write(actor, id, async (tx) => {
      const [issue] = await tx.$queryRaw<{ revision: number }[]>`
        SELECT revision FROM labassist_student.project_issues
        WHERE project_id = ${id}::uuid AND id = ${issueId}::uuid FOR UPDATE
      `;
      if (!issue) throw new NotFoundException("Issue not found.");
      if (issue.revision !== input.expectedRevision) {
        throw new ConflictException("Issue changed. Reload and try again.");
      }
      const [result] = await tx.$queryRaw<{ id: string; revision: number }[]>`
        UPDATE labassist_student.project_issues
        SET title = ${input.title.trim()}, description = ${input.description.trim()},
            priority = ${input.priority}, status = ${input.status},
            resolution = ${resolution}, updated_by = ${actor.id}::uuid
        WHERE project_id = ${id}::uuid AND id = ${issueId}::uuid
        RETURNING id, revision
      `;
      return result;
    });
  }
}
