import { Body, Controller, Param, ParseUUIDPipe, Post, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { IsString, MaxLength, Matches, IsIn, IsOptional } from "class-validator";
import { Actor } from "../common/security/identity";
import { SessionGuard } from "../auth/guards/session.guard";
import { PurchaseAIService } from "./purchase-ai.service";
export class PurchaseTextDto {
  @ApiProperty() @IsString() @MaxLength(2000) @Matches(/\S/) text!: string;
}
export class PurchaseAudioDto {
  @ApiPropertyOptional({ enum: ["ar", "en"], default: "ar" })
  @IsOptional()
  @IsIn(["ar", "en"])
  language?: "ar" | "en";
  @ApiProperty()
  @IsString()
  @MaxLength(5592408)
  @Matches(/^[A-Za-z0-9+/]+={0,2}$/)
  content!: string;
  @ApiProperty() @IsIn(["webm", "m4a", "mp4", "wav", "mp3", "ogg"]) format!: string;
}
@ApiTags("Purchase assistant")
@ApiBearerAuth()
@UseGuards(SessionGuard)
@Throttle({ default: { limit: 6, ttl: 60000 } })
@Controller("projects/:projectId/purchase-assistant")
export class PurchaseAIController {
  constructor(private ai: PurchaseAIService) {}
  @Post("preview") preview(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) id: string,
    @Body() b: PurchaseTextDto,
  ) {
    return this.ai.preview(r.actor, id, b.text);
  }
  @Post("transcribe") transcribe(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) id: string,
    @Body() b: PurchaseAudioDto,
  ) {
    return this.ai.transcribe(r.actor, id, b.content, b.format, b.language ?? "ar");
  }
}
