import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { attendanceFixture } from './attendance-fixture';

describe('communication foundations in PostgreSQL', () => {
  const db = new PrismaClient();
  afterAll(async () => { await db.$disconnect(); });

  it('authorizes active group members and permits new members to access existing history', async () => {
    const f = await db.$transaction(tx => attendanceFixture(tx), { timeout: 30000 });
    const group = randomUUID(), message = randomUUID();
    await db.$executeRaw`INSERT INTO labassist_student.conversations(id,kind,group_scope,name,created_by) VALUES (${group}::uuid,'GROUP','MANUAL','Team',${f.head}::uuid)`;
    await db.$executeRaw`INSERT INTO labassist_student.conversation_members(conversation_id,account_id) VALUES (${group}::uuid,${f.head}::uuid)`;
    await db.$executeRaw`INSERT INTO labassist_student.chat_messages(id,conversation_id,sender_id,request_key,request_payload,body) VALUES (${message}::uuid,${group}::uuid,${f.head}::uuid,${randomUUID()}::uuid,'{}'::jsonb,'Hello')`;
    const access = async (actor: string) => (await db.$queryRaw<{ allowed: boolean }[]>`SELECT labassist_student.conversation_access(${actor}::uuid,${group}::uuid) AS allowed`)[0]!.allowed;
    expect(await access(f.students[0]!)).toBe(false);
    await db.$executeRaw`INSERT INTO labassist_student.conversation_members(conversation_id,account_id) VALUES (${group}::uuid,${f.students[0]}::uuid)`;
    expect(await access(f.students[0]!)).toBe(true);
    expect(await db.$queryRaw`SELECT id FROM labassist_student.chat_messages WHERE id=${message}::uuid AND labassist_student.conversation_access(${f.students[0]}::uuid,conversation_id)`).toHaveLength(1);
    await db.$executeRaw`UPDATE labassist_student.conversation_members SET active=false WHERE conversation_id=${group}::uuid AND account_id=${f.students[0]}::uuid`;
    expect(await access(f.students[0]!)).toBe(false);
  });

  it('enforces sender identity, membership and conversation consistency for message metadata', async () => {
    const f = await db.$transaction(tx => attendanceFixture(tx), { timeout: 30000 });
    const group = randomUUID(), other = randomUUID(), message = randomUUID();
    for (const id of [group, other]) {
      await db.$executeRaw`INSERT INTO labassist_student.conversations(id,kind,group_scope,name,created_by) VALUES (${id}::uuid,'GROUP','MANUAL','Team',${f.head}::uuid)`;
      await db.$executeRaw`INSERT INTO labassist_student.conversation_members(conversation_id,account_id) VALUES (${id}::uuid,${f.head}::uuid)`;
    }
    await db.$executeRaw`INSERT INTO labassist_student.conversation_members(conversation_id,account_id) VALUES (${group}::uuid,${f.students[0]}::uuid)`;
    await db.$executeRaw`INSERT INTO labassist_student.chat_messages(id,conversation_id,sender_id,request_key,request_payload,body) VALUES (${message}::uuid,${group}::uuid,${f.head}::uuid,${randomUUID()}::uuid,'{}'::jsonb,'Original')`;
    await db.$executeRaw`INSERT INTO labassist_student.chat_message_edits(message_id,sender_id,body) VALUES (${message}::uuid,${f.head}::uuid,'Edited')`;
    await expect(db.$executeRaw`INSERT INTO labassist_student.chat_message_edits(message_id,sender_id,body) VALUES (${message}::uuid,${f.students[0]}::uuid,'Forged')`).rejects.toThrow();
    await expect(db.$executeRaw`INSERT INTO labassist_student.chat_message_deletions(message_id,sender_id) VALUES (${message}::uuid,${f.students[0]}::uuid)`).rejects.toThrow();
    await expect(db.$executeRaw`INSERT INTO labassist_student.chat_message_reactions(message_id,conversation_id,account_id,reaction) VALUES (${message}::uuid,${other}::uuid,${f.head}::uuid,'heart')`).rejects.toThrow();
    await expect(db.$executeRaw`INSERT INTO labassist_student.chat_message_hidden(message_id,conversation_id,account_id) VALUES (${message}::uuid,${group}::uuid,${f.foreign}::uuid)`).rejects.toThrow();
    await db.$executeRaw`INSERT INTO labassist_student.chat_message_reactions(message_id,conversation_id,account_id,reaction) VALUES (${message}::uuid,${group}::uuid,${f.students[0]}::uuid,'heart')`;
    await db.$executeRaw`INSERT INTO labassist_student.chat_message_deletions(message_id,sender_id) VALUES (${message}::uuid,${f.head}::uuid)`;
    expect(await db.$queryRaw`SELECT id FROM labassist_student.chat_messages WHERE id=${message}::uuid`).toHaveLength(1);
  });

  it('prevents duplicate automatic group identities and invalid group shapes', async () => {
    const f = await db.$transaction(tx => attendanceFixture(tx), { timeout: 30000 });
    expect(await db.$queryRaw`SELECT id FROM labassist_student.conversations WHERE group_scope='PROJECT_STUDENTS' AND group_project_id=${f.project}::uuid`).toHaveLength(1);
    await expect(db.$executeRaw`INSERT INTO labassist_student.conversations(kind,group_scope,group_project_id,created_by) VALUES ('GROUP','PROJECT_STUDENTS',${f.project}::uuid,${f.head}::uuid)`).rejects.toThrow();
    await expect(db.$executeRaw`INSERT INTO labassist_student.conversations(kind,group_scope,group_project_id,created_by) VALUES ('GROUP','MANUAL',${f.project}::uuid,${f.head}::uuid)`).rejects.toThrow();
  });
});
