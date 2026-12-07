import { CalendarDays, ChevronLeft, ChevronRight, Check, Clock3, Minus } from "lucide-react";
import { projectToday } from "../../../../shared/project-work/task-dates";
import { useEffect, useState } from "react";
import { apiMode, webClient } from "../../../../shared/auth/web-session";
import type {
  AttendanceNotice,
  PersonalAttendanceTerm,
} from "../../../../shared/contracts/workshop-attendance";
import { attendanceCalendar } from "../../../../shared/attendance/calendar";

export function PersonalAttendance() {
  const [termId, setTermId] = useState("");
  const [month, setMonth] = useState("");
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
        Workshop attendance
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
        <p>No attendance semesters recorded · لا توجد فصول مسجلة للحضور.</p>
      ) : (
        <AttendanceMonth
          terms={terms}
          termId={termId}
          setTermId={(id) => {
            setTermId(id);
            setMonth("");
          }}
          month={month}
          setMonth={setMonth}
        />
      )}
    </section>
  );
}
function AttendanceMonth({
  terms,
  termId,
  setTermId,
  month,
  setMonth,
}: {
  terms: PersonalAttendanceTerm[];
  termId: string;
  setTermId: (id: string) => void;
  month: string;
  setMonth: (month: string) => void;
}) {
  const term = terms.find((t) => t.termId === termId) ?? terms[0]!;
  const days = attendanceCalendar(term, projectToday());
  const months = [...new Set(days.map((d) => d.day.slice(0, 7)))].sort();
  const selected = months.includes(month) ? month : (months.at(-1) ?? term.startsOn.slice(0, 7));
  const shown = days.filter((d) => d.day.startsWith(selected));
  const records = new Map(shown.map((d) => [d.day, d.status]));
  const index = months.indexOf(selected);
  const date = new Date(selected + "-01T12:00:00Z");
  const count = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  const title = new Intl.DateTimeFormat("en", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
  const states = [
    { id: "PRESENT", label: "Present", Icon: Check },
    { id: "ABSENT", label: "Absent", Icon: Minus },
    { id: "PENDING", label: "Pending", Icon: Clock3 },
  ] as const;
  return (
    <div className="student-attendance-calendar">
      <div className="attendance-term-row">
        <span>
          <CalendarDays size={15} />
          {terms.length === 1 ? term.name : "Semester"}
        </span>
        {terms.length > 1 && (
          <select
            aria-label="Attendance semester"
            value={term.termId}
            onChange={(e) => setTermId(e.target.value)}
          >
            {terms.map((t) => (
              <option key={t.termId} value={t.termId}>
                {t.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="attendance-summary">
        {states.map(({ id, label, Icon }) => (
          <div key={id} className={"attendance-stat status-" + id.toLowerCase()}>
            <Icon size={16} />
            <strong>{shown.filter((d) => (d.status ?? "PENDING") === id).length}</strong>
            <span>{label}</span>
          </div>
        ))}
      </div>
      <div className="attendance-month-nav">
        <button
          aria-label="Previous attendance month"
          disabled={index <= 0}
          onClick={() => setMonth(months[index - 1]!)}
        >
          <ChevronLeft size={18} />
        </button>
        <h3>{title}</h3>
        <button
          aria-label="Next attendance month"
          disabled={index < 0 || index >= months.length - 1}
          onClick={() => setMonth(months[index + 1]!)}
        >
          <ChevronRight size={18} />
        </button>
      </div>
      <div className="attendance-weekdays" aria-hidden="true">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      <ol className="attendance-month-grid" aria-label={"Attendance for " + title}>
        {Array.from({ length: date.getUTCDay() }, (_, i) => (
          <li key={"blank" + i} aria-hidden="true" />
        ))}
        {Array.from({ length: count }, (_, i) => {
          const day = selected + "-" + String(i + 1).padStart(2, "0"),
            has = records.has(day),
            status = records.get(day) ?? "PENDING",
            label = states.find((s) => s.id === status)?.label;
          return (
            <li
              key={day}
              className={has ? "status-" + status.toLowerCase() : "attendance-inactive"}
              aria-label={day + (has ? " · " + label : " · No attendance record")}
              title={day + (has ? " · " + label : " · No attendance record")}
            >
              <time dateTime={day}>{i + 1}</time>
              {has && <span className="attendance-day-dot" />}
            </li>
          );
        })}
      </ol>
      <div className="attendance-legend">
        {states.map((s) => (
          <span key={s.id}>
            <i className={"status-" + s.id.toLowerCase()} />
            {s.label}
          </span>
        ))}
      </div>
      <p className="attendance-calendar-note">
        Monthly overview · Pending means attendance has not been recorded yet.
      </p>
    </div>
  );
}
