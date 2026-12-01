import { useEffect, useState } from "react";
import { View } from "react-native";
import { AppText, Button } from "@/components";
import { Chips, DateField, Panel, SearchField, FormSheet, useCopy } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";
import type { SupervisedAttendanceStudent } from "../../../../../shared/contracts/workshop-attendance";

export function LiveStudentsAttendance() {
  const t = useCopy();
  const [rows, setRows] = useState<SupervisedAttendanceStudent[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [project, setProject] = useState("all");
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState<SupervisedAttendanceStudent | null>(null);
  const [day, setDay] = useState(() => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Hebron", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()));
  useEffect(() => {
    let active = true;
    authClient.authorizedRequest<SupervisedAttendanceStudent[]>("/workshop-attendance/supervised")
      .then((data) => { if (active) { setRows(data); setError(false); } })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [attempt]);
  const status = (student: SupervisedAttendanceStudent) => student.days.find(record => record.day === day)?.status ?? "PENDING";
  const visible = (rows ?? []).filter(student => `${student.name} ${student.universityNumber ?? ""} ${student.project}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) && (project === "all" || project === student.project) && (filter === "all" || filter === status(student)));
  return <Panel title={t("Students", "الطلاب")}>
    {error ? <><AppText accessibilityRole="alert">{t("Could not load attendance.", "تعذر تحميل الحضور.")}</AppText><Button title={t("Retry", "إعادة المحاولة")} onPress={() => setAttempt((v) => v + 1)} /></>
      : !rows ? <AppText>{t("Loading…", "جارٍ التحميل…")}</AppText> : <>
        <SearchField label={t("Search students", "البحث عن الطلاب")} placeholder={t("Search student, number or project", "ابحث بالطالب أو الرقم أو المشروع")} value={query} onChangeText={setQuery} />
        <Chips value={project} onChange={setProject} options={[{id:"all",label:t("All projects", "كل المشاريع")}, ...Array.from(new Set(rows.map(item => item.project))).map(id => ({id,label:id}))]} />
        <Chips value={filter} onChange={setFilter} options={[{id:"all",label:t("All", "الكل")},{id:"PRESENT",label:t("Present", "حاضر")},{id:"ABSENT",label:t("Absent", "غائب")},{id:"PENDING",label:t("Pending", "قيد الانتظار")}]} />
        <DateField label={t("Date", "التاريخ")} value={day} onChange={setDay} />
        <AppText tone="muted">{t("Student status and progress are unavailable.", "حالة الطالب والتقدم غير متاحين.")}</AppText>
        {visible.map((student) => <Panel key={`${student.termId}:${student.id}`} tint="#eef2e4">
          <View style={{ gap: 6 }}><AppText variant="heading">{student.name}</AppText><AppText>{student.universityNumber ?? "—"} · {student.project} · {student.termName}</AppText><AppText>{status(student) === "ABSENT" ? t("Absent", "غائب") : status(student) === "PRESENT" ? t("Present", "حاضر") : t("Pending", "قيد الانتظار")}</AppText><Button title={t("Attendance history", "سجل الحضور")} variant="soft" size="sm" onPress={() => setSelected(student)} /></View>
        </Panel>)}
        {!visible.length && <AppText>{t("No matching assigned students.", "لا يوجد طلاب مطابقون.")}</AppText>}
        <FormSheet visible={!!selected} title={t("Attendance history", "سجل الحضور")} onClose={() => setSelected(null)}>{selected && <><AppText weight="bold">{selected.name} · {selected.project}</AppText>{selected.days.length ? selected.days.map(record => <AppText key={record.day}>{record.day} · {record.status === "ABSENT" ? t("Absent", "غائب") : t("Present", "حاضر")}</AppText>) : <AppText>{t("No confirmed attendance.", "لا يوجد حضور مؤكد.")}</AppText>}</>}</FormSheet>
      </>}
  </Panel>;
}
