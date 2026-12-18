import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { IsIn, IsString, IsUUID, MaxLength, MinLength } from "class-validator";
import { createHash, randomUUID } from "node:crypto";
import { AuthModule } from "../auth/auth.module";
import { SessionGuard } from "../auth/guards/session.guard";
import { Actor, Role } from "../common/security/identity";
import { Database } from "../database/database.service";
const types = [
  "repeatedAbsence",
  "notWorking",
  "readyMade",
  "misuse",
  "unsafe",
  "general",
  "positive",
] as const;
export class WorkshopObservationDto {
  @IsUUID() requestId!: string;
  @IsUUID() projectId!: string;
  @IsIn(types) type!: (typeof types)[number];
  @IsString() @MinLength(1) @MaxLength(2000) note!: string;
}
@Injectable()
export class WorkshopActivityService {
  constructor(private readonly db: Database) {}
  private manager(actor: Actor) {
    if (actor.role !== Role.WORKSHOP_MANAGER)
      throw new ForbiddenException("Workshop manager required.");
  }
  async groups(actor: Actor) {
    this.manager(actor);
    return this.db
      .$queryRaw`SELECT p.id,p.name,t.name AS "termName",t.id AS "termId",COALESCE(jsonb_agg(jsonb_build_object('id',a.id,'name',a.full_name)) FILTER(WHERE a.id IS NOT NULL),'[]'::jsonb) supervisors FROM labassist_student.projects p JOIN labassist_student.academic_terms t ON t.id=p.term_id LEFT JOIN labassist_student.project_supervisors s ON s.project_id=p.id LEFT JOIN labassist_student.accounts a ON a.id=s.supervisor_id AND a.status='ACTIVE' WHERE p.status NOT IN ('ARCHIVED','COMPLETED') AND t.starts_on<=(clock_timestamp() AT TIME ZONE t.timezone)::date AND (t.ends_on IS NULL OR t.ends_on>=(clock_timestamp() AT TIME ZONE t.timezone)::date) GROUP BY p.id,t.id ORDER BY t.starts_on DESC,p.name,p.id`;
  }
  async observations(actor: Actor) {
    this.manager(actor);
    return this.db
      .$queryRaw`SELECT r.id,r.project_id AS "projectId",p.name AS "projectName",t.name AS "termName",r.category AS type,r.body AS note,r.created_at AS "createdAt",COALESCE(jsonb_agg(jsonb_build_object('id',a.id,'name',a.full_name,'readAt',i.read_at)) FILTER(WHERE a.id IS NOT NULL),'[]'::jsonb) supervisors FROM labassist_student.workshop_records r JOIN labassist_student.projects p ON p.id=r.project_id JOIN labassist_student.academic_terms t ON t.id=r.term_id LEFT JOIN labassist_student.workshop_record_recipients i ON i.record_id=r.id LEFT JOIN labassist_student.accounts a ON a.id=i.account_id AND a.role='SUPERVISOR' WHERE r.kind='OBSERVATION' AND r.created_by=${actor.id}::uuid GROUP BY r.id,p.id,t.id ORDER BY r.created_at DESC,r.id DESC`;
  }
  async notices(actor: Actor) {
    this.manager(actor);
    return this.db
      .$queryRaw`SELECT r.id,r.title,r.body,r.priority,r.category,r.created_at AS "createdAt",t.name AS "termName",(SELECT count(*)::int FROM labassist_student.workshop_record_recipients i WHERE i.record_id=r.id) AS "recipientCount" FROM labassist_student.workshop_records r JOIN labassist_student.academic_terms t ON t.id=r.term_id WHERE r.kind='NOTICE' AND r.created_by=${actor.id}::uuid AND r.category='announcement' ORDER BY r.created_at DESC,r.id DESC`;
  }
  async send(actor: Actor, input: WorkshopObservationDto) {
    this.manager(actor);
    const note = input.note.trim();
    if (!note || !types.includes(input.type))
      throw new BadRequestException("Choose a type and enter an observation.");
    return this.db.$transaction(async (tx) => {
      const key = "workshop-observation:" + input.requestId,
        hash = createHash("sha256")
          .update(JSON.stringify([actor.id, input.projectId, input.type, note]))
          .digest("hex");
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key},0))::text`;
      const prior = await tx.$queryRaw<
        { id: string; created_by: string; announcement_payload_hash: string | null }[]
      >`SELECT id,created_by,announcement_payload_hash FROM labassist_student.workshop_records WHERE seed_key=${key}`;
      if (prior.length) {
        if (prior[0].created_by !== actor.id || prior[0].announcement_payload_hash !== hash)
          throw new ConflictException("Request already used with different content.");
        return { id: prior[0].id };
      }
      const projects = await tx.$queryRaw<
        { term_id: string }[]
      >`SELECT p.term_id FROM labassist_student.projects p JOIN labassist_student.academic_terms t ON t.id=p.term_id WHERE p.id=${input.projectId}::uuid AND p.status NOT IN ('COMPLETED','ARCHIVED') AND t.starts_on<=(clock_timestamp() AT TIME ZONE t.timezone)::date AND (t.ends_on IS NULL OR t.ends_on>=(clock_timestamp() AT TIME ZONE t.timezone)::date) FOR SHARE OF p`;
      if (!projects.length) throw new BadRequestException("Choose a current project.");
      const supervisors = await tx.$queryRaw<
        { id: string }[]
      >`SELECT a.id FROM labassist_student.project_supervisors s JOIN labassist_student.accounts a ON a.id=s.supervisor_id WHERE s.project_id=${input.projectId}::uuid AND a.status='ACTIVE' AND a.role='SUPERVISOR'`;
      if (!supervisors.length) throw new BadRequestException("Project has no active supervisor.");
      const records = await tx.$queryRaw<
        { id: string }[]
      >`INSERT INTO labassist_student.workshop_records(seed_key,term_id,project_id,kind,category,body,created_by,updated_by,announcement_payload_hash) VALUES(${key},${projects[0].term_id}::uuid,${input.projectId}::uuid,'OBSERVATION',${input.type},${note},${actor.id}::uuid,${actor.id}::uuid,${hash}) RETURNING id`;
      for (const supervisor of supervisors)
        await tx.$executeRaw`INSERT INTO labassist_student.workshop_record_recipients(record_id,account_id) VALUES(${records[0].id}::uuid,${supervisor.id}::uuid)`;
      return { id: records[0].id };
    });
  }
}
@Controller("workshop-activity")
@UseGuards(SessionGuard)
export class WorkshopActivityController {
  constructor(private readonly service: WorkshopActivityService) {}
  @Get("groups") groups(@Req() r: { actor: Actor }) {
    return this.service.groups(r.actor);
  }
  @Get("observations") observations(@Req() r: { actor: Actor }) {
    return this.service.observations(r.actor);
  }
  @Get("notices") notices(@Req() r: { actor: Actor }) {
    return this.service.notices(r.actor);
  }
  @Get("request-id") request(@Req() r: { actor: Actor }) {
    if (r.actor.role !== Role.WORKSHOP_MANAGER) throw new ForbiddenException();
    return { id: randomUUID() };
  }
  @Post("observations") send(@Req() r: { actor: Actor }, @Body() input: WorkshopObservationDto) {
    return this.service.send(r.actor, input);
  }
}
@Module({
  imports: [AuthModule],
  providers: [WorkshopActivityService],
  controllers: [WorkshopActivityController],
})
export class WorkshopActivityModule {}
