import { useSemesterProjects } from "../../state/supervisor/useSemesterProjects";
import { StyledSelect } from "../../components/StyledSelect";
import { useEffect, useMemo, useState } from "react";
import { apiMode, webClient } from "../../../../../shared/auth/web-session";
import type { SupervisedAttendanceStudent } from "../../../../../shared/contracts/workshop-attendance";
import {
  filterSupervisedStudents,
  supervisedStatusOn,
} from "../../../../../shared/attendance/filter";
import { AlertTriangle, ChevronDown, MoreVertical, Search } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import studentsHero from "../../assets/supervisor-students-hero.png";
import { SupervisorTopBar } from "../../components/supervisor/SupervisorTopBar";
import { useI18n, type TranslationKey } from "../../i18n/i18nContext";
import { statusLabelKeys } from "../../i18n/labels";
import { ActionDialog } from "../../components/supervisor/tasks/ActionDialog";
import { interactionLabels } from "../../components/supervisor/interactionLabels";
import { useLocalState } from "../../state/useLocalState";

import {
  supervisedStudents as students,
  type Attendance,
  type StudentStatus,
} from "../../data/supervisor/studentsMockData";

/** Filter value meaning "no filter". */
const ALL = "all";

const projectNames = Array.from(new Set(students.map((student) => student.project)));
const attendanceValues: Attendance[] = ["present", "absence"];
const statusValues: StudentStatus[] = ["On Track", "At Risk", "Delayed"];

const attendanceLabelKeys: Record<Attendance, TranslationKey> = {
  present: "students.attendance.present",
  absence: "students.attendance.absence",
};

export function Students() {
  return apiMode(import.meta.env) ? <LiveStudents /> : <DemoStudents />;
}

function LiveStudents() {
  const scope = useSemesterProjects();
  const termIds = new Set(scope.projects.map((p) => p.term.id));
  const { language } = useI18n();
  const ar = language === "ar";
  const [rows, setRows] = useState<SupervisedAttendanceStudent[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [project, setProject] = useState("all");
  const [attendance, setAttendance] = useState("all");
  const [selected, setSelected] = useState<SupervisedAttendanceStudent | null>(null);
  const [day, setDay] = useState(() =>
    new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Hebron",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date()),
  );
  useEffect(() => {
    let active = true;
    webClient(import.meta.env)
      .authorizedRequest<SupervisedAttendanceStudent[]>("/workshop-attendance/supervised")
      .then((result) => {
        if (active) {
          setRows(result);
          setError(false);
        }
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  const copy = (en: string, arabic: string) => (ar ? arabic : en);
  const statusOf = (student: SupervisedAttendanceStudent) => supervisedStatusOn(student, day);
  const scopedRows = (rows ?? []).filter((row) => termIds.has(row.termId));
  useEffect(() => {
    setProject("all");
    setSelected(null);
    const dates = (rows ?? [])
      .filter((row) => termIds.has(row.termId))
      .flatMap((row) => row.days.map((d) => d.day))
      .sort();
    setDay(
      scope.term !== "current" && dates.length
        ? dates[dates.length - 1]
        : new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Hebron" }).format(new Date()),
    );
  }, [scope.term, rows, scope.projects.map((p) => p.id).join(",")]);
  const visible = filterSupervisedStudents(scopedRows, day, query, project, attendance);
  return (
    <section className="students-page" dir={ar ? "rtl" : "ltr"}>
      <div className="students-visual-top">
        <img className="students-hero-image" src={studentsHero} alt="" aria-hidden="true" />
        <SupervisorTopBar />
        <header className="students-hero">
          <div>
            <h1>{copy("Students", "الطلاب")}</h1>
            <p>{copy("Attendance for your assigned students", "حضور الطلاب المكلّفين بك")}</p>
          </div>
        </header>
      </div>
      <section
        className="students-filter-panel glass-panel"
        aria-label={copy("Student filters", "تصفية الطلاب")}
      >
        <label className="students-search-field">
          <Search size={22} aria-hidden="true" />
          <input
            type="search"
            placeholder={copy("Search students or projects", "ابحث عن طالب أو مشروع")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <FilterSelect
          label={copy("Project", "المشروع")}
          value={project}
          onChange={setProject}
          options={[
            { value: "all", label: copy("All projects", "كل المشاريع") },
            ...Array.from(new Set(scopedRows.map((s) => s.project))).map((value) => ({
              value,
              label: value,
            })),
          ]}
        />
        <FilterSelect
          label={copy("Attendance", "الحضور")}
          value={attendance}
          onChange={setAttendance}
          options={[
            { value: "all", label: copy("All", "الكل") },
            { value: "PRESENT", label: copy("Present", "حاضر") },
            { value: "ABSENT", label: copy("Absent", "غائب") },
            { value: "PENDING", label: copy("Pending", "قيد الانتظار") },
          ]}
        />
        <label className="students-select-field">
          <span>{copy("Date", "التاريخ")}</span>
          <div>
            <input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
          </div>
        </label>
        <label className="students-select-field">
          <span>{copy("Student status", "حالة الطالب")}</span>
          <div>
            <StyledSelect
              disabled
              aria-label={copy("Student status unavailable", "حالة الطالب غير متاحة")}
            >
              <option>{copy("Unavailable", "غير متاحة")}</option>
            </StyledSelect>
          </div>
        </label>
      </section>
      <section
        className="students-table-panel glass-panel"
        aria-label={copy("Assigned students", "الطلاب المكلّفون")}
      >
        {error ? (
          <p role="alert">
            {copy("Could not load attendance.", "تعذر تحميل الحضور.")}{" "}
            <button
              className="dialog-secondary-button"
              type="button"
              onClick={() => setAttempt((value) => value + 1)}
            >
              {copy("Retry", "إعادة المحاولة")}
            </button>
          </p>
        ) : !rows ? (
          <p role="status">{copy("Loading…", "جارٍ التحميل…")}</p>
        ) : (
          <div className="students-table">
            <div className="students-table-header">
              <span>{copy("Student", "الطالب")}</span>
              <span>{copy("University ID", "الرقم الجامعي")}</span>
              <span>{copy("Project", "المشروع")}</span>
              <span>{copy("Progress", "التقدم")}</span>
              <span>{copy("Issues", "المشكلات")}</span>
              <span>{copy("Attendance", "الحضور")}</span>
              <span>{copy("Term", "الفصل")}</span>
              <span />
            </div>
            <div className="students-table-body">
              {visible.map((student) => (
                <article className="student-row" key={`${student.termId}:${student.id}`}>
                  <div className="student-cell student-identity">
                    <span className="student-initials">
                      {student.name
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((part) => part[0])
                        .join("")}
                    </span>
                    <strong>{student.name}</strong>
                  </div>
                  <span className="student-id">{student.universityNumber ?? "—"}</span>
                  <span className="student-project">{student.project}</span>
                  <span>—</span>
                  <span>—</span>
                  <span
                    className={`attendance-pill ${statusOf(student) === "PENDING" ? "" : statusOf(student) === "PRESENT" ? "tone-present" : "tone-absence"}`}
                  >
                    {statusOf(student) === "PRESENT"
                      ? copy("Present", "حاضر")
                      : statusOf(student) === "ABSENT"
                        ? copy("Absent", "غائب")
                        : copy("Pending", "قيد الانتظار")}
                  </span>
                  <span>{student.termName}</span>
                  <button
                    className="student-menu-button"
                    type="button"
                    aria-label={copy(
                      `Attendance history for ${student.name}`,
                      `سجل حضور ${student.name}`,
                    )}
                    onClick={() => setSelected(student)}
                  >
                    <MoreVertical size={20} />
                  </button>
                </article>
              ))}
            </div>
            {!visible.length && (
              <p>{copy("No matching assigned students.", "لا يوجد طلاب مطابقون.")}</p>
            )}
          </div>
        )}
      </section>
      {selected && (
        <ActionDialog
          title={selected.name}
          description={`${selected.universityNumber ?? ""} · ${selected.project} · ${selected.termName}`}
          icon={AlertTriangle}
          onClose={() => setSelected(null)}
        >
          <h3>{copy("Attendance history", "سجل الحضور")}</h3>
          {selected.days.length ? (
            selected.days.map((record) => (
              <p key={record.day}>
                {record.day} ·{" "}
                {record.status === "ABSENT" ? copy("Absent", "غائب") : copy("Present", "حاضر")}
              </p>
            ))
          ) : (
            <p>{copy("No confirmed attendance.", "لا يوجد حضور مؤكد.")}</p>
          )}
        </ActionDialog>
      )}
    </section>
  );
}

function DemoStudents() {
  const { t, language } = useI18n();
  const l = interactionLabels[language];
  const [records, setRecords] = useLocalState("students.v1", students);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [request, setRequest] = useState("");
  const selected = records.find((student) => student.universityId === selectedId);
  // `?attendance=absence` (used by notifications) preselects the attendance filter.
  const [searchParams, setSearchParams] = useSearchParams();
  const [localQuery, setLocalQuery] = useState("");
  const query = searchParams.get("student") ?? localQuery;
  const setQuery = (value: string) => {
    setLocalQuery(value);
    if (searchParams.has("student"))
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete("student");
          return next;
        },
        { replace: true },
      );
  };
  const [project, setProject] = useState(ALL);
  const [attendance, setAttendance] = useState(() => {
    const requested = searchParams.get("attendance");
    return attendanceValues.some((value) => value === requested) ? (requested as Attendance) : ALL;
  });
  const [status, setStatus] = useState(ALL);

  const projectOptions = [
    { value: ALL, label: t("students.allProjects") },
    ...projectNames.map((name) => ({ value: name, label: name })),
  ];
  const attendanceOptions = [
    { value: ALL, label: t("students.allAttendance") },
    ...attendanceValues.map((value) => ({ value, label: t(attendanceLabelKeys[value]) })),
  ];
  const statusOptions = [
    { value: ALL, label: t("students.allStatus") },
    ...statusValues.map((value) => ({ value, label: t(statusLabelKeys[value]) })),
  ];

  const filteredStudents = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();

    return records.filter((student) => {
      const matchesQuery =
        !normalizedQuery ||
        student.name.toLowerCase().includes(normalizedQuery) ||
        student.universityId.includes(normalizedQuery) ||
        student.project.toLowerCase().includes(normalizedQuery);

      return (
        matchesQuery &&
        (project === ALL || student.project === project) &&
        (attendance === ALL || student.attendance === attendance) &&
        (status === ALL || student.status === status)
      );
    });
  }, [attendance, project, query, status, records]);

  return (
    <section className="students-page" aria-labelledby="students-title">
      <div className="students-visual-top">
        <img className="students-hero-image" src={studentsHero} alt="" aria-hidden="true" />
        <SupervisorTopBar />

        <header className="students-hero">
          <div>
            <h1 id="students-title">{t("students.title")}</h1>
            <p>{t("students.subtitle")}</p>
          </div>
        </header>
      </div>

      <section className="students-filter-panel glass-panel" aria-label={t("students.filtersAria")}>
        <label className="students-search-field">
          <Search size={22} aria-hidden="true" />
          <input
            type="search"
            placeholder={t("students.searchPlaceholder")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>

        <FilterSelect
          label={t("students.filterProject")}
          value={project}
          options={projectOptions}
          onChange={setProject}
        />
        <FilterSelect
          label={t("students.filterAttendance")}
          value={attendance}
          options={attendanceOptions}
          onChange={setAttendance}
        />
        <FilterSelect
          label={t("students.filterStatus")}
          value={status}
          options={statusOptions}
          onChange={setStatus}
        />
      </section>

      <section className="students-table-panel glass-panel" aria-label={t("students.tableAria")}>
        <div className="students-table">
          <div className="students-table-header" role="row">
            <span>{t("students.columns.student")}</span>
            <span>{t("students.columns.universityId")}</span>
            <span>{t("students.columns.project")}</span>
            <span>{t("students.columns.progress")}</span>
            <span>{t("students.columns.issues")}</span>
            <span>{t("students.columns.attendance")}</span>
            <span>{t("students.columns.alert")}</span>
            <span aria-hidden="true" />
          </div>

          <div className="students-table-body">
            {filteredStudents.map((student) => (
              <article className="student-row" key={student.universityId}>
                <div className="student-cell student-identity">
                  <span className={`student-initials tone-${student.avatarTone}`}>
                    {student.initials}
                  </span>
                  <strong>{student.name}</strong>
                </div>
                <span className="student-id">{student.universityId}</span>
                <span className="student-project">{student.project}</span>
                <div className="student-progress">
                  <strong>{student.progress}%</strong>
                  <span className="student-progress-track">
                    <span style={{ width: `${student.progress}%` }} />
                  </span>
                </div>
                <span className={`student-issue tone-${student.issueTone}`}>
                  {t(`students.issues.${student.issue}`)}
                </span>
                <span className={`attendance-pill tone-${student.attendance}`}>
                  <i aria-hidden="true" />
                  {t(attendanceLabelKeys[student.attendance])}
                </span>
                <span className={student.repeatedAbsence ? "absence-alert" : "student-no-alert"}>
                  {student.repeatedAbsence ? (
                    <>
                      <AlertTriangle size={20} aria-hidden="true" />
                      {t("students.repeatedAbsence")}
                    </>
                  ) : (
                    "—"
                  )}
                </span>
                <button
                  className="student-menu-button"
                  type="button"
                  aria-label={t("students.actions", { name: student.name })}
                  onClick={() => {
                    setSelectedId(student.universityId);
                    setRequest("");
                  }}
                >
                  <MoreVertical size={20} />
                </button>
              </article>
            ))}
          </div>
        </div>
      </section>
      {selected && (
        <ActionDialog
          title={selected.name}
          description={`${selected.universityId} · ${selected.project}`}
          icon={AlertTriangle}
          onClose={() => setSelectedId(null)}
          submitLabel={t("common.save")}
          onSubmit={(data) => {
            setRecords((items) =>
              items.map((student) =>
                student.universityId === selected.universityId
                  ? {
                      ...student,
                      attendance: data.get("attendance") as Attendance,
                      status: data.get("status") as StudentStatus,
                    }
                  : student,
              ),
            );
            setSelectedId(null);
          }}
        >
          <p>
            {l.student} · {selected.progress}%
          </p>
          <label className="dialog-field">
            <span>{l.attendance}</span>
            <StyledSelect name="attendance" defaultValue={selected.attendance}>
              {attendanceValues.map((value) => (
                <option key={value} value={value}>
                  {t(attendanceLabelKeys[value])}
                </option>
              ))}
            </StyledSelect>
          </label>
          <label className="dialog-field">
            <span>{l.status}</span>
            <StyledSelect name="status" defaultValue={selected.status}>
              {statusValues.map((value) => (
                <option key={value} value={value}>
                  {t(statusLabelKeys[value])}
                </option>
              ))}
            </StyledSelect>
          </label>
          <h3>{l.requests}</h3>
          {selected.updateRequests?.length ? (
            selected.updateRequests.map((text, index) => <p key={index}>{text}</p>)
          ) : (
            <p>{l.noRequests}</p>
          )}
          <label className="dialog-field">
            <span>{l.message}</span>
            <textarea
              value={request}
              maxLength={1000}
              onChange={(event) => setRequest(event.target.value)}
            />
          </label>
          <p>{l.requestHint}</p>
          <button
            className="dialog-secondary-button"
            type="button"
            disabled={!request.trim()}
            title={!request.trim() ? l.required : undefined}
            onClick={() => {
              setRecords((items) =>
                items.map((student) =>
                  student.universityId === selected.universityId
                    ? {
                        ...student,
                        updateRequests: [...(student.updateRequests ?? []), request.trim()],
                      }
                    : student,
                ),
              );
              setRequest("");
            }}
          >
            {l.request}
          </button>
        </ActionDialog>
      )}
    </section>
  );
}

type FilterSelectProps = {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
};

function FilterSelect({ label, value, options, onChange }: FilterSelectProps) {
  return (
    <label className="students-select-field">
      <span>{label}</span>
      <div>
        <StyledSelect value={value} onChange={(event) => onChange(event.target.value)}>
          {options.map((option) => (
            <option value={option.value} key={option.value}>
              {option.label}
            </option>
          ))}
        </StyledSelect>
        <ChevronDown size={18} aria-hidden="true" />
      </div>
    </label>
  );
}
