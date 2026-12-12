import { Throttle } from "@nestjs/throttler";
import { Query } from "@nestjs/common";
import { ReportVersionsQueryDto, RestoreReportWorkspaceDto } from "../dto/report-workspace.dto";
import { ReportChecklistDto } from "../dto/report-workspace.dto";
import { ReportReviewDto, ReportCommentDto } from "../dto/report-workspace.dto";
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { SessionGuard } from "../../auth/guards/session.guard";
import { Actor } from "../../common/security/identity";
import { ReportWorkspacesService } from "../services/report-workspaces.service";
import {
  SaveReportWorkspaceDto,
  SubmitReportWorkspaceDto,
  ReportWindowDto,
  ReopenReportWorkspaceDto,
} from "../dto/report-workspace.dto";
@ApiTags("Final reports and presentations")
@ApiBearerAuth()
@Throttle({ default: { limit: 180, ttl: 60000 } })
@UseGuards(SessionGuard)
@Controller("projects/:projectId/report-workspaces/:kind")
export class ReportWorkspacesController {
  constructor(private readonly reports: ReportWorkspacesService) {}
  @Get() read(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("kind") k: string,
  ) {
    return this.reports.read(r.actor, p, k).then((document) => document ?? {});
  }
  @Get("drafts") drafts(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("kind") k: string,
  ) {
    return this.reports.drafts(r.actor, p, k);
  }
  @Delete("drafts/:versionId") removeDraft(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("kind") k: string,
    @Param("versionId", ParseUUIDPipe) v: string,
  ) {
    return this.reports.removeDraft(r.actor, p, k, v);
  }
  @Get("window") windowState(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("kind") k: string,
  ) {
    return this.reports.windowState(r.actor, p, k);
  }
  @Put() save(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("kind") k: string,
    @Body() body: SaveReportWorkspaceDto,
  ) {
    return this.reports.save(r.actor, p, k, body);
  }
  @Get("versions") versions(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("kind") k: string,
    @Query() input: ReportVersionsQueryDto,
  ) {
    return this.reports.versions(r.actor, p, k, input);
  }
  @Get("versions/:versionId") version(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("kind") k: string,
    @Param("versionId", ParseUUIDPipe) id: string,
  ) {
    return this.reports.version(r.actor, p, k, id);
  }
  @Post("restore") restore(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("kind") k: string,
    @Body() input: RestoreReportWorkspaceDto,
  ) {
    return this.reports.restore(r.actor, p, k, input);
  }
  @Post("submissions") submit(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("kind") k: string,
    @Body() body: SubmitReportWorkspaceDto,
  ) {
    return this.reports.submit(r.actor, p, k, body);
  }
  @Put("window") window(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("kind") k: string,
    @Body() body: ReportWindowDto,
  ) {
    return this.reports.window(r.actor, p, k, body);
  }
  @Post("reopen") reopen(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("kind") k: string,
    @Body() body: ReopenReportWorkspaceDto,
  ) {
    return this.reports.reopen(r.actor, p, k, body);
  }
  @Get("submissions/:submissionId") open(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("kind") k: string,
    @Param("submissionId", ParseUUIDPipe) s: string,
  ) {
    return this.reports.open(r.actor, p, k, s);
  }
  @Put("submissions/:submissionId/checklist") checklist(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("kind") k: string,
    @Param("submissionId", ParseUUIDPipe) id: string,
    @Body() input: ReportChecklistDto,
  ) {
    return this.reports.checklist(r.actor, p, k, id, input);
  }
  @Post("submissions/:submissionId/comments") comment(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("kind") k: string,
    @Param("submissionId", ParseUUIDPipe) id: string,
    @Body() body: ReportCommentDto,
  ) {
    return this.reports.comment(r.actor, p, k, id, body);
  }
  @Post("submissions/:submissionId/feedback") review(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("kind") k: string,
    @Param("submissionId", ParseUUIDPipe) s: string,
    @Body() body: ReportReviewDto,
  ) {
    return this.reports.review(r.actor, p, k, s, body);
  }
}
