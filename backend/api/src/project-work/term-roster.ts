import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
export async function registerTermAccount(tx:Prisma.TransactionClient, termId:string, accountId:string, headId:string) {
 await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(25102701)`;
 const [term]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM labassist_student.academic_terms WHERE id=${termId}::uuid AND starts_on<=(now() AT TIME ZONE timezone)::date AND (ends_on IS NULL OR ends_on>=(now() AT TIME ZONE timezone)::date) AND (${process.env.NODE_ENV!=='production'} OR NOT is_demo) FOR SHARE`;
 if(!term)throw new BadRequestException('Select an active semester. Previous semester records are read-only.');
 const [account]=await tx.$queryRaw<{role:string}[]>`SELECT role FROM labassist_student.accounts WHERE id=${accountId}::uuid AND role<>'DEPARTMENT_HEAD' AND status IN ('ACTIVE','PENDING_ACTIVATION','REFERENCE_ONLY') FOR SHARE`;
 if(!account)throw new BadRequestException('Choose an eligible existing account.');
 await tx.$executeRaw`INSERT INTO labassist_student.term_account_memberships(term_id,account_id,created_by) VALUES(${termId}::uuid,${accountId}::uuid,${headId}::uuid) ON CONFLICT(term_id,account_id) DO UPDATE SET left_at=NULL`;
 if(account.role==='STUDENT')await tx.$executeRaw`INSERT INTO labassist_student.student_enrollments(student_id,term_id) VALUES(${accountId}::uuid,${termId}::uuid) ON CONFLICT DO NOTHING`;
}
