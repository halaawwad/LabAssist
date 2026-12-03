import { columns, createWorkbookBytes } from './workbook';
import { type DepartmentAccount, type DepartmentGroup } from './records';
export function semesterExport(groups:DepartmentGroup[],accounts:DepartmentAccount[],termId:string,termName:string) {
 const people=new Map(accounts.map(a=>[a.id,a]));
 const person=(id:string)=>{const account=people.get(id);if(!account)throw Error('Account data is incomplete. Refresh accounts before exporting.');return account;};
 const rows=groups.filter(g=>g.termId===termId).flatMap(g=>g.studentIds.map(id=>{
  const student=person(id),assigned=g.studentSupervisors?.find(a=>a.studentId===id)?.supervisorId;
  const supervisors=(assigned?[assigned]:g.supervisorIds).map(person);
  return [g.projectNumber??g.code??'',g.title??g.name??'',supervisors.map(a=>a.number).join(' / '),supervisors.map(a=>a.name).join(' / '),supervisors.map(a=>a.email).join(' / '),student.number,student.name,student.email,termName,g.status??'',student.status??(student.active?'ACTIVE':'PENDING_ACTIVATION'),assigned||supervisors.length===1?'Assigned supervisor':'Group supervisors; individual assignment unavailable'];
 }));
 return {rows,bytes:createWorkbookBytes([...columns,'Semester','Project Status','Student Login Status','Supervision Basis'],rows)};
}
