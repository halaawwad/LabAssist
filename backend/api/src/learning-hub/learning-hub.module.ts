import {ProjectWorkModule} from '../project-work/project-work.module';
import { BadRequestException, Body, Controller, Get, Module, Param, ParseUUIDPipe, Patch, PipeTransform, Post, Put, Query, Req, Res, UseGuards } from "@nestjs/common";
import { LEARNING_AI_PROVIDER, LearningAiGateway, createLearningAiProvider } from "./learning-ai";
import { LearningPlanService } from "./learning-plan.service";
import { LearningLessonService } from "./learning-lessons.service";
import { LearningMentorService } from "./learning-mentor.service";
import { LearningReviewService } from "./learning-review.service";
import { Throttle } from "@nestjs/throttler";
import { LearningReminderService, LearningReminderWorker, LearningSupervisionService } from "./learning-progress.service";
import { LearningRetrievalService, WIRING_KNOWLEDGE } from "./learning-retrieval";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { AuthModule } from "../auth/auth.module";
import { SessionGuard } from "../auth/guards/session.guard";
import { DepartmentGuard } from "../common/guards/department.guard";
import { Actor } from "../common/security/identity";
import {
  AdoptProjectDto,
  ApprovePlanDto,
  CreateWorkspaceDto,
  DiscussPlanDto,
  GeneratePlanDto,
  InviteMemberDto,
  PlanTaskDto,
  RevisionDto,
  SemesterSettingDto,
  SupervisionQueryDto,
  CreateConversationDto,
  CreateNoteDto,
  DocumentReviewDto,
  MentorListDto,
  MentorMessageDto,
  NoteSearchDto,
  ShareConversationDto,
  TaskStatusDto,
  UpdateDraftDto,
  UpdatePlanTaskDto,
  UpdateWorkspaceDto,
} from "./learning-hub.dto";
import { LearningHubService, SemesterSettingsService } from "./learning-hub.service";

type Req = { actor: Actor };

@ApiTags("Semester settings")
@ApiBearerAuth()
@UseGuards(SessionGuard, DepartmentGuard)
@Controller("department/semester-settings")
export class SemesterSettingsController {
  constructor(private readonly settings: SemesterSettingsService) {}

  @Get()
  @ApiOperation({ summary: "List academic terms with their semester type and dates" })
  list() {
    return this.settings.list();
  }

  @Put(":termId")
  @ApiOperation({ summary: "Set a term's semester type (regular or summer) and start/end dates" })
  save(@Req() req: Req, @Param("termId", ParseUUIDPipe) termId: string, @Body() input: SemesterSettingDto) {
    return this.settings.save(req.actor, termId, input);
  }
}

@ApiTags("Learning Hub")
@ApiBearerAuth()
@UseGuards(SessionGuard)
@Controller("learning-hub")
export class LearningHubController {
  constructor(private readonly hub: LearningHubService) {}

  @Get()
  @ApiOperation({ summary: "Groups, workspaces and pending invitations of the signed-in student" })
  home(@Req() req: Req) {
    return this.hub.home(req.actor);
  }

  @Post("workspaces")
  create(@Req() req: Req, @Body() input: CreateWorkspaceDto) {
    return this.hub.create(req.actor, input);
  }

  @Get("workspaces/:id")
  detail(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string) {
    return this.hub.detail(req.actor, id);
  }

  @Patch("workspaces/:id")
  update(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Body() input: UpdateWorkspaceDto) {
    return this.hub.update(req.actor, id, input);
  }

  @Post("workspaces/:id/adopt")
  adopt(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Body() input: AdoptProjectDto) {
    return this.hub.adopt(req.actor, id, input);
  }

  @Post("workspaces/:id/archive")
  archive(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string) {
    return this.hub.setArchived(req.actor, id, true);
  }

  @Post("workspaces/:id/restore")
  restore(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string) {
    return this.hub.setArchived(req.actor, id, false);
  }

  @Post("workspaces/:id/leave")
  leave(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string) {
    return this.hub.leave(req.actor, id);
  }

  @Post("workspaces/:id/invitations")
  invite(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Body() input: InviteMemberDto) {
    return this.hub.invite(req.actor, id, input.accountId);
  }

  @Post("workspaces/:id/invitations/:invitationId/cancel")
  cancel(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Param("invitationId", ParseUUIDPipe) invitationId: string) {
    return this.hub.cancelInvitation(req.actor, id, invitationId);
  }

  @Post("invitations/:id/accept")
  accept(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string) {
    return this.hub.respond(req.actor, id, true);
  }

  @Post("invitations/:id/decline")
  decline(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string) {
    return this.hub.respond(req.actor, id, false);
  }

}

@ApiTags("Learning Hub plans")
@ApiBearerAuth()
@UseGuards(SessionGuard)
@Controller("learning-hub/workspaces/:id/plan")
export class LearningPlanController {
  constructor(private readonly plans: LearningPlanService) {}
  @Get() @ApiOperation({ summary: "Approved plan, draft, AI availability and planning requirements" })
  state(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string) { return this.plans.state(req.actor, id); }
  @Post("draft/generate") @ApiOperation({ summary: "Generate or regenerate the draft from retrieved project knowledge" })
  generate(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Body() input: GeneratePlanDto) { return this.plans.generate(req.actor, id, input); }
  @Post("draft/messages") @ApiOperation({ summary: "Discuss the draft in natural language; the planner revises it" })
  discuss(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Body() input: DiscussPlanDto) { return this.plans.generate(req.actor, id, { expectedRevision: input.expectedRevision, instructions: input.message }, true); }
  @Patch("draft") updateDraft(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Body() input: UpdateDraftDto) { return this.plans.updateDraft(req.actor, id, input); }
  @Post("draft/tasks") addTask(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Body() input: PlanTaskDto) { return this.plans.addTask(req.actor, id, input); }
  @Patch("draft/tasks/:taskId") updateTask(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Param("taskId", ParseUUIDPipe) taskId: string, @Body() input: UpdatePlanTaskDto) { return this.plans.updateTask(req.actor, id, taskId, input); }
  @Post("draft/tasks/:taskId/remove") removeTask(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Param("taskId", ParseUUIDPipe) taskId: string, @Body() input: RevisionDto) { return this.plans.removeTask(req.actor, id, taskId, input.expectedRevision); }
  @Post("draft/discard") discard(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Body() input: RevisionDto) { return this.plans.discard(req.actor, id, input.expectedRevision); }
  @Post("draft/replace-confirmation") @ApiOperation({ summary: "First confirmation before replacing the approved plan" })
  confirmReplacement(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Body() input: RevisionDto) { return this.plans.confirmReplacement(req.actor, id, input.expectedRevision); }
  @Post("draft/approve") @ApiOperation({ summary: "Approve the draft for the whole team (atomic)" })
  approve(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Body() input: ApprovePlanDto) { return this.plans.approve(req.actor, id, input); }
  @Patch("tasks/:taskId/status") status(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Param("taskId", ParseUUIDPipe) taskId: string, @Body() input: TaskStatusDto) { return this.plans.setTaskStatus(req.actor, id, taskId, input.status, input.expectedStatus); }
  @Post("reschedule") @ApiOperation({ summary: "AI proposal to reschedule unfinished tasks" })
  reschedule(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Body() input: RevisionDto) { return this.plans.proposeReschedule(req.actor, id, input.expectedRevision); }
  @Post("reschedule/apply") applyReschedule(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Body() input: RevisionDto) { return this.plans.applyReschedule(req.actor, id, input.expectedRevision, true); }
  @Post("reschedule/discard") discardReschedule(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Body() input: RevisionDto) { return this.plans.applyReschedule(req.actor, id, input.expectedRevision, false); }
}

class TopicKeyPipe implements PipeTransform<string, string> {
  transform(value: string) {
    if (!/^[a-z]+-[0-9a-f]{16}$/.test(value)) throw new BadRequestException("Invalid topic.");
    return value;
  }
}
const TOPIC_KEY = new TopicKeyPipe();

@ApiTags("Learning Hub lessons")
@ApiBearerAuth()
@UseGuards(SessionGuard)
@Controller("learning-hub/workspaces/:id")
export class LearningLessonController {
  constructor(private readonly lessons: LearningLessonService) {}
  @Get("plan/tasks/:taskId/topics") @ApiOperation({ summary: "Optional learning topics for an approved-plan task (no AI call)" })
  topics(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Param("taskId", ParseUUIDPipe) taskId: string) { return this.lessons.topics(req.actor, id, taskId); }
  @Post("plan/tasks/:taskId/topics/:topicKey/lesson") @ApiOperation({ summary: "Open the shared lesson, generating it once on demand" })
  generate(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Param("taskId", ParseUUIDPipe) taskId: string, @Param("topicKey", TOPIC_KEY) topicKey: string) { return this.lessons.generate(req.actor, id, taskId, topicKey); }
  @Get("lessons") @ApiOperation({ summary: "Stored lessons of the workspace" })
  library(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string) { return this.lessons.library(req.actor, id); }
  @Get("lessons/:topicKey") lesson(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Param("topicKey", TOPIC_KEY) topicKey: string) { return this.lessons.lesson(req.actor, id, topicKey); }
}

@ApiTags("Learning Hub supervision")
@ApiBearerAuth()
@UseGuards(SessionGuard)
@Controller("learning-hub/supervision")
export class LearningSupervisionController {
  constructor(private readonly supervision: LearningSupervisionService) {}
  @Get("plans") @ApiOperation({ summary: "Read-only approved plans and progress of supervised projects" })
  plans(@Req() req: Req, @Query() query: SupervisionQueryDto) { return this.supervision.plans(req.actor, query.projectId); }
}

@ApiTags("Learning Hub mentor")
@ApiBearerAuth()
@UseGuards(SessionGuard)
@Controller("learning-hub/workspaces/:id")
export class LearningMentorController {
  constructor(private readonly mentor: LearningMentorService) {}
  @Get("mentor/conversations") @ApiOperation({ summary: "Readable conversations (own private and shared), searchable" })
  list(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Query() query: MentorListDto) { return this.mentor.list(req.actor, id, query); }
  @Post("mentor/conversations") create(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Body() input: CreateConversationDto) { return this.mentor.create(req.actor, id, input); }
  @Get("mentor/conversations/:cid") detail(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Param("cid", ParseUUIDPipe) cid: string) { return this.mentor.detail(req.actor, id, cid); }
  @Post("mentor/conversations/:cid/messages") @ApiOperation({ summary: "Ask the mentor (chat or troubleshooting with code, serial log and photos)" })
  post(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Param("cid", ParseUUIDPipe) cid: string, @Body() input: MentorMessageDto) { return this.mentor.post(req.actor, id, cid, input); }
  @Post("mentor/conversations/:cid/messages/:mid/answer") retry(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Param("cid", ParseUUIDPipe) cid: string, @Param("mid", ParseUUIDPipe) mid: string) { return this.mentor.retry(req.actor, id, cid, mid); }
  @Post("mentor/conversations/:cid/share") @ApiOperation({ summary: "Share a private conversation with the team (whole history; confirmation required)" })
  share(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Param("cid", ParseUUIDPipe) cid: string, @Body() input: ShareConversationDto) { return this.mentor.share(req.actor, id, cid, input); }
  @Get("mentor/photos/:fileId") async photo(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Param("fileId", ParseUUIDPipe) fileId: string, @Res() res: { setHeader: (name: string, value: string) => void; send: (data: Buffer) => void }) {
    const file = await this.mentor.image(req.actor, id, fileId);
    res.setHeader("Content-Type", file.mime_type);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.setHeader("Cache-Control", "private, max-age=300");
    res.send(file.bytes);
  }
  @Get("notes") notes(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Query() query: NoteSearchDto) { return this.mentor.notes(req.actor, id, query.q); }
  @Post("notes") @ApiOperation({ summary: "Save an AI response or exact excerpt as an immutable note (private unless shared)" })
  createNote(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Body() input: CreateNoteDto) { return this.mentor.createNote(req.actor, id, input); }
  @Post("notes/:noteId/share") shareNote(@Req() req: Req, @Param("id", ParseUUIDPipe) id: string, @Param("noteId", ParseUUIDPipe) noteId: string) { return this.mentor.shareNote(req.actor, id, noteId); }
}

/**
 * Reviewer-only AI feedback for the existing report and presentation editors. Nothing here writes the document;
 * the routes sit beside the report workspace routes so the editors reach them with the ids they already have.
 */
@ApiTags("Learning Hub")
@ApiBearerAuth()
@UseGuards(SessionGuard)
@Controller("projects/:projectId/report-workspaces/:kind/ai-review")
export class LearningReviewController {
  constructor(private readonly reviews: LearningReviewService) {}
  @Get() @ApiOperation({ summary: "Latest AI review of the saved document, AI availability and the Learning Hub workspace used" })
  state(@Req() req: Req, @Param("projectId", ParseUUIDPipe) projectId: string, @Param("kind") kind: string) { return this.reviews.state(req.actor, projectId, kind); }
  @Post() @Throttle({ default: { limit: process.env.NODE_ENV === "test" ? 1000 : 6, ttl: 60000 } }) @ApiOperation({ summary: "Review the saved draft on demand (feedback only; the document is never changed)" })
  review(@Req() req: Req, @Param("projectId", ParseUUIDPipe) projectId: string, @Param("kind") kind: string, @Body() input: DocumentReviewDto) { return this.reviews.review(req.actor, projectId, kind, input); }
}

@Module({
  imports: [AuthModule,ProjectWorkModule],
  controllers: [SemesterSettingsController, LearningHubController, LearningPlanController, LearningLessonController, LearningSupervisionController, LearningMentorController, LearningReviewController],
  providers: [
    LearningHubService,
    SemesterSettingsService,
    DepartmentGuard,
    LearningPlanService,
    LearningLessonService,
    LearningMentorService,
    LearningReviewService,
    LearningSupervisionService,
    LearningReminderService,
    LearningReminderWorker,
    LearningRetrievalService,
    LearningAiGateway,
    { provide: LEARNING_AI_PROVIDER, useFactory: () => createLearningAiProvider() },
    { provide: WIRING_KNOWLEDGE, useValue: null },
  ],
})
export class LearningHubModule {}
