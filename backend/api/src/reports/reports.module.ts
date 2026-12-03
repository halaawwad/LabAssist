import { ReportFilesController } from "./controllers/report-files.controller";
import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { WeeklyReportsController } from "./controllers/weekly-reports.controller";
import { WeeklyReportsService } from "./services/weekly-reports.service";
import { WeeklyReportsRepository } from "./repositories/weekly-reports.repository";
@Module({
  imports: [AuthModule],
  controllers: [WeeklyReportsController, ReportFilesController],
  providers: [WeeklyReportsService, WeeklyReportsRepository],
})
export class ReportsModule {}
