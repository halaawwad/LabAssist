import { useEffect, useState } from "react";
import { apiMode, webClient } from "../../../../shared/auth/web-session";
import type {
  AttendanceNotice,
  PersonalAttendanceTerm,
} from "../../../../shared/contracts/workshop-attendance";
import { attendanceCalendar } from "../../../../shared/attendance/calendar";

export function PersonalAttendance() {
  const [terms, setTerms] = useState<PersonalAttendanceTerm[] | null>(null);
  const [notices, setNotices] = useState<AttendanceNotice[]>([]);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!apiMode(import.meta.env)) return;
    let current = true;
    setError(false);
    const client = webClient(import.meta.env);
    Promise.all([
      client.authorizedRequest<PersonalAttendanceTerm[]>("/workshop-attendance/mine"),
      client.authorizedRequest<AttendanceNotice[]>("/workshop-attendance/notifications"),
    ])
      .then(([value, items]) => {
        if (current) {
          setTerms(value);
          setNotices(items);
        }
      })
      .catch(() => {
        if (current) setError(true);
      });
    return () => {
      current = false;
    };
  }, [attempt]);
  if (!apiMode(import.meta.env)) return null;
  return (
    <section className="insight-paper" aria-labelledby="attendance-title">
      <h2 id="attendance-title" className="text-[17px] font-bold">
        Workshop attendance · حضور الورشة
      </h2>
      {notices.map((notice) => (
        <p key={notice.id}>
          {notice.body.startsWith("Attendance corrected to present on ")
            ? "Attendance corrected to present · تم تصحيح الحضور إلى حاضر"
            : "Workshop absence · غياب الورشة"}
          : {notice.body.slice(-10)}
        </p>
      ))}
      {error ? (
        <div role="alert">
          Could not load attendance · تعذر تحميل الحضور.{" "}
          <button type="button" onClick={() => setAttempt((v) => v + 1)}>
            Retry · إعادة المحاولة
          </button>
        </div>
      ) : !terms ? (
        <p>Loading attendance… · جارٍ تحميل الحضور…</p>
      ) : !terms.length ? (
        <p>No active semester · لا يوجد فصل حالي.</p>
      ) : (
        terms.map((term) => (
          <div key={term.termId}>
            <h3>{term.name}</h3>
            {
              <ul>
                {attendanceCalendar(
                  term,
                  new Intl.DateTimeFormat("sv-SE", {
                    timeZone: "Asia/Hebron",
                    year: "numeric",
                    month: "2-digit",
                    day: "2-digit",
                  }).format(new Date()),
                ).map((day) => (
                  <li key={day.day}>
                    <time dateTime={day.day}>{day.day}</time>
                    {" · "}
                    {day.status === "PRESENT"
                      ? "Present · حاضر"
                      : day.status === "ABSENT"
                        ? "Absent · غائب"
                        : "Pending · قيد الانتظار"}
                  </li>
                ))}
              </ul>
            }
          </div>
        ))
      )}
    </section>
  );
}
