import { ForbiddenException, Injectable } from "@nestjs/common";
import type { SupervisedAttendanceStudent } from "../../../../shared/contracts/workshop-attendance";
import { Actor, Role } from "../common/security/identity";
import { Database } from "../database/database.service";

@Injectable()
export class SupervisorAttendanceService {
  constructor(private readonly db: Database) {}

  async read(actor: Actor): Promise<SupervisedAttendanceStudent[]> {
    if (actor.role !== Role.SUPERVISOR) throw new ForbiddenException("A supervisor session is required.");
    return this.db.$queryRaw<SupervisedAttendanceStudent[]>`
      SELECT s.id, s.full_name AS name, s.university_number AS "universityNumber",
        p.name AS project, t.id AS "termId", t.name AS "termName",
        COALESCE((SELECT jsonb_agg(jsonb_build_object('day',to_char(a.day,'YYYY-MM-DD'), 'status',a.status) ORDER BY a.day DESC)
          FROM labassist_student.workshop_attendance a
          JOIN labassist_student.workshop_attendance_confirmations c ON c.term_id=a.term_id AND c.day=a.day AND c.confirmed
          WHERE a.term_id=m.term_id AND a.student_id=m.student_id AND extract(dow FROM a.day) BETWEEN 0 AND 4), '[]'::jsonb) AS days
      FROM labassist_student.project_students m
      JOIN labassist_student.projects p ON p.id=m.project_id
      JOIN labassist_student.accounts s ON s.id=m.student_id
      JOIN labassist_student.academic_terms t ON t.id=m.term_id
      WHERE m.supervisor_id=${actor.id}::uuid AND m.left_at IS NULL
      ORDER BY t.starts_on DESC, s.full_name, s.id`;
  }

  async unresolved(actor: Actor) {
    if (actor.role !== Role.WORKSHOP_MANAGER && actor.role !== Role.DEPARTMENT_HEAD) throw new ForbiddenException("Workshop manager or department head required.");
    return this.db.$queryRaw<{ studentId: string; name: string; termId: string; project: string | null }[]>`
      SELECT s.id AS "studentId", s.full_name AS name, e.term_id AS "termId", p.name AS project
      FROM labassist_student.student_enrollments e
      JOIN labassist_student.accounts s ON s.id=e.student_id
      JOIN labassist_student.academic_terms t ON t.id=e.term_id
      LEFT JOIN labassist_student.project_students m ON m.student_id=e.student_id AND m.term_id=e.term_id AND m.left_at IS NULL
      LEFT JOIN labassist_student.projects p ON p.id=m.project_id
      LEFT JOIN labassist_student.accounts supervisor ON supervisor.id=m.supervisor_id
      WHERE (m.supervisor_id IS NULL OR supervisor.status<>'ACTIVE') AND t.starts_on <= (clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date
        AND (t.ends_on IS NULL OR t.ends_on >= (clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date)
      ORDER BY s.full_name,s.id`;
  }
}
