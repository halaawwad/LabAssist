import { useCallback, useEffect, useMemo, useState } from "react";
import { webClient } from "../auth/web-session";
import type { MeetingNote, MeetingProjectOption, MeetingRequest, MeetingSummary, MeetingType } from "../contracts/meetings";
import { MEET_URL_PATTERN, formatMeetingTime, palestineParts, palestineToIso } from "./time";

type Env = { readonly DEV?: boolean; readonly [key: string]: unknown };
export type MeetingRole = "student" | "supervisor";
export type MeetingResponse = "ACCEPTED" | "DECLINED" | "CHANGE_REQUESTED";
export type MeetingFormMode = "create" | "request" | "edit" | "accept" | "propose";
export interface ScheduleDraft { projectId: string; supervisorId: string; title: string; agenda: string; type: MeetingType; date: string; start: string; end: string; location: string; meetingUrl: string; occurrences: string; note: string }
export type MeetingForm = { mode: MeetingFormMode; draft: ScheduleDraft; targetId?: string; revision?: number };

export const meetingErrorText = (error: unknown, action: string) => {
  const status = (error as { status?: number })?.status;
  if (status === 409) return action === "schedule" ? "The selected time conflicts with another meeting, or the item changed. Choose another time or reload." : "This item changed or is closed. Reload and try again.";
  if (status === 400) return "Check the details: times must be in the future, end after the start, and online links must be Google Meet links.";
  if (status === 403 || status === 404) return "You are not allowed to perform this action.";
  if (status === 401) return "Your session expired. Sign in again.";
  return "Unable to complete the action. Check your connection and retry.";
};
const nowParts = () => palestineParts(new Date(Date.now() + 86400000));
export const emptyDraft = (): ScheduleDraft => ({ projectId: "", supervisorId: "", title: "", agenda: "", type: "SUPERVISOR_OFFICE", date: nowParts().date, start: "10:00", end: "11:00", location: "", meetingUrl: "", occurrences: "1", note: "" });
export const toWindow = (d: Pick<ScheduleDraft, "date" | "start" | "end">) => {
  const startsAt = palestineToIso(d.date, d.start), endsAt = palestineToIso(d.date, d.end);
  if (!startsAt || !endsAt) throw Object.assign(new Error("invalid"), { status: 400 });
  return { startsAt, endsAt };
};
export const draftFrom = (m: { title: string; agenda: string; type: MeetingType; startsAt: string; endsAt: string; location?: string; meetingUrl?: string | null }, extra: Partial<ScheduleDraft> = {}): ScheduleDraft => {
  const s = palestineParts(m.startsAt), e = palestineParts(m.endsAt);
  return { ...emptyDraft(), title: m.title, agenda: m.agenda, type: m.type, date: s.date, start: s.time, end: e.time, location: m.location ?? "", meetingUrl: m.meetingUrl ?? "", ...extra };
};
const requestDraft = (r: MeetingRequest, extra: Partial<ScheduleDraft>) =>
  draftFrom({ ...r, startsAt: r.proposedStartsAt ?? r.startsAt, endsAt: r.proposedEndsAt ?? r.endsAt, type: r.proposedType ?? r.type }, extra);

/** Headless Sprint 5 meetings client: every portal renders its own original design on top of it. */
export function useMeetings({ env, role, client: injected }: { env: Env; role: MeetingRole; client?: ReturnType<typeof webClient> }) {
  const client = injected ?? webClient(env);
  const [meetings, setMeetings] = useState<MeetingSummary[]>([]), [requests, setRequests] = useState<MeetingRequest[]>([]), [options, setOptions] = useState<MeetingProjectOption[]>([]);
  const [selected, setSelected] = useState(""), [detail, setDetail] = useState<MeetingSummary | null>(null);
  const [form, setForm] = useState<MeetingForm | null>(null);
  const [now, setNow] = useState(() => Date.now()), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    try {
      const [m, r, o] = await Promise.all([client.authorizedRequest<MeetingSummary[]>("/meetings"), client.authorizedRequest<MeetingRequest[]>("/meeting-requests"), client.authorizedRequest<MeetingProjectOption[]>("/meetings/options")]);
      setMeetings(m); setRequests(r); setOptions(o); setNow(Date.now()); setError("");
    } catch (e) { setError(meetingErrorText(e, "load")); } finally { setLoading(false); }
  }, [client]);
  const loadDetail = useCallback(async (id: string) => { try { setDetail(await client.authorizedRequest<MeetingSummary>(`/meetings/${id}`)); } catch (e) { setError(meetingErrorText(e, "load")); setDetail(null); } }, [client]);
  useEffect(() => { const first = setTimeout(() => void load(), 0), t = setInterval(() => void load(), 30000); return () => { clearTimeout(first); clearInterval(t); }; }, [load]);
  useEffect(() => { const timer = setTimeout(() => { if (selected) void loadDetail(selected); else setDetail(null); }, 0); return () => clearTimeout(timer); }, [selected, loadDetail]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  const act = async (action: () => Promise<unknown>, kind: string, success: string) => {
    if (busy) return false; setBusy(true); setError(""); setNotice("");
    try { await action(); setNotice(success); await load(); if (selected) await loadDetail(selected); return true; }
    catch (e) { setError(meetingErrorText(e, kind)); return false; } finally { setBusy(false); }
  };
  const groups = useMemo(() => ({
    upcoming: meetings.filter((m) => m.status !== "CANCELLED" && new Date(m.endsAt).getTime() >= now),
    invitations: meetings.filter((m) => m.status === "PENDING" && new Date(m.startsAt).getTime() > now && (role === "supervisor" ? m.canManage : m.myResponse !== "ACCEPTED")),
    previous: meetings.filter((m) => m.status !== "CANCELLED" && new Date(m.endsAt).getTime() < now).reverse(),
    cancelled: meetings.filter((m) => m.status === "CANCELLED"),
  }), [meetings, now, role]);
  const openRequests = requests.filter((r) => r.status === "PENDING" || r.status === "CHANGES_PROPOSED");
  const requestId = async () => (await client.authorizedRequest<{ id: string }>("/communication/request-id")).id;

  const submit = async () => {
    if (!form) return false;
    const d = form.draft;
    const ok = await act(async () => {
      const window = toWindow(d), occurrences = Number(d.occurrences) > 1 ? Number(d.occurrences) : undefined;
      if (d.type === "ONLINE" && d.meetingUrl.trim() && !MEET_URL_PATTERN.test(d.meetingUrl.trim())) throw Object.assign(new Error(), { status: 400 });
      const meetingUrl = d.type === "ONLINE" ? d.meetingUrl.trim() || undefined : undefined;
      if (form.mode === "create") {
        const created = await client.authorizedRequest<MeetingSummary>("/meetings", "POST", { requestId: await requestId(), projectId: d.projectId, title: d.title, agenda: d.agenda, type: d.type, ...window, location: d.location, meetingUrl, occurrences });
        setSelected(created.id);
      } else if (form.mode === "request" && form.targetId) {
        await client.authorizedRequest(`/meeting-requests/${form.targetId}`, "PATCH", { expectedRevision: form.revision, title: d.title, agenda: d.agenda, type: d.type, ...window, occurrences: Number(d.occurrences) || 1 });
      } else if (form.mode === "request") {
        await client.authorizedRequest("/meeting-requests", "POST", { requestId: await requestId(), projectId: d.projectId, supervisorId: d.supervisorId, title: d.title, agenda: d.agenda, type: d.type, ...window, occurrences });
      } else if (form.mode === "edit") {
        await client.authorizedRequest(`/meetings/${form.targetId}`, "PATCH", { expectedRevision: form.revision, title: d.title, agenda: d.agenda, type: d.type, ...window, location: d.location, meetingUrl: d.type === "ONLINE" ? d.meetingUrl.trim() || null : null });
      } else if (form.mode === "accept") {
        const result = await client.authorizedRequest<{ meetingIds: string[] }>(`/meeting-requests/${form.targetId}/accept`, "POST", { expectedRevision: form.revision, title: d.title, agenda: d.agenda, type: d.type, ...window, location: d.location, meetingUrl, occurrences: Number(d.occurrences) || 1, note: d.note });
        setSelected(result.meetingIds[0] ?? "");
      } else {
        await client.authorizedRequest(`/meeting-requests/${form.targetId}/propose`, "POST", { expectedRevision: form.revision, ...window, type: d.type, note: d.note });
      }
    }, form.mode === "request" || form.mode === "propose" ? "request" : "schedule",
    form.mode === "request" ? (form.targetId ? "Request updated and sent again." : "Meeting request sent.") : form.mode === "propose" ? "Proposal sent to the group." : form.mode === "edit" ? "Meeting updated. Students were asked to accept the change." : "Meeting saved. Invitations were sent to every student.");
    if (ok) setForm(null);
    return ok;
  };

  return {
    role, client, act, loading, busy, error, setError, notice, setNotice, now, reload: load,
    meetings, requests, options, groups, openRequests,
    selected, select: setSelected, detail, reloadDetail: () => (selected ? loadDetail(selected) : Promise.resolve()),
    form, setForm, setDraft: (draft: ScheduleDraft) => setForm((f) => (f ? { ...f, draft } : f)), submit,
    openCreate: () => setForm({ mode: "create", draft: { ...emptyDraft(), projectId: options[0]?.id ?? "" } }),
    openRequest: () => setForm({ mode: "request", draft: { ...emptyDraft(), projectId: options[0]?.id ?? "", supervisorId: options[0]?.supervisors[0]?.id ?? "" } }),
    openEdit: (m: MeetingSummary) => setForm({ mode: "edit", targetId: m.id, revision: m.revision, draft: draftFrom(m, { projectId: m.projectId }) }),
    adoptRequest: (r: MeetingRequest) => setForm({ mode: "request", targetId: r.id, revision: r.revision, draft: requestDraft(r, { projectId: r.projectId, supervisorId: r.supervisor.id, occurrences: String(r.occurrences ?? 1) }) }),
    acceptRequest: (r: MeetingRequest) => setForm({ mode: "accept", targetId: r.id, revision: r.revision, draft: requestDraft(r, { projectId: r.projectId, occurrences: String(r.occurrences ?? 1) }) }),
    proposeRequest: (r: MeetingRequest) => setForm({ mode: "propose", targetId: r.id, revision: r.revision, draft: draftFrom(r, { projectId: r.projectId }) }),
    withdrawRequest: (r: MeetingRequest) => act(() => client.authorizedRequest(`/meeting-requests/${r.id}/withdraw`, "POST", { expectedRevision: r.revision }), "request", "Request withdrawn."),
    declineRequest: (r: MeetingRequest, note: string) => act(() => client.authorizedRequest(`/meeting-requests/${r.id}/decline`, "POST", { expectedRevision: r.revision, note }), "request", "Request declined."),
    respond: (m: MeetingSummary, response: MeetingResponse, note = "", proposal?: { startsAt: string; endsAt: string; type?: MeetingType }) =>
      act(() => client.authorizedRequest(`/meetings/${m.id}/respond`, "POST", { expectedScheduleRevision: m.scheduleRevision, response, note, ...(proposal ? { proposedStartsAt: proposal.startsAt, proposedEndsAt: proposal.endsAt, proposedType: proposal.type } : {}) }), "respond", response === "ACCEPTED" ? "You accepted the meeting." : "Your response was sent to the supervisor."),
    cancel: (m: MeetingSummary, reason: string) => act(() => client.authorizedRequest(`/meetings/${m.id}/cancel`, "POST", { expectedRevision: m.revision, reason }), "cancel", "Meeting cancelled. Students were notified."),
    addNote: (m: MeetingSummary, body: string, visibility: "PRIVATE" | "PUBLIC") => act(() => client.authorizedRequest(`/meetings/${m.id}/notes`, "POST", { visibility, body }), "note", "Note saved."),
    editNote: (m: MeetingSummary, n: MeetingNote, body: string) => act(() => client.authorizedRequest(`/meetings/${m.id}/notes/${n.id}`, "PATCH", { expectedRevision: n.revision, body }), "note", "Note updated."),
    toggleNote: (m: MeetingSummary, n: MeetingNote) => act(() => client.authorizedRequest(`/meetings/${m.id}/notes/${n.id}`, "PATCH", { expectedRevision: n.revision, visibility: n.visibility === "PRIVATE" ? "PUBLIC" : "PRIVATE" }), "note", "Note visibility changed."),
    deleteNote: (m: MeetingSummary, n: MeetingNote) => act(() => client.authorizedRequest(`/meetings/${m.id}/notes/${n.id}`, "DELETE"), "note", "Note deleted."),
    groupConversations: async () => {
      try {
        const rows = await client.authorizedRequest<{ id: string; kind: string; name?: string; title?: string }[]>("/communication/conversations");
        return rows.filter((r) => r.kind === "GROUP").map((r) => ({ id: r.id, name: r.name ?? r.title ?? "Group" }));
      } catch { return []; }
    },
    shareLink: (m: MeetingSummary, groupId: string) => act(async () => {
      await client.authorizedRequest(`/communication/groups/${groupId}/messages`, "POST", { requestId: await requestId(), body: `${m.title} — ${formatMeetingTime(m.startsAt, m.endsAt)} (Palestine time)\nGoogle Meet: ${m.meetingUrl}` });
    }, "share", "Link shared in Messages."),
  };
}
export type Meetings = ReturnType<typeof useMeetings>;
