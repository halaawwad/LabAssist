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
import {
  configuredGeminiModel,
  createAiClient,
  requestAiSuggestions,
  requestIdentityCorrection,
  type StructuredCall,
} from "./aiEngine";
import {
  mergeMissing,
  validateCorrection,
  type MissingSuggestion,
  type RecommendationDetail,
  type RejectedSuggestion,
  type ValidatedSuggestions,
} from "./validate";
import { MAX_SUGGESTED_QUANTITY } from "./types";
import { findCatalogIdentityMatches } from "../generated-catalog/catalog-identity";

/** Time limits that keep analysis inside its database transaction (see analyzeProject). */
const ANALYSIS_TIMEOUT_MS = 15000;
const CORRECTION_TIMEOUT_MS = 12000;
/** No correction request is started after this much time has passed. */
const CORRECTION_START_LIMIT_MS = 20000;

/** Readable explanations for recommendations that stayed generic after correction. */
const UNRESOLVED_REASON: Record<string, string> = {
  generic: "No exact commercial model could be determined for this need.",
  placeholder: "The suggested model number was a placeholder, not a real part.",
  "missing-identity": "No exact commercial model could be determined for this need.",
  "missing-specifications": "The exact model could not be described with its essential specifications.",
  "passive-not-a-passive": "This component needs an exact model number.",
  "passive-missing-value": "The passive part needs its value, rating and package.",
  "passive-missing-rating": "The passive part needs its rating or package.",
};

/** Where an exact recommendation stands in the centralized catalog. */
export type CatalogStatus = "CATALOG" | "GENERATED" | "NOT_IN_CATALOG" | "AMBIGUOUS" | "UNCHECKED";
export interface Recommendation extends RecommendationDetail {
  catalog: { status: CatalogStatus; key: string | null };
  /** Generation never starts during analysis; only the student's Generate request starts it. */
  generation: "NOT_NEEDED" | "AVAILABLE_ON_REQUEST";
}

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
    }, {timeout:45000,maxWait:30000});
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
    const call: StructuredCall = {
      client: createAiClient(key),
      apiKey: key,
      model: configuredGeminiModel(),
      timeoutMs: ANALYSIS_TIMEOUT_MS,
    };
    const started = Date.now();
    let result: ValidatedSuggestions;
    try {
      result = await requestAiSuggestions(description, call, catalog);
    } catch {
      throw new ServiceUnavailableException(
        "Project analysis is temporarily unavailable. Please try again.",
      );
    }
    let { missing, details } = result;
    let unresolved: RejectedSuggestion[] = result.rejected;
    let corrected = 0;
    // One bounded correction for generic or invalid identities. A failure keeps the
    // valid recommendations; the rejected ones are reported, never shown as exact.
    if (unresolved.length && Date.now() - started < CORRECTION_START_LIMIT_MS) {
      try {
        const rejected = unresolved;
        const correction = await requestIdentityCorrection(
          description,
          rejected.map(({ name, identity, rule }) => ({ name, identity, rule })),
          { ...call, timeoutMs: CORRECTION_TIMEOUT_MS },
          (raw) => validateCorrection(raw, rejected),
        );
        ({ missing, details } = mergeMissing([
          ...missing.map((item, index) => ({ item, detail: details[index]! })),
          ...correction.accepted,
        ]));
        corrected = correction.accepted.length;
        unresolved = correction.unresolved;
      } catch {
        // The unresolved list below explains what could not be made exact.
      }
    }
    const names = new Map(catalog.map((item) => [item.key, item]));
    const nameFor = (item: { name_en: string; name_ar: string }) =>
      result.language === "ar" ? item.name_ar : item.name_en;
    const parts: (ValidatedSuggestions["parts"][number] & { name: string; identity?: string })[] =
      result.parts.map((part) => ({ ...part, name: nameFor(names.get(part.key)!) }));
    const remaining: MissingSuggestion[] = [];
    const recommendations: Recommendation[] = [];
    for (const [index, item] of missing.entries()) {
      const detail = details[index]!;
      let matches: Awaited<ReturnType<typeof findCatalogIdentityMatches>> | null;
      try {
        matches = await findCatalogIdentityMatches(this.db, item.identity);
      } catch {
        matches = null;
      }
      const match = matches?.length === 1 ? matches[0]! : null;
      if (match) {
        // Reuse the stored catalog component; nothing is discovered or generated.
        const existing = parts.find((part) => part.key === match.key);
        if (existing) existing.quantity = Math.min(MAX_SUGGESTED_QUANTITY, existing.quantity + item.quantity);
        else
          parts.push({
            key: match.key,
            name: result.language === "ar" ? match.nameAr : match.nameEn,
            identity: item.identity,
            quantity: item.quantity,
            role: item.role,
            reason: item.reason,
          });
      } else remaining.push(item);
      recommendations.push({
        ...detail,
        catalog: {
          status: match
            ? match.key.startsWith("generated-")
              ? "GENERATED"
              : "CATALOG"
            : matches === null
              ? "UNCHECKED"
              : matches.length > 1
                ? "AMBIGUOUS"
                : "NOT_IN_CATALOG",
          key: match?.key ?? null,
        },
        generation: match ? "NOT_NEEDED" : "AVAILABLE_ON_REQUEST",
      });
    }
    return {
      language: result.language,
      summary: result.summary,
      parts,
      missing: remaining,
      dropped: result.dropped + unresolved.length,
      // Additive fields: older clients ignore them, and the item shapes above are unchanged.
      recommendations,
      corrected,
      unresolved: unresolved.map((item) => ({
        name: item.name,
        identity: item.identity || null,
        reason: UNRESOLVED_REASON[item.rule] ?? "No exact commercial model could be determined for this need.",
      })),
    };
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
