import {act,renderHook,waitFor} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import {ApiError} from '../../../shared/auth/session-client';
import {useWeeklyReports} from '../../../shared/reports/useWeeklyReports';
import {useSupervisedWeekly} from '../../../shared/reports/useSupervisedWeekly';
const period={id:'period',weekStart:'2026-12-01',weekNumber:1,opensAt:'',dueAt:'',lateUntil:''};
const content={work:'Built',progress:20,progressNote:'',tasks:'Wiring',hasDelays:false,delayReason:'',delayAction:'',problems:'',plan:'Test',attachments:[]};
const sub={id:'sub',state:'SUBMITTED',versionId:'v',submittedAt:'now',isLate:false,firstViewedAt:null};
const doc={id:'doc',periodId:'period',state:'DRAFT',revision:2,draft:content,submissions:[] as any[]};
const file={id:'file',name:'notes.txt',mime:'text/plain',base64:'eA=='};
function student(document:any=doc) {
 const client={account:{id:'a',role:'STUDENT'},authorizedRequest:vi.fn(async(path:string,method?:string,body?:any):Promise<any>=>{
   if(path.includes('/report-files/'))return file;
   if(method==='POST'&&path.endsWith('/weekly-reports'))return {...document,draft:body.content};
   if(method==='PATCH')return {...document,revision:3};
   if(path.includes('/submissions/sub')&&!method)return {content:{...content,attachments:[{file_id:'file'}]},feedback:[]};
   if(method==='POST')return {id:'sub'};
   return {periods:[period],documents:document?[document]:[]};
 })};return client;
}
it('loads submitted versions and deduplicates draft, editable and published attachments',async()=>{
 const document={...doc,draft:{...content,attachments:[{file_id:'file'}]},editableDraft:{revision:1,content:{...content,attachments:[{file_id:'file'}]}},submissions:[sub,{...sub,id:'withdrawn',state:'WITHDRAWN'}]};
 const client=student(document);const {result}=renderHook(()=>useWeeklyReports(client as any,'p','a'));
 await waitFor(()=>expect(result.current.files.file?.url).toBe('data:text/plain;base64,eA=='));
 expect(Object.keys(result.current.opened)).toEqual(['sub']);expect(client.authorizedRequest.mock.calls.filter(c=>c[0].includes('/report-files/'))).toHaveLength(1);
 await act(async()=>{await result.current.reload();});expect(client.authorizedRequest.mock.calls.filter(c=>c[0].includes('/report-files/'))).toHaveLength(1);
 expect(result.current.versionFor(period.weekStart)).toEqual({revision:2,editableRevision:1});expect(result.current.versionFor('missing')).toEqual({revision:undefined,editableRevision:0});
});
it('creates a team draft once, accepts reordered JSON and preserves captured editable revisions',async()=>{
 const client=student(null);const {result}=renderHook(()=>useWeeklyReports(client as any,'p','a'));await waitFor(()=>expect(result.current.periods.length).toBe(1));
 await act(async()=>{expect(await result.current.save(period.weekStart,content)).toBe(true);});expect(client.authorizedRequest.mock.calls.find(c=>c[1]==='POST')?.[2]).toMatchObject({periodId:'period'});
 const submitted=student({...doc,state:'SUBMITTED',editableDraft:{revision:4,content}});const hook=renderHook(()=>useWeeklyReports(submitted as any,'p','a'));await waitFor(()=>expect(hook.result.current.documents.length).toBe(1));
 await act(async()=>{expect(await hook.result.current.submit(period.weekStart,content,{revision:2,editableRevision:4})).toBe(true);});
 expect(submitted.authorizedRequest.mock.calls.find(c=>c[1]==='PATCH')?.[2]).toMatchObject({editableDraft:true,expectedEditableRevision:4});
 expect(submitted.authorizedRequest.mock.calls.find(c=>c[0].endsWith('/submissions'))?.[2]).toMatchObject({useEditableDraft:true});
});
it('never overwrites another teammate initial draft and reports missing periods',async()=>{
 const client=student(null),{result}=renderHook(()=>useWeeklyReports(client as any,'p','a'));await waitFor(()=>expect(result.current.periods.length).toBe(1));
 client.authorizedRequest.mockImplementationOnce(async()=>({...doc,draft:{...content,work:'Another teammate'}}));
 await act(async()=>{expect(await result.current.save(period.weekStart,content)).toBe(false);});expect(result.current.error).toContain('changed');expect(client.authorizedRequest.mock.calls.some(c=>c[1]==='PATCH')).toBe(false);
 await act(async()=>{expect(await result.current.save('missing',content)).toBe(false);});expect(result.current.error).toContain('preserved');
});
it('withdraws a current unseen submission with its revision and rejects absent submissions',async()=>{
 const client=student({...doc,submissions:[sub]}),{result}=renderHook(()=>useWeeklyReports(client as any,'p','a'));await waitFor(()=>expect(result.current.documents.length).toBe(1));
 await act(async()=>{expect(await result.current.withdraw(period.weekStart)).toBe(true);});expect(client.authorizedRequest).toHaveBeenCalledWith('/projects/p/weekly-reports/doc/submissions/sub/revise','POST',{expectedRevision:2,withdraw:true});
 await act(async()=>{expect(await result.current.withdraw('missing')).toBe(false);});
});
it('ignores absent sessions, stale loads and double saves while a request is in flight',async()=>{
 const empty=renderHook(()=>useWeeklyReports(null,undefined,undefined));await act(async()=>{await empty.result.current.reload();expect(await empty.result.current.save('',content)).toBe(false);expect(await empty.result.current.submit('',content)).toBe(false);expect(await empty.result.current.withdraw('')).toBe(false);await expect(empty.result.current.upload('a','x')).rejects.toThrow();});
 const client=student(),hook=renderHook(()=>useWeeklyReports(client as any,'p','a'));await waitFor(()=>expect(hook.result.current.documents.length).toBe(1));
 let finish!:(v:any)=>void;client.authorizedRequest.mockImplementationOnce(()=>new Promise(r=>{finish=r;}));let pending!:Promise<boolean>;
 act(()=>{pending=hook.result.current.save(period.weekStart,content);});await act(async()=>{expect(await hook.result.current.save(period.weekStart,content)).toBe(false);finish(doc);await pending;});
 client.authorizedRequest.mockRejectedValueOnce(new ApiError(409));await act(async()=>{await hook.result.current.reload();});expect(hook.result.current.error).toContain('changed');
});
function supervisor(){
 const project={id:'p',status:'IN_PROGRESS',term:{startsOn:'2026-01-01',endsOn:null},students:[],supervisors:[]};
 const client={authorizedRequest:vi.fn(async(path:string,method?:string):Promise<any>=>{
  if(path==='/projects/supervised')return [project];
  if(path.endsWith('/weekly-reports'))return {periods:[period,{...period,id:'second',weekStart:'2026-11-01'}],documents:[{...doc,submissions:[sub,{...sub,id:'gone',state:'WITHDRAWN'}]},{...doc,periodId:'missing',submissions:[sub]}]};
  if(path.includes('/report-files/'))return file;
  if(method==='POST')return {id:'feedback'};
  return {content:{...content,attachments:[{file_id:'file'}]},feedback:[]};
 })};return {client,project};
}
it('supervisor opens evidence explicitly, handles failures and retains the review retry key',async()=>{
 const {client}=supervisor(),{result}=renderHook(()=>useSupervisedWeekly(client as any,'sup'));await waitFor(()=>expect(result.current.entries.length).toBe(1));expect(result.current.periods[0].id).toBe('second');
 await act(async()=>{expect(await result.current.open('missing')).toBe(false);expect(await result.current.review('missing','x','REVIEWED')).toBe(false);expect(await result.current.review('sub',' ','REVIEWED')).toBe(false);});
 client.authorizedRequest.mockRejectedValueOnce(new Error('offline'));await act(async()=>{expect(await result.current.open('sub')).toBe(false);});expect(result.current.error).toContain('Retry');
 await act(async()=>{expect(await result.current.open('sub')).toBe(true);});expect(result.current.entries[0].files[0].url).toBe('data:text/plain;base64,eA==');
 client.authorizedRequest.mockRejectedValueOnce(new ApiError(409));await act(async()=>{expect(await result.current.review('sub','Fix results','NEEDS_CHANGES')).toBe(false);});expect(result.current.error).toContain('changed');
 const failed=client.authorizedRequest.mock.calls.findLast(c=>c[1]==='POST')?.[2];await act(async()=>{expect(await result.current.review('sub','Fix results','NEEDS_CHANGES')).toBe(true);});expect(client.authorizedRequest.mock.calls.findLast(c=>c[1]==='POST')?.[2]).toEqual(failed);
 client.authorizedRequest.mockRejectedValueOnce(new Error());await act(async()=>{expect(await result.current.review('sub','Different review','REVIEWED')).toBe(false);});expect(result.current.error).toContain('preserved');
});
it('supervisor loading failures and absent sessions never expose records',async()=>{
 const {client}=supervisor();client.authorizedRequest.mockRejectedValueOnce(new Error());const hook=renderHook(()=>useSupervisedWeekly(client as any,'sup'));await waitFor(()=>expect(hook.result.current.error).toContain('Retry'));await act(async()=>{await hook.result.current.reload();});expect(hook.result.current.entries.length).toBe(1);
 const empty=renderHook(()=>useSupervisedWeekly(null,undefined));await act(async()=>{await empty.result.current.reload();expect(await empty.result.current.open('sub')).toBe(false);expect(await empty.result.current.review('sub','x','REVIEWED')).toBe(false);});expect(empty.result.current.entries).toEqual([]);
});
