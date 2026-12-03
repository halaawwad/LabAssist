import { SubmitWeeklyDto, ReviseWeeklyDto, ReviewWeeklyDto } from "../dto/weekly-report.dto";
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { SessionGuard } from "../../auth/guards/session.guard";
import { Actor } from "../../common/security/identity";
import { WeeklyReportsService } from "../services/weekly-reports.service";
import { CreateWeeklyDraftDto, SaveWeeklyDraftDto } from "../dto/weekly-report.dto";
@ApiTags("Weekly reports")
@ApiBearerAuth()
@UseGuards(SessionGuard)
@Controller("projects/:projectId/weekly-reports")
export class WeeklyReportsController {
  constructor(private readonly reports: WeeklyReportsService) {}
  @Get()
  @ApiOperation({
    summary:
      "List team drafts or assigned-project submission metadata; supervisor drafts remain private",
  })
  list(@Req() r: { actor: Actor }, @Param("projectId", ParseUUIDPipe) p: string) {
    return this.reports.list(r.actor, p);
  }
  @Get(":documentId") read(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("documentId", ParseUUIDPipe) d: string,
  ) {
    return this.reports.read(r.actor, p, d);
  }
  @Post()
  @ApiOperation({ summary: "Create the shared weekly draft once for a team and reporting period" })
  create(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Body() body: CreateWeeklyDraftDto,
  ) {
    return this.reports.create(r.actor, p, body);
  }
  @Patch(":documentId") save(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("documentId", ParseUUIDPipe) d: string,
    @Body() body: SaveWeeklyDraftDto,
  ) {
    return this.reports.save(r.actor, p, d, body);
  }
  @Post(":documentId/submissions") submit(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("documentId", ParseUUIDPipe) d: string,
    @Body() body: SubmitWeeklyDto,
  ) {
    return this.reports.submit(r.actor, p, d, body);
  }
  @Get(":documentId/submissions/:submissionId") open(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("documentId", ParseUUIDPipe) d: string,
    @Param("submissionId", ParseUUIDPipe) s: string,
  ) {
    return this.reports.open(r.actor, p, d, s);
  }
  @Post(":documentId/submissions/:submissionId/revise") revise(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("documentId", ParseUUIDPipe) d: string,
    @Param("submissionId", ParseUUIDPipe) s: string,
    @Body() body: ReviseWeeklyDto,
  ) {
    return this.reports.revise(r.actor, p, d, s, body);
  }
  @Post(":documentId/submissions/:submissionId/feedback") review(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("documentId", ParseUUIDPipe) d: string,
    @Param("submissionId", ParseUUIDPipe) s: string,
    @Body() body: ReviewWeeklyDto,
  ) {
    return this.reports.review(r.actor, p, d, s, body);
  }
}
