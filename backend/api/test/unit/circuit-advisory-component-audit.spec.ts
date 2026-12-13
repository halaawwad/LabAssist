import cases from '../../../../frontend/student/src/test/fixtures/component-audit-54.v30-reviewed.json';
import {analyzeCircuit} from '../../src/circuit-advisory/engine';
import {DEFAULT_KNOWLEDGE} from '../../src/circuit-advisory/knowledge-data';
import {models} from './advisory-fixtures';
import type {ArchiveData} from '../../../../shared/contracts/circuits';
it('covers all 54 canonical catalog component models without duplicating identities',()=>{expect(new Set(cases.slice(0,54).map(c=>c.id)).size).toBe(54);expect(cases.slice(0,54).map(c=>c.id).sort()).toEqual(models.filter(m=>m.id!=='test-rail'&&m.id!=='soyo-sy42sth38-1684a').map(m=>m.id).sort());});
it.each(cases)('$id diagnoses the specified mistake and removes it after correction',c=>{
 const run=(data:unknown,conditions:unknown)=>analyzeCircuit(data as ArchiveData,models,'en',{},'',false,DEFAULT_KNOWLEDGE,{virtualProfiles:true,...conditions as object});
 const good=run(c.good,c.goodConditions);expect(good.findings.filter(f=>f.severity==='error')).toEqual([]);
 const bad=run(c.bad,c.badConditions);expect(bad.findings.some(f=>[f.code,...(f.relatedConsequences??[]).map(x=>x.code)].some(code=>c.expectedBadCodes.includes(code)))).toBe(true);
 const restored=run(c.good,c.goodConditions);expect(restored.findings.filter(f=>f.severity==='error')).toEqual([]);expect(restored.graphHash).toBe(good.graphHash);
 expect(c.physicalFunctionVerified).toBe(false);
});
