import {
  BadRequestException,
  Body,
  Controller,
  Injectable,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsObject,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
  IsDefined,
} from "class-validator";
import { Prisma } from "@prisma/client";
import {
  planImport,
  type ImportAccount as DepartmentAccount,
  type ImportGroup as DepartmentGroup,
  type Column,
} from "./department-import-plan";
import { AccountsService } from "../accounts/services/accounts.service";
import { SessionGuard } from "../auth/guards/session.guard";
import { DepartmentGuard } from "../common/guards/department.guard";
import { type Actor, Role, identity } from "../common/security/identity";
import { Database } from "../database/database.service";
import { DepartmentProjectService } from "./department-project.controller";

class ImportRowDto {
  @IsInt() @Min(1) number!: number;
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  values!: string[];
  @IsBoolean() formula!: boolean;
}
class WorkbookDto {
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  headers!: string[];
  @IsArray()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => ImportRowDto)
  rows!: ImportRowDto[];
}
class DepartmentImportDto {
  @IsDefined() @ValidateNested() @Type(() => WorkbookDto) workbook!: WorkbookDto;
  @IsObject() mapping!: Record<Column, number>;
  @IsArray()
  @ArrayMaxSize(2000)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  keepExisting!: string[];
  @IsBoolean() transfers!: boolean;
  @IsUUID() termId!: string;
  @IsBoolean() confirm!: boolean;
}

@Injectable()
export class DepartmentImportService {
  constructor(
    private db: Database,
    private accounts: AccountsService,
    private groups: DepartmentProjectService,
  ) {}
  async run(head: Actor, input: DepartmentImportDto) {
    return this.db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(25102701)`;
        // Account provisioning and group membership share one transaction and snapshot.
        await tx.$executeRawUnsafe(
          "LOCK TABLE labassist_student.accounts IN SHARE ROW EXCLUSIVE MODE",
        );
        const terms = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM labassist_student.academic_terms
        WHERE id=${input.termId}::uuid AND (${process.env.NODE_ENV !== "production"} OR NOT is_demo)
        AND starts_on <= (now() AT TIME ZONE timezone)::date
        AND (ends_on IS NULL OR ends_on >= (now() AT TIME ZONE timezone)::date)`;
        if (!terms.length) throw new BadRequestException("Select an active term for import.");
        const people = await tx.$queryRaw<
          any[]
        >`SELECT id,role,full_name,email,university_number,employee_number,status
        FROM labassist_student.accounts ORDER BY id`;
        const originalAccounts: DepartmentAccount[] = people.map((p) => ({
          id: p.id,
          name: p.full_name,
          email: p.email ?? "",
          number: p.university_number ?? p.employee_number ?? "",
          role:
            p.role === "STUDENT"
              ? "Student"
              : p.role === "SUPERVISOR"
                ? "Supervisor"
                : "Workshop Manager",
          active: p.status === "ACTIVE",
          status: p.status,
          linked: false,
          invited: false,
        }));
        const originalGroups = await tx.$queryRaw<
          DepartmentGroup[]
        >`SELECT p.id,p.name AS title,p.project_number AS "projectNumber",
        p.term_id AS "termId",p.status,to_jsonb(p.updated_at)#>>'{}' AS "updatedAt",
        ARRAY(SELECT student_id FROM labassist_student.project_students WHERE project_id=p.id AND left_at IS NULL) AS "studentIds",
        ARRAY(SELECT supervisor_id FROM labassist_student.project_supervisors WHERE project_id=p.id) AS "supervisorIds"
        FROM labassist_student.projects p WHERE p.term_id=${input.termId}::uuid`;
        const review = planImport(
          input.workbook,
          input.mapping,
          originalAccounts,
          originalGroups,
          input.keepExisting,
          input.transfers,
          "pending-drafts",
          input.termId,
        );
        const [schema] = await tx.$queryRaw<
          { ready: boolean }[]
        >`SELECT EXISTS(SELECT 1 FROM information_schema.columns
        WHERE table_schema='labassist_student' AND table_name='project_students' AND column_name='supervisor_id') AS ready`;
        if (!schema.ready && review.groups.some((g) => g.supervisorIds.length > 1))
          review.errors.push(
            "Apply the individual supervision migration before importing groups with multiple supervisors.",
          );
        const existingIds = new Set(originalAccounts.map((a) => a.id));
        const added = review.accounts.filter((a) => !existingIds.has(a.id));
        for (const a of added) {
          try {
            identity({
              role: a.role === "Student" ? Role.STUDENT : Role.SUPERVISOR,
              fullName: a.name,
              email: a.email,
              ...(a.role === "Student"
                ? { universityNumber: a.number }
                : { employeeNumber: a.number }),
            });
          } catch {
            review.errors.push(`Account ${a.number}: invalid university identity or email.`);
          }
        }
        if (!input.confirm || review.errors.length || review.rows.some((r) => r.errors.length))
          return review;
        const ids = new Map<string, string>();
        for (const a of added) {
          const saved = await this.accounts.provisionInTransaction(
            {
              role: a.role === "Student" ? Role.STUDENT : Role.SUPERVISOR,
              fullName: a.name,
              email: a.email,
              ...(a.role === "Student"
                ? { universityNumber: a.number }
                : { employeeNumber: a.number }),
            },
            head,
            tx,
          );
          ids.set(a.id, saved.id);
        }
        const remap = (id: string) => ids.get(id) ?? id;
        const listedNumbers = new Set(review.rows.map((r) => r.values[0]));
        for (const group of review.groups.filter((g) => listedNumbers.has(g.projectNumber ?? ""))) {
          const existing = originalGroups.find((g) => g.id === group.id);
          const [latest] = existing
            ? await tx.$queryRaw<{ updatedAt: string }[]>`
            SELECT to_jsonb(updated_at)#>>'{}' AS "updatedAt" FROM labassist_student.projects WHERE id=${existing.id}::uuid`
            : [];
          const saved = await this.groups.save(
            head,
            {
              title: group.title ?? "",
              projectNumber: group.projectNumber!,
              termId: input.termId,
              studentIds: group.studentIds.map(remap),
              supervisorIds: group.supervisorIds.map(remap),
              confirmedTransfer: input.transfers,
            },
            existing?.id,
            latest?.updatedAt,
            tx,
          );
          if (schema.ready)
            for (const [student, supervisor] of Object.entries(group.studentSupervisors ?? {})) {
              await tx.$executeRaw`UPDATE labassist_student.project_students SET supervisor_id=${remap(supervisor)}::uuid
            WHERE project_id=${saved.id}::uuid AND student_id=${remap(student)}::uuid AND left_at IS NULL`;
            }
        }
        return review;
      },
      { timeout: 60000 },
    );
  }
}
@UseGuards(SessionGuard, DepartmentGuard)
@Controller("department/project-groups/import")
export class DepartmentImportController {
  constructor(private imports: DepartmentImportService) {}
  @Post() run(@Req() req: { actor: Actor }, @Body() input: DepartmentImportDto) {
    return this.imports.run(req.actor, input);
  }
}
