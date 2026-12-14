import { Controller, Get, Injectable, Req, UseGuards } from "@nestjs/common";
import { SessionGuard } from "../auth/guards/session.guard";
import { Actor, Role } from "../common/security/identity";
import { Database } from "../database/database.service";
@Injectable()
export class ArchivedCircuitsService {
 constructor(private readonly db:Database){}
 async list(actor:Actor){
   if(actor.role!==Role.STUDENT)return [];
   return this.db.$queryRaw`SELECT d.id,d.name,d.project_id AS "projectId",p.name AS "projectName",t.name AS "termName",true AS "readOnly",d.seed_key IS NOT NULL AS "demonstration",
     (extract(epoch FROM d.updated_at)*1000)::float8 AS updated,
     v.data,COALESCE((SELECT jsonb_agg(jsonb_build_object('id',h.id,'label',h.label,'date',extract(epoch FROM h.created_at)*1000,'data',h.data) ORDER BY h.version_number DESC) FROM labassist_student.circuit_versions h WHERE h.circuit_id=d.id),'[]'::jsonb) AS versions
     FROM labassist_student.circuit_documents d JOIN labassist_student.projects p ON p.id=d.project_id
     JOIN labassist_student.academic_terms t ON t.id=p.term_id JOIN labassist_student.circuit_versions v ON v.id=d.head_version
     WHERE p.status IN ('COMPLETED','ARCHIVED') AND labassist_student.circuit_readable(${actor.id}::uuid,d.id)
     ORDER BY p.name,d.name`;
 }
}
@Controller("circuits")
@UseGuards(SessionGuard)
export class ArchivedCircuitsController {
 constructor(private readonly circuits:ArchivedCircuitsService){}
 @Get("archive") list(@Req() req:{actor:Actor}){return this.circuits.list(req.actor);}
}
