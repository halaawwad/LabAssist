import { WorkshopActivityModule } from './notifications/workshop-activity';
import { ProjectReportThrottleGuard } from "./common/guards/project-report-throttle.guard";
import { StaffMessagesModule } from "./communication/staff-messages.controller";
import { CommunicationDirectoryModule } from "./communication/communication-directory.module";
import { AdvancedMessagesModule } from "./communication/advanced-messages.module";
import { CommunicationFilesModule } from "./communication/communication-files.module";
import { ReportsModule } from "./reports/reports.module";
import { ProjectFinanceModule } from "./project-finance/project-finance.module";
import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerModule } from "@nestjs/throttler";
import { DatabaseModule } from "./database/database.module";
import { AuthModule } from "./auth/auth.module";
import { AccountsModule } from "./accounts/accounts.module";
import { MarketModule } from "./market.controllers";
import { ProjectWorkModule } from "./project-work/project-work.module";
import { SuggestModule } from "./suggest/suggest.module";
import { HealthController } from "./health/health.controller";
import { WorkshopAttendanceModule } from "./workshop-attendance/workshop-attendance.module";
import { NotificationsModule } from "./notifications/notifications.module";
import { WorkshopTablesModule } from "./workshop-tables/workshop-tables.module";
import { WorkshopAnnouncementsModule } from "./notifications/workshop-announcements";
import { WorkshopEquipmentModule } from "./workshop-equipment/workshop-equipment.module";
import { MessagesModule } from "./messages/messages.module";
import { MeetingsModule } from "./meetings/meetings.module";
import { GeneratedCatalogModule } from "./generated-catalog/generated-catalog.module";
import { LearningHubModule } from "./learning-hub/learning-hub.module";
@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    AccountsModule,
    MarketModule,
    ProjectWorkModule,
    ReportsModule,
    StaffMessagesModule,
    CommunicationDirectoryModule,
    AdvancedMessagesModule,
    CommunicationFilesModule,
    SuggestModule,
    GeneratedCatalogModule,
    ProjectFinanceModule,
    WorkshopAttendanceModule,
    NotificationsModule,
    WorkshopActivityModule,
    WorkshopTablesModule,
    WorkshopAnnouncementsModule,
    WorkshopEquipmentModule,
    MessagesModule,
    MeetingsModule,
    LearningHubModule,
    ThrottlerModule.forRoot([{ ttl: 60000, limit: process.env.NODE_ENV === "test" ? 1000 : 60 }]),
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ProjectReportThrottleGuard }],
})
export class AppModule {}
