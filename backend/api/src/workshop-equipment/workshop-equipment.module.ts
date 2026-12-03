import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Req, UseGuards } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsUUID } from "class-validator";
import { AuthModule } from "../auth/auth.module";
import { SessionGuard } from "../auth/guards/session.guard";
import { Actor, Role } from "../common/security/identity";
import { Database } from "../database/database.service";

const KIT = ["Multimeter", "Hot Glue Gun", "Wire Cutter"] as const;
class HandoverDto { @IsUUID() requestId!: string; }
class ReturnDto extends HandoverDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(3) @ArrayUnique() @IsIn(KIT, { each: true }) items!: string[];
}
@Injectable()
export class WorkshopEquipmentService {
  constructor(private readonly db: Database) {}
  private manager(actor: Actor) { if (actor.role !== Role.WORKSHOP_MANAGER) throw new ForbiddenException("Workshop manager required."); }
  requestId(actor: Actor) { this.manager(actor); return { id: randomUUID() }; }
  async list(actor: Actor) {
    if (actor.role !== Role.STUDENT && actor.role !== Role.WORKSHOP_MANAGER) throw new ForbiddenException("Equipment access denied.");
    return this.db.$queryRaw`SELECT p.id,p.name,p.project_number AS "projectNumber",t.id AS "termId",t.name AS "termName",
      h.id AS "handoverId",h.issued_at AS "issuedAt",h.issued_by AS "issuedBy",
      EXISTS(SELECT 1 FROM labassist_student.workshop_handovers old WHERE old.project_id=p.id AND NOT old.fixed_kit) AS "legacyRecords",
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id',u.id,'name',u.full_name,'status',u.status) ORDER BY u.full_name) FROM labassist_student.project_students s JOIN labassist_student.accounts u ON u.id=s.student_id WHERE s.project_id=p.id), '[]'::jsonb) AS members,
      CASE WHEN h.id IS NULL THEN 'NOT_ISSUED'
        WHEN (SELECT count(*) FROM labassist_student.workshop_handover_items i WHERE i.handover_id=h.id AND i.returned_at IS NOT NULL)=3 THEN 'FULLY_RETURNED'
        WHEN EXISTS(SELECT 1 FROM labassist_student.workshop_handover_items i WHERE i.handover_id=h.id AND i.returned_at IS NOT NULL) THEN 'PARTIALLY_RETURNED'
        ELSE 'ISSUED' END AS status,
      (SELECT jsonb_agg(jsonb_build_object('name',kit.name,'status',CASE WHEN h.id IS NULL THEN 'NOT_ISSUED' WHEN i.returned_at IS NULL THEN 'NOT_RETURNED' ELSE 'RETURNED' END,'returnedAt',i.returned_at,'returnedBy',i.returned_by) ORDER BY kit.ordinal)
        FROM unnest(ARRAY['Multimeter','Hot Glue Gun','Wire Cutter']) WITH ORDINALITY AS kit(name,ordinal)
        LEFT JOIN labassist_student.workshop_handover_items i ON i.handover_id=h.id AND i.name=kit.name) AS items
      FROM labassist_student.projects p JOIN labassist_student.academic_terms t ON t.id=p.term_id
      LEFT JOIN labassist_student.workshop_handovers h ON h.project_id=p.id AND h.fixed_kit
      WHERE ${actor.role}='WORKSHOP_MANAGER' OR EXISTS(SELECT 1 FROM labassist_student.project_students s WHERE s.project_id=p.id AND s.student_id=${actor.id}::uuid)
      ORDER BY t.starts_on DESC,p.name,p.id`;
  }
  private async notify(tx: any, actor: Actor, projectId: string, termId: string, key: string, body: string) {
    const rows = await tx.$queryRaw`INSERT INTO labassist_student.workshop_records(seed_key,term_id,project_id,kind,category,body,created_by,updated_by)
      VALUES(${key},${termId}::uuid,${projectId}::uuid,'NOTICE','equipment',${body},${actor.id}::uuid,${actor.id}::uuid) RETURNING id` as { id: string }[];
    await tx.$executeRaw`INSERT INTO labassist_student.workshop_record_recipients(record_id,account_id)
      SELECT DISTINCT ${rows[0].id}::uuid,s.student_id FROM labassist_student.project_students s JOIN labassist_student.accounts a ON a.id=s.student_id
      WHERE s.project_id=${projectId}::uuid AND a.status IN ('ACTIVE','PENDING_ACTIVATION') ON CONFLICT DO NOTHING`;
  }
  async handover(actor: Actor, projectId: string, dto: HandoverDto) {
    this.manager(actor);
    return this.db.$transaction(async tx => {
      const projects = await tx.$queryRaw<{ termId: string }[]>`SELECT term_id AS "termId" FROM labassist_student.projects WHERE id=${projectId}::uuid FOR UPDATE`;
      if (!projects.length) throw new NotFoundException("Group not found.");
      const existing = await tx.$queryRaw<{ id: string; request: string | null; fixed: boolean }[]>`SELECT id,request_key AS request,fixed_kit AS fixed FROM labassist_student.workshop_handovers WHERE project_id=${projectId}::uuid`;
      if (existing.some(row => row.fixed && row.request === dto.requestId)) return { id: existing.find(row => row.fixed)!.id };
      if (existing.some(row => !row.fixed)) throw new ConflictException("Legacy handover requires review before issuing a fixed kit.");
      if (existing.length) throw new ConflictException("Equipment already issued.");
      const rows = await tx.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.workshop_handovers(project_id,issued_by,issued_on,issued_at,fixed_kit,request_key)
        VALUES(${projectId}::uuid,${actor.id}::uuid,(clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date,clock_timestamp(),true,${dto.requestId}::uuid) RETURNING id`;
      for (const name of KIT) await tx.$executeRaw`INSERT INTO labassist_student.workshop_handover_items(handover_id,name,quantity) VALUES(${rows[0].id}::uuid,${name},1)`;
      await this.notify(tx, actor, projectId, projects[0].termId, `equipment:issue:${rows[0].id}`, `Equipment issued: ${KIT.join(', ')}. Return status: 0/3.`);
      return { id: rows[0].id };
    });
  }
  async returns(actor: Actor, projectId: string, dto: ReturnDto) {
    this.manager(actor);
    if (!dto.items?.length || new Set(dto.items).size !== dto.items.length || dto.items.some(i => !KIT.includes(i as typeof KIT[number]))) throw new BadRequestException("Select valid equipment items.");
    return this.db.$transaction(async tx => {
      const rows = await tx.$queryRaw<{ id: string; termId: string }[]>`SELECT h.id,p.term_id AS "termId" FROM labassist_student.workshop_handovers h JOIN labassist_student.projects p ON p.id=h.project_id WHERE p.id=${projectId}::uuid AND h.fixed_kit FOR UPDATE OF h`;
      if (!rows.length) throw new BadRequestException("Equipment has not been issued.");
      const id = rows[0].id;
      const previous = await tx.$queryRaw<{ payload: unknown }[]>`SELECT payload FROM labassist_student.workshop_return_updates WHERE handover_id=${id}::uuid AND request_key=${dto.requestId}::uuid`;
      const names = [...dto.items].sort();
      if (previous.length) {
        if (JSON.stringify(previous[0].payload) !== JSON.stringify(names)) throw new ConflictException("Request already used with different items.");
        return { id };
      }
      const items = await tx.$queryRaw<{ name: string; returnedAt: Date | null }[]>`SELECT name,returned_at AS "returnedAt" FROM labassist_student.workshop_handover_items WHERE handover_id=${id}::uuid FOR UPDATE`;
      if (names.some(name => !items.some(item => item.name === name && !item.returnedAt))) throw new ConflictException("An item was already returned or does not exist.");
      for (const name of names) await tx.$executeRaw`UPDATE labassist_student.workshop_handover_items SET returned_at=clock_timestamp(),returned_by=${actor.id}::uuid,returned_good=1 WHERE handover_id=${id}::uuid AND name=${name}`;
      await tx.$executeRaw`INSERT INTO labassist_student.workshop_return_updates(handover_id,request_key,payload,actor_id) VALUES(${id}::uuid,${dto.requestId}::uuid,${JSON.stringify(names)}::jsonb,${actor.id}::uuid)`;
      const count = items.filter(i => i.returnedAt || names.includes(i.name)).length;
      await this.notify(tx, actor, projectId, rows[0].termId, `equipment:return:${id}:${dto.requestId}`, `Returned: ${names.join(', ')}. Return status: ${count}/3${count === 3 ? ' (fully returned)' : ''}.`);
      return { id };
    });
  }
}
@Controller('workshop-equipment')
@UseGuards(SessionGuard)
export class WorkshopEquipmentController {
  constructor(private readonly service: WorkshopEquipmentService) {}
  @Get('request-id') requestId(@Req() req: { actor: Actor }) { return this.service.requestId(req.actor); }
  @Get() list(@Req() req: { actor: Actor }) { return this.service.list(req.actor); }
  @Post(':projectId/handover') handover(@Req() req: { actor: Actor }, @Param('projectId', ParseUUIDPipe) projectId: string, @Body() dto: HandoverDto) { return this.service.handover(req.actor, projectId, dto); }
  @Post(':projectId/returns') returns(@Req() req: { actor: Actor }, @Param('projectId', ParseUUIDPipe) projectId: string, @Body() dto: ReturnDto) { return this.service.returns(req.actor, projectId, dto); }
}
@Module({ imports: [AuthModule], providers: [WorkshopEquipmentService], controllers: [WorkshopEquipmentController] })
export class WorkshopEquipmentModule {}
