import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { ArrayMaxSize, Equals, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsNumber, IsObject, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateIf } from "class-validator";
import { CATEGORIES } from "./plan-rules";
import type { LearningFocus, PlanTaskCategory, PlanTaskStatus, SemesterType } from "../../../../shared/contracts/learning-hub";

export const FOCUS_VALUES: LearningFocus[] = ["HARDWARE", "EMBEDDED", "HARDWARE_EMBEDDED"];
const DATE = /^\d{4}-\d{2}-\d{2}$/u;

export class SemesterSettingDto {
  @ApiProperty({ enum: ["REGULAR", "SUMMER"] })
  @IsIn(["REGULAR", "SUMMER"])
  semesterType!: SemesterType;

  @ApiProperty({ example: "2027-02-01" })
  @Matches(DATE)
  @IsISO8601({ strict: true })
  startsOn!: string;

  @ApiProperty({ example: "2027-05-31" })
  @Matches(DATE)
  @IsISO8601({ strict: true })
  endsOn!: string;
}

export class CreateWorkspaceDto {
  @ApiProperty() @IsUUID() projectId!: string;

  @ApiProperty() @IsString() @Matches(/\S/u) @MaxLength(120) title!: string;

  @ApiProperty({ enum: FOCUS_VALUES }) @IsIn(FOCUS_VALUES) focus!: LearningFocus;

  @ApiPropertyOptional() @IsOptional() @IsUUID() analysisId?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(4000) coreIdea?: string;
}

export class UpdateWorkspaceDto {
  @ApiPropertyOptional() @IsOptional() @IsISO8601({ strict: true }) expectedUpdatedAt?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(/\S/u) @MaxLength(120) title?: string;

  @ApiPropertyOptional({ enum: FOCUS_VALUES }) @IsOptional() @IsIn(FOCUS_VALUES) focus?: LearningFocus;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(4000) coreIdea?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(8000) implementationNotes?: string;
}

export class AdoptProjectDto {
  @ApiProperty() @IsUUID() analysisId!: string;
}

export class InviteMemberDto {
  @ApiProperty() @IsUUID() accountId!: string;
}

const TASK_KEY = /^T\d{1,3}$/u;
export class RevisionDto {
  @ApiProperty() @IsInt() @Min(0) expectedRevision!: number;
}
export class GeneratePlanDto {
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) expectedRevision?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) instructions?: string;
}
export class DiscussPlanDto extends RevisionDto {
  @ApiProperty() @IsString() @Matches(/\S/u) @MaxLength(2000) message!: string;
}
export class ApprovePlanDto extends RevisionDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) replaceToken?: string;
}
export class UpdateDraftDto extends RevisionDto {
  @ApiProperty() @IsString() @MaxLength(4000) summary!: string;
}
export class PlanTaskDto extends RevisionDto {
  @ApiProperty() @IsInt() @Min(1) @Max(60) week!: number;
  @ApiProperty() @IsString() @Matches(/\S/u) @MaxLength(200) title!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @ApiProperty({ enum: CATEGORIES }) @IsIn(CATEGORIES) category!: PlanTaskCategory;
  @ApiPropertyOptional() @IsOptional() @IsArray() @ArrayMaxSize(20) @Matches(TASK_KEY, { each: true }) dependsOn?: string[];
  @ApiPropertyOptional() @IsOptional() @ValidateIf((_, v) => v !== null) @IsNumber() @Min(0.5) @Max(80) estimatedHours?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) learningFocus?: string;
}
export class UpdatePlanTaskDto extends RevisionDto {
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(60) week?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(/\S/u) @MaxLength(200) title?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @ApiPropertyOptional({ enum: CATEGORIES }) @IsOptional() @IsIn(CATEGORIES) category?: PlanTaskCategory;
  @ApiPropertyOptional() @IsOptional() @IsArray() @ArrayMaxSize(20) @Matches(TASK_KEY, { each: true }) dependsOn?: string[];
  @ApiPropertyOptional() @IsOptional() @ValidateIf((_, v) => v !== null) @IsNumber() @Min(0.5) @Max(80) estimatedHours?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) learningFocus?: string;
}
export class TaskStatusDto {
  @ApiProperty({ enum: ["TODO", "IN_PROGRESS", "DONE"] }) @IsIn(["TODO", "IN_PROGRESS", "DONE"]) status!: PlanTaskStatus;
  @ApiPropertyOptional({ enum: ["TODO", "IN_PROGRESS", "DONE"] }) @IsOptional() @IsIn(["TODO", "IN_PROGRESS", "DONE"]) expectedStatus?: PlanTaskStatus;
}
export class SupervisionQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() projectId?: string;
}

export class MentorListDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) q?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() taskId?: string;
}
export class CreateConversationDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) title?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() taskId?: string;
}
export class MentorMessageDto {
  @ApiPropertyOptional({description:"Explicit unsaved circuit attachment,validated and reanalyzed by server"}) @IsOptional() @IsObject() circuit?:import("../../../../shared/contracts/learning-hub").MentorCircuitInput;
  @ApiProperty() @IsString() @Matches(/^[A-Za-z0-9_-]{8,64}$/) clientKey!: string;
  @ApiProperty() @IsString() @Matches(/\S/u) @MaxLength(8000) body!: string;
  @ApiProperty({ enum: ["CHAT", "TROUBLESHOOT"] }) @IsIn(["CHAT", "TROUBLESHOOT"]) mode!: "CHAT" | "TROUBLESHOOT";
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20000) code?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20000) serialLog?: string;
  @ApiPropertyOptional({ description: "Up to 3 PNG/JPEG/WebP photos as base64" }) @IsOptional() @IsArray() @ArrayMaxSize(3) images?: { name: string; dataBase64: string }[];
}
export class ShareConversationDto {
  @ApiProperty() @IsBoolean() @Equals(true) confirmHistoryVisible!: boolean;
  @ApiProperty() @IsInt() @Min(0) expectedMessageCount!: number;
}
export class CreateNoteDto {
  @ApiProperty() @IsUUID() messageId!: string;
  @ApiProperty() @IsString() @Matches(/\S/u) @MaxLength(8000) excerpt!: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() shared?: boolean;
}
export class NoteSearchDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) q?: string;
}
/**
 * Reviewer-only AI review request. There is deliberately no free-text instruction field: unknown properties
 * (e.g. "instructions", "rewrite") are rejected by the global whitelist pipe, so the request cannot ask for generation.
 */
export class DocumentReviewDto {
  @ApiProperty({ description: "Revision of the saved draft shown in the editor" }) @IsInt() @Min(0) expectedRevision!: number;
  @ApiPropertyOptional({ description: "Slide layout as drawn by the editor (presentations only); checked against the saved deck" })
  @IsOptional() @IsArray() @ArrayMaxSize(120) scenes?: unknown[];
  @ApiPropertyOptional({ enum: ["en", "ar"] }) @IsOptional() @IsIn(["en", "ar"]) language?: "en" | "ar";
}
