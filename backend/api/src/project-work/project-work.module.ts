import {
  CircuitAdvisoryController,
  CircuitAdvisoryService,
} from "../circuit-advisory/advisory.controller";
import { CircuitsController, CircuitsService } from "./circuits.controller";
import {
  ArchivedCircuitsController,
  ArchivedCircuitsService,
} from "./archived-circuits.controller";
import { AccountsModule } from "../accounts/accounts.module";
import {
  DepartmentImportController,
  DepartmentImportService,
} from "./department-import.controller";
import { Module } from "@nestjs/common";
import { ProjectFinanceModule } from "../project-finance/project-finance.module";
import { AuthModule } from "../auth/auth.module";
import { DepartmentGuard } from "../common/guards/department.guard";
import {
  DepartmentProjectController,
  DepartmentProjectService,
} from "./department-project.controller";
import { ProjectWorkController } from "./project-work.controller";
import { ProjectWorkService } from "./project-work.service";

@Module({
  imports: [AuthModule, ProjectFinanceModule, AccountsModule],
  controllers: [
    CircuitAdvisoryController,
    CircuitsController,
    ArchivedCircuitsController,
    ProjectWorkController,
    DepartmentProjectController,
    DepartmentImportController,
  ],
  exports:[CircuitAdvisoryService],
  providers: [
    CircuitAdvisoryService,
    CircuitsService,
    ArchivedCircuitsService,
    ProjectWorkService,
    DepartmentProjectService,
    DepartmentGuard,
    DepartmentImportService,
  ],
})
export class ProjectWorkModule {}
