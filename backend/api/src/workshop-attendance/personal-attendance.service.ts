import { ForbiddenException, Injectable } from "@nestjs/common";
import type { AttendanceNotice, PersonalAttendanceTerm } from "../../../../shared/contracts/workshop-attendance";
import { Actor, Role } from "../common/security/identity";
import { Database } from "../database/database.service";

@Injectable()
export class PersonalAttendanceService {
  constructor(private readonly db: Database) {}

  async read(actor: Actor): Promise<PersonalAttendanceTerm[]> {
    if (actor.role !== Role.STUDENT) throw new ForbiddenException("A student session is required.");
    const rows = await this.db.$queryRaw<{ terms: PersonalAttendanceTerm[] }[]>`
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'termId', t.id, 'name', t.name, 'startsOn', to_char(t.starts_on, 'YYYY-MM-DD'),
        'endsOn', CASE WHEN t.ends_on IS NULL THEN NULL ELSE to_char(t.ends_on, 'YYYY-MM-DD') END,
        'days', COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'day', to_char(a.day, 'YYYY-MM-DD'), 'status', a.status, 'revision', a.revision
        ) ORDER BY a.day)
        FROM labassist_student.workshop_attendance a
        WHERE a.term_id = t.id AND a.student_id = ${actor.id}::uuid
          AND a.day <= (clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date
          AND EXTRACT(DOW FROM a.day) BETWEEN 0 AND 4), '[]'::jsonb)
      ) ORDER BY t.starts_on DESC, t.id), '[]'::jsonb) AS terms
      FROM labassist_student.academic_terms t
      JOIN labassist_student.student_enrollments e ON e.term_id = t.id
      WHERE e.student_id = ${actor.id}::uuid
        AND t.starts_on <= (clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date
        AND (t.ends_on IS NULL OR t.ends_on >= (clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date)
    `;
    return rows[0]?.terms ?? [];
  }
  async notices(actor: Actor): Promise<AttendanceNotice[]> {
    if (actor.role !== Role.STUDENT && actor.role !== Role.SUPERVISOR && actor.role !== Role.DEPARTMENT_HEAD) throw new ForbiddenException("An eligible session is required.");
    return this.db.$queryRaw<AttendanceNotice[]>`SELECT n.id, r.body, n.created_at AS "createdAt", i.read_at AS "readAt" FROM labassist_student.notification_inbox i JOIN labassist_student.notification_events n ON n.id=i.event_id JOIN labassist_student.workshop_records r ON r.id=n.workshop_record_id WHERE i.recipient_id=${actor.id}::uuid AND i.dismissed_at IS NULL AND r.category='attendance' ORDER BY n.created_at DESC`;
  }
}
