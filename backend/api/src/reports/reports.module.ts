import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { WeeklyReportsController } from "./controllers/weekly-reports.controller";
import { WeeklyReportsService } from "./services/weekly-reports.service";
import { WeeklyReportsRepository } from "./repositories/weekly-reports.repository";
@Module({
  imports: [AuthModule],
  controllers: [WeeklyReportsController],
  providers: [WeeklyReportsService, WeeklyReportsRepository],
})
export class ReportsModule {}
