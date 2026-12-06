import { describe, expect, it } from 'vitest';
import { meetingUnreadCounts } from '../../../shared/meetings/attention';
import type { MeetingSummary } from '../../../shared/contracts/meetings';
import { markVisibleMeetingUpdates } from '../../../shared/meetings/visible-updates';
const future = '2099-01-01T00:00:00.000Z';
const meeting = (values:Partial<MeetingSummary>):MeetingSummary => ({id:'m',status:'PENDING',startsAt:future,endsAt:future,myResponse:'PENDING',participants:[],canManage:true,requestId:null,...values} as MeetingSummary);
describe('unread meeting events',()=>{
 it('counts a cancellation in sidebar, cancelled and all, until read',()=>{
  const event={id:'n1',kind:'MEETING_CANCELLED',readAt:null,meetingId:'m'};
  expect(meetingUnreadCounts('student',[meeting({status:'CANCELLED'})],[event])).toMatchObject({all:1,cancelled:1,upcoming:0});
  expect(meetingUnreadCounts('student',[meeting({status:'CANCELLED'})],[{...event,readAt:'2026-01-01'}]).all).toBe(0);
 });
 it('counts distinct events, removes duplicate delivery and classifies requests',()=>{
  const invite={id:'n1',kind:'MEETING_INVITE',readAt:null,meetingId:'m'};
  const request={id:'n2',kind:'MEETING_REQUEST',readAt:null,meetingRequestId:'r'};
  expect(meetingUnreadCounts('student',[meeting({})],[invite,invite,request])).toMatchObject({all:2,upcoming:1,invitations:1,requests:1});
 });
 it('counts confirmations and responses rather than only actions',()=>{
  const events=[{id:'a',kind:'MEETING_CONFIRMED',readAt:null,meetingId:'m'},{id:'b',kind:'MEETING_RESPONSE',readAt:null,meetingId:'m'}];
  expect(meetingUnreadCounts('supervisor',[meeting({status:'CONFIRMED'})],events)).toMatchObject({all:1,upcoming:1});
 });
 it('groups all updates by current meeting state and leaves unrelated items untouched',async()=>{
  const notifications=[{id:'1',kind:'MEETING_INVITE',readAt:null,meetingId:'m'}, {id:'2',kind:'MEETING_CANCELLED',readAt:null,meetingId:'m'}, {id:'3',kind:'MEETING_INVITE',readAt:null,meetingId:'other'}, {id:'4',kind:'MEETING_REQUEST',readAt:null,meetingRequestId:'r'}];
  expect(meetingUnreadCounts('student',[meeting({status:'CANCELLED'}),meeting({id:'other'})],notifications)).toMatchObject({all:3,cancelled:1,upcoming:1,requests:1});
  const calls:string[]=[];
  const client={authorizedRequest:async <T,>(path:string):Promise<T>=>{calls.push(path);return (path==='/notifications'?notifications:{}) as T}};
  expect(await markVisibleMeetingUpdates(client,['m'],[])).toBe(true);
  expect(calls).toEqual(['/notifications','/notifications/1/read','/notifications/2/read']);
  calls.length=0;
  expect(await markVisibleMeetingUpdates(client,[],['r'])).toBe(true);
  expect(calls).toEqual(['/notifications','/notifications/4/read']);
  calls.length=0;
  expect(await markVisibleMeetingUpdates(client,['m'],[],()=>false)).toBe(false);
  expect(calls).toEqual(['/notifications']);
 });
 it.each(['MEETING_INVITE','MEETING_RESCHEDULED','MEETING_UPDATED','MEETING_CONFIRMED','MEETING_RESPONSE','MEETING_REMINDER','MEETING_CANCELLED','MEETING_REQUEST','MEETING_REQUEST_RESPONSE'])('includes %s for both roles',kind=>{
  for (const role of ['student','supervisor'] as const) {
   const notification={id:kind,kind,readAt:null,meetingId:'m'};
   expect(meetingUnreadCounts(role,[meeting({})],[notification]).all).toBe(1);
   expect(meetingUnreadCounts(role,[meeting({})],[{...notification,readAt:'2026-01-01'}]).all).toBe(0);
  }
 });
});
