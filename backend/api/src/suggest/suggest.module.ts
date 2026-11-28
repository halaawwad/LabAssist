import { Body, Controller, ForbiddenException, Injectable, Module, Post, Req, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import { IsString, MaxLength, MinLength, Matches, IsArray, ArrayMaxSize, IsOptional } from "class-validator";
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
  @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @Matches(/^[a-z0-9_-]{1,100}$/, { each: true }) catalogKeys!: string[];
  @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(200, { each: true }) missingNames!: string[];
}
@Injectable()
export class SuggestService {
  constructor(private readonly db: Database) {}
  async analyze(description: string) {
    const key = process.env.GEMINI_API_KEY?.trim();
    if (!key) throw new ServiceUnavailableException("Project analysis is not configured.");
    const catalog = await this.db.catalog_parts.findMany({ where: { active: true }, select: { key: true, name_en: true, name_ar: true, category_id: true, description: true, typical_supply_voltage: true }, orderBy: { key: "asc" } });
    try {
      const result = await requestAiSuggestions(description, { client: createAiClient(key), apiKey: key, model: process.env.GEMINI_MODEL?.trim() || "gemini-3.1-flash-lite", timeoutMs: 12000 }, catalog);
      const names = new Map(catalog.map(item => [item.key, item]));
      return { ...result, parts: result.parts.map(part => ({ ...part, name: result.language === "ar" ? names.get(part.key)!.name_ar : names.get(part.key)!.name_en })) };
    } catch {
      throw new ServiceUnavailableException("Project analysis is temporarily unavailable. Please try again.");
    }
  }
}
@ApiTags("Project analysis") @ApiBearerAuth() @UseGuards(SessionGuard) @Controller("project-analysis")
export class SuggestController {
  constructor(private readonly service: SuggestService, private readonly prices: PriceEstimateService) {}
  @Post("price-estimates") estimate(@Req() req: { actor: Actor }, @Body() body: PriceEstimateDto) {
    if (req.actor.role !== Role.STUDENT) throw new ForbiddenException("A student session is required.");
    return this.prices.estimate(body.catalogKeys, body.missingNames);
  }
  @Post() analyze(@Req() req: { actor: Actor }, @Body() body: AnalyzeDto) {
    if (req.actor.role !== Role.STUDENT) throw new ForbiddenException("A student session is required.");
    return this.service.analyze(body.description.trim());
  }
}
@Module({ imports: [AuthModule], controllers: [SuggestController], providers: [SuggestService, PriceEstimateService] })
export class SuggestModule {}
