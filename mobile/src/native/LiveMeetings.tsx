import { useCallback, useEffect, useMemo, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { AppText, Button } from "@/components";
import { Chips, DateField, Field, FormSheet, Panel, SelectField, useCopy } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";
import { colors } from "@/theme";
import type { MeetingProjectOption, MeetingRequest, MeetingSummary, MeetingType } from "../../../shared/contracts/meetings";
import { MEETING_TYPE_LABELS, MEET_URL_PATTERN, formatMeetingTime, monthGrid, palestineParts, palestineToIso, shiftMonth } from "../../../shared/meetings/time";

type Role = "student" | "supervisor";
type Tab = "calendar" | "upcoming" | "pending" | "requests" | "previous" | "cancelled";
type Draft = { projectId: string; supervisorId: string; title: string; agenda: string; type: MeetingType; date: string; start: string; end: string; location: string; meetingUrl: string; occurrences: string; note: string };
type FormState = { mode: "create" | "request" | "edit" | "accept" | "propose" | "change"; draft: Draft; targetId?: string; revision?: number };
const TYPES = Object.keys(MEETING_TYPE_LABELS) as MeetingType[];
const tomorrow = () => palestineParts(new Date(Date.now() + 86400000)).date;
const blank = (): Draft => ({ projectId: "", supervisorId: "", title: "", agenda: "", type: "SUPERVISOR_OFFICE", date: tomorrow(), start: "10:00", end: "11:00", location: "", meetingUrl: "", occurrences: "1", note: "" });
const fromMeeting = (m: { title: string; agenda: string; type: MeetingType; startsAt: string; endsAt: string; location?: string; meetingUrl?: string | null }, extra: Partial<Draft> = {}): Draft => {
  const s = palestineParts(m.startsAt), e = palestineParts(m.endsAt);
  return { ...blank(), title: m.title, agenda: m.agenda, type: m.type, date: s.date, start: s.time, end: e.time, location: m.location ?? "", meetingUrl: m.meetingUrl ?? "", ...extra };
};

/** Live Sprint 5 meetings for Student and Supervisor accounts (Palestine time, manual Google Meet links). */
export function LiveMeetings({ role }: { role: Role }) {
  const t = useCopy();
  const [meetings, setMeetings] = useState<MeetingSummary[]>([]), [requests, setRequests] = useState<MeetingRequest[]>([]), [options, setOptions] = useState<MeetingProjectOption[]>([]);
  const [tab, setTab] = useState<Tab>("upcoming"), [month, setMonth] = useState(palestineParts(new Date()).date.slice(0, 7)), [day, setDay] = useState("");
  const [detail, setDetail] = useState<MeetingSummary | null>(null), [form, setForm] = useState<FormState | null>(null), [noteBody, setNoteBody] = useState(""), [notePublic, setNotePublic] = useState(false);
  const [now, setNow] = useState(() => Date.now()), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const typeLabel = useCallback((type: MeetingType | null) => (type ? t(MEETING_TYPE_LABELS[type].en, MEETING_TYPE_LABELS[type].ar) : ""), [t]);
  const statusLabel = (s: string) => ({ PENDING: t("Pending", "بانتظار الردود"), CONFIRMED: t("Confirmed", "مؤكد"), CANCELLED: t("Cancelled", "ملغى"), COMPLETED: t("Completed", "منتهٍ"), ACCEPTED: t("Accepted", "مقبول"), DECLINED: t("Declined", "معتذر"), CHANGE_REQUESTED: t("Change requested", "طلب تعديل"), CHANGES_PROPOSED: t("New time suggested", "اقتراح وقت آخر"), WITHDRAWN: t("Withdrawn", "مسحوب") } as Record<string, string>)[s] ?? s;
  const failure = useCallback((e: unknown) => {
    const status = (e as { status?: number })?.status;
    return status === 409 ? t("The selected time conflicts with another meeting, or the item changed. Choose another time or refresh.", "الوقت المختار يتعارض مع اجتماع آخر أو تم تعديل العنصر. اختر وقتًا آخر أو حدّث الصفحة.")
      : status === 400 ? t("Check the details: future times, end after start, and Google Meet links only.", "تحقق من البيانات: وقت مستقبلي، نهاية بعد البداية، وروابط Google Meet فقط.")
      : status === 403 || status === 404 ? t("You are not allowed to perform this action.", "لا تملك صلاحية تنفيذ هذا الإجراء.")
      : t("Unable to complete the action. Check your connection and retry.", "تعذر إكمال العملية. تحقق من الاتصال وأعد المحاولة.");
  }, [t]);
  const load = useCallback(async () => {
    try {
      const [m, r, o] = await Promise.all([authClient.authorizedRequest<MeetingSummary[]>("/meetings"), authClient.authorizedRequest<MeetingRequest[]>("/meeting-requests"), authClient.authorizedRequest<MeetingProjectOption[]>("/meetings/options")]);
      setMeetings(m); setRequests(r); setOptions(o); setNow(Date.now()); setError("");
    } catch (e) { setError(failure(e)); } finally { setLoading(false); }
  }, [failure]);
  const open = useCallback(async (id: string) => { try { setDetail(await authClient.authorizedRequest<MeetingSummary>(`/meetings/${id}`)); } catch (e) { setError(failure(e)); } }, [failure]);
  useEffect(() => { const first = setTimeout(() => void load(), 0), timer = setInterval(() => void load(), 30000); return () => { clearTimeout(first); clearInterval(timer); }; }, [load]);
  const act = async (run: () => Promise<unknown>, success: string) => {
    if (busy) return false; setBusy(true); setError(""); setNotice("");
    try { await run(); setNotice(success); await load(); if (detail) await open(detail.id); return true; } catch (e) { setError(failure(e)); return false; } finally { setBusy(false); }
  };
  const lists = useMemo(() => ({
    upcoming: meetings.filter((m) => m.status !== "CANCELLED" && new Date(m.endsAt).getTime() >= now),
    pending: meetings.filter((m) => m.status === "PENDING" && new Date(m.startsAt).getTime() > now),
    previous: meetings.filter((m) => m.status !== "CANCELLED" && new Date(m.endsAt).getTime() < now).reverse(),
    cancelled: meetings.filter((m) => m.status === "CANCELLED"),
  }), [meetings, now]);
  const window = (d: Draft) => { const startsAt = palestineToIso(d.date, d.start), endsAt = palestineToIso(d.date, d.end); if (!startsAt || !endsAt) throw Object.assign(new Error(), { status: 400 }); return { startsAt, endsAt }; };
  const submit = async () => {
    if (!form) return;
    const d = form.draft, n = Number(d.occurrences) > 1 ? Number(d.occurrences) : undefined;
    const url = d.type === "ONLINE" ? d.meetingUrl.trim() : "";
    const ok = await act(async () => {
      if (url && !MEET_URL_PATTERN.test(url)) throw Object.assign(new Error(), { status: 400 });
      const w = window(d);
      if (form.mode === "create") { const key = await authClient.authorizedRequest<{ id: string }>("/communication/request-id"); await authClient.authorizedRequest("/meetings", "POST", { requestId: key.id, projectId: d.projectId, title: d.title, agenda: d.agenda, type: d.type, ...w, location: d.location, meetingUrl: url || undefined, occurrences: n }); }
      else if (form.mode === "request" && !form.targetId) { const key = await authClient.authorizedRequest<{ id: string }>("/communication/request-id"); await authClient.authorizedRequest("/meeting-requests", "POST", { requestId: key.id, projectId: d.projectId, supervisorId: d.supervisorId, title: d.title, agenda: d.agenda, type: d.type, ...w, occurrences: n }); }
      else if (form.mode === "request") await authClient.authorizedRequest(`/meeting-requests/${form.targetId}`, "PATCH", { expectedRevision: form.revision, title: d.title, agenda: d.agenda, type: d.type, ...w, occurrences: n ?? 1 });
      else if (form.mode === "edit") await authClient.authorizedRequest(`/meetings/${form.targetId}`, "PATCH", { expectedRevision: form.revision, title: d.title, agenda: d.agenda, type: d.type, ...w, location: d.location, meetingUrl: url || null });
      else if (form.mode === "accept") await authClient.authorizedRequest(`/meeting-requests/${form.targetId}/accept`, "POST", { expectedRevision: form.revision, title: d.title, agenda: d.agenda, type: d.type, ...w, location: d.location, meetingUrl: url || undefined, occurrences: n ?? 1, note: d.note });
      else if (form.mode === "propose") await authClient.authorizedRequest(`/meeting-requests/${form.targetId}/propose`, "POST", { expectedRevision: form.revision, ...w, type: d.type, note: d.note });
      else await authClient.authorizedRequest(`/meetings/${form.targetId}/respond`, "POST", { expectedScheduleRevision: form.revision, response: "CHANGE_REQUESTED", note: d.note, proposedStartsAt: w.startsAt, proposedEndsAt: w.endsAt, proposedType: d.type });
    }, form.mode === "request" ? t("Request sent to the supervisor.", "تم إرسال الطلب للمشرف.") : form.mode === "change" || form.mode === "propose" ? t("Your suggestion was sent.", "تم إرسال اقتراحك.") : t("Meeting saved. Every student was invited.", "تم حفظ الاجتماع ودعوة جميع طلاب المجموعة."));
    if (ok) setForm(null);
  };
  const respond = (m: MeetingSummary, response: "ACCEPTED" | "DECLINED") => act(() => authClient.authorizedRequest(`/meetings/${m.id}/respond`, "POST", { expectedScheduleRevision: m.scheduleRevision, response, note: response === "DECLINED" ? noteBody : "" }), response === "ACCEPTED" ? t("You accepted the meeting.", "تم قبول الاجتماع.") : t("Your apology was sent.", "تم إرسال اعتذارك."));

  if (loading) return <View style={st.center}><AppText tone="muted">{t("Loading meetings…", "جارٍ تحميل الاجتماعات…")}</AppText></View>;
  const row = (m: MeetingSummary) => (
    <Pressable key={m.id} accessibilityRole="button" accessibilityLabel={`${m.title}, ${statusLabel(m.status)}`} onPress={() => void open(m.id)} style={st.card}>
      <View style={st.rowTop}><AppText weight="semibold" style={{ flex: 1, textDecorationLine: m.status === "CANCELLED" ? "line-through" : "none" }}>{m.title}</AppText><AppText variant="caption" tone={m.status === "CANCELLED" ? "danger" : "primary"}>{statusLabel(m.status)}</AppText></View>
      <AppText variant="caption">{formatMeetingTime(m.startsAt, m.endsAt)}</AppText>
      <AppText variant="caption" tone="muted">{typeLabel(m.type)} · {m.projectName} · {m.acceptedCount}/{m.participants.length} {t("accepted", "قبلوا")}{m.seriesId ? ` · ${t("weekly", "أسبوعي")} ${m.seriesIndex}/${m.seriesSize}` : ""}</AppText>
    </Pressable>);
  const days = monthGrid(month), byDay = new Map<string, MeetingSummary[]>();
  for (const m of meetings) { const key = palestineParts(m.startsAt).date; byDay.set(key, [...(byDay.get(key) ?? []), m]); }
  const d = form?.draft, set = (patch: Partial<Draft>) => form && setForm({ ...form, draft: { ...form.draft, ...patch } });
  const project = options.find((p) => p.id === d?.projectId);
  return (
    <View style={{ gap: 12 }}>
      <View style={st.rowTop}>
        <AppText variant="caption" tone="muted" style={{ flex: 1 }}>{t("Times are in Palestine time.", "الأوقات بتوقيت فلسطين.")}</AppText>
        {options.length > 0 && <Button size="sm" title={role === "student" ? t("Request meeting", "طلب اجتماع") : t("Schedule meeting", "جدولة اجتماع")} onPress={() => setForm({ mode: role === "student" ? "request" : "create", draft: { ...blank(), projectId: options[0].id, supervisorId: options[0].supervisors[0]?.id ?? "" } })} />}
      </View>
      {!options.length && <AppText tone="muted">{role === "student" ? t("You are not in an active project group.", "لست ضمن مجموعة مشروع نشطة.") : t("You do not supervise an active project.", "لا تشرف على مشروع نشط.")}</AppText>}
      {!!error && <View style={st.error} accessibilityRole="alert"><AppText tone="danger">{error}</AppText><Button size="sm" variant="tertiary" title={t("Retry", "إعادة المحاولة")} onPress={() => { setError(""); void load(); }} /></View>}
      {!!notice && <AppText accessibilityLiveRegion="polite" tone="primary">{notice}</AppText>}
      <Chips accessibilityLabel={t("Meeting views", "عرض الاجتماعات")} value={tab} onChange={(v) => { setTab(v as Tab); setDay(""); }} options={[
        { id: "upcoming", label: t("Upcoming", "القادمة"), count: lists.upcoming.length }, { id: "calendar", label: t("Calendar", "التقويم") },
        { id: "pending", label: role === "student" ? t("Invitations", "الدعوات") : t("Awaiting", "بانتظار الطلاب"), count: lists.pending.length },
        { id: "requests", label: t("Requests", "الطلبات"), count: requests.filter((r) => r.status === "PENDING" || r.status === "CHANGES_PROPOSED").length },
        { id: "previous", label: t("Previous", "السابقة") }, { id: "cancelled", label: t("Cancelled", "الملغاة") }]} />
      {tab === "calendar" ? <Panel>
        <View style={st.rowTop}><Button size="sm" variant="ghost" title="‹" accessibilityLabel={t("Previous month", "الشهر السابق")} onPress={() => setMonth(shiftMonth(month, -1))} /><AppText weight="semibold" style={{ flex: 1, textAlign: "center" }}>{month}</AppText><Button size="sm" variant="ghost" title="›" accessibilityLabel={t("Next month", "الشهر التالي")} onPress={() => setMonth(shiftMonth(month, 1))} /></View>
        <View style={st.grid}>{days.map((key) => { const count = byDay.get(key)?.length ?? 0; return (
          <Pressable key={key} accessibilityRole="button" accessibilityLabel={`${key}${count ? `, ${count}` : ""}`} onPress={() => setDay(key)} style={[st.cell, day === key && { backgroundColor: colors.primaryPale }, !key.startsWith(month) && { opacity: 0.45 }]}>
            <AppText variant="caption">{Number(key.slice(8))}</AppText>{count > 0 && <View style={st.dot} />}
          </Pressable>); })}</View>
        {day ? (byDay.get(day) ?? []).map(row) : null}
        {day && !(byDay.get(day) ?? []).length ? <AppText tone="muted">{t("No meetings on this day.", "لا اجتماعات في هذا اليوم.")}</AppText> : null}
      </Panel>
      : tab === "requests" ? (requests.length ? requests.map((r) => { const active = r.status === "PENDING" || r.status === "CHANGES_PROPOSED"; const base = { ...r, startsAt: r.proposedStartsAt ?? r.startsAt, endsAt: r.proposedEndsAt ?? r.endsAt, type: r.proposedType ?? r.type }; return (
        <View key={r.id} style={st.card}>
          <View style={st.rowTop}><AppText weight="semibold" style={{ flex: 1 }}>{r.title}</AppText><AppText variant="caption" tone="primary">{statusLabel(r.status)}</AppText></View>
          <AppText variant="caption">{formatMeetingTime(r.startsAt, r.endsAt)} · {typeLabel(r.type)}</AppText>
          <AppText variant="caption" tone="muted">{r.projectName} · {r.requestedBy.fullName} → {r.supervisor.fullName}</AppText>
          {r.status === "CHANGES_PROPOSED" && r.proposedStartsAt && r.proposedEndsAt && <AppText variant="caption">{t("Supervisor suggests", "يقترح المشرف")} {formatMeetingTime(r.proposedStartsAt, r.proposedEndsAt)}</AppText>}
          {!!r.responseNote && <AppText variant="caption">{r.responseNote}</AppText>}
          {active && <View style={st.actions}>{role === "student" ? <>
            <Button size="sm" variant="secondary" title={t("Edit", "تعديل")} disabled={busy} onPress={() => setForm({ mode: "request", targetId: r.id, revision: r.revision, draft: fromMeeting(base, { projectId: r.projectId, supervisorId: r.supervisor.id, occurrences: String(r.occurrences ?? 1) }) })} />
            <Button size="sm" variant="danger" title={t("Withdraw", "سحب")} disabled={busy} onPress={() => void act(() => authClient.authorizedRequest(`/meeting-requests/${r.id}/withdraw`, "POST", { expectedRevision: r.revision }), t("Request withdrawn.", "تم سحب الطلب."))} /></> : <>
            <Button size="sm" title={t("Accept", "قبول")} disabled={busy} onPress={() => setForm({ mode: "accept", targetId: r.id, revision: r.revision, draft: fromMeeting(base, { projectId: r.projectId, occurrences: String(r.occurrences ?? 1) }) })} />
            <Button size="sm" variant="secondary" title={t("Suggest time", "اقتراح وقت")} disabled={busy} onPress={() => setForm({ mode: "propose", targetId: r.id, revision: r.revision, draft: fromMeeting(r) })} />
            <Button size="sm" variant="danger" title={t("Decline", "رفض")} disabled={busy} onPress={() => void act(() => authClient.authorizedRequest(`/meeting-requests/${r.id}/decline`, "POST", { expectedRevision: r.revision, note: "" }), t("Request declined.", "تم رفض الطلب."))} /></>}</View>}
          {r.meetingId && <Button size="sm" variant="tertiary" title={t("Open meeting", "فتح الاجتماع")} onPress={() => void open(r.meetingId!)} />}
        </View>); }) : <AppText tone="muted">{t("No meeting requests.", "لا توجد طلبات اجتماعات.")}</AppText>)
      : lists[tab].length ? lists[tab].map(row) : <AppText tone="muted">{t("No meetings here yet.", "لا توجد اجتماعات هنا بعد.")}</AppText>}

      <FormSheet visible={!!detail} title={detail?.title ?? ""} subtitle={detail ? formatMeetingTime(detail.startsAt, detail.endsAt) : undefined} onClose={() => { setDetail(null); setNoteBody(""); }} busy={busy}>
        {detail && <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
          <AppText>{statusLabel(detail.status)} · {typeLabel(detail.type)}{detail.location ? ` · ${detail.location}` : ""}</AppText>
          <AppText variant="caption" tone="muted">{detail.projectName} · {detail.organizer.fullName}</AppText>
          {!!detail.agenda && <AppText>{detail.agenda}</AppText>}
          {detail.status === "CANCELLED" && <AppText tone="danger">{t("Cancelled", "ملغى")}{detail.cancelReason ? `: ${detail.cancelReason}` : ""}</AppText>}
          {detail.type === "ONLINE" && detail.meetingUrl && detail.status !== "CANCELLED" && <Button title={t("Join online meeting", "الانضمام للاجتماع")} onPress={() => void Linking.openURL(detail.meetingUrl!)} />}
          {detail.type === "ONLINE" && role === "supervisor" && detail.canManage && <Button variant="secondary" title={t("Open Google Meet", "فتح Google Meet")} onPress={() => void Linking.openURL("https://meet.google.com/")} />}
          <AppText weight="semibold">{t("Responses", "الردود")} ({detail.acceptedCount}/{detail.participants.length})</AppText>
          {detail.participants.map((p) => <AppText key={p.accountId} variant="caption">{p.fullName}: {statusLabel(p.response)}{p.note ? ` — ${p.note}` : ""}{p.proposedStartsAt && p.proposedEndsAt ? ` · ${formatMeetingTime(p.proposedStartsAt, p.proposedEndsAt)}` : ""}</AppText>)}
          <AppText variant="caption" tone="muted">{t("Confirmed only when every student accepts.", "يتأكد الاجتماع فقط عند قبول جميع الطلاب.")}</AppText>
          {role === "student" && detail.status !== "CANCELLED" && new Date(detail.startsAt).getTime() > now && <View style={st.actions}>
            <Button size="sm" title={t("Accept", "قبول")} disabled={busy || detail.myResponse === "ACCEPTED"} onPress={() => void respond(detail, "ACCEPTED")} />
            <Button size="sm" variant="danger" title={t("Apologize", "اعتذار")} disabled={busy} onPress={() => void respond(detail, "DECLINED")} />
            <Button size="sm" variant="secondary" title={t("Request change", "طلب تعديل")} disabled={busy} onPress={() => { setForm({ mode: "change", targetId: detail.id, revision: detail.scheduleRevision, draft: fromMeeting(detail) }); setDetail(null); }} />
          </View>}
          {role === "supervisor" && detail.canManage && detail.status !== "CANCELLED" && <View style={st.actions}>
            <Button size="sm" variant="secondary" title={t("Reschedule", "إعادة جدولة")} disabled={busy || new Date(detail.startsAt).getTime() <= now} onPress={() => { setForm({ mode: "edit", targetId: detail.id, revision: detail.revision, draft: fromMeeting(detail, { projectId: detail.projectId }) }); setDetail(null); }} />
            <Button size="sm" variant="danger" title={t("Cancel meeting", "إلغاء الاجتماع")} disabled={busy} onPress={() => void act(() => authClient.authorizedRequest(`/meetings/${detail.id}/cancel`, "POST", { expectedRevision: detail.revision, reason: noteBody }), t("Meeting cancelled.", "تم إلغاء الاجتماع."))} />
          </View>}
          <AppText weight="semibold">{t("Notes", "الملاحظات")}</AppText>
          {(detail.notes ?? []).map((n) => <View key={n.id} style={st.note}>
            <AppText variant="caption" tone="muted">{n.author.fullName} · {n.visibility === "PRIVATE" ? t("Private", "خاصة") : t("Shared", "عامة")}</AppText><AppText>{n.body}</AppText>
            {n.mine && <View style={st.actions}><Button size="sm" variant="tertiary" title={n.visibility === "PRIVATE" ? t("Make public", "جعلها عامة") : t("Make private", "جعلها خاصة")} onPress={() => void act(() => authClient.authorizedRequest(`/meetings/${detail.id}/notes/${n.id}`, "PATCH", { expectedRevision: n.revision, visibility: n.visibility === "PRIVATE" ? "PUBLIC" : "PRIVATE" }), t("Note updated.", "تم تحديث الملاحظة."))} /><Button size="sm" variant="danger" title={t("Delete", "حذف")} onPress={() => void act(() => authClient.authorizedRequest(`/meetings/${detail.id}/notes/${n.id}`, "DELETE"), t("Note deleted.", "تم حذف الملاحظة."))} /></View>}
          </View>)}
          <Field label={t("Note, apology or cancellation reason", "ملاحظة أو سبب الاعتذار أو الإلغاء")} value={noteBody} onChangeText={setNoteBody} multiline maxLength={4000} />
          <View style={st.actions}><Chips value={notePublic ? "PUBLIC" : "PRIVATE"} onChange={(v) => setNotePublic(v === "PUBLIC")} options={[{ id: "PRIVATE", label: t("Private — only me", "خاصة — لي فقط") }, { id: "PUBLIC", label: t("Public — participants", "عامة — للمشاركين") }]} />
            <Button size="sm" title={t("Add note", "إضافة ملاحظة")} disabled={busy || !noteBody.trim()} onPress={() => void act(() => authClient.authorizedRequest(`/meetings/${detail.id}/notes`, "POST", { visibility: notePublic ? "PUBLIC" : "PRIVATE", body: noteBody }), t("Note saved.", "تم حفظ الملاحظة.")).then((ok) => ok && setNoteBody(""))} /></View>
        </ScrollView>}
      </FormSheet>

      <FormSheet visible={!!form} title={form ? { create: t("Schedule meeting", "جدولة اجتماع"), request: t("Request meeting", "طلب اجتماع"), edit: t("Reschedule meeting", "إعادة جدولة"), accept: t("Accept request", "قبول الطلب"), propose: t("Suggest another time", "اقتراح وقت آخر"), change: t("Request a change", "طلب تعديل") }[form.mode] : ""} onClose={() => setForm(null)} busy={busy}
        footer={<Button fullWidth title={busy ? t("Saving…", "جارٍ الحفظ…") : t("Save", "حفظ")} disabled={busy} onPress={() => void submit()} />}>
        {form && d && <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
          {(form.mode === "create" || (form.mode === "request" && !form.targetId)) && <SelectField label={t("Project group", "مجموعة المشروع")} value={d.projectId} options={options.map((p) => ({ id: p.id, label: p.name }))} onChange={(id) => set({ projectId: id, supervisorId: options.find((p) => p.id === id)?.supervisors[0]?.id ?? "" })} />}
          {form.mode === "create" && project && <AppText variant="caption" tone="muted">{t("Invites the whole group:", "يدعو المجموعة كاملة:")} {project.students.map((s) => s.fullName).join("، ")}</AppText>}
          {form.mode === "request" && !form.targetId && project && <SelectField label={t("Supervisor", "المشرف")} value={d.supervisorId} options={project.supervisors.map((s) => ({ id: s.id, label: s.fullName }))} onChange={(id) => set({ supervisorId: id })} />}
          {!["propose", "change"].includes(form.mode) && <><Field label={t("Title", "العنوان")} value={d.title} onChangeText={(v) => set({ title: v })} maxLength={220} /><Field label={t("Agenda", "جدول الأعمال")} value={d.agenda} onChangeText={(v) => set({ agenda: v })} multiline maxLength={4000} /></>}
          <SelectField label={t("Meeting type", "نوع الاجتماع")} value={d.type} options={TYPES.map((id) => ({ id, label: typeLabel(id) }))} onChange={(type) => set({ type })} />
          <DateField label={t("Date", "التاريخ")} value={d.date} minimum={palestineParts(new Date()).date} onChange={(date) => set({ date })} />
          <View style={st.actions}><View style={{ flex: 1 }}><Field label={t("Start (HH:mm)", "البداية")} value={d.start} onChangeText={(v) => set({ start: v })} keyboardType="numbers-and-punctuation" maxLength={5} /></View><View style={{ flex: 1 }}><Field label={t("End (HH:mm)", "النهاية")} value={d.end} onChangeText={(v) => set({ end: v })} keyboardType="numbers-and-punctuation" maxLength={5} /></View></View>
          {["create", "request", "accept"].includes(form.mode) && <Field label={t("Weekly occurrences (1–26)", "عدد التكرارات الأسبوعية (1–26)")} value={d.occurrences} onChangeText={(v) => set({ occurrences: v.replace(/\D/g, "") })} keyboardType="number-pad" maxLength={2} />}
          {role === "supervisor" && ["create", "edit", "accept"].includes(form.mode) && (d.type === "ONLINE"
            ? <><Button variant="secondary" size="sm" title={t("Open Google Meet", "فتح Google Meet")} onPress={() => void Linking.openURL("https://meet.google.com/")} />
              <Field label={t("Google Meet link (optional)", "رابط Google Meet (اختياري)")} value={d.meetingUrl} onChangeText={(v) => set({ meetingUrl: v })} autoCapitalize="none" keyboardType="url" error={d.meetingUrl && !MEET_URL_PATTERN.test(d.meetingUrl.trim()) ? t("Use https://meet.google.com/abc-defg-hij", "استخدم رابطًا مثل https://meet.google.com/abc-defg-hij") : undefined} /></>
            : <Field label={t("Location (optional)", "المكان (اختياري)")} value={d.location} onChangeText={(v) => set({ location: v })} maxLength={220} />)}
          {["accept", "propose", "change"].includes(form.mode) && <Field label={t("Explanation (optional)", "توضيح (اختياري)")} value={d.note} onChangeText={(v) => set({ note: v })} multiline maxLength={1000} />}
          {form.mode === "edit" && <AppText variant="caption" tone="muted">{t("Changing the date, time or type asks every student to accept again.", "تغيير التاريخ أو الوقت أو النوع يتطلب قبول جميع الطلاب من جديد.")}</AppText>}
          {!!error && <AppText tone="danger">{error}</AppText>}
        </ScrollView>}
      </FormSheet>
    </View>
  );
}
const st = StyleSheet.create({
  center: { padding: 24, alignItems: "center" },
  card: { borderWidth: 1, borderColor: colors.stroke, borderRadius: 14, padding: 12, gap: 4, backgroundColor: colors.card },
  rowTop: { flexDirection: "row", alignItems: "center", gap: 8 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  error: { backgroundColor: colors.dangerSoft, borderRadius: 12, padding: 10, gap: 6 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cell: { width: `${100 / 7}%`, aspectRatio: 1, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.primary, marginTop: 2 },
  note: { borderWidth: 1, borderColor: colors.stroke, borderRadius: 10, padding: 8, gap: 4 },
});
