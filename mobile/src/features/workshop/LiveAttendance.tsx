import { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import { AppText, Button } from "@/components";
import { Chips, DateField, Panel, SearchField, useCopy } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";
import { createLocalId } from "../../../../shared/web/domain";
import { attendanceCalendar } from "../../../../shared/attendance/calendar";
import type { AttendanceDay, AttendanceNotice, AttendanceTerm, PersonalAttendanceDay, PersonalAttendanceTerm, WorkshopAttendanceStatus } from "../../../../shared/contracts/workshop-attendance";

const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Hebron", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export function LiveManagerAttendance() {
  const t = useCopy();
  const [terms, setTerms] = useState<AttendanceTerm[]>([]), [term, setTerm] = useState("");
  const [day, setDay] = useState(today), [data, setData] = useState<AttendanceDay | null>(null);
  const [error, setError] = useState(false), [busy, setBusy] = useState(false), [loading, setLoading] = useState(true);
  const [history, setHistory] = useState<{ student: string; days: PersonalAttendanceDay[] } | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const request = useRef<{ revision: number; id: string } | null>(null);
  const loadTerms = useCallback(async () => {
    setLoading(true); setError(false);
    try { const rows = await authClient.authorizedRequest<AttendanceTerm[]>("/workshop-attendance/terms"); setTerms(rows); setTerm(value => value || rows[0]?.id || ""); }
    catch { setError(true); } finally { setLoading(false); }
  }, []);
  const load = useCallback(async () => {
    if (!term) return;
    setLoading(true); setError(false); setData(null);
    try { setData(await authClient.authorizedRequest<AttendanceDay>(`/workshop-attendance/day?termId=${encodeURIComponent(term)}&day=${encodeURIComponent(day)}`)); }
    catch { setError(true); } finally { setLoading(false); }
  }, [term, day]);
  useEffect(() => { void Promise.resolve().then(loadTerms); }, [loadTerms]);
  useEffect(() => { request.current = null; void Promise.resolve().then(load); }, [load]);
  async function record(studentId: string, expectedRevision: number, status: WorkshopAttendanceStatus) {
    setBusy(true); setError(false);
    try { await authClient.authorizedRequest("/workshop-attendance/record", "POST", { termId: term, day, studentId, expectedRevision, status }); request.current = null; await load(); }
    catch { setError(true); } finally { setBusy(false); }
  }
  async function showHistory(student: string) {
    setBusy(true); setError(false);
    try { const days = await authClient.authorizedRequest<PersonalAttendanceDay[]>(`/workshop-attendance/history?termId=${encodeURIComponent(term)}&studentId=${encodeURIComponent(student)}`); setHistory({ student, days }); }
    catch { setError(true); } finally { setBusy(false); }
  }
  async function confirm() {
    if (!data) return;
    request.current ??= { revision: data.revision, id: createLocalId() };
    setBusy(true); setError(false);
    try { await authClient.authorizedRequest("/workshop-attendance/confirm", "POST", { termId: term, day, expectedRevision: request.current.revision, requestId: request.current.id }); request.current = null; await load(); }
    catch { setError(true); } finally { setBusy(false); }
  }
  const visible = data?.students.filter(s => `${s.name} ${s.universityNumber} ${s.project ?? ""}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) && (filter === "all" || (s.status ?? "PENDING") === filter)) ?? [];
  return <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
    <Panel title={t("Workshop attendance", "حضور الورشة")}>
      {terms.map(item => <Button key={item.id} title={item.name} variant={item.id === term ? "primary" : "secondary"} onPress={() => setTerm(item.id)} />)}
      <DateField label={t("Attendance date", "تاريخ الحضور")} value={day} onChange={setDay} />
      <Button title={t("Reload", "إعادة التحميل")} variant="secondary" onPress={() => { void (term ? load() : loadTerms()); }} />
      {loading && <AppText>{t("Loading…", "جارٍ التحميل…")}</AppText>}
      {error && <AppText accessibilityRole="alert">{t("Could not save or load attendance. Choose a working day, reload and retry.", "تعذر تحميل الحضور أو حفظه. اختر يوم دوام وأعد المحاولة.")}</AppText>}
      {!loading && !terms.length && !error && <AppText>{t("No active semester.", "لا يوجد فصل حالي.")}</AppText>}
      {data && <>
        <SearchField label={t("Search students", "البحث عن الطلاب")} placeholder={t("Student, number or project", "الطالب أو الرقم أو المشروع")} value={query} onChangeText={setQuery} />
        <Chips value={filter} onChange={setFilter} options={[{id:"all",label:t("All", "الكل")},{id:"PRESENT",label:t("Present", "حاضر")},{id:"ABSENT",label:t("Absent", "غائب")},{id:"PENDING",label:t("Pending", "قيد الانتظار")}]} />
        <AppText>{t("Pending", "قيد الانتظار")}: {data.students.filter(s => !s.status).length}</AppText>
        {visible.map(s => <Panel key={s.id} tint="#eef2e4"><View style={{ gap: 8 }}>
          <AppText weight="bold">{s.name.split(/\s+/).slice(0,2).map(part => part[0]).join("")}</AppText>
          <AppText weight="bold">{s.name} · {s.universityNumber}</AppText>
          <AppText>{s.project || t("No project", "بلا مشروع")} · {t("Semester absences", "غياب الفصل")}: {s.absences}</AppText>
          <Button title={t("History", "السجل")} variant="tertiary" disabled={busy} onPress={() => void showHistory(s.id)} />
          {history?.student === s.id && (history.days.length ? history.days.map(item => <AppText key={item.day}>{item.day} · {item.status === "PRESENT" ? t("Present", "حاضر") : t("Absent", "غائب")}</AppText>) : <AppText>{t("No recorded attendance.", "لا يوجد حضور مسجل.")}</AppText>)}
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            <Button title={t("Present", "حاضر")} variant={s.status === "PRESENT" ? "primary" : "secondary"} disabled={busy} onPress={() => void record(s.id, s.revision, "PRESENT")} />
            <Button title={t("Absent", "غائب")} variant={s.status === "ABSENT" ? "primary" : "secondary"} disabled={busy} onPress={() => void record(s.id, s.revision, "ABSENT")} />
          </View>
        </View></Panel>)}
        {!data.students.length && <AppText>{t("No enrolled students.", "لا يوجد طلاب مسجلون.")}</AppText>}
        {!!data.students.length && !visible.length && <AppText>{t("No matching students.", "لا يوجد طلاب مطابقون.")}</AppText>}
        <Button title={data.confirmed ? t("Confirmed", "تم التأكيد") : t("Confirm attendance", "تأكيد الحضور")} disabled={busy || data.confirmed || data.students.some(s => !s.status)} onPress={() => void confirm()} />
      </>}
    </Panel>
  </ScrollView>;
}

export function LivePersonalAttendance() {
  const t = useCopy();
  const [terms, setTerms] = useState<PersonalAttendanceTerm[] | null>(null), [notices, setNotices] = useState<AttendanceNotice[]>([]);
  const [error, setError] = useState(false), [attempt, setAttempt] = useState(0);
  useEffect(() => { let active = true;
    Promise.resolve().then(() => { if (active) setError(false); return Promise.all([authClient.authorizedRequest<PersonalAttendanceTerm[]>("/workshop-attendance/mine"), authClient.authorizedRequest<AttendanceNotice[]>("/workshop-attendance/notifications")]); })
      .then(([a, b]) => { if (active) { setTerms(a); setNotices(b); } }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [attempt]);
  return <Panel title={t("Workshop attendance", "حضور الورشة")}>
    {error ? <><AppText accessibilityRole="alert">{t("Could not load attendance.", "تعذر تحميل الحضور.")}</AppText><Button title={t("Retry", "إعادة المحاولة")} onPress={() => setAttempt(v => v + 1)} /></>
      : !terms ? <AppText>{t("Loading…", "جارٍ التحميل…")}</AppText>
      : !terms.length ? <AppText>{t("No active semester.", "لا يوجد فصل حالي.")}</AppText>
      : terms.map(term => <View key={term.termId} style={{ gap: 5 }}><AppText weight="bold">{term.name}</AppText>{attendanceCalendar(term, today()).map(item => <AppText key={item.day}>{item.day} · {item.status === "PRESENT" ? t("Present", "حاضر") : item.status === "ABSENT" ? t("Absent", "غائب") : t("Pending", "قيد الانتظار")}</AppText>)}</View>)}
    {notices.map(n => <AppText key={n.id}>{n.body.startsWith("Attendance corrected to present on ") ? t("Attendance corrected to present", "تم تصحيح الحضور إلى حاضر") : t("Workshop absence", "غياب الورشة")}: {n.body.slice(-10)}</AppText>)}
  </Panel>;
}
