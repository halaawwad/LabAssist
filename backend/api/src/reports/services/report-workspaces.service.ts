import { ReportVersionsQueryDto, RestoreReportWorkspaceDto } from "../dto/report-workspace.dto";
import { ReportChecklistDto } from "../dto/report-workspace.dto";
import { ReportReviewDto, ReportCommentDto } from "../dto/report-workspace.dto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Actor, Role } from "../../common/security/identity";
import { ReportWorkspacesRepository } from "../repositories/report-workspaces.repository";
import { WeeklyReportsRepository } from "../repositories/weekly-reports.repository";
import {
  ReportWorkspaceKind,
  SaveReportWorkspaceDto,
  SubmitReportWorkspaceDto,
  ReportWindowDto,
  ReopenReportWorkspaceDto,
} from "../dto/report-workspace.dto";
@Injectable()
export class ReportWorkspacesService {
  constructor(
    private readonly reports: ReportWorkspacesRepository,
    private readonly access: WeeklyReportsRepository,
  ) {}
  private kind(value: string): ReportWorkspaceKind {
    if (value !== "FINAL" && value !== "PRESENTATION")
      throw new BadRequestException("Unknown report workspace kind.");
    return value;
  }
  private async scope(
    actor: Actor,
    project: string,
    kind: string,
    operation: "read" | "student" | "supervisor" = "read",
  ) {
    const validKind = this.kind(kind);
    if (
      ![Role.STUDENT, Role.SUPERVISOR].includes(actor.role as Role) ||
      (operation === "student" && actor.role !== Role.STUDENT) ||
      (operation === "supervisor" && actor.role !== Role.SUPERVISOR)
    )
      throw new ForbiddenException("This role cannot perform this report operation.");
    const scope = await this.access.scope(actor, project);
    if (!scope) throw new NotFoundException("Project reports not found.");
    if (
      (operation === "student" && !scope.writable) ||
      (operation === "supervisor" && !scope.reviewable)
    )
      throw new ConflictException("Project reports are read-only.");
    return validKind;
  }
  private async change<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2010") {
        const message = String(error.meta?.message ?? "");
        if (
          /revision conflict|locked|key reused|read.only|Only submitted|window.*closed|not opened/i.test(
            message,
          )
        )
          throw new ConflictException("The report changed or is locked. Reload before retrying.");
        if (/required|access denied/i.test(message))
          throw new NotFoundException("Project reports not found.");
        if (["P0001", "23514", "23503"].includes(String(error.meta?.code)))
          throw new BadRequestException("The report does not meet the report rules.");
      }
      throw error;
    }
  }
  async read(actor: Actor, project: string, kind: string) {
    return this.reports.read(actor, project, await this.scope(actor, project, kind));
  }
  async drafts(actor: Actor, project: string, kind: string) {
    const validKind = await this.scope(actor, project, kind);
    if (actor.role !== Role.STUDENT) throw new ForbiddenException("Team drafts are private.");
    return this.reports.drafts(project, validKind);
  }
  async removeDraft(actor: Actor, project: string, kind: string, versionId: string) {
    const validKind = await this.scope(actor, project, kind, "student");
    return this.change(() => this.reports.removeDraft(actor, project, validKind, versionId));
  }
  async windowState(actor: Actor, project: string, kind: string) {
    return this.reports.windowState(project, await this.scope(actor, project, kind));
  }
  async save(actor: Actor, project: string, kind: string, input: SaveReportWorkspaceDto) {
    const validKind = await this.scope(actor, project, kind, "student");
    if (Buffer.byteLength(JSON.stringify(input.content), "utf8") > 7_500_000)
      throw new BadRequestException("Report content exceeds the size limit.");
    if (input.detachImportedSource) {
      if (validKind !== "FINAL")
        throw new BadRequestException("Only final PDFs can be converted to the report editor.");
      input.content = { ...input.content };
      delete input.content.importedSourceId;
    }
    if (
      !input.startNew &&
      !input.detachImportedSource &&
      input.content.importedSourceId === undefined
    ) {
      const previous: any = await this.reports.read(actor, project, validKind);
      if (previous?.content?.importedSourceId)
        input.content = { ...input.content, importedSourceId: previous.content.importedSourceId };
    }
    if (input.content.importedSourceId !== undefined) {
      const imported = await this.reports.importExists(
        project,
        validKind,
        input.content.importedSourceId,
      );
      if (!imported)
        throw new BadRequestException("Imported report does not belong to this project and kind.");
    }
    const referenced = new Set<string>();
    const visit = (value: unknown): void => {
      if (typeof value === "string" && value.startsWith("labassist-report-asset:v1:")) {
        let ids: unknown;
        try {
          ids = JSON.parse(value.slice("labassist-report-asset:v1:".length));
        } catch {
          throw new BadRequestException("Invalid report asset reference.");
        }
        if (
          !Array.isArray(ids) ||
          !ids.length ||
          ids.some((id) => typeof id !== "string" || !input.assetIds?.includes(id))
        )
          throw new BadRequestException("Report assets must be declared.");
        ids.forEach((id) => referenced.add(id));
      } else if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === "object") Object.values(value).forEach(visit);
    };
    visit(input.content);
    if (input.assetIds?.some((id) => !referenced.has(id)))
      throw new BadRequestException("Unexpected report asset.");
    await this.reports.validateAssets(project, input.assetIds ?? []);
    return this.change(() => this.reports.save(actor, project, validKind, input));
  }
  async submit(actor: Actor, project: string, kind: string, input: SubmitReportWorkspaceDto) {
    const validKind = await this.scope(actor, project, kind, "student");
    if (!(await this.reports.read(actor, project, validKind)))
      throw new NotFoundException("Report draft not found.");
    return this.change(() => this.reports.submit(actor, project, validKind, input));
  }
  async window(actor: Actor, project: string, kind: string, input: ReportWindowDto) {
    const validKind = await this.scope(actor, project, kind, "supervisor");
    return this.change(() => this.reports.window(actor, project, validKind, input));
  }
  async reopen(actor: Actor, project: string, kind: string, input: ReopenReportWorkspaceDto) {
    const validKind = await this.scope(actor, project, kind, "supervisor");
    return this.change(() => this.reports.reopen(actor, project, validKind, input));
  }
  private async submission(
    actor: Actor,
    project: string,
    kind: string,
    id: string,
    review = false,
  ) {
    const validKind = await this.scope(actor, project, kind, review ? "supervisor" : "read");
    const row = await this.reports.submission(project, validKind, id);
    if (!row || row.state === "WITHDRAWN")
      throw new NotFoundException("Report submission not found.");
  }
  async open(actor: Actor, project: string, kind: string, id: string) {
    await this.submission(actor, project, kind, id);
    return this.change(async () => ({
      ...(await this.access.open(actor, id)),
      checklist: await this.reports.criteriaFor(actor, id),
    }));
  }
  async checklist(
    actor: Actor,
    project: string,
    kind: string,
    id: string,
    input: ReportChecklistDto,
  ) {
    await this.submission(actor, project, kind, id, true);
    const allowed = [
      "problem",
      "objectives",
      "requirements",
      "constraints",
      "architecture",
      "implementation",
      "verification",
      "results",
      "discussion",
      "conclusions",
      "references",
    ];
    if (
      Object.entries(input.criteria).some(
        ([key, value]) => !allowed.includes(key) || typeof value !== "boolean",
      )
    )
      throw new BadRequestException("Unknown checklist criterion or value.");
    return this.change(() => this.reports.checklist(actor, project, id, input));
  }
  async versions(actor: Actor, project: string, kind: string, input: ReportVersionsQueryDto) {
    return this.reports.versions(
      actor,
      project,
      await this.scope(actor, project, kind),
      input.limit,
      input.before,
    );
  }
  async version(actor: Actor, project: string, kind: string, id: string) {
    return this.reports.version(actor, project, await this.scope(actor, project, kind), id);
  }
  async restore(actor: Actor, project: string, kind: string, input: RestoreReportWorkspaceDto) {
    const valid = await this.scope(actor, project, kind, "student");
    return this.change(() => this.reports.restore(actor, project, valid, input));
  }
  async comment(actor: Actor, project: string, kind: string, id: string, input: ReportCommentDto) {
    await this.submission(actor, project, kind, id, true);
    return this.change(() =>
      this.reports.comment(actor, project, id, input.requestKey, input.body),
    );
  }
  async review(actor: Actor, project: string, kind: string, id: string, input: ReportReviewDto) {
    await this.submission(actor, project, kind, id, true);
    return this.change(() =>
      this.access.review(actor, id, input.requestKey, input.body, input.decision),
    );
  }
}
