import { Type } from "class-transformer";
import {
  IsBoolean,
  IsDefined,
  IsInt,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { ApiProperty } from "@nestjs/swagger";
export class WeeklyContentDto {
  @ApiProperty() @IsString() @MaxLength(20000) work!: string;
  @ApiProperty() @IsInt() @Min(0) @Max(100) progress!: number;
  @ApiProperty() @IsString() @MaxLength(20000) progressNote!: string;
  @ApiProperty() @IsString() @MaxLength(20000) tasks!: string;
  @ApiProperty() @IsBoolean() hasDelays!: boolean;
  @ApiProperty() @IsString() @MaxLength(20000) delayReason!: string;
  @ApiProperty() @IsString() @MaxLength(20000) delayAction!: string;
  @ApiProperty() @IsString() @MaxLength(20000) problems!: string;
  @ApiProperty() @IsString() @MaxLength(20000) plan!: string;
}
export class CreateWeeklyDraftDto {
  @ApiProperty() @IsUUID() periodId!: string;
  @ApiProperty({ type: WeeklyContentDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => WeeklyContentDto)
  content!: WeeklyContentDto;
}
export class SaveWeeklyDraftDto {
  @ApiProperty() @IsInt() @Min(0) expectedRevision!: number;
  @ApiProperty({ type: WeeklyContentDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => WeeklyContentDto)
  content!: WeeklyContentDto;
}
import { IsIn, Matches } from "class-validator";
export class SubmitWeeklyDto {
  @ApiProperty() @IsInt() @Min(0) expectedRevision!: number;
  @ApiProperty() @IsUUID() requestKey!: string;
  @ApiProperty() @IsString() @MaxLength(2000) note!: string;
}
export class ReviseWeeklyDto {
  @ApiProperty() @IsInt() @Min(0) expectedRevision!: number;
  @ApiProperty() @IsBoolean() withdraw!: boolean;
}
export class ReviewWeeklyDto {
  @ApiProperty() @IsUUID() requestKey!: string;
  @ApiProperty() @IsString() @Matches(/\S/u) @MaxLength(20000) body!: string;
  @ApiProperty({ enum: ["REVIEWED", "NEEDS_CHANGES"] })
  @IsIn(["REVIEWED", "NEEDS_CHANGES"])
  decision!: "REVIEWED" | "NEEDS_CHANGES";
}
