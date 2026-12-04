import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { CommunicationDirectoryService } from '../../src/communication/communication-directory.module';
import { Database } from '../../src/database/database.service';
import { Actor } from '../../src/common/security/identity';
import { attendanceFixture } from './attendance-fixture';
import { StaffMessagesService } from '../../src/communication/staff-messages.controller';

describe('active account direct conversations', () => {
  const db = new PrismaClient();
  const service = new CommunicationDirectoryService(db as unknown as Database);
  afterAll(async () => db.$disconnect());
  it('opens one direct conversation across roles, sends idempotently and rejects outsiders', async () => {
    const f = await db.$transaction(tx => attendanceFixture(tx), { timeout: 30000 });
    const head = { id: f.head } as Actor, student = { id: f.students[0] } as Actor;
    const [first, second] = await Promise.all([service.openDirect(head, student.id), service.openDirect(student, head.id)]);
    expect(first.id).toBe(second.id);
    const requestId = randomUUID();
    const a = await service.sendDirect(head, first.id, { requestId, body: 'hello' });
    const b = await service.sendDirect(head, first.id, { requestId, body: 'hello' });
    expect(a.id).toBe(b.id);
    expect(await service.readDirect(student, first.id)).toEqual(expect.arrayContaining([expect.objectContaining({ id: a.id, body: 'hello' })]));
    await expect(service.readDirect({ id: f.foreign } as Actor, first.id)).rejects.toThrow();
    await expect(service.sendDirect({ id: f.foreign } as Actor, first.id, { requestId: randomUUID(), body: 'no' })).rejects.toThrow();
    expect(await service.search(head, { filter: 'my-students', q: 'Fixture' })).toEqual([]);
    const students = await service.search({ id: f.supervisor } as Actor, { filter: 'my-students', q: 'Fixture' }) as { id: string }[];
    expect(students.map(x => x.id)).toEqual(expect.arrayContaining(f.students));
  });
  it('supports every role pairing and searches active directory filters', async () => {
    const f = await db.$transaction(tx => attendanceFixture(tx), { timeout: 30000 });
    const people = [f.head,f.manager,f.supervisor,f.students[0]];
    for (let i=0;i<people.length;i++) for(let j=i+1;j<people.length;j++) {
      const sender={id:people[i]} as Actor, recipient={id:people[j]} as Actor;
      const c=await service.openDirect(sender,recipient.id);
      const message=await service.sendDirect(sender,c.id,{requestId:randomUUID(),body:'role pair'});
      expect(await service.readDirect(recipient,c.id)).toEqual(expect.arrayContaining([expect.objectContaining({id:message.id})]));
    }
    for (const [one,two] of [[f.students[0],f.students[1]],[f.supervisor,f.foreign]]) {
      const c=await service.openDirect({id:one} as Actor,two);
      const sent=await service.sendDirect({id:one} as Actor,c.id,{requestId:randomUUID(),body:'same role'});
      expect(await service.readDirect({id:two} as Actor,c.id)).toEqual(expect.arrayContaining([expect.objectContaining({id:sent.id})]));
    }
    const actor = {id:f.head} as Actor;
    for (const [filter,id] of [['all',f.students[0]],['students',f.students[0]],['supervisors',f.supervisor],['staff',f.manager]] as const) {
      const rows=await service.search(actor,{filter,q:id}) as {id:string}[];
      expect(rows.map(x=>x.id)).toContain(id);
    }
    const supervisors=await service.search({id:f.students[0]} as Actor,{filter:'my-supervisors',q:f.supervisor}) as {id:string}[];
    expect(supervisors.map(x=>x.id)).toContain(f.supervisor);
  });
  it('preserves staff messaging', async () => {
    const f=await db.$transaction(tx=>attendanceFixture(tx),{timeout:30000});
    const staff=new StaffMessagesService(db as unknown as Database);
    const message=await staff.send({id:f.head,role:'DEPARTMENT_HEAD'} as Actor,f.supervisor,{requestKey:randomUUID(),body:'staff message'});
    expect(await staff.list({id:f.head,role:'DEPARTMENT_HEAD'} as Actor,f.supervisor)).toEqual(expect.arrayContaining([expect.objectContaining({id:message.id,body:'staff message'})]));
  });
});
