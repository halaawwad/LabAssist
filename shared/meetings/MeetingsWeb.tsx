import { useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { webClient } from "../auth/web-session";
import { useTextDialog } from "../ui/useTextDialog";
import type { MeetingNote, MeetingProjectOption, MeetingRequest, MeetingSummary, MeetingType } from "../contracts/meetings";
import { draftFrom, emptyDraft, useMeetings, type ScheduleDraft } from "./useMeetings";
import { MEETING_TYPE_LABELS, MEET_URL_PATTERN, formatMeetingTime, monthGrid, palestineParts, palestineToIso, shiftMonth } from "./time";

type Env = { readonly DEV?: boolean; readonly [key: string]: unknown };
type Role = "student" | "supervisor";
type View = "calendar" | "upcoming" | "invitations" | "previous" | "cancelled" | "requests";
const box: CSSProperties = { border: "1px solid #d5dfcd", borderRadius: 12, background: "#fff", padding: 14 };
const button: CSSProperties = { border: "1px solid #c6d2bd", background: "#f7faf4", color: "#31452a", borderRadius: 8, padding: "7px 10px", cursor: "pointer" };
const primary: CSSProperties = { ...button, background: "#476b3a", color: "#fff", borderColor: "#476b3a" };
const danger: CSSProperties = { ...button, color: "#9b2c2c", borderColor: "#e3b7b7", background: "#fff7f7" };
const input: CSSProperties = { border: "1px solid #bac8b2", borderRadius: 8, padding: 8, minWidth: 0, width: "100%", boxSizing: "border-box" };
const statusColor: Record<string, string> = { CONFIRMED: "#2f6b2f", PENDING: "#8a6100", CANCELLED: "#9b2c2c", COMPLETED: "#555", ACCEPTED: "#2f6b2f", DECLINED: "#9b2c2c", CHANGE_REQUESTED: "#8a6100", CHANGES_PROPOSED: "#8a6100", WITHDRAWN: "#555" };
const typeLabel = (t: MeetingType | null | undefined) => (t ? MEETING_TYPE_LABELS[t].en : "Unspecified");
const Badge = ({ value }: { value: string }) => <span style={{ fontSize: 12, fontWeight: 600, color: statusColor[value] ?? "#31452a", border: `1px solid ${statusColor[value] ?? "#c6d2bd"}`, borderRadius: 999, padding: "1px 8px" }}>{value.replace(/_/g, " ").toLowerCase()}</span>;
const Field = ({ label, children }: { label: string; children: ReactNode }) => <label style={{ display: "grid", gap: 4, fontSize: 13, color: "#3d4f36" }}>{label}{children}</label>;
export function MeetingsWeb({ env, role }: { env: Env; role: Role }) {
  const textDialog = useTextDialog();
  const mt = useMeetings({ env, role });
  const { client, meetings, requests, options, groups, openRequests, now, loading, busy, error, setError, notice, form, setForm, detail, respond, act } = mt;
  const setSelected = mt.select, load = mt.reload;
  const [view, setView] = useState<View>("calendar"), [month, setMonth] = useState(palestineParts(new Date()).date.slice(0, 7));
  const submitForm = (e: FormEvent) => {
    e.preventDefault();
    const newRequest = form?.mode === "request" && !form.targetId;
    void mt.submit().then((ok) => { if (ok && newRequest) setView("requests"); });
  };
  if (loading) return <div role="status" style={{ padding: 24 }}>Loading meetings…</div>;
  return (
    <div style={{ display: "grid", gap: 14, padding: 18, maxWidth: 1180, margin: "0 auto", color: "#24351f" }}>
      <header style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
        <div><h1 style={{ margin: 0, fontSize: 24 }}>Meetings</h1><p style={{ margin: "4px 0 0", color: "#5b6b54", fontSize: 13 }}>Times are shown in Palestine time (Asia/Hebron).</p></div>
        <div style={{ display: "flex", gap: 8 }}>
          {role === "student" && <button style={primary} disabled={!options.length} onClick={() => setForm({ mode: "request", draft: { ...emptyDraft(), projectId: options[0]?.id ?? "", supervisorId: options[0]?.supervisors[0]?.id ?? "" } })}>Request meeting</button>}
          {role === "supervisor" && <button style={primary} disabled={!options.length} onClick={() => setForm({ mode: "create", draft: { ...emptyDraft(), projectId: options[0]?.id ?? "" } })}>Schedule meeting</button>}
        </div>
      </header>
      {error && <div role="alert" style={{ ...box, borderColor: "#e3b7b7", background: "#fff7f7", color: "#9b2c2c" }}>{error} <button style={button} onClick={() => { setError(""); void load(); }}>Retry</button></div>}
      {notice && <div role="status" style={{ ...box, borderColor: "#b9d7b0", background: "#f3faf0" }}>{notice}</div>}
      {!options.length && <div style={{ ...box, color: "#5b6b54" }}>{role === "student" ? "You are not in an active project group, so you cannot request meetings." : "You do not supervise an active project, so you cannot schedule meetings."}</div>}
      <nav aria-label="Meeting views" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {([["calendar", "Calendar"], ["upcoming", `Upcoming (${groups.upcoming.length})`], ["invitations", role === "student" ? `Invitations (${groups.invitations.length})` : `Awaiting students (${groups.invitations.length})`], ["previous", "Previous"], ["cancelled", "Cancelled"], ["requests", `Requests (${openRequests.length})`]] as [View, string][]).map(([id, label]) => (
          <button key={id} aria-pressed={view === id} style={view === id ? primary : button} onClick={() => setView(id)}>{label}</button>))}
      </nav>
      <div style={{ display: "grid", gap: 14, gridTemplateColumns: "minmax(0,1.4fr) minmax(0,1fr)" }}>
        <section style={box}>
          {view === "calendar" ? <Calendar month={month} setMonth={setMonth} meetings={meetings} requests={requests} onOpen={setSelected} />
            : view === "requests" ? <Requests role={role} requests={requests} busy={busy}
              onAdopt={(r) => setForm({ mode: "request", targetId: r.id, revision: r.revision, draft: draftFrom({ ...r, startsAt: r.proposedStartsAt ?? r.startsAt, endsAt: r.proposedEndsAt ?? r.endsAt, type: r.proposedType ?? r.type }, { projectId: r.projectId, supervisorId: r.supervisor.id, occurrences: String(r.occurrences ?? 1) }) })}
              onWithdraw={(r) => void act(() => client.authorizedRequest(`/meeting-requests/${r.id}/withdraw`, "POST", { expectedRevision: r.revision }), "request", "Request withdrawn.")}
              onAccept={(r) => setForm({ mode: "accept", targetId: r.id, revision: r.revision, draft: draftFrom({ ...r, startsAt: r.proposedStartsAt ?? r.startsAt, endsAt: r.proposedEndsAt ?? r.endsAt, type: r.proposedType ?? r.type }, { projectId: r.projectId, occurrences: String(r.occurrences ?? 1) }) })}
              onPropose={(r) => setForm({ mode: "propose", targetId: r.id, revision: r.revision, draft: draftFrom(r, { projectId: r.projectId }) })}
              onDecline={(r) => textDialog.open("Reason for declining (shared with the group)", "", note => void act(() => client.authorizedRequest(`/meeting-requests/${r.id}/decline`, "POST", { expectedRevision: r.revision, note }), "request", "Request declined."))}
              onOpenMeeting={setSelected} />
            : <MeetingList meetings={groups[view]} onOpen={setSelected} empty={view === "invitations" ? "No pending invitations." : "No meetings here yet."} />}
        </section>
        <aside style={box} aria-live="polite">
          {detail ? <Details role={role} now={now} meeting={detail} busy={busy} client={client} reload={mt.reloadDetail} act={act} respond={respond}
            onEdit={() => setForm({ mode: "edit", targetId: detail.id, revision: detail.revision, draft: draftFrom(detail, { projectId: detail.projectId }) })} onClose={() => setSelected("")} />
            : <p style={{ color: "#5b6b54" }}>Select a meeting to see its details, responses and notes.</p>}
        </aside>
      </div>
      {textDialog.dialog}
      {form && <ScheduleForm role={role} form={form} options={options} busy={busy} onChange={(draft) => setForm({ ...form, draft })} onCancel={() => setForm(null)} onSubmit={submitForm} />}
    </div>
  );
}

function Calendar({ month, setMonth, meetings, requests, onOpen }: { month: string; setMonth: (m: string) => void; meetings: MeetingSummary[]; requests: MeetingRequest[]; onOpen: (id: string) => void }) {
  const days = monthGrid(month), today = palestineParts(new Date()).date;
  const byDay = new Map<string, MeetingSummary[]>();
  for (const m of meetings) { const d = palestineParts(m.startsAt).date; byDay.set(d, [...(byDay.get(d) ?? []), m]); }
  const pendingRequests = new Map<string, number>();
  for (const r of requests) if (r.status === "PENDING" || r.status === "CHANGES_PROPOSED") { const d = palestineParts(r.proposedStartsAt ?? r.startsAt).date; pendingRequests.set(d, (pendingRequests.get(d) ?? 0) + 1); }
  const title = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <button style={button} aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
        <strong>{title}</strong>
        <div style={{ display: "flex", gap: 6 }}><button style={button} onClick={() => setMonth(today.slice(0, 7))}>Today</button><button style={button} aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}>›</button></div>
      </div>
      <div role="grid" style={{ display: "grid", gridTemplateColumns: "repeat(7,minmax(0,1fr))", gap: 4, fontSize: 12 }}>
        {["Sat", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri"].map((d) => <div key={d} style={{ fontWeight: 600, textAlign: "center", color: "#5b6b54" }}>{d}</div>)}
        {days.map((day) => (
          <div key={day} role="gridcell" style={{ minHeight: 74, border: "1px solid #e4ebdf", borderRadius: 8, padding: 4, background: day === today ? "#f1f7ec" : day.startsWith(month) ? "#fff" : "#fafbf9", opacity: day.startsWith(month) ? 1 : 0.6 }}>
            <div style={{ fontWeight: day === today ? 700 : 400 }}>{Number(day.slice(8))}</div>
            {(byDay.get(day) ?? []).map((m) => (
              <button key={m.id} onClick={() => onOpen(m.id)} title={`${m.title} · ${typeLabel(m.type)} · ${m.status}`} style={{ display: "block", width: "100%", textAlign: "left", border: 0, borderLeft: `3px solid ${statusColor[m.status]}`, background: "#f6f8f4", borderRadius: 4, padding: "2px 4px", marginTop: 2, fontSize: 11, cursor: "pointer", textDecoration: m.status === "CANCELLED" ? "line-through" : "none" }}>
                {palestineParts(m.startsAt).time} {m.title}
              </button>))}
            {pendingRequests.get(day) ? <div style={{ fontSize: 10, color: "#8a6100", marginTop: 2 }}>{pendingRequests.get(day)} request(s)</div> : null}
          </div>))}
      </div>
    </div>
  );
}

function MeetingList({ meetings, onOpen, empty }: { meetings: MeetingSummary[]; onOpen: (id: string) => void; empty: string }) {
  if (!meetings.length) return <p style={{ color: "#5b6b54" }}>{empty}</p>;
  return <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>{meetings.map((m) => (
    <li key={m.id}><button onClick={() => onOpen(m.id)} style={{ ...box, width: "100%", textAlign: "left", cursor: "pointer", display: "grid", gap: 4 }}>
      <span style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><strong>{m.title}</strong><Badge value={m.status} />{m.seriesId && <span style={{ fontSize: 12 }}>Weekly {m.seriesIndex}/{m.seriesSize}</span>}</span>
      <span style={{ fontSize: 13 }}>{formatMeetingTime(m.startsAt, m.endsAt)} · {typeLabel(m.type)} · {m.projectName}</span>
      <span style={{ fontSize: 12, color: "#5b6b54" }}>{m.acceptedCount}/{m.participants.length} students accepted</span>
    </button></li>))}</ul>;
}

function Requests({ role, requests, busy, onAdopt, onWithdraw, onAccept, onPropose, onDecline, onOpenMeeting }: { role: Role; requests: MeetingRequest[]; busy: boolean; onAdopt: (r: MeetingRequest) => void; onWithdraw: (r: MeetingRequest) => void; onAccept: (r: MeetingRequest) => void; onPropose: (r: MeetingRequest) => void; onDecline: (r: MeetingRequest) => void; onOpenMeeting: (id: string) => void }) {
  if (!requests.length) return <p style={{ color: "#5b6b54" }}>{role === "student" ? "Your group has not requested any meetings." : "No meeting requests from your project groups."}</p>;
  return <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>{requests.map((r) => {
    const open = r.status === "PENDING" || r.status === "CHANGES_PROPOSED";
    return <li key={r.id} style={{ ...box, display: "grid", gap: 6 }}>
      <span style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}><strong>{r.title}</strong><Badge value={r.status} /></span>
      <span style={{ fontSize: 13 }}>{r.projectName} · requested by {r.requestedBy.fullName} · to {r.supervisor.fullName}</span>
      <span style={{ fontSize: 13 }}>Proposed: {formatMeetingTime(r.startsAt, r.endsAt)} · {typeLabel(r.type)}{r.occurrences ? ` · weekly × ${r.occurrences}` : ""}</span>
      {r.agenda && <span style={{ fontSize: 13, whiteSpace: "pre-wrap" }}>{r.agenda}</span>}
      {r.status === "CHANGES_PROPOSED" && r.proposedStartsAt && r.proposedEndsAt && <span style={{ fontSize: 13, color: "#8a6100" }}>Supervisor suggests {formatMeetingTime(r.proposedStartsAt, r.proposedEndsAt)}{r.proposedType ? ` · ${typeLabel(r.proposedType)}` : ""}</span>}
      {r.responseNote && <span style={{ fontSize: 13 }}>Supervisor note: {r.responseNote}</span>}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {role === "student" && open && <><button style={button} disabled={busy} onClick={() => onAdopt(r)}>{r.status === "CHANGES_PROPOSED" ? "Use suggestion / edit" : "Edit request"}</button><button style={danger} disabled={busy} onClick={() => onWithdraw(r)}>Withdraw</button></>}
        {role === "supervisor" && open && <><button style={primary} disabled={busy} onClick={() => onAccept(r)}>Accept & schedule</button><button style={button} disabled={busy} onClick={() => onPropose(r)}>Suggest another time</button><button style={danger} disabled={busy} onClick={() => onDecline(r)}>Decline</button></>}
        {r.meetingId && <button style={button} onClick={() => onOpenMeeting(r.meetingId!)}>Open meeting</button>}
      </div>
    </li>;
  })}</ul>;
}

function ScheduleForm({ role, form, options, busy, onChange, onCancel, onSubmit }: { role: Role; form: { mode: string; draft: ScheduleDraft; targetId?: string }; options: MeetingProjectOption[]; busy: boolean; onChange: (d: ScheduleDraft) => void; onCancel: () => void; onSubmit: (e: FormEvent) => void }) {
  const d = form.draft, set = (patch: Partial<ScheduleDraft>) => onChange({ ...d, ...patch });
  const project = options.find((p) => p.id === d.projectId);
  const heading = { create: "Schedule a meeting", request: form.targetId ? "Update meeting request" : "Request a meeting", edit: "Change meeting", accept: "Accept and schedule request", propose: "Suggest another time" }[form.mode] ?? "Meeting";
  const timesOnly = form.mode === "propose";
  return (
    <div role="dialog" aria-modal="true" aria-label={heading} style={{ position: "fixed", inset: 0, background: "rgba(20,30,15,.35)", display: "grid", placeItems: "center", zIndex: 50, padding: 16 }}>
      <form onSubmit={onSubmit} style={{ ...box, width: "min(560px,100%)", maxHeight: "90vh", overflow: "auto", display: "grid", gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>{heading}</h2>
        {(form.mode === "create" || (form.mode === "request" && !form.targetId)) && <Field label="Project group"><select style={input} required value={d.projectId} onChange={(e) => set({ projectId: e.target.value, supervisorId: options.find((p) => p.id === e.target.value)?.supervisors[0]?.id ?? "" })}>{options.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}
        {project && form.mode === "create" && <p style={{ margin: 0, fontSize: 12, color: "#5b6b54" }}>Invites the complete group: {project.students.map((s) => s.fullName).join(", ")}</p>}
        {role === "student" && form.mode === "request" && !form.targetId && <Field label="Supervisor"><select style={input} required value={d.supervisorId} onChange={(e) => set({ supervisorId: e.target.value })}>{project?.supervisors.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}</select></Field>}
        {!timesOnly && <Field label="Title"><input style={input} required maxLength={220} value={d.title} onChange={(e) => set({ title: e.target.value })} /></Field>}
        {!timesOnly && <Field label="Agenda / description"><textarea style={{ ...input, minHeight: 70 }} maxLength={4000} value={d.agenda} onChange={(e) => set({ agenda: e.target.value })} /></Field>}
        <Field label="Meeting type"><select style={input} value={d.type} onChange={(e) => set({ type: e.target.value as MeetingType, meetingUrl: e.target.value === "ONLINE" ? d.meetingUrl : "" })}>{(Object.keys(MEETING_TYPE_LABELS) as MeetingType[]).map((t) => <option key={t} value={t}>{MEETING_TYPE_LABELS[t].en}</option>)}</select></Field>
        <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr 1fr", gap: 8 }}>
          <Field label="Date"><input style={input} type="date" required value={d.date} onChange={(e) => set({ date: e.target.value })} /></Field>
          <Field label="Start"><input style={input} type="time" required value={d.start} onChange={(e) => set({ start: e.target.value })} /></Field>
          <Field label="End"><input style={input} type="time" required value={d.end} onChange={(e) => set({ end: e.target.value })} /></Field>
        </div>
        {(form.mode === "create" || form.mode === "accept" || (form.mode === "request")) && <Field label="Weekly occurrences (1 = single meeting, up to 26)"><input style={input} type="number" min={1} max={26} value={d.occurrences} onChange={(e) => set({ occurrences: e.target.value })} /></Field>}
        {role === "supervisor" && !timesOnly && d.type !== "ONLINE" && <Field label={d.type === "WORKSHOP" ? "Workshop area (optional)" : "Office (optional)"}><input style={input} maxLength={220} value={d.location} onChange={(e) => set({ location: e.target.value })} /></Field>}
        {role === "supervisor" && !timesOnly && d.type === "ONLINE" && <>
          <p style={{ margin: 0, fontSize: 13 }}>Create the meeting on <a href="https://meet.google.com/" target="_blank" rel="noopener noreferrer">Google Meet</a>, then paste its link here (optional) and share it with the group in Messages.</p>
          <Field label="Google Meet link (optional)"><input style={input} type="url" placeholder="https://meet.google.com/abc-defg-hij" value={d.meetingUrl} onChange={(e) => set({ meetingUrl: e.target.value })} aria-invalid={!!d.meetingUrl && !MEET_URL_PATTERN.test(d.meetingUrl.trim())} /></Field>
          {!!d.meetingUrl && !MEET_URL_PATTERN.test(d.meetingUrl.trim()) && <span role="alert" style={{ color: "#9b2c2c", fontSize: 12 }}>Use a link like https://meet.google.com/abc-defg-hij</span>}
        </>}
        {(form.mode === "accept" || form.mode === "propose") && <Field label="Explanation for the group (optional)"><textarea style={{ ...input, minHeight: 50 }} maxLength={1000} value={d.note} onChange={(e) => set({ note: e.target.value })} /></Field>}
        {form.mode === "edit" && <p style={{ margin: 0, fontSize: 12, color: "#8a6100" }}>Changing the date, time or type returns the meeting to Pending: every student must accept the new schedule.</p>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}><button type="button" style={button} onClick={onCancel}>Cancel</button><button type="submit" style={primary} disabled={busy}>{busy ? "Saving…" : "Save"}</button></div>
      </form>
    </div>
  );
}

function Details({ role, now, meeting: m, busy, client, reload, act, respond, onEdit, onClose }: { role: Role; now: number; meeting: MeetingSummary; busy: boolean; client: ReturnType<typeof webClient>; reload: () => Promise<void>; act: (a: () => Promise<unknown>, k: string, s: string) => Promise<boolean | undefined>; respond: (m: MeetingSummary, r: "ACCEPTED" | "DECLINED" | "CHANGE_REQUESTED", note?: string, p?: { startsAt: string; endsAt: string; type?: MeetingType }) => Promise<boolean | undefined>; onEdit: () => void; onClose: () => void }) {
  const textDialog = useTextDialog();
  const [noteBody, setNoteBody] = useState(""), [visibility, setVisibility] = useState<"PRIVATE" | "PUBLIC">("PRIVATE"), [change, setChange] = useState<ScheduleDraft | null>(null), [groupsList, setGroupsList] = useState<{ id: string; name: string }[] | null>(null);
  const open = m.status !== "CANCELLED" && new Date(m.startsAt).getTime() > now;
  const shareLink = async () => {
    try { const rows = await client.authorizedRequest<{ id: string; kind: string; name?: string; title?: string }[]>("/communication/conversations"); setGroupsList(rows.filter((r) => r.kind === "GROUP").map((r) => ({ id: r.id, name: r.name ?? r.title ?? "Group" }))); }
    catch { setGroupsList([]); }
  };
  const editNote = (n: MeetingNote) => textDialog.open("Edit note", n.body, body => void act(() => client.authorizedRequest(`/meetings/${m.id}/notes/${n.id}`, "PATCH", { expectedRevision: n.revision, body }), "note", "Note updated."), true);
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {textDialog.dialog}
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><h2 style={{ margin: 0, fontSize: 18 }}>{m.title}</h2><button style={button} aria-label="Close details" onClick={onClose}>×</button></div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}><Badge value={m.status} /><span style={{ fontSize: 13 }}>{typeLabel(m.type)}</span>{m.seriesId && <span style={{ fontSize: 12 }}>Weekly occurrence {m.seriesIndex} of {m.seriesSize}</span>}</div>
      <div style={{ fontSize: 14 }}>{formatMeetingTime(m.startsAt, m.endsAt)}</div>
      <div style={{ fontSize: 13, color: "#5b6b54" }}>{m.projectName} · organized by {m.organizer.fullName}{m.location ? ` · ${m.location}` : ""}</div>
      {m.agenda && <p style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 14 }}>{m.agenda}</p>}
      {m.status === "CANCELLED" && <p style={{ margin: 0, color: "#9b2c2c" }}>Cancelled{m.cancelReason ? `: ${m.cancelReason}` : ""}</p>}
      {m.type === "ONLINE" && m.meetingUrl && m.status !== "CANCELLED" && <a href={m.meetingUrl} target="_blank" rel="noopener noreferrer" style={{ ...primary, textDecoration: "none", textAlign: "center" }}>Join online meeting</a>}
      {m.type === "ONLINE" && !m.meetingUrl && <p style={{ margin: 0, fontSize: 13, color: "#5b6b54" }}>The supervisor will share the Google Meet link{role === "student" ? " in your group messages." : "."}</p>}
      <div>
        <strong style={{ fontSize: 14 }}>Responses ({m.acceptedCount}/{m.participants.length} accepted)</strong>
        <div role="progressbar" aria-valuemin={0} aria-valuemax={m.participants.length} aria-valuenow={m.acceptedCount} style={{ height: 6, background: "#e8eee4", borderRadius: 3, margin: "6px 0" }}><div style={{ height: 6, width: `${m.participants.length ? (100 * m.acceptedCount) / m.participants.length : 0}%`, background: "#476b3a", borderRadius: 3 }} /></div>
        <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 4 }}>{m.participants.map((p) => <li key={p.accountId} style={{ fontSize: 13 }}>
          {p.fullName} <Badge value={p.response} />{p.note && <span> — {p.note}</span>}
          {p.proposedStartsAt && p.proposedEndsAt && <span style={{ color: "#8a6100" }}> · suggests {formatMeetingTime(p.proposedStartsAt, p.proposedEndsAt)}{p.proposedType ? ` (${typeLabel(p.proposedType)})` : ""}</span>}
        </li>)}</ul>
        <p style={{ margin: "6px 0 0", fontSize: 12, color: "#5b6b54" }}>The meeting is confirmed only when every student accepts.</p>
      </div>
      {role === "student" && open && <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button style={primary} disabled={busy || m.myResponse === "ACCEPTED"} onClick={() => void respond(m, "ACCEPTED")}>Accept</button>
        <button style={danger} disabled={busy} onClick={() => textDialog.open("Apology or reason (shared with the supervisor)", "", note => void respond(m, "DECLINED", note))}>Decline / apologize</button>
        <button style={button} disabled={busy} onClick={() => setChange(draftFrom(m))}>Request changes</button>
      </div>}
      {change && <form onSubmit={(e) => { e.preventDefault(); const w = palestineToIso(change.date, change.start), x = palestineToIso(change.date, change.end); void respond(m, "CHANGE_REQUESTED", change.note, w && x ? { startsAt: w, endsAt: x, type: change.type } : undefined).then((ok) => { if (ok) setChange(null); }); }} style={{ ...box, display: "grid", gap: 6 }}>
        <strong style={{ fontSize: 13 }}>Suggest a change</strong>
        <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr 1fr", gap: 6 }}><input aria-label="Proposed date" style={input} type="date" value={change.date} onChange={(e) => setChange({ ...change, date: e.target.value })} /><input aria-label="Proposed start" style={input} type="time" value={change.start} onChange={(e) => setChange({ ...change, start: e.target.value })} /><input aria-label="Proposed end" style={input} type="time" value={change.end} onChange={(e) => setChange({ ...change, end: e.target.value })} /></div>
        <select aria-label="Proposed type" style={input} value={change.type} onChange={(e) => setChange({ ...change, type: e.target.value as MeetingType })}>{(Object.keys(MEETING_TYPE_LABELS) as MeetingType[]).map((t) => <option key={t} value={t}>{MEETING_TYPE_LABELS[t].en}</option>)}</select>
        <textarea aria-label="Reason" style={input} placeholder="Reason" maxLength={1000} value={change.note} onChange={(e) => setChange({ ...change, note: e.target.value })} />
        <div style={{ display: "flex", gap: 6 }}><button type="submit" style={primary} disabled={busy}>Send</button><button type="button" style={button} onClick={() => setChange(null)}>Cancel</button></div>
      </form>}
      {role === "supervisor" && m.canManage && m.status !== "CANCELLED" && <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button style={button} disabled={busy || !open} onClick={onEdit}>Reschedule / edit</button>
        {m.type === "ONLINE" && <a style={{ ...button, textDecoration: "none" }} href="https://meet.google.com/" target="_blank" rel="noopener noreferrer">Open Google Meet</a>}
        {m.type === "ONLINE" && m.meetingUrl && <button style={button} onClick={() => void shareLink()}>Share link in Messages</button>}
        <button style={danger} disabled={busy} onClick={() => textDialog.open("Cancellation reason (shared with students)", "", reason => void act(() => client.authorizedRequest(`/meetings/${m.id}/cancel`, "POST", { expectedRevision: m.revision, reason }), "cancel", "Meeting cancelled. Students were notified."))}>Cancel meeting</button>
      </div>}
      {groupsList && <div style={{ ...box, display: "grid", gap: 6 }}><strong style={{ fontSize: 13 }}>Send the Google Meet link to a group</strong>
        {!groupsList.length && <span style={{ fontSize: 13 }}>No group conversations available.</span>}
        {groupsList.map((g) => <button key={g.id} style={button} disabled={busy} onClick={() => void act(async () => { const key = await client.authorizedRequest<{ id: string }>("/communication/request-id"); await client.authorizedRequest(`/communication/groups/${g.id}/messages`, "POST", { requestId: key.id, body: `${m.title} — ${formatMeetingTime(m.startsAt, m.endsAt)} (Palestine time)\nGoogle Meet: ${m.meetingUrl}` }); setGroupsList(null); }, "share", "Link shared in Messages.")}>{g.name}</button>)}
        <button style={button} onClick={() => setGroupsList(null)}>Close</button></div>}
      <section aria-label="Meeting notes" style={{ display: "grid", gap: 6 }}>
        <strong style={{ fontSize: 14 }}>Notes</strong>
        {!(m.notes ?? []).length && <span style={{ fontSize: 13, color: "#5b6b54" }}>No notes yet.</span>}
        {(m.notes ?? []).map((n) => <div key={n.id} style={{ border: "1px solid #e4ebdf", borderRadius: 8, padding: 8, fontSize: 13 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}><span><strong>{n.author.fullName}</strong> · {n.visibility === "PRIVATE" ? "Private (only you)" : "Shared with participants"}</span>
            {n.mine && <span style={{ display: "flex", gap: 4 }}><button style={button} onClick={() => editNote(n)}>Edit</button><button style={button} onClick={() => void act(() => client.authorizedRequest(`/meetings/${m.id}/notes/${n.id}`, "PATCH", { expectedRevision: n.revision, visibility: n.visibility === "PRIVATE" ? "PUBLIC" : "PRIVATE" }), "note", "Note visibility changed.")}>{n.visibility === "PRIVATE" ? "Make public" : "Make private"}</button><button style={danger} onClick={() => void act(() => client.authorizedRequest(`/meetings/${m.id}/notes/${n.id}`, "DELETE"), "note", "Note deleted.")}>Delete</button></span>}</div>
          <p style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}>{n.body}</p></div>)}
        <form onSubmit={(e) => { e.preventDefault(); if (!noteBody.trim()) return; void act(() => client.authorizedRequest(`/meetings/${m.id}/notes`, "POST", { visibility, body: noteBody }), "note", "Note saved.").then((ok) => { if (ok) { setNoteBody(""); void reload(); } }); }} style={{ display: "grid", gap: 6 }}>
          <textarea aria-label="New note" style={{ ...input, minHeight: 60 }} maxLength={4000} value={noteBody} onChange={(e) => setNoteBody(e.target.value)} placeholder="Write a note" />
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}><select aria-label="Note visibility" style={{ ...input, width: "auto" }} value={visibility} onChange={(e) => setVisibility(e.target.value as "PRIVATE" | "PUBLIC")}><option value="PRIVATE">Private — only me</option><option value="PUBLIC">Public — meeting participants</option></select><button type="submit" style={primary} disabled={busy || !noteBody.trim()}>Add note</button></div>
        </form>
      </section>
      {m.revisions && m.revisions.length > 1 && <details><summary style={{ fontSize: 13, cursor: "pointer" }}>Schedule history</summary><ul style={{ fontSize: 12 }}>{m.revisions.map((r) => <li key={r.revision}>v{r.revision}: {formatMeetingTime(r.startsAt, r.endsAt)} · {typeLabel(r.type)} · {r.status.toLowerCase()}</li>)}</ul></details>}
    </div>
  );
}
