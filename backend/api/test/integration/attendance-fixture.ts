import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";

// Fixtures belong exclusively to the dedicated test database; callers roll back or clean up.
export async function attendanceFixture(tx: Prisma.TransactionClient) {
  if (!process.env.DATABASE_URL || !new URL(process.env.DATABASE_URL).pathname.endsWith("_test")) throw new Error("Attendance fixtures require a dedicated _test database");
  const suffix = randomUUID();
  const hash = "$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHRzYWx0c2FsdA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
  const head = randomUUID(), supervisor = randomUUID(), foreign = randomUUID(), term = randomUUID(), project = randomUUID();
  const students = [randomUUID(), randomUUID()];
  await tx.$executeRaw`INSERT INTO labassist_student.accounts(id,role,full_name,email,status,password_hash,activated_at) VALUES (${head}::uuid,'DEPARTMENT_HEAD','Fixture head',${`head-${suffix}@najah.edu`},'ACTIVE',${hash},now())`;
  const existing = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM labassist_student.accounts WHERE role='WORKSHOP_MANAGER' AND status='ACTIVE' LIMIT 1`;
  const manager = existing[0]?.id ?? randomUUID();
  if (!existing.length) await tx.$executeRaw`INSERT INTO labassist_student.accounts(id,role,full_name,email,status,password_hash,activated_at,created_by,employee_number)
    SELECT ${manager}::uuid,'WORKSHOP_MANAGER','Fixture manager',${`manager-${suffix}@najah.edu`},'ACTIVE',${hash},now(),${head}::uuid,n::text FROM generate_series(10000,99999) n WHERE NOT EXISTS (SELECT 1 FROM labassist_student.accounts WHERE employee_number=n::text) LIMIT 1`;
  for (const [id, label] of [[supervisor, "supervisor"], [foreign, "foreign"]]) {
    await tx.$executeRaw`INSERT INTO labassist_student.accounts(id,role,full_name,email,status,password_hash,activated_at,created_by,employee_number)
      SELECT ${id}::uuid,'SUPERVISOR',${label},${`${label}-${suffix}@najah.edu`},'ACTIVE',${hash},now(),${head}::uuid,n::text FROM generate_series(1000,9999) n WHERE NOT EXISTS (SELECT 1 FROM labassist_student.accounts WHERE employee_number=n::text) LIMIT 1`;
  }
  for (const id of students) {
    await tx.$executeRaw`INSERT INTO labassist_student.accounts(id,role,full_name,email,university_number,status,password_hash,activated_at,created_by)
      SELECT ${id}::uuid,'STUDENT','Fixture student','s'||n::text||'@stu.najah.edu',n::text,'ACTIVE',${hash},now(),${head}::uuid FROM generate_series(10000000,10009999) n WHERE NOT EXISTS (SELECT 1 FROM labassist_student.accounts WHERE university_number=n::text) LIMIT 1`;
  }
  const dates = await tx.$queryRaw<{ day: string }[]>`SELECT to_char(d - CASE extract(dow FROM d)::int WHEN 5 THEN 1 WHEN 6 THEN 2 ELSE 0 END,'YYYY-MM-DD') AS day FROM (SELECT (clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date AS d) x`;
  await tx.$executeRaw`INSERT INTO labassist_student.academic_terms(id,name,starts_on,ends_on) VALUES (${term}::uuid,${`Fixture ${suffix}`},(clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date-3,(clock_timestamp() AT TIME ZONE 'Asia/Hebron')::date+30)`;
  await tx.$executeRaw`INSERT INTO labassist_student.term_workshop_capacity(term_id,team_capacity) VALUES (${term}::uuid,25)`;
  for (const student of students) await tx.$executeRaw`INSERT INTO labassist_student.student_enrollments(student_id,term_id) VALUES (${student}::uuid,${term}::uuid)`;
  await tx.$executeRaw`INSERT INTO labassist_student.projects(id,term_id,name,formed_by) VALUES (${project}::uuid,${term}::uuid,'Fixture project',${head}::uuid)`;
  await tx.$executeRaw`INSERT INTO labassist_student.project_supervisors(project_id,supervisor_id) VALUES (${project}::uuid,${supervisor}::uuid)`;
  for (const student of students) await tx.$executeRaw`INSERT INTO labassist_student.project_students(project_id,term_id,student_id,supervisor_id) VALUES (${project}::uuid,${term}::uuid,${student}::uuid,${supervisor}::uuid)`;
  return { head, manager, ownManager: !existing.length, supervisor, foreign, term, project, students, day: dates[0]!.day };
}

export async function removeAttendanceFixture(tx: Prisma.TransactionClient, f: Awaited<ReturnType<typeof attendanceFixture>>) {
  if (!process.env.DATABASE_URL || !new URL(process.env.DATABASE_URL).pathname.endsWith("_test")) throw new Error("Fixture cleanup requires a dedicated _test database");
  await tx.$executeRaw`DELETE FROM labassist_student.project_students WHERE project_id=${f.project}::uuid`;
  await tx.$executeRaw`DELETE FROM labassist_student.project_supervisors WHERE project_id=${f.project}::uuid`;
  await tx.$executeRaw`DELETE FROM labassist_student.conversation_members WHERE conversation_id IN (SELECT id FROM labassist_student.conversations WHERE project_id=${f.project}::uuid OR group_project_id=${f.project}::uuid)`;
  // Sprint 5 messaging keeps realtime events and project history access per conversation.
  for (const table of ['communication_events', 'communication_project_history_access', 'communication_official_group_members', 'communication_automatic_group_titles']) await tx.$executeRawUnsafe(`DELETE FROM labassist_student.${table} WHERE conversation_id IN (SELECT id FROM labassist_student.conversations WHERE project_id=$1::uuid OR group_project_id=$1::uuid)`, f.project);
  // Only the test fixture's auto-created conversation is removed; the DDL rolls back on failure.
  await tx.$executeRawUnsafe("ALTER TABLE labassist_student.conversations DISABLE TRIGGER conversation_scope");
  await tx.$executeRaw`DELETE FROM labassist_student.conversations WHERE project_id=${f.project}::uuid OR group_project_id=${f.project}::uuid`;
  await tx.$executeRawUnsafe("ALTER TABLE labassist_student.conversations ENABLE TRIGGER conversation_scope");
  await tx.$executeRaw`DELETE FROM labassist_student.projects WHERE id=${f.project}::uuid`;
  await tx.$executeRaw`DELETE FROM labassist_student.student_enrollments WHERE term_id=${f.term}::uuid`;
  await tx.$executeRaw`DELETE FROM labassist_student.term_account_memberships WHERE term_id=${f.term}::uuid`;
  await tx.$executeRaw`DELETE FROM labassist_student.term_workshop_capacity WHERE term_id=${f.term}::uuid`;
  await tx.$executeRaw`DELETE FROM labassist_student.academic_terms WHERE id=${f.term}::uuid`;
  for (const id of [...f.students, f.supervisor, f.foreign, ...(f.ownManager ? [f.manager] : []), f.head]) await tx.$executeRaw`DELETE FROM labassist_student.accounts WHERE id=${id}::uuid`;
}
