import { Body, Controller, Get, Module, Post, Query, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { IsIn, IsInt, IsUUID, Matches, Min } from "class-validator";
import { AuthModule } from "../auth/auth.module";
import { SessionGuard } from "../auth/guards/session.guard";
import { Actor } from "../common/security/identity";
import { PersonalAttendanceService } from "./personal-attendance.service";
import { ManagerAttendanceService } from "./manager-attendance.service";
import { SupervisorAttendanceService } from "./supervisor-attendance.service";

class AttendanceDateDto {
  @IsUUID() termId!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) day!: string;
}
class SaveAttendanceDto extends AttendanceDateDto {
  @IsUUID() studentId!: string;
  @IsInt() @Min(-1) expectedRevision!: number;
  @IsIn(["PRESENT", "ABSENT"]) status!: "PRESENT" | "ABSENT";
}
class AttendanceHistoryDto {
  @IsUUID() termId!: string;
  @IsUUID() studentId!: string;
}
class ConfirmAttendanceDto extends AttendanceDateDto {
  @IsInt() @Min(0) expectedRevision!: number;
  @IsUUID() requestId!: string;
}

@ApiTags("Workshop attendance")
@ApiBearerAuth()
@UseGuards(SessionGuard)
@Controller("workshop-attendance")
export class WorkshopAttendanceController {
  constructor(private readonly attendance: PersonalAttendanceService, private readonly manager: ManagerAttendanceService, private readonly supervisor: SupervisorAttendanceService) {}
  @Get("supervised")
  supervised(@Req() req: { actor: Actor }) { return this.supervisor.read(req.actor); }
  @Get("unresolved")
  unresolved(@Req() req: { actor: Actor }) { return this.supervisor.unresolved(req.actor); }
  @Get("mine")
  mine(@Req() req: { actor: Actor }) { return this.attendance.read(req.actor); }
  @Get("notifications")
  notifications(@Req() req: { actor: Actor }) { return this.attendance.notices(req.actor); }
  @Get("terms")
  terms(@Req() req: { actor: Actor }) { return this.manager.terms(req.actor); }
  @Get("day")
  day(@Req() req: { actor: Actor }, @Query() query: AttendanceDateDto) { return this.manager.day(req.actor, query.termId, query.day); }
  @Get("history")
  history(@Req() req: { actor: Actor }, @Query() query: AttendanceHistoryDto) { return this.manager.history(req.actor, query.termId, query.studentId); }
  @Post("record")
  record(@Req() req: { actor: Actor }, @Body() input: SaveAttendanceDto) { return this.manager.save(req.actor, input.termId, input.day, input.studentId, input.expectedRevision, input.status); }
  @Post("confirm")
  confirm(@Req() req: { actor: Actor }, @Body() input: ConfirmAttendanceDto) { return this.manager.confirm(req.actor, input.termId, input.day, input.expectedRevision, input.requestId); }
}

@Module({ imports: [AuthModule], controllers: [WorkshopAttendanceController], providers: [PersonalAttendanceService, ManagerAttendanceService, SupervisorAttendanceService] })
export class WorkshopAttendanceModule {}
