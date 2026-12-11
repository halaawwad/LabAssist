import { Body, Controller, Get, Header, Module, NotFoundException, Param, Post, Req, StreamableFile, UseGuards } from "@nestjs/common";
import { IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { AuthModule } from "../auth/auth.module";
import { SessionGuard } from "../auth/guards/session.guard";
import { Actor } from "../common/security/identity";
import { GeneratedCatalogService } from "./generated-catalog.service";
import { GenerationJobsService } from './generation-jobs.service';
import { assetBytes } from "../component-assets/asset-catalog";
class ResolveComponentDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsOptional() @IsString() @Matches(/^[a-f0-9]{64}$/) evidenceSnapshotId?: string;
}
@ApiTags("Catalog")
@ApiBearerAuth()
@UseGuards(SessionGuard)
@Controller("catalog")
export class GeneratedCatalogController {
  constructor(private readonly service: GeneratedCatalogService, private readonly jobs:GenerationJobsService) {}
  @Post('generation-jobs') enqueue(@Req() req:{actor:Actor},@Body() body:ResolveComponentDto) { return this.jobs.enqueue(req.actor,body.name,body.evidenceSnapshotId); }
  @Get('generation-jobs/:id') job(@Req() req:{actor:Actor},@Param('id') id:string) { return this.jobs.get(req.actor,id); }
  @Post("resolve") resolve(@Req() req: { actor: Actor }, @Body() body: ResolveComponentDto) {
    return this.service.resolve(req.actor, body.name, body.evidenceSnapshotId);
  }
  @Post("evidence") prepareEvidence(@Req() req: { actor: Actor }, @Body() body: ResolveComponentDto) {
    return this.service.prepareEvidence(req.actor, body.name);
  }
  @Get("evidence/:id") evidence(@Req() req: { actor: Actor }, @Param("id") id: string) {
    return this.service.reviewEvidence(req.actor, id);
  }
  /**
   * A curated, licence-checked component model (GLB), addressed by its SHA-256. Only
   * files listed in the asset manifest whose checksum matches are served; there is no
   * path or URL input, so nothing outside the asset directory can be reached.
   */
  @Get("assets/:file")
  @Header("Content-Type", "model/gltf-binary")
  @Header("Cache-Control", "private, max-age=31536000, immutable")
  asset(@Param("file") file: string) {
    const match = /^([0-9a-f]{64})\.glb$/.exec(file);
    const bytes = match ? assetBytes(match[1]!) : null;
    if (!bytes) throw new NotFoundException("Component model not found.");
    return new StreamableFile(bytes);
  }
}
@Module({
  imports: [AuthModule],
  controllers: [GeneratedCatalogController],
  providers: [GeneratedCatalogService,GenerationJobsService],
})
export class GeneratedCatalogModule {}
