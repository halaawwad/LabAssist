import {describe,it,expect} from 'vitest'
import {planErrorMessage} from '../src/api/planError'
import {SessionClient} from '../../../shared/auth/session-client'
describe('specific workshop plan errors',()=>{
 it.each(['/workshop-tables/plan/apply','/workshop-tables/plan/preview-edits'])('retains scoped validation details for %s',async path=>{
  const detail='Leave chair space and a clear aisle between separate tables.';
  const client=new SessionClient('http://local',{read:async()=>null,write:async()=>{},clear:async()=>{}},async()=>({ok:false,status:409,json:async()=>({message:detail})}));
  await expect(client.publicRequest(path,{})).rejects.toMatchObject({status:409,detail});
 });
 it('does not expose error bodies for unrelated application routes',async()=>{
  const client=new SessionClient('http://local',{read:async()=>null,write:async()=>{},clear:async()=>{}},async()=>({ok:false,status:409,json:async()=>({message:'private internal detail'})}));
  await expect(client.publicRequest('/learning-hub/other',{})).rejects.toMatchObject({detail:undefined});
 });
 it('distinguishes stale drafts, collisions, invalid dimensions and offline retries',()=>{
  expect(planErrorMessage({status:409,detail:'Map or groups changed. Preview again.'},true)).toContain('تغيّرت');
  expect(planErrorMessage({status:409,detail:'Leave chair space and a clear aisle between separate tables.'},true)).toContain('الكراسي');
  expect(planErrorMessage({status:409,detail:'Table R4: Leave chair space and a clear aisle between separate tables.'},true)).toContain('الطاولة R4');
  expect(planErrorMessage({status:400},false)).toContain('0.5–4');
  expect(planErrorMessage({status:0},false)).toContain('Connection interrupted');
 });
});
