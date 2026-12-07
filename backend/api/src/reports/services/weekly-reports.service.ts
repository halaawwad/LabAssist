import { SubmitWeeklyDto, ReviseWeeklyDto, ReviewWeeklyDto } from "../dto/weekly-report.dto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Actor, Role } from "../../common/security/identity";
import { WeeklyReportsRepository } from "../repositories/weekly-reports.repository";
import { CreateWeeklyDraftDto, SaveWeeklyDraftDto } from "../dto/weekly-report.dto";
@Injectable()
export class WeeklyReportsService {
  constructor(private readonly reports: WeeklyReportsRepository) {}
  private async access(actor: Actor, project: string, write = false) {
    if (
      ![Role.STUDENT, Role.SUPERVISOR].includes(actor.role as Role) ||
      (write && actor.role !== Role.STUDENT)
    )
      throw new ForbiddenException("A project student session is required for report changes.");
    const scope = await this.reports.scope(actor, project);
    if (!scope) throw new NotFoundException("Project reports not found.");
    if (write && !scope.writable) throw new ConflictException("Project reports are read-only.");
  }
  async list(actor: Actor, project: string) {
    await this.access(actor, project);
    return {
      projectId: project,
      periods: await this.reports.periods(project, true),
      documents: await this.reports.documents(actor, project),
    };
  }
  async read(actor: Actor, project: string, document: string) {
    await this.access(actor, project);
    const [row] = await this.reports.documents(actor, project, document);
    if (!row) throw new NotFoundException("Weekly report not found.");
    return row;
  }
  private async change<T>(action: () => Promise<T>) {
    try {
      return await action();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2010") {
        const message = String(error.meta?.message ?? "");
        if (
          /revision conflict|locked|key reused|cannot be revised|unseen weekly|current submission first/i.test(
            message,
          )
        )
          throw new ConflictException("The report changed or is locked. Reload before retrying.");
        if (
          /Current teammate required|Project supervisor required|Weekly teammate revision required/i.test(
            message,
          )
        )
          throw new NotFoundException("Project reports not found.");
        if (error.meta?.code === "P0001" || error.meta?.code === "23514")
          throw new BadRequestException("The weekly report does not meet the report rules.");
      }
      throw error;
    }
  }
  async create(actor: Actor, project: string, input: CreateWeeklyDraftDto) {
    await this.access(actor, project, true);
    if (!(await this.reports.periods(project)).some((p) => p.id === input.periodId))
      throw new NotFoundException("Reporting period not found for this project.");
    await this.reports.attachments(actor, project, input.content);
    const id = await this.change(() =>
      this.reports.create(actor, project, input.periodId, input.content),
    );
    return this.read(actor, project, id);
  }
  async save(actor: Actor, project: string, document: string, input: SaveWeeklyDraftDto) {
    await this.access(actor, project, true);
    await this.read(actor, project, document);
    await this.reports.attachments(actor, project, input.content);
    await this.change(() =>
      this.reports.save(
        actor,
        project,
        document,
        input.expectedRevision,
        input.content,
        input.editableDraft,
        input.expectedEditableRevision,
      ),
    );
    return this.read(actor, project, document);
  }
  private async submission(actor: Actor, project: string, document: string, id: string) {
    await this.read(actor, project, document);
    const item = await this.reports.submissionInfo(document, id);
    if (!item || item.state === "WITHDRAWN")
      throw new NotFoundException("Report submission not found.");
    return item;
  }
  async submit(actor: Actor, project: string, document: string, input: SubmitWeeklyDto) {
    await this.access(actor, project, true);
    await this.read(actor, project, document);
    return this.change(() =>
      this.reports.submit(
        actor,
        project,
        document,
        input.expectedRevision,
        input.requestKey,
        input.note,
        input.useEditableDraft,
        input.expectedEditableRevision,
      ),
    );
  }
  async open(actor: Actor, project: string, document: string, id: string) {
    await this.submission(actor, project, document, id);
    return this.change(() => this.reports.open(actor, id));
  }
  async revise(
    actor: Actor,
    project: string,
    document: string,
    id: string,
    input: ReviseWeeklyDto,
  ) {
    await this.access(actor, project, true);
    await this.submission(actor, project, document, id);
    await this.change(() =>
      this.reports.revise(actor, project, id, input.expectedRevision, input.withdraw),
    );
    return this.read(actor, project, document);
  }
  async review(
    actor: Actor,
    project: string,
    document: string,
    id: string,
    input: ReviewWeeklyDto,
  ) {
    if (actor.role !== Role.SUPERVISOR)
      throw new ForbiddenException("Only an assigned supervisor may review reports.");
    const scope = await this.reports.scope(actor, project);
    if (!scope) throw new NotFoundException('Project reports not found.');
    if (scope.reviewable === false) throw new ConflictException('Project reports are read-only.');
    await this.submission(actor, project, document, id);
    return this.change(() =>
      this.reports.review(actor, id, input.requestKey, input.body, input.decision),
    );
  }
}
