import {
  Body,
  BadRequestException,
  Get,
  Param,
  ParseUUIDPipe,
  NotFoundException,
  Query,
  Controller,
  ForbiddenException,
  Injectable,
  Module,
  Post,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import {
  IsString,
  MaxLength,
  MinLength,
  Matches,
  IsArray,
  ArrayMaxSize,
  IsOptional,
  IsUUID,
} from "class-validator";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { AuthModule } from "../auth/auth.module";
import { SessionGuard } from "../auth/guards/session.guard";
import { Actor, Role } from "../common/security/identity";
import { Database } from "../database/database.service";
import { PriceEstimateService } from "./price-estimate.service";
import { createAiClient, requestAiSuggestions } from "./aiEngine";

export class AnalyzeDto {
  @IsString() @MinLength(1) @MaxLength(2000) @Matches(/\S/) description!: string;
}
export class PriceEstimateDto {
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @Matches(/^[a-z0-9_-]{1,100}$/, { each: true })
  catalogKeys!: string[];
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  missingNames!: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsUUID("4", { each: true }) variantIds?: string[];
}
@Injectable()
export class SuggestService {
  constructor(private readonly db: Database) {}
  async analyzeProject(actor: Actor, projectId: string, description: string) {
    if (actor.role !== Role.STUDENT) throw new ForbiddenException("A student session is required.");
    const original = description.trim();
    return this.db.$transaction(async tx => {
      const members = await tx.$queryRaw<{read_only:boolean}[]>`SELECT (p.status IN ('COMPLETED','ARCHIVED') OR t.starts_on>(now() AT TIME ZONE 'Asia/Hebron')::date OR (t.ends_on<(now() AT TIME ZONE 'Asia/Hebron')::date AND (e.incomplete_until IS NULL OR e.incomplete_until<now()))) AS read_only FROM labassist_student.project_students m JOIN labassist_student.projects p ON p.id=m.project_id JOIN labassist_student.academic_terms t ON t.id=p.term_id JOIN labassist_student.student_enrollments e ON e.student_id=m.student_id AND e.term_id=m.term_id WHERE m.project_id=${projectId}::uuid AND m.student_id=${actor.id}::uuid AND m.left_at IS NULL FOR SHARE OF m`;
      if (!members.length) throw new NotFoundException("Project workspace not found.");
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'project-analysis:' + projectId},0))`;
      const existing = await tx.$queryRaw<any[]>`SELECT id,title,original_description AS description,snapshot,created_at AS "createdAt" FROM labassist_student.project_ai_analyses WHERE project_id=${projectId}::uuid AND active`;
      if (existing[0]?.description.trim() === original) return { ...existing[0], reused: true };
      if (members[0].read_only) throw new ForbiddenException("This project is read-only.");
      const result = await this.analyze(original);
      const snapshot = JSON.stringify({result, data:{}, estimates:{}});
      const title = original.split(/\s+/u).slice(0,10).join(" ").slice(0,100);
      const rows = await tx.$queryRaw<any[]>`INSERT INTO labassist_student.project_ai_analyses(project_id,created_by,title,original_description,original_snapshot,snapshot) VALUES(${projectId}::uuid,${actor.id}::uuid,${title},${original},${snapshot}::jsonb,${snapshot}::jsonb) ON CONFLICT (project_id) WHERE active DO UPDATE SET title=EXCLUDED.title,original_description=EXCLUDED.original_description,original_snapshot=EXCLUDED.original_snapshot,snapshot=EXCLUDED.snapshot,updated_at=now() RETURNING id,title,original_description AS description,snapshot,created_at AS "createdAt"`;
      return {...rows[0], reused:false};
    }, {timeout:30000,maxWait:30000});
  }
  async analyze(description: string) {
    const key = process.env.GEMINI_API_KEY?.trim();
    if (!key) throw new ServiceUnavailableException("Project analysis is not configured.");
    const catalog = await this.db.catalog_parts.findMany({
      where: { active: true },
      select: {
        key: true,
        name_en: true,
        name_ar: true,
        category_id: true,
        description: true,
        typical_supply_voltage: true,
      },
      orderBy: { key: "asc" },
    });
    try {
      const result = await requestAiSuggestions(
        description,
        {
          client: createAiClient(key),
          apiKey: key,
          model: process.env.GEMINI_MODEL?.trim() || "gemini-3.1-flash-lite",
          timeoutMs: 12000,
        },
        catalog,
      );
      const names = new Map(catalog.map((item) => [item.key, item]));
      return {
        ...result,
        parts: result.parts.map((part) => ({
          ...part,
          name:
            result.language === "ar" ? names.get(part.key)!.name_ar : names.get(part.key)!.name_en,
        })),
      };
    } catch {
      throw new ServiceUnavailableException(
        "Project analysis is temporarily unavailable. Please try again.",
      );
    }
  }
}
@ApiTags("Project analysis")
@ApiBearerAuth()
@UseGuards(SessionGuard)
@Controller("project-analysis")
export class SuggestController {
  constructor(
    private readonly service: SuggestService,
    private readonly prices: PriceEstimateService,
  ) {}
  @Get("price-estimates/stored") storedEstimate(@Req() req: { actor: Actor }, @Query("identity") identity: string) {
    if (req.actor.role !== Role.STUDENT) throw new ForbiddenException("A student session is required.");
    if (typeof identity !== "string" || !/^(catalog:[a-z0-9_-]{1,100}|variant:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.test(identity)) throw new BadRequestException("Invalid estimate identity.");
    return this.prices.stored(identity);
  }
  @Post("price-estimates") estimate(@Req() req: { actor: Actor }, @Body() body: PriceEstimateDto) {
    if (req.actor.role !== Role.STUDENT)
      throw new ForbiddenException("A student session is required.");
    return this.prices.estimate(body.catalogKeys, body.missingNames, body.variantIds);
  }
  @Post("projects/:id") analyzeProject(@Req() req: {actor: Actor}, @Param("id", ParseUUIDPipe) id: string, @Body() body: AnalyzeDto) {
    return this.service.analyzeProject(req.actor, id, body.description);
  }
  @Post() analyze(@Req() req: { actor: Actor }, @Body() body: AnalyzeDto) {
    if (req.actor.role !== Role.STUDENT)
      throw new ForbiddenException("A student session is required.");
    return this.service.analyze(body.description.trim());
  }
}
@Module({
  imports: [AuthModule],
  controllers: [SuggestController],
  providers: [SuggestService, PriceEstimateService],
})
export class SuggestModule {}
