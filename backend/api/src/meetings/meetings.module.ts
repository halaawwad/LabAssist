import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Injectable, Logger, Module, NotFoundException, OnModuleDestroy, OnModuleInit, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Type } from "class-transformer";
import { IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from "class-validator";
import { createHash } from "node:crypto";
import { AuthModule } from "../auth/auth.module";
import { SessionGuard } from "../auth/guards/session.guard";
import { Actor } from "../common/security/identity";
import { Database } from "../database/database.service";
import { MEETING_TIME_ZONE, weeklyOccurrences } from "./meeting-time";

export const MEETING_TYPES = ["ONLINE", "WORKSHOP", "SUPERVISOR_OFFICE"] as const;
export type MeetingType = (typeof MEETING_TYPES)[number];
const RESPONSES = ["ACCEPTED", "DECLINED", "CHANGE_REQUESTED"] as const;
const MEET_URL = /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}(\?\S*)?$/;
const MAX_DURATION_MS = 8 * 60 * 60 * 1000;
const CONFLICT_MESSAGE = "The selected time conflicts with another meeting. Choose another time.";
type Tx = Prisma.TransactionClient;

class ScheduleFields {
  @IsOptional() @IsString() @Matches(/\S/u) @MaxLength(220) title?: string;
  @IsOptional() @IsString() @MaxLength(4000) agenda?: string;
  @IsOptional() @IsIn(MEETING_TYPES) type?: MeetingType;
  @IsOptional() @IsISO8601({ strict: true }) startsAt?: string;
  @IsOptional() @IsISO8601({ strict: true }) endsAt?: string;
  @IsOptional() @IsString() @MaxLength(220) location?: string;
  @IsOptional() @IsString() @MaxLength(300) meetingUrl?: string | null;
}
export class CreateMeetingInput {
  @IsUUID() requestId!: string;
  @IsUUID() projectId!: string;
  @IsString() @Matches(/\S/u) @MaxLength(220) title!: string;
  @IsOptional() @IsString() @MaxLength(4000) agenda?: string;
  @IsIn(MEETING_TYPES) type!: MeetingType;
  @IsISO8601({ strict: true }) startsAt!: string;
  @IsISO8601({ strict: true }) endsAt!: string;
  @IsOptional() @IsString() @MaxLength(220) location?: string;
  @IsOptional() @IsString() @MaxLength(300) meetingUrl?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(2) @Max(26) occurrences?: number;
}
export class UpdateMeetingInput extends ScheduleFields {
  @Type(() => Number) @IsInt() @Min(0) expectedRevision!: number;
}
export class CancelMeetingInput {
  @Type(() => Number) @IsInt() @Min(0) expectedRevision!: number;
  @IsOptional() @IsString() @MaxLength(1000) reason?: string;
}
export class RespondInput {
  @Type(() => Number) @IsInt() @Min(0) expectedScheduleRevision!: number;
  @IsIn(RESPONSES) response!: (typeof RESPONSES)[number];
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  @IsOptional() @IsISO8601({ strict: true }) proposedStartsAt?: string;
  @IsOptional() @IsISO8601({ strict: true }) proposedEndsAt?: string;
  @IsOptional() @IsIn(MEETING_TYPES) proposedType?: MeetingType;
}
export class NoteInput {
  @IsIn(["PRIVATE", "PUBLIC"]) visibility!: "PRIVATE" | "PUBLIC";
  @IsString() @Matches(/\S/u) @MaxLength(4000) body!: string;
}
export class NoteUpdate {
  @Type(() => Number) @IsInt() @Min(0) expectedRevision!: number;
  @IsOptional() @IsIn(["PRIVATE", "PUBLIC"]) visibility?: "PRIVATE" | "PUBLIC";
  @IsOptional() @IsString() @Matches(/\S/u) @MaxLength(4000) body?: string;
}
export class CreateRequestInput {
  @IsUUID() requestId!: string;
  @IsUUID() projectId!: string;
  @IsUUID() supervisorId!: string;
  @IsString() @Matches(/\S/u) @MaxLength(220) title!: string;
  @IsOptional() @IsString() @MaxLength(4000) agenda?: string;
  @IsIn(MEETING_TYPES) type!: MeetingType;
  @IsISO8601({ strict: true }) startsAt!: string;
  @IsISO8601({ strict: true }) endsAt!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(2) @Max(26) occurrences?: number;
}
export class UpdateRequestInput {
  @Type(() => Number) @IsInt() @Min(0) expectedRevision!: number;
  @IsOptional() @IsString() @Matches(/\S/u) @MaxLength(220) title?: string;
  @IsOptional() @IsString() @MaxLength(4000) agenda?: string;
  @IsOptional() @IsIn(MEETING_TYPES) type?: MeetingType;
  @IsOptional() @IsISO8601({ strict: true }) startsAt?: string;
  @IsOptional() @IsISO8601({ strict: true }) endsAt?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(26) occurrences?: number;
}
export class RevisionInput {
  @Type(() => Number) @IsInt() @Min(0) expectedRevision!: number;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
export class ProposeInput extends RevisionInput {
  @IsISO8601({ strict: true }) startsAt!: string;
  @IsISO8601({ strict: true }) endsAt!: string;
  @IsOptional() @IsIn(MEETING_TYPES) type?: MeetingType;
}
export class AcceptRequestInput extends ScheduleFields {
  @Type(() => Number) @IsInt() @Min(0) expectedRevision!: number;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(26) occurrences?: number;
}
export class RangeQuery {
  @IsOptional() @IsISO8601({ strict: true }) from?: string;
  @IsOptional() @IsISO8601({ strict: true }) to?: string;
}

const instant = (value: string, label: string) => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new BadRequestException(`Enter a valid ${label}.`);
  return parsed;
};
export function validateWindow(startsAt: Date, endsAt: Date, now: Date) {
  if (endsAt <= startsAt) throw new BadRequestException("The meeting must end after it starts.");
  if (endsAt.getTime() - startsAt.getTime() > MAX_DURATION_MS) throw new BadRequestException("A meeting can last at most 8 hours.");
  if (startsAt.getTime() <= now.getTime() + 60_000) throw new BadRequestException("Choose a future start time.");
}
export function validateMeetingUrl(type: MeetingType, url: string | null | undefined) {
  const value = url?.trim() || null;
  if (!value) return null;
  if (type !== "ONLINE") throw new BadRequestException("Only online meetings can store a Google Meet link.");
  if (!MEET_URL.test(value)) throw new BadRequestException("Enter a Google Meet link like https://meet.google.com/abc-defg-hij.");
  return value;
}
const canonical = (value: unknown) => JSON.stringify(Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))));
const derivedKey = (seed: string, index: number) => {
  const hex = createHash("sha256").update(`${seed}:${index}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${((parseInt(hex[16], 16) & 3) | 8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};
const STATUS_SQL = Prisma.sql`CASE WHEN m.status<>'SCHEDULED' THEN m.status
  WHEN EXISTS(SELECT 1 FROM labassist_student.meeting_participants p WHERE p.meeting_id=m.id AND p.account_id<>m.organizer_id)
   AND NOT EXISTS(SELECT 1 FROM labassist_student.meeting_participants p WHERE p.meeting_id=m.id AND p.account_id<>m.organizer_id AND p.response<>'ACCEPTED')
  THEN 'CONFIRMED' ELSE 'PENDING' END`;

interface MeetingRow { id: string; organizer_id: string; project_id: string | null; title: string; agenda: string; meeting_type: MeetingType | null; starts_at: Date; ends_at: Date; location: string; meeting_url: string | null; status: string; revision: number; schedule_revision: number; derived: string; }
export interface Schedule { title: string; agenda: string; type: MeetingType; startsAt: Date; endsAt: Date; location: string; meetingUrl: string | null; occurrences: number; }

@Injectable()
export class MeetingsService {
  constructor(private readonly db: Database) {}
  now = () => new Date();

  private async notify(tx: Tx, key: string, kind: string, actorId: string, source: { meetingId?: string; requestId?: string }, recipients: string[], data: Record<string, unknown> = {}, includeActor = false) {
    const targets = [...new Set(recipients)].filter((id) => includeActor || id !== actorId);
    if (!targets.length) return;
    const rows = await tx.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.notification_events(event_key,kind,actor_id,meeting_id,meeting_request_id,data)
      VALUES(${key},${kind},${actorId}::uuid,${source.meetingId ?? null}::uuid,${source.requestId ?? null}::uuid,${JSON.stringify(data)}::jsonb)
      ON CONFLICT(event_key) DO NOTHING RETURNING id`;
    if (!rows.length) return;
    await tx.$executeRaw`INSERT INTO labassist_student.notification_inbox(event_id,recipient_id)
      SELECT ${rows[0].id}::uuid,x FROM unnest(${targets}::uuid[]) x ON CONFLICT DO NOTHING`;
  }

  private async lockAccounts(tx: Tx, accounts: string[]) {
    for (const id of [...new Set(accounts)].sort()) await tx.$executeRaw`SELECT pg_advisory_xact_lock(7262, hashtext(${id}))`;
  }
  /** Rejects overlapping SCHEDULED meetings. Callers hold the per-account locks so concurrent scheduling serializes. */
  private async assertNoConflicts(tx: Tx, accounts: string[], slots: { startsAt: Date; endsAt: Date }[], exclude: string[] = []) {
    const rows = await tx.$queryRaw<{ id: string; title: string; starts_at: Date; ends_at: Date }[]>`SELECT DISTINCT m.id,m.title,m.starts_at,m.ends_at FROM labassist_student.meetings m
      CROSS JOIN unnest(${slots.map((s) => s.startsAt.toISOString())}::timestamptz[],${slots.map((s) => s.endsAt.toISOString())}::timestamptz[]) slot(starts,ends)
      WHERE m.status='SCHEDULED' AND NOT (m.id=ANY(${exclude}::uuid[])) AND m.starts_at<slot.ends AND m.ends_at>slot.starts
      AND (m.organizer_id=ANY(${accounts}::uuid[]) OR EXISTS(SELECT 1 FROM labassist_student.meeting_participants p WHERE p.meeting_id=m.id AND p.account_id=ANY(${accounts}::uuid[]) AND p.response<>'DECLINED'))
      ORDER BY m.starts_at LIMIT 5`;
    if (rows.length) throw new ConflictException({ message: CONFLICT_MESSAGE, conflicts: rows.map((r) => ({ id: r.id, title: r.title, startsAt: r.starts_at, endsAt: r.ends_at })) });
  }
  private async supervisedProject(tx: Tx, actor: Actor, projectId: string) {
    if (actor.role !== "SUPERVISOR") throw new ForbiddenException("Only supervisors can schedule meetings.");
    const rows = await tx.$queryRaw<{ id: string; status: string }[]>`SELECT p.id,p.status FROM labassist_student.projects p WHERE p.id=${projectId}::uuid AND labassist_student.project_supervisor(${actor.id}::uuid,p.id) FOR SHARE`;
    if (!rows.length) throw new NotFoundException("Project not found.");
    if (["COMPLETED", "ARCHIVED"].includes(rows[0].status)) throw new BadRequestException("Completed projects cannot receive new meetings.");
    const students = await tx.$queryRaw<{ id: string }[]>`SELECT s.student_id AS id FROM labassist_student.project_students s JOIN labassist_student.accounts a ON a.id=s.student_id
      WHERE s.project_id=${projectId}::uuid AND s.left_at IS NULL AND a.status='ACTIVE' ORDER BY s.student_id`;
    if (!students.length) throw new BadRequestException("The project group has no active students.");
    return students.map((s) => s.id);
  }
  private async meetingForUpdate(tx: Tx, id: string) {
    const rows = await tx.$queryRaw<MeetingRow[]>`SELECT m.id,m.organizer_id,m.project_id,m.title,m.agenda,m.meeting_type,m.starts_at,m.ends_at,m.location,m.meeting_url,m.status,m.revision,m.schedule_revision,'' AS derived
      FROM labassist_student.meetings m WHERE m.id=${id}::uuid FOR UPDATE`;
    if (!rows.length) throw new NotFoundException("Meeting not found.");
    return rows[0];
  }
  private async derivedStatus(tx: Tx, id: string) {
    const rows = await tx.$queryRaw<{ status: string }[]>`SELECT ${STATUS_SQL} AS status FROM labassist_student.meetings m WHERE m.id=${id}::uuid`;
    return rows[0]?.status;
  }
  /** Reminders exist only for confirmed meetings and only for the confirmed schedule revision. */
  private async syncReminders(tx: Tx, meetingId: string) {
    const status = await this.derivedStatus(tx, meetingId);
    if (status === "CONFIRMED") {
      await tx.$executeRaw`INSERT INTO labassist_student.meeting_reminders(meeting_id,account_id,kind,schedule_revision,due_at)
        SELECT m.id,p.account_id,k.kind,m.schedule_revision,m.starts_at-k.lead FROM labassist_student.meetings m
        JOIN labassist_student.meeting_participants p ON p.meeting_id=m.id
        CROSS JOIN (VALUES ('24H',interval '24 hours'),('15M',interval '15 minutes')) k(kind,lead)
        WHERE m.id=${meetingId}::uuid ON CONFLICT(meeting_id,account_id,kind,schedule_revision) DO UPDATE SET status='PENDING',processed_at=NULL,due_at=excluded.due_at
        WHERE labassist_student.meeting_reminders.status='CANCELLED'`;
    } else {
      await tx.$executeRaw`UPDATE labassist_student.meeting_reminders SET status='CANCELLED',processed_at=clock_timestamp() WHERE meeting_id=${meetingId}::uuid AND status='PENDING'`;
    }
    return status;
  }

  /** Creates one meeting or a finite weekly series for exactly one complete project group. Idempotent per request key. */
  async scheduleWithin(tx: Tx, actor: Actor, projectId: string, requestKey: string, schedule: Schedule, link?: { requestId: string }) {
    const students = await this.supervisedProject(tx, actor, projectId);
    const payload = { projectId, title: schedule.title, agenda: schedule.agenda, type: schedule.type, startsAt: schedule.startsAt.toISOString(), endsAt: schedule.endsAt.toISOString(), location: schedule.location, meetingUrl: schedule.meetingUrl, occurrences: schedule.occurrences };
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7263, hashtext(${actor.id + requestKey}))`;
    if (schedule.occurrences > 1) {
      const existing = await tx.$queryRaw<{ id: string; request_payload: unknown }[]>`SELECT id,request_payload FROM labassist_student.meeting_series WHERE organizer_id=${actor.id}::uuid AND request_key=${requestKey}::uuid`;
      if (existing.length) {
        if (canonical(existing[0].request_payload) !== canonical(payload)) throw new ConflictException("This request key was already used with different details.");
        const ids = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM labassist_student.meetings WHERE series_id=${existing[0].id}::uuid ORDER BY series_index`;
        return { seriesId: existing[0].id, meetingIds: ids.map((x) => x.id), created: false };
      }
    } else {
      const existing = await tx.$queryRaw<{ id: string; request_payload: unknown }[]>`SELECT id,request_payload FROM labassist_student.meetings WHERE organizer_id=${actor.id}::uuid AND request_key=${requestKey}::uuid`;
      if (existing.length) {
        if (canonical(existing[0].request_payload) !== canonical(payload)) throw new ConflictException("This request key was already used with different details.");
        return { seriesId: null, meetingIds: [existing[0].id], created: false };
      }
    }
    const now = this.now();
    const slots = schedule.occurrences > 1 ? weeklyOccurrences(schedule.startsAt, schedule.endsAt, schedule.occurrences, MEETING_TIME_ZONE) : [{ index: 0, startsAt: schedule.startsAt, endsAt: schedule.endsAt }];
    for (const slot of slots) validateWindow(slot.startsAt, slot.endsAt, now);
    await this.lockAccounts(tx, [actor.id, ...students]);
    await this.assertNoConflicts(tx, [actor.id, ...students], slots);
    let seriesId: string | null = null;
    if (schedule.occurrences > 1) {
      const series = await tx.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.meeting_series(organizer_id,project_id,request_key,request_payload,occurrences,time_zone)
        VALUES(${actor.id}::uuid,${projectId}::uuid,${requestKey}::uuid,${JSON.stringify(payload)}::jsonb,${schedule.occurrences},${MEETING_TIME_ZONE}) RETURNING id`;
      seriesId = series[0].id;
    }
    const meetingIds: string[] = [];
    for (const slot of slots) {
      const key = seriesId ? derivedKey(requestKey, slot.index) : requestKey;
      const rows = await tx.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.meetings(organizer_id,project_id,request_key,request_payload,title,agenda,starts_at,ends_at,location,meeting_url,updated_by,meeting_type,series_id,series_index,request_id)
        VALUES(${actor.id}::uuid,${projectId}::uuid,${key}::uuid,${JSON.stringify(payload)}::jsonb,${schedule.title},${schedule.agenda},${slot.startsAt},${slot.endsAt},${schedule.location},${schedule.meetingUrl},${actor.id}::uuid,${schedule.type},${seriesId}::uuid,${seriesId ? slot.index : null},${link?.requestId ?? null}::uuid) RETURNING id`;
      const id = rows[0].id;
      meetingIds.push(id);
      await tx.$executeRaw`INSERT INTO labassist_student.meeting_participants(meeting_id,account_id,invited_by,response,responded_at,responded_schedule_revision) VALUES(${id}::uuid,${actor.id}::uuid,${actor.id}::uuid,'ACCEPTED',clock_timestamp(),0)`;
      await tx.$executeRaw`INSERT INTO labassist_student.meeting_participants(meeting_id,account_id,invited_by) SELECT ${id}::uuid,x,${actor.id}::uuid FROM unnest(${students}::uuid[]) x`;
      await tx.$executeRaw`INSERT INTO labassist_student.meeting_response_history(meeting_id,account_id,schedule_revision,response) SELECT ${id}::uuid,x,0,'PENDING' FROM unnest(${students}::uuid[]) x`;
    }
    await this.notify(tx, `meeting-invite:${meetingIds[0]}:0`, "MEETING_INVITE", actor.id, { meetingId: meetingIds[0] }, students, { occurrences: slots.length, type: schedule.type });
    return { seriesId, meetingIds, created: true };
  }

  private schedule(input: { title: string; agenda?: string; type: MeetingType; startsAt: string; endsAt: string; location?: string; meetingUrl?: string | null; occurrences?: number }): Schedule {
    return { title: input.title.trim(), agenda: input.agenda?.trim() ?? "", type: input.type, startsAt: instant(input.startsAt, "start time"), endsAt: instant(input.endsAt, "end time"), location: input.location?.trim() ?? "", meetingUrl: validateMeetingUrl(input.type, input.meetingUrl), occurrences: input.occurrences && input.occurrences > 1 ? input.occurrences : 1 };
  }
  async create(actor: Actor, input: CreateMeetingInput) {
    const result = await this.db.$transaction((tx) => this.scheduleWithin(tx, actor, input.projectId, input.requestId, this.schedule(input)), { timeout: 30000 });
    return this.get(actor, result.meetingIds[0]).then((meeting) => ({ ...meeting, seriesMeetingIds: result.meetingIds }));
  }

  async update(actor: Actor, id: string, input: UpdateMeetingInput) {
    await this.db.$transaction(async (tx) => {
      const current = await this.meetingForUpdate(tx, id);
      if (current.organizer_id !== actor.id || !current.meeting_type) throw new ForbiddenException("Only the organizing supervisor can change this meeting.");
      if (current.status !== "SCHEDULED") throw new ConflictException("Cancelled meetings cannot be changed.");
      if (current.revision !== input.expectedRevision) throw new ConflictException("The meeting changed. Reload and try again.");
      const type = input.type ?? current.meeting_type;
      const startsAt = input.startsAt ? instant(input.startsAt, "start time") : current.starts_at, endsAt = input.endsAt ? instant(input.endsAt, "end time") : current.ends_at;
      const scheduleChanged = startsAt.getTime() !== current.starts_at.getTime() || endsAt.getTime() !== current.ends_at.getTime() || type !== current.meeting_type;
      const url = input.meetingUrl === undefined ? (type === "ONLINE" ? current.meeting_url : null) : validateMeetingUrl(type, input.meetingUrl);
      if (url && type !== "ONLINE") throw new BadRequestException("Only online meetings can store a Google Meet link.");
      const participants = (await tx.$queryRaw<{ account_id: string }[]>`SELECT account_id FROM labassist_student.meeting_participants WHERE meeting_id=${id}::uuid`).map((r) => r.account_id);
      const students = participants.filter((p) => p !== actor.id);
      if (scheduleChanged) {
        validateWindow(startsAt, endsAt, this.now());
        await this.lockAccounts(tx, participants);
        await this.assertNoConflicts(tx, participants, [{ startsAt, endsAt }], [id]);
      }
      const nextSchedule = current.schedule_revision + (scheduleChanged ? 1 : 0);
      await tx.$executeRaw`UPDATE labassist_student.meetings SET title=${input.title?.trim() ?? current.title},agenda=${input.agenda?.trim() ?? current.agenda},meeting_type=${type},starts_at=${startsAt},ends_at=${endsAt},
        location=${input.location?.trim() ?? current.location},meeting_url=${url},schedule_revision=${nextSchedule},updated_by=${actor.id}::uuid WHERE id=${id}::uuid`;
      if (scheduleChanged) {
        // Acceptances apply to one schedule revision only: every student must accept the new schedule again.
        await tx.$executeRaw`UPDATE labassist_student.meeting_participants SET response='PENDING',response_note='',proposed_starts_at=NULL,proposed_ends_at=NULL,proposed_type=NULL,responded_schedule_revision=NULL WHERE meeting_id=${id}::uuid AND account_id<>${actor.id}::uuid`;
        await tx.$executeRaw`INSERT INTO labassist_student.meeting_response_history(meeting_id,account_id,schedule_revision,response) SELECT ${id}::uuid,x,${nextSchedule},'PENDING' FROM unnest(${students}::uuid[]) x`;
        await tx.$executeRaw`UPDATE labassist_student.meeting_reminders SET status='CANCELLED',processed_at=clock_timestamp() WHERE meeting_id=${id}::uuid AND status='PENDING'`;
        await this.notify(tx, `meeting-rescheduled:${id}:${nextSchedule}`, "MEETING_RESCHEDULED", actor.id, { meetingId: id }, students, { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), type });
      } else {
        await this.notify(tx, `meeting-updated:${id}:${current.revision + 1}`, "MEETING_UPDATED", actor.id, { meetingId: id }, students, {});
      }
      await this.syncReminders(tx, id);
    }, { timeout: 30000 });
    return this.get(actor, id);
  }

  async cancel(actor: Actor, id: string, input: CancelMeetingInput) {
    await this.db.$transaction(async (tx) => {
      const current = await this.meetingForUpdate(tx, id);
      if (current.organizer_id !== actor.id || !current.meeting_type) throw new ForbiddenException("Only the organizing supervisor can cancel this meeting.");
      if (current.status !== "SCHEDULED") throw new ConflictException("This meeting is already closed.");
      if (current.revision !== input.expectedRevision) throw new ConflictException("The meeting changed. Reload and try again.");
      await tx.$executeRaw`UPDATE labassist_student.meetings SET status='CANCELLED',cancelled_at=clock_timestamp(),cancelled_by=${actor.id}::uuid,cancel_reason=${input.reason?.trim() ?? ""},updated_by=${actor.id}::uuid WHERE id=${id}::uuid`;
      await tx.$executeRaw`UPDATE labassist_student.meeting_reminders SET status='CANCELLED',processed_at=clock_timestamp() WHERE meeting_id=${id}::uuid AND status='PENDING'`;
      const students = await tx.$queryRaw<{ account_id: string }[]>`SELECT account_id FROM labassist_student.meeting_participants WHERE meeting_id=${id}::uuid AND account_id<>${actor.id}::uuid`;
      await this.notify(tx, `meeting-cancelled:${id}`, "MEETING_CANCELLED", actor.id, { meetingId: id }, students.map((s) => s.account_id), { reason: input.reason?.trim() ?? "" });
    }, { timeout: 30000 });
    return this.get(actor, id);
  }

  async respond(actor: Actor, id: string, input: RespondInput) {
    await this.db.$transaction(async (tx) => {
      const current = await this.meetingForUpdate(tx, id);
      const mine = await tx.$queryRaw<{ response: string }[]>`SELECT response FROM labassist_student.meeting_participants WHERE meeting_id=${id}::uuid AND account_id=${actor.id}::uuid FOR UPDATE`;
      if (!mine.length || !current.meeting_type) throw new NotFoundException("Meeting not found.");
      if (actor.id === current.organizer_id || actor.role !== "STUDENT") throw new ForbiddenException("Only invited students respond to meeting invitations.");
      if (current.status !== "SCHEDULED" || current.starts_at <= this.now()) throw new ConflictException("This invitation is closed.");
      if (current.schedule_revision !== input.expectedScheduleRevision) throw new ConflictException("The meeting schedule changed. Review the new time before responding.");
      const proposalStarts = input.proposedStartsAt ? instant(input.proposedStartsAt, "proposed start") : null, proposalEnds = input.proposedEndsAt ? instant(input.proposedEndsAt, "proposed end") : null;
      if (input.response !== "CHANGE_REQUESTED" && (proposalStarts || proposalEnds || input.proposedType)) throw new BadRequestException("Proposals are only allowed when requesting changes.");
      if (!!proposalStarts !== !!proposalEnds) throw new BadRequestException("Enter both proposed start and end times.");
      if (proposalStarts && proposalEnds) validateWindow(proposalStarts, proposalEnds, this.now());
      if (input.response === "CHANGE_REQUESTED" && !proposalStarts && !input.proposedType && !input.note?.trim()) throw new BadRequestException("Describe the requested change.");
      if (input.response === "ACCEPTED" && mine[0].response !== "ACCEPTED") {
        await this.lockAccounts(tx, [actor.id]);
        await this.assertNoConflicts(tx, [actor.id], [{ startsAt: current.starts_at, endsAt: current.ends_at }], [id]);
      }
      const note = input.note?.trim() ?? "";
      await tx.$executeRaw`UPDATE labassist_student.meeting_participants SET response=${input.response},response_note=${note},proposed_starts_at=${proposalStarts},proposed_ends_at=${proposalEnds},proposed_type=${input.proposedType ?? null},responded_schedule_revision=${current.schedule_revision}
        WHERE meeting_id=${id}::uuid AND account_id=${actor.id}::uuid`;
      const history = await tx.$queryRaw<{ id: bigint }[]>`INSERT INTO labassist_student.meeting_response_history(meeting_id,account_id,schedule_revision,response,note,proposed_starts_at,proposed_ends_at,proposed_type)
        VALUES(${id}::uuid,${actor.id}::uuid,${current.schedule_revision},${input.response},${note},${proposalStarts},${proposalEnds},${input.proposedType ?? null}) RETURNING id`;
      await this.notify(tx, `meeting-response:${id}:${history[0].id}`, "MEETING_RESPONSE", actor.id, { meetingId: id }, [current.organizer_id], { response: input.response });
      const status = await this.syncReminders(tx, id);
      if (status === "CONFIRMED") {
        const everyone = await tx.$queryRaw<{ account_id: string }[]>`SELECT account_id FROM labassist_student.meeting_participants WHERE meeting_id=${id}::uuid`;
        await this.notify(tx, `meeting-confirmed:${id}:${current.schedule_revision}`, "MEETING_CONFIRMED", actor.id, { meetingId: id }, everyone.map((x) => x.account_id), {}, true);
      }
    }, { timeout: 30000 });
    return this.get(actor, id);
  }

  async list(actor: Actor, query: RangeQuery) {
    const now = Date.now();
    const from = query.from ? instant(query.from, "start date") : new Date(now - 400 * 86400000), to = query.to ? instant(query.to, "end date") : new Date(now + 400 * 86400000);
    if (to <= from || to.getTime() - from.getTime() > 800 * 86400000) throw new BadRequestException("Choose a shorter calendar range.");
    const ids = await this.db.$queryRaw<{ id: string }[]>`SELECT m.id FROM labassist_student.meetings m WHERE m.meeting_type IS NOT NULL AND m.starts_at<${to} AND m.ends_at>${from}
      AND (m.organizer_id=${actor.id}::uuid OR EXISTS(SELECT 1 FROM labassist_student.meeting_participants p WHERE p.meeting_id=m.id AND p.account_id=${actor.id}::uuid)) ORDER BY m.starts_at LIMIT 500`;
    return this.describe(actor, ids.map((x) => x.id), false);
  }
  async get(actor: Actor, id: string) {
    const [meeting] = await this.describe(actor, [id], true);
    if (!meeting) throw new NotFoundException("Meeting not found.");
    return meeting;
  }
  private async describe(actor: Actor, ids: string[], detailed: boolean) {
    if (!ids.length) return [];
    const rows = await this.db.$queryRaw<any[]>`SELECT m.id,m.title,m.agenda,m.meeting_type AS type,m.starts_at AS "startsAt",m.ends_at AS "endsAt",m.location,m.meeting_url AS "meetingUrl",
      ${STATUS_SQL} AS status,m.revision,m.schedule_revision AS "scheduleRevision",m.series_id AS "seriesId",m.series_index AS "seriesIndex",m.request_id AS "requestId",
      m.cancelled_at AS "cancelledAt",m.cancel_reason AS "cancelReason",m.project_id AS "projectId",p.name AS "projectName",
      json_build_object('id',o.id,'fullName',o.full_name) AS organizer,(m.organizer_id=${actor.id}::uuid) AS "canManage",
      (SELECT count(*)::int FROM labassist_student.meetings sm WHERE sm.series_id=m.series_id) AS "seriesSize",
      COALESCE((SELECT json_agg(json_build_object('accountId',a.id,'fullName',a.full_name,'role',a.role,'response',mp.response,'note',mp.response_note,'respondedAt',mp.responded_at,
        'proposedStartsAt',mp.proposed_starts_at,'proposedEndsAt',mp.proposed_ends_at,'proposedType',mp.proposed_type) ORDER BY a.full_name)
        FROM labassist_student.meeting_participants mp JOIN labassist_student.accounts a ON a.id=mp.account_id WHERE mp.meeting_id=m.id AND mp.account_id<>m.organizer_id),'[]'::json) AS participants
      FROM labassist_student.meetings m JOIN labassist_student.accounts o ON o.id=m.organizer_id LEFT JOIN labassist_student.projects p ON p.id=m.project_id
      WHERE m.id=ANY(${ids}::uuid[]) AND m.meeting_type IS NOT NULL AND labassist_student.meeting_access(${actor.id}::uuid,m.id) ORDER BY m.starts_at`;
    for (const row of rows) {
      row.myResponse = row.participants.find((p: { accountId: string }) => p.accountId === actor.id)?.response ?? null;
      row.acceptedCount = row.participants.filter((p: { response: string }) => p.response === "ACCEPTED").length;
      if (row.type !== "ONLINE") row.meetingUrl = null;
    }
    if (detailed && rows.length) {
      const id = rows[0].id;
      rows[0].notes = await this.notes(actor, id);
      rows[0].revisions = await this.db.$queryRaw`SELECT revision,schedule_revision AS "scheduleRevision",title,meeting_type AS type,starts_at AS "startsAt",ends_at AS "endsAt",status,created_at AS "createdAt" FROM labassist_student.meeting_revisions WHERE meeting_id=${id}::uuid ORDER BY revision`;
      rows[0].responseHistory = await this.db.$queryRaw`SELECT h.account_id AS "accountId",a.full_name AS "fullName",h.schedule_revision AS "scheduleRevision",h.response,h.note,h.proposed_starts_at AS "proposedStartsAt",h.proposed_ends_at AS "proposedEndsAt",h.proposed_type AS "proposedType",h.created_at AS "createdAt"
        FROM labassist_student.meeting_response_history h JOIN labassist_student.accounts a ON a.id=h.account_id WHERE h.meeting_id=${id}::uuid ORDER BY h.id`;
    }
    return rows;
  }

  private async noteAccess(actor: Actor, meetingId: string) {
    const rows = await this.db.$queryRaw<{ ok: boolean }[]>`SELECT EXISTS(SELECT 1 FROM labassist_student.meetings m WHERE m.id=${meetingId}::uuid AND m.meeting_type IS NOT NULL AND labassist_student.meeting_access(${actor.id}::uuid,m.id)) AS ok`;
    if (!rows[0]?.ok) throw new NotFoundException("Meeting not found.");
  }
  /** Private notes are returned only to their author; public notes to meeting participants. */
  notes(actor: Actor, meetingId: string) {
    return this.db.$queryRaw<any[]>`SELECT n.id,n.visibility,n.body,n.revision,n.created_at AS "createdAt",n.updated_at AS "updatedAt",json_build_object('id',a.id,'fullName',a.full_name) AS author,(n.author_id=${actor.id}::uuid) AS mine
      FROM labassist_student.meeting_notes n JOIN labassist_student.accounts a ON a.id=n.author_id
      WHERE n.meeting_id=${meetingId}::uuid AND n.deleted_at IS NULL AND (n.author_id=${actor.id}::uuid OR n.visibility='PUBLIC' AND labassist_student.meeting_access(${actor.id}::uuid,n.meeting_id)) ORDER BY n.created_at,n.id`;
  }
  async listNotes(actor: Actor, meetingId: string) {
    await this.noteAccess(actor, meetingId);
    return this.notes(actor, meetingId);
  }
  async addNote(actor: Actor, meetingId: string, input: NoteInput) {
    await this.noteAccess(actor, meetingId);
    const rows = await this.db.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.meeting_notes(meeting_id,author_id,visibility,body) VALUES(${meetingId}::uuid,${actor.id}::uuid,${input.visibility},${input.body.trim()}) RETURNING id`;
    return { id: rows[0].id };
  }
  async updateNote(actor: Actor, meetingId: string, noteId: string, input: NoteUpdate) {
    await this.noteAccess(actor, meetingId);
    const rows = await this.db.$queryRaw<{ id: string }[]>`UPDATE labassist_student.meeting_notes SET visibility=COALESCE(${input.visibility ?? null},visibility),body=COALESCE(${input.body?.trim() ?? null},body),revision=revision+1,updated_at=clock_timestamp()
      WHERE id=${noteId}::uuid AND meeting_id=${meetingId}::uuid AND author_id=${actor.id}::uuid AND deleted_at IS NULL AND revision=${input.expectedRevision} RETURNING id`;
    if (!rows.length) throw new ConflictException("The note was not found or changed. Reload and try again.");
    return { id: noteId };
  }
  async deleteNote(actor: Actor, meetingId: string, noteId: string) {
    await this.noteAccess(actor, meetingId);
    const rows = await this.db.$queryRaw<{ id: string }[]>`UPDATE labassist_student.meeting_notes SET deleted_at=clock_timestamp() WHERE id=${noteId}::uuid AND meeting_id=${meetingId}::uuid AND author_id=${actor.id}::uuid AND deleted_at IS NULL RETURNING id`;
    if (!rows.length) throw new NotFoundException("Note not found.");
    return { id: noteId };
  }

  async options(actor: Actor) {
    if (actor.role === "STUDENT")
      return this.db.$queryRaw`SELECT p.id,p.name,COALESCE((SELECT json_agg(json_build_object('id',a.id,'fullName',a.full_name) ORDER BY a.full_name) FROM labassist_student.project_supervisors ps JOIN labassist_student.accounts a ON a.id=ps.supervisor_id AND a.status='ACTIVE' WHERE ps.project_id=p.id),'[]'::json) AS supervisors,
        COALESCE((SELECT json_agg(json_build_object('id',a.id,'fullName',a.full_name) ORDER BY a.full_name) FROM labassist_student.project_students s JOIN labassist_student.accounts a ON a.id=s.student_id AND a.status='ACTIVE' WHERE s.project_id=p.id AND s.left_at IS NULL),'[]'::json) AS students
        FROM labassist_student.projects p WHERE labassist_student.team_member(${actor.id}::uuid,p.id) AND p.status NOT IN ('COMPLETED','ARCHIVED') ORDER BY p.name`;
    if (actor.role === "SUPERVISOR")
      return this.db.$queryRaw`SELECT p.id,p.name,'[]'::json AS supervisors,COALESCE((SELECT json_agg(json_build_object('id',a.id,'fullName',a.full_name) ORDER BY a.full_name) FROM labassist_student.project_students s JOIN labassist_student.accounts a ON a.id=s.student_id AND a.status='ACTIVE' WHERE s.project_id=p.id AND s.left_at IS NULL),'[]'::json) AS students
        FROM labassist_student.projects p WHERE labassist_student.project_supervisor(${actor.id}::uuid,p.id) AND p.status NOT IN ('COMPLETED','ARCHIVED') ORDER BY p.name`;
    return [];
  }

  // ----- Student requests -----
  private async requestForUpdate(tx: Tx, id: string) {
    const rows = await tx.$queryRaw<any[]>`SELECT * FROM labassist_student.meeting_requests WHERE id=${id}::uuid FOR UPDATE`;
    if (!rows.length) throw new NotFoundException("Meeting request not found.");
    return rows[0];
  }
  private async teamOf(tx: Tx, projectId: string) {
    return (await tx.$queryRaw<{ id: string }[]>`SELECT s.student_id AS id FROM labassist_student.project_students s JOIN labassist_student.accounts a ON a.id=s.student_id WHERE s.project_id=${projectId}::uuid AND s.left_at IS NULL AND a.status='ACTIVE'`).map((x) => x.id);
  }
  async createRequest(actor: Actor, input: CreateRequestInput) {
    if (actor.role !== "STUDENT") throw new ForbiddenException("Only students submit meeting requests.");
    const startsAt = instant(input.startsAt, "start time"), endsAt = instant(input.endsAt, "end time");
    const id = await this.db.$transaction(async (tx) => {
      const allowed = await tx.$queryRaw<{ ok: boolean; supervisor: boolean }[]>`SELECT labassist_student.team_member(${actor.id}::uuid,${input.projectId}::uuid) AS ok,
        EXISTS(SELECT 1 FROM labassist_student.accounts a WHERE a.id=${input.supervisorId}::uuid AND a.role='SUPERVISOR' AND a.status='ACTIVE' AND labassist_student.project_supervisor(a.id,${input.projectId}::uuid)) AS supervisor`;
      if (!allowed[0]?.ok) throw new NotFoundException("Project not found.");
      if (!allowed[0].supervisor) throw new BadRequestException("Choose a supervisor of this project.");
      const existing = await tx.$queryRaw<any[]>`SELECT * FROM labassist_student.meeting_requests WHERE requested_by=${actor.id}::uuid AND request_key=${input.requestId}::uuid`;
      if (existing.length) {
        const e = existing[0];
        if (e.project_id !== input.projectId || e.supervisor_id !== input.supervisorId || e.title !== input.title.trim() || e.starts_at.getTime() !== startsAt.getTime() || e.ends_at.getTime() !== endsAt.getTime() || e.meeting_type !== input.type) throw new ConflictException("This request key was already used with different details.");
        return e.id as string;
      }
      validateWindow(startsAt, endsAt, this.now());
      const rows = await tx.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.meeting_requests(project_id,requested_by,supervisor_id,request_key,title,agenda,meeting_type,starts_at,ends_at,recurrence_occurrences)
        VALUES(${input.projectId}::uuid,${actor.id}::uuid,${input.supervisorId}::uuid,${input.requestId}::uuid,${input.title.trim()},${input.agenda?.trim() ?? ""},${input.type},${startsAt},${endsAt},${input.occurrences && input.occurrences > 1 ? input.occurrences : null}) RETURNING id`;
      await tx.$executeRaw`INSERT INTO labassist_student.meeting_request_history(request_id,actor_id,action) VALUES(${rows[0].id}::uuid,${actor.id}::uuid,'SUBMITTED')`;
      const team = await this.teamOf(tx, input.projectId);
      await this.notify(tx, `meeting-request:${rows[0].id}:0`, "MEETING_REQUEST", actor.id, { requestId: rows[0].id }, [input.supervisorId, ...team], { action: "SUBMITTED" });
      return rows[0].id;
    }, { timeout: 30000 });
    return this.getRequest(actor, id);
  }
  private async studentEditable(tx: Tx, actor: Actor, id: string, expectedRevision: number) {
    const request = await this.requestForUpdate(tx, id);
    const ok = await tx.$queryRaw<{ ok: boolean }[]>`SELECT labassist_student.team_member(${actor.id}::uuid,${request.project_id}::uuid) AS ok`;
    if (!ok[0]?.ok || actor.role !== "STUDENT") throw new NotFoundException("Meeting request not found.");
    if (!["PENDING", "CHANGES_PROPOSED"].includes(request.status)) throw new ConflictException("This request is already closed.");
    if (request.revision !== expectedRevision) throw new ConflictException("The request changed. Reload and try again.");
    return request;
  }
  async updateRequest(actor: Actor, id: string, input: UpdateRequestInput) {
    await this.db.$transaction(async (tx) => {
      const r = await this.studentEditable(tx, actor, id, input.expectedRevision);
      const startsAt = input.startsAt ? instant(input.startsAt, "start time") : r.starts_at, endsAt = input.endsAt ? instant(input.endsAt, "end time") : r.ends_at;
      validateWindow(startsAt, endsAt, this.now());
      const occurrences = input.occurrences === undefined ? r.recurrence_occurrences : input.occurrences > 1 ? input.occurrences : null;
      await tx.$executeRaw`UPDATE labassist_student.meeting_requests SET title=${input.title?.trim() ?? r.title},agenda=${input.agenda?.trim() ?? r.agenda},meeting_type=${input.type ?? r.meeting_type},starts_at=${startsAt},ends_at=${endsAt},recurrence_occurrences=${occurrences},
        status='PENDING',proposed_starts_at=NULL,proposed_ends_at=NULL,proposed_type=NULL,revision=revision+1,updated_at=clock_timestamp() WHERE id=${id}::uuid`;
      await tx.$executeRaw`INSERT INTO labassist_student.meeting_request_history(request_id,actor_id,action) VALUES(${id}::uuid,${actor.id}::uuid,'UPDATED')`;
      await this.notify(tx, `meeting-request:${id}:${r.revision + 1}`, "MEETING_REQUEST", actor.id, { requestId: id }, [r.supervisor_id], { action: "UPDATED" });
    }, { timeout: 30000 });
    return this.getRequest(actor, id);
  }
  async withdrawRequest(actor: Actor, id: string, input: RevisionInput) {
    await this.db.$transaction(async (tx) => {
      const r = await this.studentEditable(tx, actor, id, input.expectedRevision);
      await tx.$executeRaw`UPDATE labassist_student.meeting_requests SET status='WITHDRAWN',revision=revision+1,updated_at=clock_timestamp() WHERE id=${id}::uuid`;
      await tx.$executeRaw`INSERT INTO labassist_student.meeting_request_history(request_id,actor_id,action,note) VALUES(${id}::uuid,${actor.id}::uuid,'WITHDRAWN',${input.note?.trim() ?? ""})`;
      await this.notify(tx, `meeting-request:${id}:${r.revision + 1}`, "MEETING_REQUEST", actor.id, { requestId: id }, [r.supervisor_id], { action: "WITHDRAWN" });
    });
    return this.getRequest(actor, id);
  }
  private async supervisorPending(tx: Tx, actor: Actor, id: string, expectedRevision: number) {
    const r = await this.requestForUpdate(tx, id);
    const ok = await tx.$queryRaw<{ ok: boolean }[]>`SELECT labassist_student.project_supervisor(${actor.id}::uuid,${r.project_id}::uuid) AS ok`;
    if (actor.role !== "SUPERVISOR" || r.supervisor_id !== actor.id || !ok[0]?.ok) throw new NotFoundException("Meeting request not found.");
    if (!["PENDING", "CHANGES_PROPOSED"].includes(r.status)) throw new ConflictException("This request is already closed.");
    if (r.revision !== expectedRevision) throw new ConflictException("The request changed. Reload and try again.");
    return r;
  }
  async declineRequest(actor: Actor, id: string, input: RevisionInput) {
    await this.db.$transaction(async (tx) => {
      const r = await this.supervisorPending(tx, actor, id, input.expectedRevision);
      await tx.$executeRaw`UPDATE labassist_student.meeting_requests SET status='DECLINED',response_note=${input.note?.trim() ?? ""},responded_by=${actor.id}::uuid,responded_at=clock_timestamp(),revision=revision+1,updated_at=clock_timestamp() WHERE id=${id}::uuid`;
      await tx.$executeRaw`INSERT INTO labassist_student.meeting_request_history(request_id,actor_id,action,note) VALUES(${id}::uuid,${actor.id}::uuid,'DECLINED',${input.note?.trim() ?? ""})`;
      await this.notify(tx, `meeting-request-response:${id}:${r.revision + 1}`, "MEETING_REQUEST_RESPONSE", actor.id, { requestId: id }, await this.teamOf(tx, r.project_id), { action: "DECLINED" });
    });
    return this.getRequest(actor, id);
  }
  async proposeRequest(actor: Actor, id: string, input: ProposeInput) {
    await this.db.$transaction(async (tx) => {
      const r = await this.supervisorPending(tx, actor, id, input.expectedRevision);
      const startsAt = instant(input.startsAt, "start time"), endsAt = instant(input.endsAt, "end time");
      validateWindow(startsAt, endsAt, this.now());
      await tx.$executeRaw`UPDATE labassist_student.meeting_requests SET status='CHANGES_PROPOSED',response_note=${input.note?.trim() ?? ""},proposed_starts_at=${startsAt},proposed_ends_at=${endsAt},proposed_type=${input.type ?? null},
        responded_by=${actor.id}::uuid,responded_at=clock_timestamp(),revision=revision+1,updated_at=clock_timestamp() WHERE id=${id}::uuid`;
      await tx.$executeRaw`INSERT INTO labassist_student.meeting_request_history(request_id,actor_id,action,note,data) VALUES(${id}::uuid,${actor.id}::uuid,'CHANGES_PROPOSED',${input.note?.trim() ?? ""},${JSON.stringify({ startsAt, endsAt, type: input.type ?? null })}::jsonb)`;
      await this.notify(tx, `meeting-request-response:${id}:${r.revision + 1}`, "MEETING_REQUEST_RESPONSE", actor.id, { requestId: id }, await this.teamOf(tx, r.project_id), { action: "CHANGES_PROPOSED" });
    });
    return this.getRequest(actor, id);
  }
  /** Accepting a request officially schedules it; the supervisor may adjust details first. */
  async acceptRequest(actor: Actor, id: string, input: AcceptRequestInput) {
    const result = await this.db.$transaction(async (tx) => {
      const r = await this.supervisorPending(tx, actor, id, input.expectedRevision);
      const type: MeetingType = input.type ?? r.proposed_type ?? r.meeting_type;
      const schedule = this.schedule({ title: input.title ?? r.title, agenda: input.agenda ?? r.agenda, type, startsAt: input.startsAt ?? (r.proposed_starts_at ?? r.starts_at).toISOString(), endsAt: input.endsAt ?? (r.proposed_ends_at ?? r.ends_at).toISOString(), location: input.location, meetingUrl: input.meetingUrl, occurrences: input.occurrences ?? r.recurrence_occurrences ?? 1 });
      const scheduled = await this.scheduleWithin(tx, actor, r.project_id, r.id, schedule, { requestId: r.id });
      await tx.$executeRaw`UPDATE labassist_student.meeting_requests SET status='ACCEPTED',meeting_id=${scheduled.meetingIds[0]}::uuid,series_id=${scheduled.seriesId}::uuid,response_note=${input.note?.trim() ?? ""},responded_by=${actor.id}::uuid,responded_at=clock_timestamp(),revision=revision+1,updated_at=clock_timestamp() WHERE id=${id}::uuid`;
      await tx.$executeRaw`INSERT INTO labassist_student.meeting_request_history(request_id,actor_id,action,note,data) VALUES(${id}::uuid,${actor.id}::uuid,'ACCEPTED',${input.note?.trim() ?? ""},${JSON.stringify({ meetingIds: scheduled.meetingIds })}::jsonb)`;
      await this.notify(tx, `meeting-request-response:${id}:${r.revision + 1}`, "MEETING_REQUEST_RESPONSE", actor.id, { requestId: id }, await this.teamOf(tx, r.project_id), { action: "ACCEPTED" });
      return scheduled;
    }, { timeout: 30000 });
    return { request: await this.getRequest(actor, id), meetingIds: result.meetingIds };
  }
  async listRequests(actor: Actor, single?: string) {
    const rows = await this.db.$queryRaw<any[]>`SELECT r.id,r.project_id AS "projectId",p.name AS "projectName",r.title,r.agenda,r.meeting_type AS type,r.starts_at AS "startsAt",r.ends_at AS "endsAt",r.recurrence_occurrences AS occurrences,r.status,
      r.response_note AS "responseNote",r.proposed_starts_at AS "proposedStartsAt",r.proposed_ends_at AS "proposedEndsAt",r.proposed_type AS "proposedType",r.meeting_id AS "meetingId",r.revision,r.created_at AS "createdAt",r.responded_at AS "respondedAt",
      json_build_object('id',rq.id,'fullName',rq.full_name) AS "requestedBy",json_build_object('id',sv.id,'fullName',sv.full_name) AS supervisor,
      COALESCE((SELECT json_agg(json_build_object('action',h.action,'note',h.note,'actor',ha.full_name,'createdAt',h.created_at) ORDER BY h.id) FROM labassist_student.meeting_request_history h JOIN labassist_student.accounts ha ON ha.id=h.actor_id WHERE h.request_id=r.id),'[]'::json) AS history
      FROM labassist_student.meeting_requests r JOIN labassist_student.projects p ON p.id=r.project_id JOIN labassist_student.accounts rq ON rq.id=r.requested_by JOIN labassist_student.accounts sv ON sv.id=r.supervisor_id
      WHERE labassist_student.meeting_request_access(${actor.id}::uuid,r.id) AND (${single ?? null}::uuid IS NULL OR r.id=${single ?? null}::uuid) ORDER BY r.created_at DESC LIMIT 300`;
    return rows;
  }
  async getRequest(actor: Actor, id: string) {
    const [row] = await this.listRequests(actor, id);
    if (!row) throw new NotFoundException("Meeting request not found.");
    return row;
  }

  // ----- Reminders -----
  /** Claims due reminders with SKIP LOCKED; safe for several API instances. `now` is injectable for tests. */
  async processDueReminders(now = this.now(), limit = 200) {
    return this.db.$transaction(async (tx) => {
      const due = await tx.$queryRaw<{ id: string; meeting_id: string; account_id: string; kind: string; schedule_revision: number; organizer_id: string; starts_at: Date; status: string; current_revision: number; derived: string }[]>`
        SELECT r.id,r.meeting_id,r.account_id,r.kind,r.schedule_revision,m.organizer_id,m.starts_at,m.status,m.schedule_revision AS current_revision,${STATUS_SQL} AS derived
        FROM labassist_student.meeting_reminders r JOIN labassist_student.meetings m ON m.id=r.meeting_id
        WHERE r.status='PENDING' AND r.due_at<=${now} ORDER BY r.due_at LIMIT ${limit} FOR UPDATE OF r SKIP LOCKED`;
      let sent = 0, skipped = 0;
      for (const r of due) {
        const valid = r.derived === "CONFIRMED" && r.current_revision === r.schedule_revision && now < r.starts_at && (r.kind === "15M" || now.getTime() < r.starts_at.getTime() - 15 * 60000);
        if (valid) {
          await this.notify(tx, `meeting-reminder:${r.id}`, "MEETING_REMINDER", r.organizer_id, { meetingId: r.meeting_id }, [r.account_id], { reminder: r.kind }, true);
          sent++;
        } else skipped++;
        await tx.$executeRaw`UPDATE labassist_student.meeting_reminders SET status=${valid ? "SENT" : "SKIPPED"},processed_at=${now} WHERE id=${r.id}::uuid`;
      }
      return { sent, skipped };
    }, { timeout: 30000 });
  }
}

@Injectable()
export class MeetingReminderWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running = false;
  private readonly logger = new Logger("MeetingReminders");
  constructor(private readonly meetings: MeetingsService) {}
  onModuleInit() {
    const enabled = process.env.MEETING_REMINDERS_ENABLED ?? (process.env.NODE_ENV === "test" ? "false" : "true");
    if (enabled !== "true") return;
    const interval = Math.max(5000, Number(process.env.MEETING_REMINDER_INTERVAL_MS) || 30000);
    this.timer = setInterval(() => void this.tick(), interval);
    this.timer.unref();
    void this.tick();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
  async tick() {
    if (this.running) return;
    this.running = true;
    try { await this.meetings.processDueReminders(); }
    catch (error) { this.logger.warn(`Reminder processing failed: ${(error as Error).message}`); }
    finally { this.running = false; }
  }
}

type Req0 = { actor: Actor };
@Controller("meetings")
@UseGuards(SessionGuard)
export class MeetingsController {
  constructor(private readonly service: MeetingsService) {}
  @Get("options") options(@Req() req: Req0) { return this.service.options(req.actor); }
  @Get() list(@Req() req: Req0, @Query() query: RangeQuery) { return this.service.list(req.actor, query); }
  @Post() create(@Req() req: Req0, @Body() body: CreateMeetingInput) { return this.service.create(req.actor, body); }
  @Get(":id") get(@Req() req: Req0, @Param("id", ParseUUIDPipe) id: string) { return this.service.get(req.actor, id); }
  @Patch(":id") update(@Req() req: Req0, @Param("id", ParseUUIDPipe) id: string, @Body() body: UpdateMeetingInput) { return this.service.update(req.actor, id, body); }
  @Post(":id/cancel") cancel(@Req() req: Req0, @Param("id", ParseUUIDPipe) id: string, @Body() body: CancelMeetingInput) { return this.service.cancel(req.actor, id, body); }
  @Post(":id/respond") respond(@Req() req: Req0, @Param("id", ParseUUIDPipe) id: string, @Body() body: RespondInput) { return this.service.respond(req.actor, id, body); }
  @Get(":id/notes") notes(@Req() req: Req0, @Param("id", ParseUUIDPipe) id: string) { return this.service.listNotes(req.actor, id); }
  @Post(":id/notes") addNote(@Req() req: Req0, @Param("id", ParseUUIDPipe) id: string, @Body() body: NoteInput) { return this.service.addNote(req.actor, id, body); }
  @Patch(":id/notes/:noteId") updateNote(@Req() req: Req0, @Param("id", ParseUUIDPipe) id: string, @Param("noteId", ParseUUIDPipe) noteId: string, @Body() body: NoteUpdate) { return this.service.updateNote(req.actor, id, noteId, body); }
  @Delete(":id/notes/:noteId") deleteNote(@Req() req: Req0, @Param("id", ParseUUIDPipe) id: string, @Param("noteId", ParseUUIDPipe) noteId: string) { return this.service.deleteNote(req.actor, id, noteId); }
}

@Controller("meeting-requests")
@UseGuards(SessionGuard)
export class MeetingRequestsController {
  constructor(private readonly service: MeetingsService) {}
  @Get() list(@Req() req: Req0) { return this.service.listRequests(req.actor); }
  @Post() create(@Req() req: Req0, @Body() body: CreateRequestInput) { return this.service.createRequest(req.actor, body); }
  @Get(":id") get(@Req() req: Req0, @Param("id", ParseUUIDPipe) id: string) { return this.service.getRequest(req.actor, id); }
  @Patch(":id") update(@Req() req: Req0, @Param("id", ParseUUIDPipe) id: string, @Body() body: UpdateRequestInput) { return this.service.updateRequest(req.actor, id, body); }
  @Post(":id/withdraw") withdraw(@Req() req: Req0, @Param("id", ParseUUIDPipe) id: string, @Body() body: RevisionInput) { return this.service.withdrawRequest(req.actor, id, body); }
  @Post(":id/decline") decline(@Req() req: Req0, @Param("id", ParseUUIDPipe) id: string, @Body() body: RevisionInput) { return this.service.declineRequest(req.actor, id, body); }
  @Post(":id/propose") propose(@Req() req: Req0, @Param("id", ParseUUIDPipe) id: string, @Body() body: ProposeInput) { return this.service.proposeRequest(req.actor, id, body); }
  @Post(":id/accept") accept(@Req() req: Req0, @Param("id", ParseUUIDPipe) id: string, @Body() body: AcceptRequestInput) { return this.service.acceptRequest(req.actor, id, body); }
}

@Module({ imports: [AuthModule], controllers: [MeetingsController, MeetingRequestsController], providers: [MeetingsService, MeetingReminderWorker], exports: [MeetingsService] })
export class MeetingsModule {}
