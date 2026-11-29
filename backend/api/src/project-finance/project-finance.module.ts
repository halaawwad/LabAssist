import { PurchaseAIController } from "./purchase-ai.controller";
import { PurchaseAIService } from "./purchase-ai.service";
import { PurchaseAIProvider } from "./purchase-ai.provider";
import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { ProjectFinanceController } from "./project-finance.controller";
import { ProjectFinanceService } from "./project-finance.service";
@Module({
  imports: [AuthModule],
  controllers: [ProjectFinanceController, PurchaseAIController],
  providers: [ProjectFinanceService, PurchaseAIService, PurchaseAIProvider],
  exports: [ProjectFinanceService],
})
export class ProjectFinanceModule {}
