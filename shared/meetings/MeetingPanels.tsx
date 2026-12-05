import { useState, type FormEvent } from "react";
import { CalendarDays, Check, Clock3, History, MapPin, MessageCircle, Pencil, Repeat, Share2, Users, Video, X } from "lucide-react";
import type { MeetingNote, MeetingSummary, MeetingType } from "../contracts/meetings";
import { useTextDialog } from "../ui/useTextDialog";
import { MEETING_TYPE_LABELS, MEET_URL_PATTERN, formatMeetingTime, palestineParts, palestineToIso, workshopAccessNotice, WORKSHOP_ACCESS_NOTICE } from "./time";
import { draftFrom, type Meetings, type ScheduleDraft } from "./useMeetings";
import "./meeting-panels.css";

export const meetingTypeLabel = (t: MeetingType | null | undefined) => (t ? MEETING_TYPE_LABELS[t].en : "Unspecified");
export const statusLabel = (s: string) => s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
const TYPES = Object.keys(MEETING_TYPE_LABELS) as MeetingType[];
const TYPE_ICONS: Record<MeetingType, typeof Video> = { ONLINE: Video, WORKSHOP: Users, SUPERVISOR_OFFICE: MapPin };
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: "Asia/Hebron", weekday: "long", month: "long", day: "numeric", year: "numeric" });

/** Details, responses, notes and actions of one meeting, in the original meeting-detail layout. */
export function MeetingDetailBody({ mt, meeting: m, onOpenChat, onClose }: { mt: Meetings; meeting: MeetingSummary; onOpenChat?: () => void; onClose: () => void }) {
  const prompt = useTextDialog();
  const [noteBody, setNoteBody] = useState(""), [visibility, setVisibility] = useState<"PRIVATE" | "PUBLIC">("PRIVATE"), [change, setChange] = useState<ScheduleDraft | null>(null), [groups, setGroups] = useState<{ id: string; name: string }[] | null>(null);
  const open = m.status !== "CANCELLED" && new Date(m.startsAt).getTime() > mt.now;
  const s = palestineParts(m.startsAt), e = palestineParts(m.endsAt);
  const editNote = (n: MeetingNote) => prompt.open("Edit note", n.body, (body) => void mt.editNote(m, n, body), true);
  return (
    <div className="meeting-detail lab-meeting-detail">
      {prompt.dialog}
      <span className="lab-meeting-badges">
        <span className={`meeting-state lab-state-${m.status.toLowerCase()}`}>{statusLabel(m.status)}</span>
        <span className="meeting-kind kind-team">{meetingTypeLabel(m.type)}</span>
        {m.seriesId && (
          <span className="meeting-sample">
            <Repeat size={11} /> Weekly {m.seriesIndex}/{m.seriesSize}
          </span>
        )}
      </span>
      <div className="meeting-detail-meta">
        <p><CalendarDays size={17} />{dayLabel(m.startsAt)}</p>
        <p><Clock3 size={17} />{s.time} – {e.time} · Palestine time</p>
        <p><MapPin size={17} />{m.type === "ONLINE" ? "Online · Google Meet" : m.location || meetingTypeLabel(m.type)} · {m.projectName}</p>
      </div>
      {workshopAccessNotice(m.type, m.startsAt) && <p className="lab-meeting-alert" role="status">{WORKSHOP_ACCESS_NOTICE.en}</p>}
      {m.status === "CANCELLED" && <p className="lab-meeting-alert" role="status">Cancelled{m.cancelReason ? `: ${m.cancelReason}` : "."}</p>}
      {m.type === "ONLINE" && m.status !== "CANCELLED" && (m.meetingUrl ? (
        <a className="meeting-join" href={m.meetingUrl} target="_blank" rel="noopener noreferrer"><Video size={16} />Join online meeting</a>
      ) : (
        <small className="lab-meeting-hint">The supervisor will share the Google Meet link{mt.role === "student" ? " in your group messages." : "."}</small>
      ))}
      <section>
        <h3>Participants · {m.acceptedCount}/{m.participants.length} accepted</h3>
        <div className="lab-meeting-progress" role="progressbar" aria-valuemin={0} aria-valuemax={m.participants.length} aria-valuenow={m.acceptedCount}><i style={{ width: `${m.participants.length ? (100 * m.acceptedCount) / m.participants.length : 0}%` }} /></div>
        <div className="meeting-participants lab-meeting-responses">
          {m.participants.map((p) => (
            <span key={p.accountId} className={`lab-response-${p.response.toLowerCase()}`} title={p.note || undefined}>
              {p.fullName} · {statusLabel(p.response)}
              {p.proposedStartsAt && p.proposedEndsAt ? ` · suggests ${formatMeetingTime(p.proposedStartsAt, p.proposedEndsAt)}` : ""}
            </span>
          ))}
        </div>
        {m.participants.some((p) => p.note) && (
          <ul className="lab-meeting-apologies">
            {m.participants.filter((p) => p.note).map((p) => <li key={p.accountId}><b>{p.fullName}:</b> {p.note}</li>)}
          </ul>
        )}
        <small>The meeting is confirmed only when every student accepts. Organized by {m.organizer.fullName}.</small>
      </section>
      <section>
        <h3>Agenda</h3>
        <p>{m.agenda || "No agenda added yet."}</p>
      </section>
      {change && (
        <form className="meeting-form lab-meeting-change" onSubmit={(ev) => { ev.preventDefault(); const a = palestineToIso(change.date, change.start), b = palestineToIso(change.date, change.end); void mt.respond(m, "CHANGE_REQUESTED", change.note, a && b ? { startsAt: a, endsAt: b, type: change.type } : undefined).then((ok) => ok && setChange(null)); }}>
          <h3>Suggest a change</h3>
          <div className="lab-meeting-times">
            <label>Date<input type="date" value={change.date} onChange={(ev) => setChange({ ...change, date: ev.target.value })} /></label>
            <label>Start<input type="time" value={change.start} onChange={(ev) => setChange({ ...change, start: ev.target.value })} /></label>
            <label>End<input type="time" value={change.end} onChange={(ev) => setChange({ ...change, end: ev.target.value })} /></label>
          </div>
          <label>Meeting type<select value={change.type} onChange={(ev) => setChange({ ...change, type: ev.target.value as MeetingType })}>{TYPES.map((t) => <option key={t} value={t}>{MEETING_TYPE_LABELS[t].en}</option>)}</select></label>
          <label>Reason<textarea maxLength={1000} value={change.note} onChange={(ev) => setChange({ ...change, note: ev.target.value })} placeholder="Why does the time need to change?" /></label>
          <footer>
            <button type="button" className="lab-mt-btn" onClick={() => setChange(null)}>Cancel</button>
            <button type="submit" className="lab-mt-btn primary" disabled={mt.busy}>Send request</button>
          </footer>
        </form>
      )}
      {groups && (
        <section>
          <h3>Send the Google Meet link to a group</h3>
          <div className="lab-meeting-actions">
            {!groups.length && <small>No group conversations available.</small>}
            {groups.map((g) => <button key={g.id} className="lab-mt-btn" disabled={mt.busy} onClick={() => void mt.shareLink(m, g.id).then((ok) => ok && setGroups(null))}>{g.name}</button>)}
            <button className="lab-mt-btn" onClick={() => setGroups(null)}>Close</button>
          </div>
        </section>
      )}
      <section aria-label="Meeting notes" className="lab-meeting-notes">
        <h3>Meeting notes</h3>
        {!(m.notes ?? []).length && <p>No notes yet.</p>}
        {(m.notes ?? []).map((n) => (
          <article key={n.id}>
            <header>
              <b>{n.author.fullName}</b>
              <span className={`lab-note-visibility ${n.visibility.toLowerCase()}`}>{n.visibility === "PRIVATE" ? "Private · only you" : "Public · participants"}</span>
              {n.mine && (
                <span className="lab-meeting-actions">
                  <button className="lab-mt-link" onClick={() => editNote(n)}><Pencil size={12} /> Edit</button>
                  <button className="lab-mt-link" onClick={() => void mt.toggleNote(m, n)}>{n.visibility === "PRIVATE" ? "Make public" : "Make private"}</button>
                  <button className="lab-mt-link danger" onClick={() => void mt.deleteNote(m, n)}>Delete</button>
                </span>
              )}
            </header>
            <p>{n.body}</p>
          </article>
        ))}
      </section>
      <label>
        Meeting notes & next steps
        <textarea aria-label="New note" value={noteBody} maxLength={4000} onChange={(ev) => setNoteBody(ev.target.value)} placeholder="Capture decisions, action items, and what happens next…" />
        <span className="lab-meeting-note-row">
          <select aria-label="Note visibility" value={visibility} onChange={(ev) => setVisibility(ev.target.value as "PRIVATE" | "PUBLIC")}>
            <option value="PRIVATE">Private — only me</option>
            <option value="PUBLIC">Public — meeting participants</option>
          </select>
          <button type="button" className="lab-mt-btn primary" disabled={mt.busy || !noteBody.trim()} onClick={() => void mt.addNote(m, noteBody, visibility).then((ok) => ok && setNoteBody(""))}>Add note</button>
        </span>
      </label>
      {m.revisions && m.revisions.length > 1 && (
        <details className="lab-meeting-history">
          <summary><History size={13} /> Schedule history</summary>
          <ul>{m.revisions.map((r) => <li key={r.revision}>v{r.revision}: {formatMeetingTime(r.startsAt, r.endsAt)} · {meetingTypeLabel(r.type)} · {r.status.toLowerCase()}</li>)}</ul>
        </details>
      )}
      <footer>
        {onOpenChat && <button className="lab-mt-btn" onClick={onOpenChat}><MessageCircle size={14} />Open Chat</button>}
        {mt.role === "student" && open && (
          <>
            <button className="lab-mt-btn danger" disabled={mt.busy} onClick={() => prompt.open("Apology or reason (shared with the supervisor)", "", (note) => void mt.respond(m, "DECLINED", note))}>Apologize</button>
            <button className="lab-mt-btn" disabled={mt.busy} onClick={() => setChange(draftFrom(m))}>Request changes</button>
            <button className="lab-mt-btn primary" disabled={mt.busy || m.myResponse === "ACCEPTED"} onClick={() => void mt.respond(m, "ACCEPTED")}><Check size={14} />{m.myResponse === "ACCEPTED" ? "Accepted" : "Accept"}</button>
          </>
        )}
        {mt.role === "supervisor" && m.canManage && m.status !== "CANCELLED" && (
          <>
            {m.type === "ONLINE" && <a className="lab-mt-btn" href="https://meet.google.com/" target="_blank" rel="noopener noreferrer"><Video size={14} />Open Google Meet</a>}
            {m.type === "ONLINE" && m.meetingUrl && <button className="lab-mt-btn" onClick={() => void mt.groupConversations().then(setGroups)}><Share2 size={14} />Share link</button>}
            <button className="lab-mt-btn danger" disabled={mt.busy} onClick={() => prompt.open("Cancellation reason (shared with students)", "", (reason) => void mt.cancel(m, reason))}>Cancel Meeting</button>
            <button className="lab-mt-btn primary" disabled={mt.busy || !open} onClick={() => { onClose(); mt.openEdit(m); }}><Pencil size={14} />Reschedule / Edit</button>
          </>
        )}
      </footer>
    </div>
  );
}

const HEADINGS = { create: "Schedule Meeting", request: "Request Meeting", edit: "Edit Meeting", accept: "Accept and Schedule", propose: "Suggest Another Time" } as const;
export const meetingFormHeading = (mt: Meetings) => (mt.form ? (mt.form.mode === "request" && mt.form.targetId ? "Update Meeting Request" : HEADINGS[mt.form.mode]) : "");

/** Request, schedule, reschedule, accept and propose forms in the original meeting-form layout. */
export function MeetingFormBody({ mt, onCancel }: { mt: Meetings; onCancel: () => void }) {
  const form = mt.form;
  if (!form) return null;
  const d = form.draft, set = (patch: Partial<ScheduleDraft>) => mt.setDraft({ ...d, ...patch });
  const project = mt.options.find((p) => p.id === d.projectId);
  const timesOnly = form.mode === "propose";
  const badUrl = !!d.meetingUrl && !MEET_URL_PATTERN.test(d.meetingUrl.trim());
  const submit = (e: FormEvent) => { e.preventDefault(); void mt.submit(); };
  return (
    <form className="meeting-form lab-meeting-form" onSubmit={submit}>
      {(form.mode === "create" || (form.mode === "request" && !form.targetId)) && (
        <label>Project group<select required value={d.projectId} onChange={(e) => set({ projectId: e.target.value, supervisorId: mt.options.find((p) => p.id === e.target.value)?.supervisors[0]?.id ?? "" })}>{mt.options.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      )}
      {mt.role === "student" && form.mode === "request" && !form.targetId && (
        <label>Supervisor<select required value={d.supervisorId} onChange={(e) => set({ supervisorId: e.target.value })}>{project?.supervisors.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}</select></label>
      )}
      {!timesOnly && <label>Meeting title<input required maxLength={220} value={d.title} onChange={(e) => set({ title: e.target.value })} /></label>}
      <fieldset className="meeting-type-picker">
        <legend>Where will you meet?</legend>
        {TYPES.map((t) => {
          const Icon = TYPE_ICONS[t];
          return <button key={t} type="button" aria-pressed={d.type === t} onClick={() => set({ type: t, meetingUrl: t === "ONLINE" ? d.meetingUrl : "" })}><Icon size={16} />{MEETING_TYPE_LABELS[t].en}</button>;
        })}
      </fieldset>
      <div className="meeting-form-pair lab-meeting-pair">
        <label>Date (Palestine time)<input type="date" required value={d.date} onChange={(e) => set({ date: e.target.value })} /></label>
        <label>Time<span className="lab-meeting-time-row"><input aria-label="Start" type="time" required value={d.start} onChange={(e) => set({ start: e.target.value })} /><span>–</span><input aria-label="End" type="time" required value={d.end} onChange={(e) => set({ end: e.target.value })} /></span></label>
      </div>
      {workshopAccessNotice(d.type, palestineToIso(d.date, d.start)) && <p className="lab-meeting-alert" role="status">{WORKSHOP_ACCESS_NOTICE.en}</p>}
      {(form.mode === "create" || form.mode === "accept" || form.mode === "request") && (
        <label>Repeat weekly<select value={d.occurrences} onChange={(e) => set({ occurrences: e.target.value })}>{[1, 2, 3, 4, 6, 8, 10, 12, 14, 16, 20, 26].map((n) => <option key={n} value={String(n)}>{n === 1 ? "Does not repeat" : `Every week · ${n} meetings`}</option>)}</select></label>
      )}
      {project && form.mode === "create" && <p className="meeting-form-attendees">Invites the whole group: {project.students.map((s) => s.fullName).join(", ")}</p>}
      {mt.role === "supervisor" && !timesOnly && d.type !== "ONLINE" && <label>{d.type === "WORKSHOP" ? "Workshop area (optional)" : "Office (optional)"}<input maxLength={220} value={d.location} onChange={(e) => set({ location: e.target.value })} /></label>}
      {mt.role === "supervisor" && !timesOnly && d.type === "ONLINE" && (
        <label>
          Google Meet link (optional)
          <input type="url" placeholder="https://meet.google.com/abc-defg-hij" value={d.meetingUrl} aria-invalid={badUrl} onChange={(e) => set({ meetingUrl: e.target.value })} />
          <small>Create the meeting on <a href="https://meet.google.com/" target="_blank" rel="noopener noreferrer">Google Meet</a>, paste the link here, then share it with the group.</small>
          {badUrl && <span role="alert">Use a link like https://meet.google.com/abc-defg-hij</span>}
        </label>
      )}
      {!timesOnly && <label>Agenda<textarea maxLength={4000} value={d.agenda} onChange={(e) => set({ agenda: e.target.value })} placeholder="What should everyone prepare?" /></label>}
      {(form.mode === "accept" || form.mode === "propose") && <label>Note for the group (optional)<textarea maxLength={1000} value={d.note} onChange={(e) => set({ note: e.target.value })} /></label>}
      {form.mode === "edit" && <p className="meeting-form-attendees">Changing the date, time or type returns the meeting to Pending: every student must accept the new schedule.</p>}
      <footer className="meeting-save-footer">
        {mt.error && <p role="alert">{mt.error}</p>}
        <button type="button" className="lab-mt-btn" onClick={onCancel}><X size={14} />Cancel</button>
        <button type="submit" className="lab-mt-btn primary" disabled={mt.busy}>{mt.busy ? "Saving…" : form.mode === "request" ? "Send Request" : "Save Meeting"}</button>
      </footer>
    </form>
  );
}
