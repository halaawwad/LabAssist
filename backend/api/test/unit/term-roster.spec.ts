import { registerTermAccount } from '../../src/project-work/term-roster';
import type { Prisma } from '@prisma/client';
describe('semester registration eligibility',()=>{
 const tx=(results:unknown[])=>({$queryRaw:jest.fn().mockImplementation(async()=>results.shift()),$executeRaw:jest.fn().mockResolvedValue(1)});
 it('rejects an unavailable semester before changing any records',async()=>{const db=tx([[],[]]);await expect(registerTermAccount(db as unknown as Prisma.TransactionClient,'term','person','head')).rejects.toThrow('active semester');expect(db.$executeRaw).not.toHaveBeenCalled();});
 it('rejects ineligible accounts without creating membership',async()=>{const db=tx([[],[{id:'term'}],[]]);await expect(registerTermAccount(db as unknown as Prisma.TransactionClient,'term','person','head')).rejects.toThrow('eligible existing account');expect(db.$executeRaw).not.toHaveBeenCalled();});
 it.each(['STUDENT','SUPERVISOR','WORKSHOP_MANAGER'])('registers %s and enrolls only students',async role=>{const db=tx([[],[{id:'term'}],[{role}]]);await registerTermAccount(db as unknown as Prisma.TransactionClient,'term','person','head');expect(db.$executeRaw).toHaveBeenCalledTimes(role==='STUDENT'?2:1);});
});
