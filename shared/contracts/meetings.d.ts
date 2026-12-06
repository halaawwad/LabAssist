export type MeetingType = "ONLINE" | "WORKSHOP" | "SUPERVISOR_OFFICE";
export type MeetingStatus = "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED";
export type MeetingResponse = "PENDING" | "ACCEPTED" | "DECLINED" | "CHANGE_REQUESTED";
export interface MeetingParticipant { accountId: string; fullName: string; role: string; response: MeetingResponse; note: string; respondedAt: string | null; proposedStartsAt: string | null; proposedEndsAt: string | null; proposedType: MeetingType | null; }
export interface MeetingNote { id: string; visibility: "PRIVATE" | "PUBLIC"; body: string; revision: number; createdAt: string; updatedAt: string; author: { id: string; fullName: string }; mine: boolean; }
export interface MeetingSummary {
  id: string; title: string; agenda: string; type: MeetingType; startsAt: string; endsAt: string; location: string; meetingUrl: string | null;
  status: MeetingStatus; revision: number; scheduleRevision: number; seriesId: string | null; seriesIndex: number | null; seriesSize: number; requestId: string | null;
  cancelledAt: string | null; cancelReason: string; projectId: string; projectName: string; organizer: { id: string; fullName: string }; canManage: boolean;
  participants: MeetingParticipant[]; myResponse: MeetingResponse | null; acceptedCount: number;
  notes?: MeetingNote[];
  revisions?: { revision: number; scheduleRevision: number; title: string; type: MeetingType; startsAt: string; endsAt: string; status: string; createdAt: string }[];
  responseHistory?: { accountId: string; fullName: string; scheduleRevision: number; response: MeetingResponse; note: string; createdAt: string }[];
}
export type MeetingRequestStatus = "PENDING" | "CHANGES_PROPOSED" | "ACCEPTED" | "DECLINED" | "WITHDRAWN";
export interface MeetingRequest {
  id: string; projectId: string; projectName: string; title: string; agenda: string; type: MeetingType; startsAt: string; endsAt: string; occurrences: number | null;
  status: MeetingRequestStatus; responseNote: string; proposedStartsAt: string | null; proposedEndsAt: string | null; proposedType: MeetingType | null;
  meetingId: string | null; revision: number; createdAt: string; respondedAt: string | null;
  requestedBy: { id: string; fullName: string }; supervisor: { id: string; fullName: string };
  history: { action: string; note: string; actor: string; createdAt: string }[];
}
export interface MeetingProjectOption { id: string; name: string; supervisors: { id: string; fullName: string }[]; students: { id: string; fullName: string }[]; }
