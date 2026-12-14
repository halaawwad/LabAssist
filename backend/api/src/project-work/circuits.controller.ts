import type { CircuitPublication } from "../../../../shared/contracts/circuits";
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { normalizeCircuitInput } from "./circuit-input";
import {
  BadRequestException,
  HttpException,
  ServiceUnavailableException,
  InternalServerErrorException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  NotFoundException,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from "class-validator";
import { SessionGuard } from "../auth/guards/session.guard";
import { Actor, Role } from "../common/security/identity";
import { Database } from "../database/database.service";

function stableCircuitCommand(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stableCircuitCommand).join(",") + "]";
  if (value && typeof value === "object")
    return (
      "{" +
      Object.keys(value)
        .sort()
        .map(
          (k) =>
            JSON.stringify(k) + ":" + stableCircuitCommand((value as Record<string, unknown>)[k]),
        )
        .join(",") +
      "}"
    );
  return JSON.stringify(value) ?? "null";
}
export class CircuitCommand {
  @IsIn([
    "create",
    "save",
    "restore",
    "rename",
    "share",
    "publish",
    "publication-access",
    "fork",
    "request-copy",
    "decide-copy",
    "retire",
    "unretire",
    "duplicate",
  ])
  action!: string;
  @IsOptional() @IsUUID() id?: string;
  @IsOptional() @IsUUID() requestKey?: string;
  @IsOptional() @IsUUID() projectId?: string;
  @IsOptional() @IsUUID() versionId?: string;
  @IsOptional() @IsInt() @Min(0) revision?: number;
  @IsOptional() @IsString() @MaxLength(220) name?: string;
  @IsOptional() @IsString() @MaxLength(220) label?: string;
  @IsOptional() @IsObject() data?: Record<string, unknown>;
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsBoolean() approve?: boolean;
  @IsOptional() @IsIn(["VIEW", "COPY"]) mode?: string;
}
export class CircuitSearch {
  @IsOptional() @IsString() @MaxLength(200) search?: string;
  @IsOptional() @IsUUID() cursor?: string;
}
@Injectable()
export class CircuitsService {
  constructor(private readonly db: Database) {}
  private student(actor: Actor) {
    if (actor.role !== Role.STUDENT) throw new ForbiddenException("Student session required");
  }
  async workspace(actor: Actor) {
    this.student(actor);
    const circuits = await this.db
      .$queryRaw`SELECT d.id,d.name,d.owner_id AS "ownerId",owner.full_name AS "ownerName",p.term_id AS "termId",d.project_id AS "projectId",d.team_shared AS "teamShared",d.revision,d.head_version AS "headVersion",d.retired_at AS "retiredAt",COALESCE(p.name,'Personal circuits') AS "projectName",t.name AS "termName",(d.retired_at IS NOT NULL OR NOT labassist_student.circuit_writable(${actor.id}::uuid,d.id)) AS "readOnly",d.seed_key IS NOT NULL AS demonstration,(extract(epoch FROM d.updated_at)*1000)::float8 AS updated,v.data, (SELECT jsonb_build_object('versionId',ov.id,'title',od.name,'ownerName',oa.full_name) FROM labassist_student.circuit_versions ov JOIN labassist_student.circuit_documents od ON od.id=ov.circuit_id JOIN labassist_student.accounts oa ON oa.id=od.owner_id WHERE ov.id=d.origin_version AND EXISTS(SELECT 1 FROM labassist_student.circuit_forks cf WHERE cf.copy_id=d.id AND cf.source_version=ov.id)) AS origin,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('id',h.id,'label',h.label,'date',extract(epoch FROM h.created_at)*1000,'data',h.data) ORDER BY h.version_number DESC) FROM labassist_student.circuit_versions h WHERE h.circuit_id=d.id),'[]'::jsonb) AS versions
  FROM labassist_student.circuit_documents d JOIN labassist_student.accounts owner ON owner.id=d.owner_id LEFT JOIN labassist_student.projects p ON p.id=d.project_id LEFT JOIN labassist_student.academic_terms t ON t.id=p.term_id JOIN labassist_student.circuit_versions v ON v.id=d.head_version WHERE labassist_student.circuit_readable(${actor.id}::uuid,d.id) ORDER BY d.updated_at DESC,d.id`;
    const projects = await this.db
      .$queryRaw`SELECT p.id,p.name,p.status,t.name AS "termName" FROM labassist_student.projects p JOIN labassist_student.academic_terms t ON t.id=p.term_id WHERE labassist_student.team_member(${actor.id}::uuid,p.id) ORDER BY t.starts_on DESC,p.name`;
    const publications = await this.db
      .$queryRaw`SELECT p.id,p.title,p.version_id AS "versionId",p.copy_mode AS "copyMode",p.published_by AS "ownerId",p.revision,p.active,a.full_name AS "ownerName",pr.name AS "projectName",v.data,EXISTS(SELECT 1 FROM labassist_student.projects x WHERE x.id=d.project_id AND x.status IN ('COMPLETED','ARCHIVED')) AS archived FROM labassist_student.circuit_publications p JOIN labassist_student.circuit_documents d ON d.id=p.circuit_id JOIN labassist_student.circuit_versions v ON v.id=p.version_id JOIN labassist_student.accounts a ON a.id=p.published_by LEFT JOIN labassist_student.projects pr ON pr.id=d.project_id WHERE p.active OR p.published_by=${actor.id}::uuid ORDER BY p.published_at DESC LIMIT 200`;
    const requests = await this.db
      .$queryRaw`SELECT r.id,r.publication_id AS "publicationId",r.student_id AS "studentId",r.status,r.revision,a.full_name AS "studentName",p.published_by AS "ownerId",p.title FROM labassist_student.circuit_copy_requests r JOIN labassist_student.circuit_publications p ON p.id=r.publication_id JOIN labassist_student.accounts a ON a.id=r.student_id WHERE r.student_id=${actor.id}::uuid OR p.published_by=${actor.id}::uuid ORDER BY r.created_at DESC`;
    return { actorId: actor.id, circuits, projects, publications, requests };
  }
  async catalog(actor: Actor) {
    this.student(actor);
    return await this.db
      .$queryRaw`SELECT m.id,m.version,m.name,m.definition,COALESCE((SELECT jsonb_agg(jsonb_build_object('name',p.name,'index',p.pin_index,'kind',p.kind,'direction',p.direction,'connector',p.connector,'voltage',p.voltage) ORDER BY p.pin_index) FROM labassist_student.catalog_pins p WHERE p.model_id=m.id AND p.model_version=m.version),'[]'::jsonb) AS pins FROM labassist_student.catalog_models m WHERE m.sealed ORDER BY m.id,m.version DESC`;
  }
  async published(actor: Actor, query: CircuitSearch) {
    this.student(actor);
    const search = query.search ?? "",
      cursor = query.cursor ?? null;
    const rows = await this.db.$queryRaw<
      CircuitPublication[]
    >`SELECT p.id,p.title,p.version_id AS "versionId",p.copy_mode AS "copyMode",p.published_by AS "ownerId",p.revision,p.active,a.full_name AS "ownerName",pr.name AS "projectName",v.data,COALESCE(pr.status IN ('COMPLETED','ARCHIVED'),false) AS archived
    FROM labassist_student.circuit_publications p JOIN labassist_student.circuit_documents d ON d.id=p.circuit_id JOIN labassist_student.circuit_versions v ON v.id=p.version_id JOIN labassist_student.accounts a ON a.id=p.published_by LEFT JOIN labassist_student.projects pr ON pr.id=d.project_id
    WHERE (p.active OR p.published_by=${actor.id}::uuid) AND (strpos(lower(p.title||' '||a.full_name||' '||COALESCE(pr.name,'')),lower(${search}))>0 OR EXISTS(SELECT 1 FROM labassist_student.circuit_version_parts n JOIN labassist_student.catalog_models m ON m.id=n.model_id AND m.version=n.model_version WHERE n.version_id=p.version_id AND strpos(lower(m.name||' '||m.id),lower(${search}))>0))
    AND (${cursor}::uuid IS NULL OR (p.published_at,p.id)<(SELECT c.published_at,c.id FROM labassist_student.circuit_publications c WHERE c.id=${cursor}::uuid AND (c.active OR c.published_by=${actor.id}::uuid))) ORDER BY p.published_at DESC,p.id DESC LIMIT 51`;
    return { items: rows.slice(0, 50), nextCursor: rows.length > 50 ? rows[49]!.id : null };
  }
  async publication(actor: Actor, id: string) {
    this.student(actor);
    const [p] = await this.db.$queryRaw<
      CircuitPublication[]
    >`SELECT p.id,p.title,p.version_id AS "versionId",p.copy_mode AS "copyMode",p.published_by AS "ownerId",p.revision,p.active,a.full_name AS "ownerName",pr.name AS "projectName",v.data,COALESCE(pr.status IN ('COMPLETED','ARCHIVED'),false) AS archived FROM labassist_student.circuit_publications p JOIN labassist_student.circuit_documents d ON d.id=p.circuit_id JOIN labassist_student.circuit_versions v ON v.id=p.version_id JOIN labassist_student.accounts a ON a.id=p.published_by LEFT JOIN labassist_student.projects pr ON pr.id=d.project_id WHERE p.id=${id}::uuid AND (p.active OR p.published_by=${actor.id}::uuid)`;
    if (!p) throw new NotFoundException("Published circuit is unavailable");
    return p;
  }
  async command(actor: Actor, b: CircuitCommand) {
    this.student(actor);
    try {
      return await this.db.$transaction(async (tx) => {
        let hash = "";
        if (b.requestKey) {
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${actor.id + ":" + b.requestKey},0))::text`;
          hash = createHash("sha256").update(stableCircuitCommand(b)).digest("hex");
          const [receipt] = await tx.$queryRaw<
            { command_hash: string; result: unknown }[]
          >`SELECT command_hash,result FROM labassist_student.circuit_mutation_receipts WHERE actor_id=${actor.id}::uuid AND request_key=${b.requestKey}::uuid`;
          if (receipt) {
            if (receipt.command_hash !== hash)
              throw new ConflictException(
                "Request key was already used for different circuit data",
              );
            return receipt.result;
          }
        }
        const result = await this.execute(tx, actor, b);
        if (b.requestKey)
          await tx.$executeRaw`INSERT INTO labassist_student.circuit_mutation_receipts(actor_id,request_key,command_hash,result) VALUES (${actor.id}::uuid,${b.requestKey}::uuid,${hash},${JSON.stringify(result)}::jsonb)`;
        return result;
      }, {maxWait:2000,timeout:10000});
    } catch (e) {
      if(e instanceof HttpException)throw e;
      const message = String(
        (e as { meta?: { message?: string } }).meta?.message ?? (e as Error).message,
      );
      if (/revision conflict|key reused|already decided|sequence conflict/i.test(message))
        throw new ConflictException(
          "Circuit changed or request was already used. Reload and keep your local edits.",
        );
      if (
        /required|denied|not available|approval/i.test(message) &&
        !/arrays|sealed model|connector|endpoint|Invalid|Duplicate/i.test(message)
      )
        throw new ForbiddenException("This circuit action is not permitted.");
      const code=(e as {code?:string;meta?:{code?:string}}).meta?.code??(e as {code?:string}).code;
      if(code&&['P1001','P1002','P2024','P2028','57014','08006'].includes(code))throw new ServiceUnavailableException('Circuit storage is temporarily unavailable. Your edits have not been discarded.');
      if(code&&['P0001','23502','23503','23505','23514','22P02'].includes(code))throw new BadRequestException('Invalid circuit data or unverified catalog pins. Check connections before saving.');
      throw new InternalServerErrorException('Could not complete the circuit operation. Your edits are preserved.');
    }
  }
  private async execute(tx: Prisma.TransactionClient, actor: Actor, b: CircuitCommand) {
    const need = (...keys: (keyof CircuitCommand)[]) => {
      for (const k of keys)
        if (b[k] === undefined || b[k] === null) throw new BadRequestException("Missing " + k);
    };
    if (b.id && ["save", "restore", "rename", "share", "publish", "retire"].includes(b.action)) {
      const [document] = await tx.$queryRaw<
        { retired_at: Date | null }[]
      >`SELECT retired_at FROM labassist_student.circuit_documents WHERE id=${b.id}::uuid AND labassist_student.circuit_readable(${actor.id}::uuid,id) FOR UPDATE`;
      if (document?.retired_at)
        throw new ForbiddenException("Restore the archived folder before editing it");
    }
    if (b.data) b = { ...b, data: await normalizeCircuitInput(tx, b.data) };
    switch (b.action) {
      case "create":
        need("requestKey", "name");
        if (!b.name!.trim()) throw new BadRequestException("Circuit name required");
        {
          const rows = await tx.$queryRaw<
            { id: string }[]
          >`SELECT labassist_student.create_circuit(${actor.id}::uuid,${b.requestKey}::uuid,${b.name},${b.projectId ?? null}::uuid) AS id`;
          if (b.data) {
            const [d] = await tx.$queryRaw<
              { revision: number }[]
            >`SELECT revision FROM labassist_student.circuit_documents WHERE id=${rows[0]!.id}::uuid FOR UPDATE`;
            if (d!.revision === 1)
              await tx.$queryRaw`SELECT labassist_student.save_circuit(${actor.id}::uuid,${rows[0]!.id}::uuid,${d!.revision}::int,${JSON.stringify(b.data)}::jsonb,'Initial design')`;
          }
          return rows;
        }
      case "save":
        need("id", "revision", "data");
        {
          const result =
            await tx.$queryRaw`SELECT labassist_student.save_circuit(${actor.id}::uuid,${b.id}::uuid,${b.revision}::int,${JSON.stringify(b.data)}::jsonb,${b.label ?? "Saved version"}) AS id`;
          if (b.name !== undefined) {
            if (!b.name.trim()) throw new BadRequestException("Circuit name required");
            const [d] = await tx.$queryRaw<
              { name: string; owner_id: string }[]
            >`SELECT name,owner_id FROM labassist_student.circuit_documents WHERE id=${b.id}::uuid`;
            if (d!.name !== b.name) {
              if (d!.owner_id !== actor.id)
                throw new ForbiddenException("Only the owner renames a circuit");
              await tx.$executeRaw`UPDATE labassist_student.circuit_documents SET name=${b.name},updated_by=${actor.id}::uuid WHERE id=${b.id}::uuid`;
            }
          }
          return result;
        }
      case "restore":
        need("id", "revision", "versionId");
        {
          const rows = await tx.$queryRaw<
            { data: Record<string, unknown> }[]
          >`SELECT data FROM labassist_student.circuit_versions WHERE circuit_id=${b.id}::uuid AND id=${b.versionId}::uuid AND labassist_student.circuit_writable(${actor.id}::uuid,circuit_id)`;
          if (!rows[0]) throw new ForbiddenException("Editable circuit version required");
          return tx.$queryRaw`SELECT labassist_student.save_circuit(${actor.id}::uuid,${b.id}::uuid,${b.revision}::int,${JSON.stringify(rows[0].data)}::jsonb,'Restored saved version') AS id`;
        }
      case "retire":
      case "unretire":
        need("id", "revision");
        {
          const rows = await tx.$queryRaw<
            { revision: number }[]
          >`SELECT revision FROM labassist_student.circuit_documents WHERE id=${b.id}::uuid AND owner_id=${actor.id}::uuid AND labassist_student.circuit_writable(${actor.id}::uuid,id) FOR UPDATE`;
          if (!rows[0]) throw new ForbiddenException("Editable circuit owner required");
          if (rows[0].revision !== b.revision)
            throw new ConflictException("Circuit changed. Reload before archiving.");
          return tx.$queryRaw`UPDATE labassist_student.circuit_documents SET retired_at=CASE WHEN ${b.action}='retire' THEN now() ELSE NULL END,updated_by=${actor.id}::uuid WHERE id=${b.id}::uuid RETURNING id`;
        }
      case "rename":
        need("id", "revision", "name");
        if (!b.name!.trim()) throw new BadRequestException("Circuit name required");
        {
          const rows = await tx.$queryRaw<
            { revision: number }[]
          >`SELECT revision FROM labassist_student.circuit_documents WHERE id=${b.id}::uuid AND owner_id=${actor.id}::uuid AND labassist_student.circuit_writable(${actor.id}::uuid,id) FOR UPDATE`;
          if (!rows[0]) throw new ForbiddenException("Editable circuit owner required");
          if (rows[0].revision !== b.revision)
            throw new ConflictException("Circuit changed. Reload before saving.");
          return tx.$queryRaw`UPDATE labassist_student.circuit_documents SET name=${b.name},updated_by=${actor.id}::uuid WHERE id=${b.id}::uuid RETURNING id`;
        }
      case "share":
        need("id", "revision", "enabled");
        return await tx.$queryRaw`SELECT labassist_student.share_circuit_with_team(${actor.id}::uuid,${b.id}::uuid,${b.revision}::int,${b.enabled}::boolean,${b.projectId ?? null}::uuid) AS revision`;
      case "publish":
        need("id", "versionId", "mode", "name");
        if(!b.name!.trim())throw new BadRequestException("Publication title required");
        {
          const rows=await tx.$queryRaw<{id:string}[]>`SELECT labassist_student.publish_circuit(${actor.id}::uuid,${b.id}::uuid,${b.versionId}::uuid,${b.mode},${b.name}) AS id`;
          const [publication]=await tx.$queryRaw<{copy_mode:string;active:boolean}[]>`SELECT copy_mode,active FROM labassist_student.circuit_publications WHERE id=${rows[0]!.id}::uuid FOR UPDATE`;
          if(!publication?.active||publication.copy_mode!==b.mode)throw new ConflictException('This version is already published. Use its publication settings to change access.');return rows;
        }
      case "publication-access":
        need("id", "revision", "mode", "enabled");
        return await tx.$queryRaw`SELECT labassist_student.set_circuit_publication_access(${actor.id}::uuid,${b.id}::uuid,${b.revision}::int,${b.mode},${b.enabled}::boolean) AS revision`;
      case "duplicate": {
        need("id", "requestKey", "name");
        if (!b.name!.trim()) throw new BadRequestException("Circuit name required");
        const [source] = await tx.$queryRaw<
          { id: string; data: Record<string, unknown> }[]
        >`SELECT v.id,v.data FROM labassist_student.circuit_documents d JOIN labassist_student.circuit_versions v ON v.circuit_id=d.id AND v.id=COALESCE(${b.versionId ?? null}::uuid,d.head_version) WHERE d.id=${b.id}::uuid AND labassist_student.circuit_readable(${actor.id}::uuid,d.id)`;
        if (!source) throw new ForbiddenException("Readable source version required");
        const data = await normalizeCircuitInput(tx, source.data);
        const [copy] = await tx.$queryRaw<
          { id: string }[]
        >`SELECT labassist_student.create_circuit(${actor.id}::uuid,${b.requestKey}::uuid,${b.name},NULL) AS id`;
        await tx.$queryRaw`SELECT labassist_student.save_circuit(${actor.id}::uuid,${copy!.id}::uuid,1,${JSON.stringify(data)}::jsonb,'Independent copy')`;
        await tx.$executeRaw`UPDATE labassist_student.circuit_documents SET origin_version=${source.id}::uuid,updated_by=${actor.id}::uuid WHERE id=${copy!.id}::uuid`;
        return [{ id: copy!.id }];
      }
      case "fork":
        need("id", "requestKey");
        return await tx.$queryRaw`SELECT labassist_student.fork_circuit(${actor.id}::uuid,${b.id}::uuid,${b.requestKey}::uuid) AS id`;
      case "request-copy":
        need("id");
        return await tx.$queryRaw`SELECT labassist_student.request_circuit_copy(${actor.id}::uuid,${b.id}::uuid) AS id`;
      case "decide-copy":
        need("id", "revision", "approve");
        return await tx.$queryRaw`SELECT labassist_student.decide_circuit_copy(${actor.id}::uuid,${b.id}::uuid,${b.revision}::int,${b.approve}::boolean) AS revision`;
      default:
        throw new BadRequestException("Unknown circuit action");
    }
  }
}
@ApiTags("Circuits")
@ApiBearerAuth()
@Controller("circuits")
@UseGuards(SessionGuard)
export class CircuitsController {
  constructor(private readonly service: CircuitsService) {}
  @Get("workspace") workspace(@Req() req: { actor: Actor }) {
    return this.service.workspace(req.actor);
  }
  @Get("catalog") catalog(@Req() req: { actor: Actor }) {
    return this.service.catalog(req.actor);
  }
  @Get("publications") published(@Req() req: { actor: Actor }, @Query() query: CircuitSearch) {
    return this.service.published(req.actor, query);
  }
  @Get("publications/:id") publication(
    @Req() req: { actor: Actor },
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.service.publication(req.actor, id);
  }
  @Post("commands") command(@Req() req: { actor: Actor }, @Body() body: CircuitCommand) {
    return this.service.command(req.actor, body);
  }
}
