import { useEffect, useState } from "react";
import { webClient } from "../../../../shared/auth/web-session";
import type { AttendanceNotice } from "../../../../shared/contracts/workshop-attendance";
import { attendanceNoticeText } from "../../../../shared/attendance/notice";

export function AttendanceNotifications() {
  const [rows, setRows] = useState<AttendanceNotice[] | null>(null);
  const [unresolved, setUnresolved] = useState<{ studentId: string; name: string; termId: string }[]>([]);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const client = webClient(import.meta.env);
    Promise.all([client.authorizedRequest<AttendanceNotice[]>("/workshop-attendance/notifications"), client.authorizedRequest<typeof unresolved>("/workshop-attendance/unresolved")])
      .then(([notices, missing]) => { if (active) { setRows(notices); setUnresolved(missing); setError(false); } })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [attempt]);
  return <section className="dept-panel">
    <h2>Attendance notifications · إشعارات الحضور</h2>
    {error ? <><p role="alert">Could not load notifications · تعذر تحميل الإشعارات</p><button onClick={() => setAttempt((v) => v + 1)}>Retry · إعادة المحاولة</button></> : !rows ? <p>Loading · جارٍ التحميل</p> : <>
      {rows.length ? rows.map((row) => <div key={row.id}><p>{row.body}</p><p dir="rtl">{attendanceNoticeText(row.body, true)}</p></div>) : <p>No notifications · لا توجد إشعارات</p>}
      {unresolved.length > 0 && <><h3>Supervisor assignment required · يلزم تحديد المشرف</h3>{unresolved.map((row) => <p key={`${row.termId}:${row.studentId}`}>{row.name}</p>)}</>}
    </>}
  </section>;
}
