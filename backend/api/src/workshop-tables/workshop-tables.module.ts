import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsString, IsUUID, Max, MaxLength, Min, ValidateIf, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { randomUUID } from "node:crypto";
import { planTablePlacement, type TableGeometry } from "./table-layout";
import { semesterPlan, type PlanningTable, type PlanningGroup } from "./semester-plan";
import { metricPlan } from "./metric-capacity";
import { baselinePlan, type BaselineTable } from "./baseline-plan";
import { validateManualPlacement } from './manual-placement';
import { editedDistribution } from './edited-distribution';
import { AuthModule } from "../auth/auth.module";
import { SessionGuard } from "../auth/guards/session.guard";
import { Actor, Role } from "../common/security/identity";
import { Database } from "../database/database.service";

class AssignmentDto {
  @IsUUID() projectId!: string;
  @IsString() @MaxLength(100) tableId!: string;
  @IsInt() @Min(-1) expectedRevision!: number;
}
class ReleaseDto {
  @IsUUID() projectId!: string;
  @IsInt() @Min(0) expectedRevision!: number;
}
class SwapDto {
  @IsUUID() firstProjectId!: string;
  @IsUUID() secondProjectId!: string;
  @IsInt() @Min(0) firstRevision!: number;
  @IsInt() @Min(0) secondRevision!: number;
}
class ReleaseAllDto {
  @IsUUID() termId!: string;
  @IsArray() @ValidateNested({ each: true }) @Type(() => ReleaseDto) assignments!: ReleaseDto[];
}
class CapacityDto { @IsInt() @Min(1) @Max(2) capacity!: number; }
class CreateTableDto extends CapacityDto { @IsIn(["RECT", "ROUND"]) shape!: "RECT" | "ROUND"; }
class ManualPositionDto {
  @IsNumber() @Min(0) @Max(1750) cx!: number;
  @IsNumber() @Min(0) @Max(1050) cy!: number;
  @IsBoolean() rotated!: boolean;
  @IsIn([true]) approved!: true;
  @IsString() @MaxLength(200) expectedGeometry!: string;
}
class ManualCreateDto extends CreateTableDto {
  @IsNumber() @Min(0) @Max(1750) cx!: number;
  @IsNumber() @Min(0) @Max(1050) cy!: number;
  @IsBoolean() rotated!: boolean;
  @IsIn([true]) approved!: true;
}
class PlanDto extends CapacityDto {
  @IsUUID() termId!: string;
  @IsInt() @Min(0) @Max(10) spareGroups!: number;
}
class DraftGeometryDto {
  @IsNumber() @Min(0) @Max(1750) cx!:number;
  @IsNumber() @Min(0) @Max(1050) cy!:number;
  @IsNumber() @Min(35) @Max(280) w!:number;
  @IsNumber() @Min(35) @Max(280) h!:number;
}
class DraftTableDto extends CreateTableDto {
  @IsString() @MaxLength(100) id!:string;
  @ValidateNested() @Type(()=>DraftGeometryDto) geometry!:DraftGeometryDto;
}
class ApplyPlanDto extends PlanDto {
  @IsString() @MaxLength(64) snapshot!: string;
  @IsIn([true]) approved!: true;
  @ValidateIf(o=>o.editedTables!==undefined) @IsArray() @ArrayMaxSize(200) @ValidateNested({each:true}) @Type(()=>DraftTableDto) editedTables?:DraftTableDto[];
}
class PreviewEditsDto extends PlanDto {
  @IsString() @MaxLength(64) snapshot!:string;
  @IsArray() @ArrayMaxSize(200) @ValidateNested({each:true}) @Type(()=>DraftTableDto) editedTables!:DraftTableDto[];
}
class SandboxDto extends CapacityDto {
  @IsInt() @Min(0) @Max(200) groupCount!: number;
  @IsInt() @Min(0) @Max(10) spareGroups!: number;
  @IsIn(['CURRENT', 'NEW']) layout!: 'CURRENT' | 'NEW';
}
class MetricDto extends CapacityDto {
  @IsInt() @Min(0) @Max(200) groupCount!: number;
  @IsInt() @Min(0) @Max(10) spareGroups!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(100) roomWidth!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(100) roomDepth!: number;
  @IsIn([2]) tableWidth!: number;
  @IsIn([1]) tableDepth!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.1) @Max(20) projectWidth!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.1) @Max(20) projectDepth!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(3) workClearance!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.3) @Max(10) aisle!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(5) wallMargin!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(20) serviceDepth!: number;
  @IsBoolean() allowSmaller!: boolean;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.5) @Max(2) smallMinWidth!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.4) @Max(1) smallMinDepth!: number;
}
class TrialProjectDto {
  @IsInt() @Min(1) @Max(200) number!: number;
  @IsIn(['TABLETOP', 'FLOOR', 'UNSPECIFIED']) mode!: 'TABLETOP' | 'FLOOR' | 'UNSPECIFIED';
  @ValidateIf(p => p.mode !== 'UNSPECIFIED') @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.1) @Max(10) width?: number;
  @ValidateIf(p => p.mode !== 'UNSPECIFIED') @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.1) @Max(10) depth?: number;
  @IsIn(['DEMO', 'USER', 'UNKNOWN']) basis!: 'DEMO' | 'USER' | 'UNKNOWN';
}
class BaselineDto {
  @IsInt() @Min(0) @Max(200) groupCount!: number;
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => TrialProjectDto) projects!: TrialProjectDto[];
  @IsBoolean() allowSmaller!: boolean;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(100) roomWidth!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(100) roomDepth!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.3) @Max(3) aisle!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.1) @Max(2) clearance!: number;
}

@Injectable()
export class WorkshopTablesService {
  constructor(private readonly db: Database) {}
  private manager(actor: Actor) { if (actor.role !== Role.WORKSHOP_MANAGER) throw new ForbiddenException("Workshop manager required."); }
  private reader(actor: Actor) { if (actor.role !== Role.STUDENT && actor.role !== Role.SUPERVISOR && actor.role !== Role.WORKSHOP_MANAGER) throw new ForbiddenException("Workshop access required."); }
  private fail(error: unknown): never {
    const message = String((error as { meta?: { message?: string } })?.meta?.message ?? "");
    if (/Revision conflict|capacity exceeded/i.test(message)) throw new ConflictException("Allocation changed or table is full. Reload and retry.");
    if (/required|cannot|constraint/i.test(message)) throw new BadRequestException("The table allocation could not be changed.");
    throw error;
  }
  async map(actor: Actor) {
    this.reader(actor);
    const tables = await this.db.$queryRaw<{ id: string; shape: string; capacity: number; geometry: unknown }[]>`SELECT id,shape,team_capacity AS capacity,geometry FROM labassist_student.workshop_tables WHERE deleted_at IS NULL ORDER BY id`;
    const assignments = await this.db.$queryRaw<{ tableId: string; projectId: string | null; name: string | null; termId: string | null; revision: number | null; highlighted: boolean; members: unknown }[]>`
      SELECT a.table_id AS "tableId",
        CASE WHEN ${actor.role}='SUPERVISOR' AND NOT EXISTS(SELECT 1 FROM labassist_student.project_students s WHERE s.project_id=p.id AND s.supervisor_id=${actor.id}::uuid AND s.left_at IS NULL) THEN NULL ELSE p.id::text END AS "projectId",
        CASE WHEN ${actor.role}='SUPERVISOR' AND NOT EXISTS(SELECT 1 FROM labassist_student.project_students s WHERE s.project_id=p.id AND s.supervisor_id=${actor.id}::uuid AND s.left_at IS NULL) THEN NULL ELSE p.name END AS name,
        CASE WHEN ${actor.role}='SUPERVISOR' AND NOT EXISTS(SELECT 1 FROM labassist_student.project_students s WHERE s.project_id=p.id AND s.supervisor_id=${actor.id}::uuid AND s.left_at IS NULL) THEN NULL ELSE p.project_number END AS "projectNumber",
        CASE WHEN ${actor.role}='SUPERVISOR' AND NOT EXISTS(SELECT 1 FROM labassist_student.project_students s WHERE s.project_id=p.id AND s.supervisor_id=${actor.id}::uuid AND s.left_at IS NULL) THEN NULL ELSE p.term_id::text END AS "termId",
        CASE WHEN ${actor.role}='SUPERVISOR' AND NOT EXISTS(SELECT 1 FROM labassist_student.project_students s WHERE s.project_id=p.id AND s.supervisor_id=${actor.id}::uuid AND s.left_at IS NULL) THEN NULL ELSE a.revision END AS revision,
        EXISTS(SELECT 1 FROM labassist_student.project_students own WHERE own.project_id=p.id AND own.left_at IS NULL AND ((${actor.role}='STUDENT' AND own.student_id=${actor.id}::uuid) OR (${actor.role}='SUPERVISOR' AND own.supervisor_id=${actor.id}::uuid))) AS highlighted,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('id',m.student_id,'name',u.full_name) ORDER BY u.full_name) FROM labassist_student.project_students m JOIN labassist_student.accounts u ON u.id=m.student_id WHERE m.project_id=p.id AND m.left_at IS NULL AND (${actor.role}<>'SUPERVISOR' OR m.supervisor_id=${actor.id}::uuid)), '[]'::jsonb) AS members
      FROM labassist_student.workshop_table_assignments a JOIN labassist_student.projects p ON p.id=a.project_id
      WHERE a.released_at IS NULL ORDER BY a.table_id,p.name,p.id`;
    return tables.map(table => ({ ...table, assignments: assignments.filter(a => a.tableId === table.id) }));
  }
  async projects(actor: Actor, termId: string) {
    this.manager(actor);
    return this.db.$queryRaw`SELECT p.id,p.name,p.project_number AS "projectNumber",p.term_id AS "termId",CASE WHEN a.released_at IS NULL THEN a.table_id END AS "tableId",COALESCE(a.revision,-1) AS revision,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id',m.student_id,'name',u.full_name) ORDER BY u.full_name) FROM labassist_student.project_students m JOIN labassist_student.accounts u ON u.id=m.student_id WHERE m.project_id=p.id AND m.left_at IS NULL),'[]'::jsonb) AS members
      FROM labassist_student.projects p LEFT JOIN labassist_student.workshop_table_assignments a ON a.project_id=p.id
      WHERE p.term_id=${termId}::uuid AND p.status NOT IN ('COMPLETED','ARCHIVED') ORDER BY p.name,p.id`;
  }
  async terms(actor: Actor) {
    this.manager(actor);
    return this.db.$queryRaw`SELECT t.id,t.name,(t.starts_on <= (clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date AND (t.ends_on IS NULL OR t.ends_on >= (clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date)) AS "isCurrent",
      (SELECT count(*)::int FROM labassist_student.projects p WHERE p.term_id=t.id AND p.status NOT IN ('COMPLETED','ARCHIVED')) AS "eligibleGroupCount"
      FROM labassist_student.academic_terms t ORDER BY t.starts_on DESC,t.id`;
  }
  async history(actor: Actor, projectId: string) {
    this.manager(actor);
    return this.db.$queryRaw`SELECT id,table_id AS "tableId",actor_id AS "actorId",revision,action,created_at AS "createdAt" FROM labassist_student.workshop_table_history WHERE project_id=${projectId}::uuid ORDER BY revision DESC`;
  }
  async plan(actor: Actor, dto: PlanDto, approval?: ApplyPlanDto, preview?:PreviewEditsDto) {
    this.manager(actor);
    return this.db.$transaction(async tx => {
      // Same lock as every existing table mutation; roster lock also prevents
      // admission/status changes between revalidation and application.
      if (approval) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(25102702)`;
        await tx.$executeRaw`LOCK TABLE labassist_student.projects IN SHARE MODE`;
      }
      const term = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM labassist_student.academic_terms WHERE id=${dto.termId}::uuid`;
      if (!term.length) throw new NotFoundException("Term not found.");
      const tables = await tx.$queryRaw<PlanningTable[]>`SELECT t.id,t.shape,t.team_capacity AS capacity,t.geometry,
        COALESCE((SELECT jsonb_agg(a.project_id::text ORDER BY a.project_id) FROM labassist_student.workshop_table_assignments a WHERE a.table_id=t.id AND a.released_at IS NULL),'[]'::jsonb) AS occupants
        FROM labassist_student.workshop_tables t WHERE t.deleted_at IS NULL ORDER BY t.id`;
      const groups = await tx.$queryRaw<PlanningGroup[]>`SELECT p.id::text,p.name,CASE WHEN a.released_at IS NULL THEN a.table_id END AS "tableId",COALESCE(a.revision,-1) AS revision
        FROM labassist_student.projects p LEFT JOIN labassist_student.workshop_table_assignments a ON a.project_id=p.id
        WHERE p.term_id=${dto.termId}::uuid AND p.status NOT IN ('COMPLETED','ARCHIVED') ORDER BY p.id`;
      let result: ReturnType<typeof semesterPlan>;
      try { result = semesterPlan(tables, groups, { termId: dto.termId, capacity: dto.capacity, spareGroups: dto.spareGroups }); }
      catch (error) { throw new ConflictException(error instanceof Error ? error.message : 'Map information is incomplete.'); }
      const editRequest=approval?.editedTables?approval:preview;
      if(editRequest) {
        if(editRequest.snapshot!==result.snapshot) throw new ConflictException('Map or groups changed. Preview again.');
        try {result=editedDistribution(result,tables,groups,editRequest.editedTables!);} catch(error){throw new ConflictException(error instanceof Error?error.message:'Invalid edited layout.');}
      }
      if (!approval) return result;
      if (approval.approved !== true || approval.snapshot !== result.snapshot) throw new ConflictException("Plan changed. Preview again before approving.");
      if (result.unplaced.length) throw new ConflictException("Insufficient map space. No changes applied.");
      if(approval.editedTables) for(const t of result.tables.filter(t=>tables.some(old=>old.id===t.id))) {
        const old=tables.find(old=>old.id===t.id)!;
        if(JSON.stringify(old.geometry)!==JSON.stringify(t.geometry)) await tx.$executeRaw`UPDATE labassist_student.workshop_tables SET geometry=${JSON.stringify({...t.geometry,metricRoom:true})}::jsonb WHERE id=${t.id}`;
      }
      for (const table of result.additions) await tx.$executeRaw`INSERT INTO labassist_student.workshop_tables(id,shape,team_capacity,geometry) VALUES(${table.id},${table.shape},${table.capacity}::int,${JSON.stringify(approval.editedTables?{...table.geometry,metricRoom:true}:table.geometry)}::jsonb)`;
      for (const assignment of result.assignments) await tx.$queryRaw`SELECT labassist_student.assign_workshop_table(${actor.id}::uuid,${assignment.projectId}::uuid,${assignment.tableId},${assignment.expectedRevision}::int)`;
      for (const id of result.removals) await tx.$executeRaw`UPDATE labassist_student.workshop_tables SET deleted_at=clock_timestamp() WHERE id=${id} AND deleted_at IS NULL`;
      return result;
    }, { isolationLevel: 'Serializable', timeout: 15000 });
  }
  async sandbox(actor: Actor, dto: SandboxDto) {
    this.manager(actor);
    // Synthetic groups exist only in memory. Never read a student roster or
    // write allocations, and never produce a UUID term usable by /plan/apply.
    const current = await this.db.$queryRaw<PlanningTable[]>`SELECT id,shape,team_capacity AS capacity,geometry,'[]'::jsonb AS occupants FROM labassist_student.workshop_tables WHERE deleted_at IS NULL ORDER BY id`;
    const groups = Array.from({ length: dto.groupCount }, (_, index) => ({ id: `demo-${String(index + 1).padStart(3, '0')}`, name: `#${index + 1}`, tableId: null, revision: -1 }));
    try {
      return { ...semesterPlan(dto.layout === 'NEW' ? [] : current, groups, { termId: 'simulation-only', capacity: dto.capacity, spareGroups: dto.spareGroups }), mode: 'simulation' as const };
    } catch (error) { throw new ConflictException(error instanceof Error ? error.message : 'Map information is incomplete.'); }
  }
  async metricSandbox(actor: Actor, dto: MetricDto) {
    this.manager(actor);
    const inventory = await this.db.$queryRaw<{ id: string; shape: string }[]>`SELECT id,shape FROM labassist_student.workshop_tables WHERE deleted_at IS NULL ORDER BY id`;
    const fixed = inventory.filter(t => t.shape === 'RECT').map(t => t.id);
    if (fixed.length > 200) throw new BadRequestException('Metric trial supports up to 200 fixed benches.');
    return metricPlan(dto, fixed, inventory.filter(t => t.shape === 'ROUND').map(t => t.id));
  }
  async baselineSandbox(actor: Actor, dto: BaselineDto) {
    this.manager(actor);
    const numbers = new Set(dto.projects.map(p => p.number));
    if (dto.projects.length !== dto.groupCount || numbers.size !== dto.groupCount || dto.projects.some(p => p.number > dto.groupCount)) throw new BadRequestException('Every group needs one unique project profile.');
    if (dto.projects.some(p => (p.mode === 'UNSPECIFIED') !== (p.basis === 'UNKNOWN'))) throw new BadRequestException('Unknown project dimensions must remain explicitly unknown.');
    const tables = await this.db.$queryRaw<BaselineTable[]>`SELECT id,shape,team_capacity AS capacity,geometry FROM labassist_student.workshop_tables WHERE deleted_at IS NULL ORDER BY id`;
    if (tables.length > 200) throw new BadRequestException('Trial supports up to 200 existing tables.');
    try { return baselinePlan(tables, dto); }
    catch (error) { throw new ConflictException(error instanceof Error ? error.message : 'Baseline geometry is incomplete.'); }
  }
  async clearance(actor: Actor, termId: string) {
    this.manager(actor);
    return this.db.$queryRaw`SELECT p.id,p.name,a.table_id AS "tableId",a.revision,COALESCE(sum(h.outstanding),0)::int AS outstanding,COALESCE(sum(h.damaged),0)::int AS damaged,COALESCE(sum(h.flagged_missing),0)::int AS missing FROM labassist_student.workshop_table_assignments a JOIN labassist_student.projects p ON p.id=a.project_id LEFT JOIN labassist_student.workshop_handover_summary h ON h.project_id=p.id WHERE a.term_id=${termId}::uuid AND a.released_at IS NULL GROUP BY p.id,p.name,a.table_id,a.revision ORDER BY p.name`;
  }
  async assign(actor: Actor, dto: AssignmentDto) {
    this.manager(actor);
    try { return await this.db.$queryRaw`SELECT labassist_student.assign_workshop_table(${actor.id}::uuid,${dto.projectId}::uuid,${dto.tableId},${dto.expectedRevision}::int) AS revision`; } catch (error) { this.fail(error); }
  }
  async release(actor: Actor, dto: ReleaseDto) {
    this.manager(actor);
    try { return await this.db.$queryRaw`SELECT labassist_student.release_workshop_table(${actor.id}::uuid,${dto.projectId}::uuid,${dto.expectedRevision}::int) AS revision`; } catch (error) { this.fail(error); }
  }
  async swap(actor: Actor, dto: SwapDto) {
    this.manager(actor);
    try {
      await this.db.$queryRaw`SELECT labassist_student.swap_workshop_tables(${actor.id}::uuid,${dto.firstProjectId}::uuid,${dto.secondProjectId}::uuid,${dto.firstRevision}::int,${dto.secondRevision}::int)::text`;
      return { swapped: true };
    } catch (error) { this.fail(error); }
  }
  async capacity(actor: Actor, tableId: string, capacity: number) {
    this.manager(actor);
    try {
      const rows = await this.db.$queryRaw<{ id: string }[]>`UPDATE labassist_student.workshop_tables SET team_capacity=${capacity}::int WHERE id=${tableId} AND deleted_at IS NULL RETURNING id`;
      if (!rows.length) throw new NotFoundException("Table not found.");
      return rows[0];
    } catch (error) { if (error instanceof NotFoundException) throw error; this.fail(error); }
  }
  async create(actor: Actor, dto: CreateTableDto) {
    this.manager(actor);
    return this.db.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(25102702)`;
      const rows = await tx.$queryRaw<{ id: string; geometry: TableGeometry }[]>`SELECT id,geometry FROM labassist_student.workshop_tables WHERE deleted_at IS NULL ORDER BY id`;
      let geometry: TableGeometry;
      try {
        const plan = planTablePlacement(rows, dto.shape);
        geometry = plan.geometry;
        if (plan.moved) await tx.$executeRaw`UPDATE labassist_student.workshop_tables SET geometry=${JSON.stringify(plan.moved.geometry)}::jsonb WHERE id=${rows[plan.moved.index].id}`;
      } catch (error) {
        throw new ConflictException(error instanceof Error ? error.message : "Unable to safely place table.");
      }
      const id = `T-${randomUUID()}`;
      await tx.$executeRaw`INSERT INTO labassist_student.workshop_tables(id,shape,team_capacity,geometry) VALUES(${id},${dto.shape},${dto.capacity}::int,${JSON.stringify(geometry)}::jsonb)`;
      return { id, shape: dto.shape, capacity: dto.capacity, geometry };
    });
  }
  async manualPosition(actor: Actor, dto: ManualPositionDto | ManualCreateDto, tableId?: string) {
    this.manager(actor);
    if(dto.approved!==true) throw new BadRequestException('Explicit approval is required.');
    return this.db.$transaction(async tx=>{
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(25102702)`;
      const rows=await tx.$queryRaw<{id:string;shape:string;geometry:TableGeometry}[]>`SELECT id,shape,geometry FROM labassist_student.workshop_tables WHERE deleted_at IS NULL ORDER BY id FOR UPDATE`;
      const current=tableId?rows.find(t=>t.id===tableId):undefined;
      if(tableId&&!current) throw new NotFoundException('Table not found.');
      if(current&&JSON.stringify(current.geometry)!==(dto as ManualPositionDto).expectedGeometry) throw new ConflictException('Table changed. Reload the map before approving.');
      const shape=(dto as ManualCreateDto).shape;
      const dimensions=current?current.geometry:shape==='ROUND'?{w:122,h:122}:{w:140,h:70};
      const geometry={cx:dto.cx,cy:dto.cy,w:dto.rotated?dimensions.h:dimensions.w,h:dto.rotated?dimensions.w:dimensions.h,metricRoom:true};
      try {validateManualPlacement(rows,geometry,tableId,[],current?.shape||shape);} catch(error){throw new ConflictException(error instanceof Error?error.message:'Invalid placement.');}
      if(tableId) await tx.$executeRaw`UPDATE labassist_student.workshop_tables SET geometry=${JSON.stringify(geometry)}::jsonb WHERE id=${tableId}`;
      else {
        tableId=`T-${randomUUID()}`;
        await tx.$executeRaw`INSERT INTO labassist_student.workshop_tables(id,shape,team_capacity,geometry) VALUES(${tableId},${shape},${(dto as ManualCreateDto).capacity}::int,${JSON.stringify(geometry)}::jsonb)`;
      }
      return {id:tableId,geometry};
    });
  }
  async remove(actor: Actor, tableId: string) {
    this.manager(actor);
    try {
      const rows = await this.db.$queryRaw<{ id: string }[]>`UPDATE labassist_student.workshop_tables SET deleted_at=clock_timestamp() WHERE id=${tableId} AND deleted_at IS NULL RETURNING id`;
      if (!rows.length) throw new NotFoundException("Table not found.");
      return rows[0];
    } catch (error) { if (error instanceof NotFoundException) throw error; this.fail(error); }
  }
  async releaseAll(actor: Actor, dto: ReleaseAllDto) {
    this.manager(actor);
    try {
      return await this.db.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(25102702)`;
        const rows = await tx.$queryRaw<{ projectId: string; revision: number }[]>`SELECT project_id AS "projectId",revision FROM labassist_student.workshop_table_assignments WHERE term_id=${dto.termId}::uuid AND released_at IS NULL ORDER BY project_id FOR UPDATE`;
        const expected = new Map(dto.assignments.map(item => [item.projectId, item.expectedRevision]));
        if (expected.size !== dto.assignments.length || rows.length !== expected.size || rows.some(row => expected.get(row.projectId) !== row.revision)) throw new ConflictException("Assignments changed. Reload clearance before confirming.");
        for (const row of rows) await tx.$queryRaw`SELECT labassist_student.release_workshop_table(${actor.id}::uuid,${row.projectId}::uuid,${row.revision}::int)`;
        return { released: rows.length };
      });
    } catch (error) { if (error instanceof ConflictException) throw error; this.fail(error); }
  }
}

@Controller("workshop-tables")
@UseGuards(SessionGuard)
export class WorkshopTablesController {
  constructor(private readonly service: WorkshopTablesService) {}
  @Get() map(@Req() req: { actor: Actor }) { return this.service.map(req.actor); }
  @Get("terms") terms(@Req() req: { actor: Actor }) { return this.service.terms(req.actor); }
  @Get("projects") projects(@Req() req: { actor: Actor }, @Query("termId", ParseUUIDPipe) termId: string) { return this.service.projects(req.actor, termId); }
  @Get("clearance") clearance(@Req() req: { actor: Actor }, @Query("termId", ParseUUIDPipe) termId: string) { return this.service.clearance(req.actor, termId); }
  @Get("history/:projectId") history(@Req() req: { actor: Actor }, @Param("projectId", ParseUUIDPipe) projectId: string) { return this.service.history(req.actor, projectId); }
  @Post("assign") assign(@Req() req: { actor: Actor }, @Body() dto: AssignmentDto) { return this.service.assign(req.actor, dto); }
  @Post("plan") plan(@Req() req: { actor: Actor }, @Body() dto: PlanDto) { return this.service.plan(req.actor, dto); }
  @Post("plan/sandbox") sandbox(@Req() req: { actor: Actor }, @Body() dto: SandboxDto) { return this.service.sandbox(req.actor, dto); }
  @Post("plan/metric-sandbox") metricSandbox(@Req() req: { actor: Actor }, @Body() dto: MetricDto) { return this.service.metricSandbox(req.actor, dto); }
  @Post("plan/baseline-sandbox") baselineSandbox(@Req() req: { actor: Actor }, @Body() dto: BaselineDto) { return this.service.baselineSandbox(req.actor, dto); }
  @Post("plan/apply") applyPlan(@Req() req: { actor: Actor }, @Body() dto: ApplyPlanDto) { return this.service.plan(req.actor, dto, dto); }
  @Post('plan/preview-edits') previewEdits(@Req() req:{actor:Actor},@Body() dto:PreviewEditsDto){return this.service.plan(req.actor,dto,undefined,dto);}
  @Post("release") release(@Req() req: { actor: Actor }, @Body() dto: ReleaseDto) { return this.service.release(req.actor, dto); }
  @Post("swap") swap(@Req() req: { actor: Actor }, @Body() dto: SwapDto) { return this.service.swap(req.actor, dto); }
  @Post("release-all") releaseAll(@Req() req: { actor: Actor }, @Body() dto: ReleaseAllDto) { return this.service.releaseAll(req.actor, dto); }
  @Post() create(@Req() req: { actor: Actor }, @Body() dto: CreateTableDto) { return this.service.create(req.actor, dto); }
  @Post('manual') manualCreate(@Req() req: { actor: Actor }, @Body() dto: ManualCreateDto) { return this.service.manualPosition(req.actor,dto); }
  @Patch(':tableId/position') manualPosition(@Req() req: { actor: Actor }, @Param('tableId') tableId:string, @Body() dto:ManualPositionDto) { return this.service.manualPosition(req.actor,dto,tableId); }
  @Patch(":tableId/capacity") capacity(@Req() req: { actor: Actor }, @Param("tableId") tableId: string, @Body() dto: CapacityDto) { return this.service.capacity(req.actor, tableId, dto.capacity); }
  @Delete(":tableId") remove(@Req() req: { actor: Actor }, @Param("tableId") tableId: string) { return this.service.remove(req.actor, tableId); }
}

@Module({ imports: [AuthModule], controllers: [WorkshopTablesController], providers: [WorkshopTablesService] })
export class WorkshopTablesModule {}
