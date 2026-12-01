import { BadRequestException, ConflictException, ForbiddenException, Injectable } from "@nestjs/common";
import type { AttendanceDay, AttendanceTerm, PersonalAttendanceDay, WorkshopAttendanceStatus } from "../../../../shared/contracts/workshop-attendance";
import { Actor, Role } from "../common/security/identity";
import { Database } from "../database/database.service";
import { isWorkingDay } from "./rules";

@Injectable()
export class ManagerAttendanceService {
  constructor(private readonly db: Database) {}
  private manager(actor: Actor) { if (actor.role !== Role.WORKSHOP_MANAGER) throw new ForbiddenException("Workshop manager required."); }
  async terms(actor: Actor): Promise<AttendanceTerm[]> {
    this.manager(actor);
    return this.db.$queryRaw<AttendanceTerm[]>`SELECT id, name, to_char(starts_on,'YYYY-MM-DD') AS "startsOn", to_char(ends_on,'YYYY-MM-DD') AS "endsOn" FROM labassist_student.academic_terms WHERE starts_on <= (clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date AND (ends_on IS NULL OR ends_on >= (clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date) ORDER BY starts_on DESC, id`;
  }
  async day(actor: Actor, termId: string, day: string): Promise<AttendanceDay> {
    this.manager(actor);
    if (!isWorkingDay(day)) throw new BadRequestException("Choose a Sunday–Thursday date.");
    const active = await this.terms(actor);
    const term = active.find(t => t.id === termId);
    if (!term || day < term.startsOn || (term.endsOn && day > term.endsOn)) throw new BadRequestException("Choose a date in an active semester.");
    const rows = await this.db.$queryRaw<AttendanceDay[]>`
      SELECT ${termId}::text AS "termId", ${day}::text AS day,
       COALESCE((SELECT revision FROM labassist_student.workshop_attendance_confirmations WHERE term_id=${termId}::uuid AND day=${day}::date),0) AS revision,
       COALESCE((SELECT confirmed FROM labassist_student.workshop_attendance_confirmations WHERE term_id=${termId}::uuid AND day=${day}::date),false) AS confirmed,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('id',s.id,'name',s.full_name,'universityNumber',s.university_number,'project',p.name,'status',a.status,'revision',COALESCE(a.revision,-1),'absences',
         (SELECT count(*) FROM labassist_student.workshop_attendance h WHERE h.term_id=e.term_id AND h.student_id=e.student_id AND h.status='ABSENT' AND extract(dow from h.day) BETWEEN 0 AND 4 AND h.day <= (clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date)) ORDER BY s.full_name,s.id)
        FROM labassist_student.student_enrollments e JOIN labassist_student.accounts s ON s.id=e.student_id
        LEFT JOIN labassist_student.project_students ps ON ps.student_id=e.student_id AND ps.term_id=e.term_id AND ps.left_at IS NULL
        LEFT JOIN labassist_student.projects p ON p.id=ps.project_id
        LEFT JOIN labassist_student.workshop_attendance a ON a.term_id=e.term_id AND a.student_id=e.student_id AND a.day=${day}::date
        WHERE e.term_id=${termId}::uuid), '[]'::jsonb) AS students`;
    return rows[0]!;
  }
  async history(actor: Actor, termId: string, studentId: string): Promise<PersonalAttendanceDay[]> {
    this.manager(actor);
    if (!(await this.terms(actor)).some(term => term.id === termId)) throw new BadRequestException("Choose an active semester.");
    return this.db.$queryRaw<PersonalAttendanceDay[]>`SELECT to_char(a.day,'YYYY-MM-DD') AS day, a.status, a.revision FROM labassist_student.workshop_attendance a JOIN labassist_student.student_enrollments e ON e.term_id=a.term_id AND e.student_id=a.student_id WHERE a.term_id=${termId}::uuid AND a.student_id=${studentId}::uuid AND extract(dow from a.day) BETWEEN 0 AND 4 AND a.day <= (clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date ORDER BY a.day DESC`;
  }
  private failure(error: unknown): never {
    const message = String((error as { meta?: { message?: string } })?.meta?.message ?? "");
    if (/Revision conflict|request key reused/i.test(message)) throw new ConflictException("Attendance changed. Reload and retry.");
    if (/required|closed|working day|semester|term|check constraint/i.test(message)) throw new BadRequestException("Attendance could not be saved for this date or student.");
    throw error;
  }
  async save(actor: Actor, term: string, day: string, student: string, expected: number, status: WorkshopAttendanceStatus) {
    this.manager(actor);
    try { return await this.db.$queryRaw`SELECT labassist_student.save_daily_attendance(${actor.id}::uuid,${term}::uuid,${day}::date,${student}::uuid,${expected}::int,${status}) AS revision`; } catch (error) { this.failure(error); }
  }
  async confirm(actor: Actor, term: string, day: string, expected: number, request: string) {
    this.manager(actor);
    try { return await this.db.$queryRaw`SELECT labassist_student.confirm_daily_attendance(${actor.id}::uuid,${term}::uuid,${day}::date,${expected}::int,${request}::uuid) AS revision`; } catch (error) { this.failure(error); }
  }
}
