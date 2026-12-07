import { Controller, Query, Get, Post, Param, ParseUUIDPipe, Req, UseGuards } from "@nestjs/common";
import { SessionGuard } from "../../auth/guards/session.guard";
import { Actor } from "../../common/security/identity";
import { ReportSourceService } from "../services/report-source.service";
@UseGuards(SessionGuard)
@Controller("projects/:projectId/report-sources")
export class ReportSourceController {
  constructor(private reports: ReportSourceService) {}
  @Get("analysis") analysis(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Query("kind") kind?: string,
  ) {
    return this.reports.analysis(r.actor, p, kind ?? "FINAL");
  }
  @Get("review") review(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Query("kind") kind?: string,
  ) {
    return kind ? this.reports.review(r.actor, p, kind) : this.reports.review(r.actor, p);
  }
  @Post("review") run(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Query("kind") kind?: string,
  ) {
    return kind ? this.reports.run(r.actor, p, kind) : this.reports.run(r.actor, p);
  }
  @Get(":kind/sections") sections(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("kind") k: string,
  ) {
    return this.reports.sections(r.actor, p, k);
  }
  @Get(":kind") original(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("kind") k: string,
  ) {
    return this.reports.original(r.actor, p, k);
  }
}
