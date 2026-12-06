import type { MeetingRequest, MeetingSummary } from '../contracts/meetings';
export type MeetingAttentionNotification = { id?:string; kind:string; readAt:string|null; meetingId?:string|null; meetingRequestId?:string|null; data?:Record<string,unknown> };
export type MeetingUnreadCounts = { all:number; upcoming:number; invitations:number; requests:number; past:number; cancelled:number };
export const emptyMeetingUnread = ():MeetingUnreadCounts => ({all:0,upcoming:0,invitations:0,requests:0,past:0,cancelled:0});
/** Counts distinct meetings or requests with unread updates, using current meeting state. */
export function meetingUnreadCounts(role:'student'|'supervisor', meetings:MeetingSummary[], notifications:MeetingAttentionNotification[], now=Date.now()):MeetingUnreadCounts {
 const counts=emptyMeetingUnread(), seen=new Set<string>();
 for(const n of notifications){
  if(n.readAt || !n.kind.startsWith('MEETING_')) continue;
  const key=n.meetingRequestId ? `request:${n.meetingRequestId}` : n.meetingId ? `meeting:${n.meetingId}` : null;
  if(!key) continue;
  if(seen.has(key)) continue; seen.add(key); counts.all++;
  if(n.meetingRequestId){counts.requests++;continue;}
  const meeting=meetings.find(m=>m.id===n.meetingId);
  if(!meeting) { counts.all--; continue; }
  if(meeting.status==='CANCELLED'){counts.cancelled++;continue;}
  if(Date.parse(meeting.endsAt)<now){counts.past++;continue;}
  counts.upcoming++;
  if(meeting.status==='PENDING' && Date.parse(meeting.startsAt)>now && (role==='supervisor' ? meeting.canManage : meeting.myResponse!=='ACCEPTED')) counts.invitations++;
 }
 return counts;
}
export function meetingAttentionCount(role:'student'|'supervisor', meetings:MeetingSummary[], _requests:MeetingRequest[], notifications:MeetingAttentionNotification[], now=Date.now()) { return meetingUnreadCounts(role,meetings,notifications,now).all; }
