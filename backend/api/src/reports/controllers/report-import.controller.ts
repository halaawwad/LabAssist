import { Throttle } from "@nestjs/throttler";
import {
  Controller,
  Post,
  Param,
  ParseUUIDPipe,
  Req,
  Body,
  UploadedFile,
  UseInterceptors,
  UseGuards,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { SessionGuard } from "../../auth/guards/session.guard";
import { Actor } from "../../common/security/identity";
import { ReportImportService } from "../services/report-import.service";
@Throttle({ default: { limit: 10, ttl: 60000 } })
@UseGuards(SessionGuard)
@Controller("projects/:projectId/report-imports")
export class ReportImportController {
  constructor(private imports: ReportImportService) {}
  @Post(":kind")
  @UseInterceptors(
    FileInterceptor("file", { limits: { fileSize: 100000000, files: 1, fields: 1 } }),
  )
  upload(
    @Req() r: { actor: Actor },
    @Param("projectId", ParseUUIDPipe) p: string,
    @Param("kind") k: string,
    @UploadedFile() file: any,
    @Body("expectedRevision") revision: string,
  ) {
    return this.imports.upload(r.actor, p, k, file, Number(revision));
  }
}
