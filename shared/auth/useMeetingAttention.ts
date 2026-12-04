import { useEffect, useState } from 'react';
import { MessagingRealtime } from '../messaging/realtime';
import { apiMode, webClient } from './web-session';
import { emptyMeetingUnread, meetingUnreadCounts, type MeetingAttentionNotification } from '../meetings/attention';
import type { MeetingSummary } from '../contracts/meetings';
export function useMeetingUnread(env:Parameters<typeof apiMode>[0], role:'student'|'supervisor') {
 const [counts,setCounts] = useState(emptyMeetingUnread);
 useEffect(()=>{
  if(!apiMode(env)) return;
  let alive=true, revision=0; const client=webClient(env);
  const refresh=()=>{const request=++revision;void Promise.all([client.authorizedRequest<MeetingSummary[]>('/meetings'),client.authorizedRequest<MeetingAttentionNotification[]>('/notifications')]).then(([meetings,notifications])=>{if(alive&&request===revision)setCounts(meetingUnreadCounts(role,meetings,notifications));}).catch(()=>undefined)};
  const connection=new MessagingRealtime(String(env['VITE_API_URL'] || (env.DEV ? 'http://127.0.0.1:3100/v1' : '')),client,event=>{if(event.type==='notifications' || (event.type==='state' && event.connected))refresh()});
  refresh();connection.start();const timer=window.setInterval(refresh,30000);window.addEventListener('focus',refresh);window.addEventListener('labassist:notifications-changed',refresh);
  return()=>{alive=false;connection.stop();clearInterval(timer);window.removeEventListener('focus',refresh);window.removeEventListener('labassist:notifications-changed',refresh)};
 },[env,role]);return counts;
}
export function useMeetingAttention(env:Parameters<typeof apiMode>[0], role:'student'|'supervisor') { return useMeetingUnread(env,role).all; }
