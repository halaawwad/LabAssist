import {act,renderHook,waitFor} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import {ApiError} from '../../../shared/auth/session-client';
import {useProjectReportReviews,type ReviewRow,type ReportReviewView} from '../../../shared/reports/useProjectReportReviews';
const projectMap=(r:ReviewRow)=>({id:r.project.id,name:r.project.name});
const reviewMap=(r:ReviewRow):ReportReviewView=>({id:r.project.id,submissions:[{version:r.final?.submissions[0]?.id??'none',fileName:'report.pdf',submittedAt:'now',fileSizeMb:1,pageCount:2,status:'submitted',reviewedAt:null}],missing:[],criteria:r.opened?.checklist?.criteria??{},feedback:(r.opened?.feedback??[]).map((f:any)=>({id:f.id,text:f.body,date:'now',version:'s1',kind:f.decision==='APPROVED'?'approval':f.decision==='NEEDS_CHANGES'?'revision':'comment'}))});
function fixture(){
 const feedback:any[]=[],projects=[{id:'p',name:'CropBot',readOnly:false,term:{id:'current',name:'Current',startsOn:'2026-01-01',endsOn:null}},{id:'old',name:'Archive',readOnly:true,term:{id:'old',name:'Old',startsOn:'2025-01-01',endsOn:'2025-06-01'}}];
 const doc={id:'d',state:'SUBMITTED',revision:3,submissions:[{id:'s1',state:'SUBMITTED',versionId:'v',submittedAt:'now'}]},window={revision:0,isOpen:true,closesAt:null};
 let criteria={},runId:string|null=null;
 const client={account:{id:'sup',role:'SUPERVISOR'},authorizedRequest:vi.fn(async(path:string,method?:string,body?:any):Promise<any>=>{
  if(path==='/projects/supervised')return projects;
  if(path.endsWith('/window'))return method?{revision:1}:window;
  if(path.endsWith('/reopen'))return {revision:4};
  if(path.endsWith('/checklist')){criteria=body.criteria;runId=body.requestKey;return {criteria,runId};}
  if(method==='POST'){feedback.push({id:body.requestKey,body:body.body,decision:body.decision??null});return {id:body.requestKey};}
  if(path.includes('/submissions/'))return {content:{title:'Submitted'},feedback:[...feedback],checklist:{criteria,runId}};
  return {...doc};
 })};return {client,projects,doc};
}
it('loads only the selected submission content; listing another project does not mark it viewed',async()=>{
 const {client}=fixture();const hook=renderHook(({selected})=>useProjectReportReviews(client as any,'sup',selected,projectMap,reviewMap),{initialProps:{selected:null as string|null}});
 await waitFor(()=>expect(hook.result.current.rows.length).toBe(2));expect(client.authorizedRequest.mock.calls.some(c=>c[0].includes('/old/')&&c[0].includes('/submissions/'))).toBe(false);
 hook.rerender({selected:'old'});await waitFor(()=>expect(client.authorizedRequest.mock.calls.some(c=>c[0].includes('/old/')&&c[0].includes('/submissions/'))).toBe(true));
});
it('persists checklist revisions, comments, approval and revision notes through one shared adapter',async()=>{
 const {client}=fixture();const {result}=renderHook(()=>useProjectReportReviews(client as any,'sup',null,projectMap,reviewMap));await waitFor(()=>expect(result.current.reviews.length).toBe(2));
 await act(async()=>{expect(await result.current.setReviews(rows=>rows.map(r=>r.id==='p'?{...r,criteria:{problem:true}}:r))).toBe(true);});expect(result.current.reviews[0].criteria).toEqual({problem:true});
 for(const kind of ['comment','approval','revision'] as const)await act(async()=>{expect(await result.current.setReviews(rows=>rows.map(r=>r.id==='p'?{...r,feedback:[...r.feedback,{id:crypto.randomUUID(),text:kind,date:'now',version:'s1',kind}]}:r))).toBe(true);});
 expect(result.current.reviews[0].feedback).toHaveLength(3);
 await act(async()=>{expect(await result.current.setReviews(result.current.reviews)).toBe(true);expect(await result.current.setReviews(rows=>rows.map(r=>r.id==='p'?{...r,submissions:r.submissions.map(s=>({...s,status:'approved'}))}:r))).toBe(true);});
 expect(client.authorizedRequest.mock.calls.findLast(c=>c[1]==='POST')?.[2]).toMatchObject({decision:'APPROVED'});
});
it('rejects archived edits and handles windows and reopen using captured revisions',async()=>{
 const {client}=fixture();const {result}=renderHook(()=>useProjectReportReviews(client as any,'sup',null,projectMap,reviewMap));await waitFor(()=>expect(result.current.rows.length).toBe(2));
 await act(async()=>{expect(await result.current.window('p','FINAL',false)).toBe(true);expect(await result.current.reopen('p','PRESENTATION')).toBe(true);expect(await result.current.window('old','FINAL',true)).toBe(false);expect(await result.current.reopen('old','FINAL')).toBe(false);expect(await result.current.window('missing','FINAL',true)).toBe(false);expect(await result.current.reopen('missing','FINAL')).toBe(false);expect(await result.current.setReviews(rows=>rows.map(r=>r.id==='old'?{...r,criteria:{results:true}}:r))).toBe(false);});
 expect(client.authorizedRequest).toHaveBeenCalledWith('/projects/p/report-workspaces/FINAL/window','PUT',{expectedRevision:0,isOpen:false});expect(result.current.error).toContain('current');
});
it('retains stable retry keys after an ambiguous review response and preserves text on failure',async()=>{
 const {client}=fixture();const {result}=renderHook(()=>useProjectReportReviews(client as any,'sup',null,projectMap,reviewMap));await waitFor(()=>expect(result.current.rows.length).toBe(2));
 const change=(rows:ReportReviewView[])=>rows.map(r=>r.id==='p'?{...r,feedback:[...r.feedback,{id:crypto.randomUUID(),text:'Same note',date:'now',version:'s1',kind:'comment' as const}]}:r);
 client.authorizedRequest.mockRejectedValueOnce(new ApiError(0));await act(async()=>{expect(await result.current.setReviews(change)).toBe(false);});const failed=client.authorizedRequest.mock.calls.findLast(c=>c[1]==='POST')?.[2];expect(result.current.error).toContain('connection');
 await act(async()=>{expect(await result.current.setReviews(change)).toBe(true);});expect(client.authorizedRequest.mock.calls.findLast(c=>c[1]==='POST')?.[2]).toEqual(failed);
});
it('handles empty workspaces and loading failures without a demo fallback',async()=>{
 const {client}=fixture();client.authorizedRequest.mockRejectedValueOnce(new Error());const hook=renderHook(()=>useProjectReportReviews(client as any,'sup',null,projectMap,reviewMap));await waitFor(()=>expect(hook.result.current.error).toContain('connection'));await act(async()=>{await hook.result.current.reload();});expect(hook.result.current.rows.length).toBe(2);
 client.authorizedRequest.mockImplementation(async(path:string):Promise<any>=>path==='/projects/supervised'?[{id:'p',name:'Empty',readOnly:false,term:{id:'current',name:'Current',startsOn:'2026-01-01',endsOn:null}}]:path.endsWith('/window')?{revision:-1,isOpen:false,closesAt:null}:{});
 await act(async()=>{await hook.result.current.reload();});expect(hook.result.current.rows[0].final).toBe(null);await act(async()=>{expect(await hook.result.current.reopen('p','FINAL')).toBe(false);expect(await hook.result.current.setReviews(rows=>rows.map(r=>({...r,criteria:{problem:true}})))).toBe(false);});
 const empty=renderHook(()=>useProjectReportReviews(client as any,undefined,null,projectMap,reviewMap));await act(async()=>{await empty.result.current.reload();});expect(empty.result.current.reviews).toEqual([]);
});

it('keeps presentation comments on their submitted presentation and retries safely',async()=>{
 const {client}=fixture();const {result}=renderHook(()=>useProjectReportReviews(client as any,'sup',null,projectMap,reviewMap));await waitFor(()=>expect(result.current.rows.length).toBe(2));
 await act(async()=>{expect(await result.current.commentPresentation('missing','Note')).toBe(false);expect(await result.current.commentPresentation('old','Note')).toBe(false);expect(await result.current.commentPresentation('p',' ')).toBe(false);});
 client.authorizedRequest.mockRejectedValueOnce(new ApiError(409));await act(async()=>{expect(await result.current.commentPresentation('p','Presentation note')).toBe(false);});const failed=client.authorizedRequest.mock.calls.findLast(c=>c[1]==='POST')!;
 expect(failed[0]).toBe('/projects/p/report-workspaces/PRESENTATION/submissions/s1/comments');
 await act(async()=>{expect(await result.current.commentPresentation('p','Presentation note')).toBe(true);});expect(client.authorizedRequest.mock.calls.findLast(c=>c[1]==='POST')?.[2]).toEqual(failed[2]);
});
it('does not overlap review saves while a request is pending',async()=>{
 const {client}=fixture();const {result}=renderHook(()=>useProjectReportReviews(client as any,'sup',null,projectMap,reviewMap));await waitFor(()=>expect(result.current.rows.length).toBe(2));
 let finish!:(v:any)=>void;client.authorizedRequest.mockImplementationOnce(()=>new Promise(r=>{finish=r;}));let pending!:Promise<boolean>;act(()=>{pending=result.current.window('p','FINAL',true);});await act(async()=>{expect(await result.current.reopen('p','FINAL')).toBe(false);finish({revision:1});await pending;});
});
