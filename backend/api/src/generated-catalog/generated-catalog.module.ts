import { Body, Controller, Module, Post, Req, UseGuards } from "@nestjs/common";
import { IsString, MaxLength, MinLength } from "class-validator";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { AuthModule } from "../auth/auth.module";
import { SessionGuard } from "../auth/guards/session.guard";
import { Actor } from "../common/security/identity";
import { GeneratedCatalogService } from "./generated-catalog.service";
class ResolveComponentDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
}
@ApiTags("Catalog")
@ApiBearerAuth()
@UseGuards(SessionGuard)
@Controller("catalog")
export class GeneratedCatalogController {
  constructor(private readonly service: GeneratedCatalogService) {}
  @Post("resolve") resolve(@Req() req: { actor: Actor }, @Body() body: ResolveComponentDto) {
    return this.service.resolve(req.actor, body.name);
  }
}
@Module({
  imports: [AuthModule],
  controllers: [GeneratedCatalogController],
  providers: [GeneratedCatalogService],
})
export class GeneratedCatalogModule {}
