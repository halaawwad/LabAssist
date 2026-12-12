import { PresentationTemplatesController } from "./controllers/presentation-templates.controller";
import { ReportImportService } from "./services/report-import.service";
import { ReportImportController } from "./controllers/report-import.controller";
import { ReportSourceController } from "./controllers/report-source.controller";
import { ReportSourceService } from "./services/report-source.service";
import { ReportWorkspacesController } from "./controllers/report-workspaces.controller";
import { ReportWorkspacesService } from "./services/report-workspaces.service";
import { ReportWorkspacesRepository } from "./repositories/report-workspaces.repository";
import { ReportFilesController } from "./controllers/report-files.controller";
import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { WeeklyReportsController } from "./controllers/weekly-reports.controller";
import { WeeklyReportsService } from "./services/weekly-reports.service";
import { WeeklyReportsRepository } from "./repositories/weekly-reports.repository";
@Module({
  imports: [AuthModule],
  controllers: [
    PresentationTemplatesController,
    ReportImportController,
    ReportSourceController,
    WeeklyReportsController,
    ReportFilesController,
    ReportWorkspacesController,
  ],
  providers: [
    ReportImportService,
    ReportSourceService,
    WeeklyReportsService,
    WeeklyReportsRepository,
    ReportWorkspacesService,
    ReportWorkspacesRepository,
  ],
})
export class ReportsModule {}
