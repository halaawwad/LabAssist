import "../../src/config/environment";
import {PrismaClient} from "@prisma/client";
import {randomUUID} from "node:crypto";
import {attendanceFixture} from "./attendance-fixture";
import {ArchivedCircuitsService} from "../../src/project-work/archived-circuits.controller";
import type {Actor} from "../../src/common/security/identity";
describe("archived circuit folders",()=>{
 const db=new PrismaClient();afterAll(()=>db.$disconnect());
 it("shares versions only with the two project students and preserves archive read-only rules",async()=>{
  const rollback=new Error("rollback archive fixture");
  try {await db.$transaction(async tx=>{
   const f=await attendanceFixture(tx);
   const [created]=await tx.$queryRaw<{id:string}[]>`select labassist_student.create_circuit(${f.students[0]}::uuid,${randomUUID()}::uuid,'Archive circuit',${f.project}::uuid) as id`;
   const id=created!.id;
   const revision=async()=> (await tx.$queryRaw<{revision:number}[]>`select revision from labassist_student.circuit_documents where id=${id}::uuid`)[0]!.revision;
   await tx.$queryRaw`select labassist_student.save_circuit(${f.students[0]}::uuid,${id}::uuid,${await revision()}::int,'{"parts":[],"wires":[]}'::jsonb,'Second checkpoint')`;
   await tx.$queryRaw`select labassist_student.share_circuit_with_team(${f.students[0]}::uuid,${id}::uuid,${await revision()}::int,true,${f.project}::uuid)`;
   await tx.$executeRaw`update labassist_student.projects set status='COMPLETED' where id=${f.project}::uuid`;
   const service=new ArchivedCircuitsService(tx as never);
   for(const student of f.students){const rows=await service.list({id:student,role:'STUDENT'} as Actor) as {id:string;versions:unknown[];readOnly:boolean}[];const item=rows.find(r=>r.id===id);expect(item?.versions).toHaveLength(2);expect(item?.readOnly).toBe(true);}
   expect(await service.list({id:f.foreign,role:'STUDENT'} as Actor)).toEqual([]);
   expect(await service.list({id:f.supervisor,role:'SUPERVISOR'} as Actor)).toEqual([]);
   const [write]=await tx.$queryRaw<{allowed:boolean}[]>`select labassist_student.circuit_writable(${f.students[0]}::uuid,${id}::uuid) as allowed`;
   expect(write!.allowed).toBe(false);
   throw rollback;
  },{timeout:30000});}catch(e){if(e!==rollback)throw e;}
 });
});
