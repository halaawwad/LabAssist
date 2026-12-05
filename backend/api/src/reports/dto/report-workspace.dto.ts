import { Type } from "class-transformer";
import {
  IsArray,
  ArrayMaxSize,
  ArrayUnique,
  IsIn,
  Matches,
  IsBoolean,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  Max,
  IsISO8601,
} from "class-validator";
export type ReportWorkspaceKind = "FINAL" | "PRESENTATION";
export class SaveReportWorkspaceDto {
  @IsInt() @Min(-1) expectedRevision!: number;
  @IsOptional() @IsBoolean() detachImportedSource?: boolean;
  @IsOptional() @IsString() @Matches(/\S/u) @MaxLength(120) draftName?: string;
  @IsOptional() @IsBoolean() startNew?: boolean;
  @IsObject() content!: Record<string, unknown>;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(128)
  @ArrayUnique()
  @IsUUID("all", { each: true })
  assetIds?: string[];
}
export class SubmitReportWorkspaceDto {
  @IsInt() @Min(0) expectedRevision!: number;
  @IsUUID() requestKey!: string;
  @IsString() @MaxLength(2000) note!: string;
}
export class ReportWindowDto {
  @IsInt() @Min(-1) expectedRevision!: number;
  @IsBoolean() isOpen!: boolean;
  @IsOptional() @IsISO8601() closesAt?: string;
}
export class ReopenReportWorkspaceDto {
  @IsInt() @Min(0) expectedRevision!: number;
}

export class ReportCommentDto {
  @IsUUID() requestKey!: string;
  @IsString() @Matches(/\S/u) @MaxLength(20000) body!: string;
}
export class ReportReviewDto extends ReportCommentDto {
  @IsIn(["REVIEWED", "NEEDS_CHANGES", "APPROVED"]) decision!:
    "REVIEWED" | "NEEDS_CHANGES" | "APPROVED";
}

export class ReportChecklistDto {
  @IsUUID() requestKey!: string;
  @IsOptional() @IsUUID() expectedRunId?: string | null;
  @IsObject() criteria!: Record<string, boolean>;
}

export class ReportVersionsQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit: number = 20;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) before?: number;
}
export class RestoreReportWorkspaceDto {
  @IsInt() @Min(0) expectedRevision!: number;
  @IsUUID() versionId!: string;
}
