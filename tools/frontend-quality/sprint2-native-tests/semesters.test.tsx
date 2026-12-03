import { expect,it } from 'vitest';
import { currentProjectTerm,projectReadOnly,semesterProjects,supervisedTerms } from '../../../shared/project-work/semesters';
const project=(id:string,start:string,end:string|null,status='IN_PROGRESS')=>({id,status,term:{id,name:id,startsOn:start,endsOn:end}} as any);
it('defaults to current term without hiding accessible past term choices',()=>{
 const projects=[project('past','2025-01-01','2025-06-01','COMPLETED'),project('current','2026-09-01','2027-01-01'),project('future','2027-02-01',null)];
 expect(semesterProjects(projects,'current','2026-12-03').map(p=>p.id)).toEqual(['current']);
 expect(semesterProjects(projects,'past','2026-12-03').map(p=>p.id)).toEqual(['past']);
 expect(supervisedTerms([...projects,projects[0]]).map(t=>t.id)).toEqual(['future','current','past']);
 expect(semesterProjects(projects,'unknown','2026-12-03')).toEqual([]);
});
it('includes semester boundary days and preserves open-ended terms',()=>{
 expect(currentProjectTerm(project('a','2026-12-03','2026-12-03'),'2026-12-03')).toBe(true);
 expect(currentProjectTerm(project('a','2026-01-01',null),'2026-12-03')).toBe(true);
 expect(projectReadOnly(project('a','2026-01-01',null),'2026-12-03')).toBe(false);
});
it('never makes completed, archived, future or ended projects writable',()=>{
 for(const p of [project('a','2026-01-01',null,'COMPLETED'),project('a','2026-01-01',null,'ARCHIVED'),project('a','2027-01-01',null),project('a','2025-01-01','2025-12-01')])expect(projectReadOnly(p,'2026-12-03')).toBe(true);
 expect(projectReadOnly({...project('a','2026-01-01',null),readOnly:true},'2026-12-03')).toBe(true);
});
it('handles older workspace responses without semester dates',()=>{
 expect(currentProjectTerm({status:'IN_PROGRESS',term:{id:'a',name:'a'}} as any)).toBe(true);
 expect(currentProjectTerm({status:'COMPLETED',term:{id:'a',name:'a'}} as any)).toBe(false);
});

it('sorts undated legacy semesters by name without duplicates',()=>{
 const projects=[{status:'IN_PROGRESS',term:{id:'b',name:'Beta'}},{status:'IN_PROGRESS',term:{id:'a',name:'Alpha'}}] as any;
 expect(supervisedTerms(projects).map(t=>t.id)).toEqual(['a','b']);
});
