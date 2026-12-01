import { useEffect, useState } from "react";
import { AppText, Button } from "@/components";
import { Chips, Panel, useCopy } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";
import type { AttendanceNotice } from "../../../../../shared/contracts/workshop-attendance";
import { attendanceNoticeText } from "../../../../../shared/attendance/notice";
import { useLanguage } from "@/i18n";
import { router } from "@/native/router";

export function LiveAttendanceNotifications({ showUnresolved = false }: { showUnresolved?: boolean }) {
  const t = useCopy();
  const { language } = useLanguage();
  const [rows, setRows] = useState<AttendanceNotice[] | null>(null);
  const [error, setError] = useState(false);
  const [unresolved, setUnresolved] = useState<{ studentId: string; name: string; termId: string }[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [filter, setFilter] = useState("all");
  useEffect(() => {
    let active = true;
    Promise.all([authClient.authorizedRequest<AttendanceNotice[]>("/workshop-attendance/notifications"), showUnresolved ? authClient.authorizedRequest<typeof unresolved>("/workshop-attendance/unresolved") : Promise.resolve([])])
      .then(([result, missing]) => { if (active) { setRows(result); setUnresolved(missing); setError(false); } }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [attempt, showUnresolved]);
  return <Panel title={t("Attendance notifications", "إشعارات الحضور")}>
    <Chips value={filter} onChange={setFilter} options={[{id:"all",label:t("All", "الكل")},{id:"unread",label:t("Unread", "غير مقروء")}]}/>
    {error ? <><AppText accessibilityRole="alert">{t("Could not load notifications.", "تعذر تحميل الإشعارات.")}</AppText><Button title={t("Retry", "إعادة المحاولة")} onPress={() => setAttempt((v) => v + 1)} /></> : !rows ? <AppText>{t("Loading…", "جارٍ التحميل…")}</AppText> : rows.filter(n => filter === "all" || !n.readAt).length ? rows.filter(n => filter === "all" || !n.readAt).map((n) => <Panel key={n.id} tint="#eef2e4"><AppText weight="bold">{t("Attendance", "الحضور")}</AppText><AppText>{attendanceNoticeText(n.body, language === "ar")}</AppText><AppText tone="muted">{n.createdAt.slice(0, 10)}</AppText>{!showUnresolved && <Button title={t("View students", "عرض الطلاب")} variant="soft" size="sm" onPress={() => router.push("/native/supervisor/students")} />}</Panel>) : <AppText>{t("No attendance notifications.", "لا توجد إشعارات حضور.")}</AppText>}
    {!!unresolved.length && <><AppText weight="bold">{t("Supervisor assignment required", "يلزم تحديد المشرف")}</AppText>{unresolved.map((item) => <AppText key={`${item.termId}:${item.studentId}`}>{item.name}</AppText>)}</>}
  </Panel>;
}
