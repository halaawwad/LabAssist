import { useMeetingUnread } from "../../../../shared/auth/useMeetingAttention";
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  MapPin,
  Menu,
  MessageCircle,
  Plus,
  Repeat,
  Search,
  Users,
  X,
} from "lucide-react";
import { MeetingCalendarVisual } from "@/components/MeetingCalendarVisual";
import { WorkspaceSidebar } from "@/components/WorkspaceSidebar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { MeetingRequest, MeetingSummary } from "../../../../shared/contracts/meetings";
import {
  MeetingDetailBody,
  MeetingFormBody,
  meetingFormHeading,
  meetingTypeLabel,
  statusLabel,
} from "../../../../shared/meetings/MeetingPanels";
import { formatMeetingTime, palestineParts, shiftMonth } from "../../../../shared/meetings/time";
import { useMeetings } from "../../../../shared/meetings/useMeetings";
import { useVisibleMeetingUpdates } from "../../../../shared/meetings/visible-updates";

type Filter = "Upcoming" | "Invitations" | "Requests" | "Past" | "Cancelled" | "All";
const dayKey = (iso: string) => palestineParts(iso).date;
const meetingNotificationsChanged = () =>
  window.dispatchEvent(new Event("labassist:notifications-changed"));
const minutes = (m: { startsAt: string; endsAt: string }) =>
  Math.round((new Date(m.endsAt).getTime() - new Date(m.startsAt).getTime()) / 60000);
const tile = (iso: string, part: "month" | "day") =>
  new Date(iso).toLocaleDateString("en-US", {
    timeZone: "Asia/Hebron",
    ...(part === "month" ? { month: "short" } : { day: "2-digit" }),
  });
const dateLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", {
    timeZone: "Asia/Hebron",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
const stateClass = (status: string) =>
  status === "CANCELLED"
    ? "state-cancelled"
    : status === "COMPLETED"
      ? "state-completed"
      : status === "CONFIRMED"
        ? "state-scheduled"
        : "lab-state-pending";

/** The original student Meetings page, connected to the Sprint 5 meetings API. */
export function LiveMeetingsPage() {
  const navigate = useNavigate();
  const mt = useMeetings({ env: import.meta.env, role: "student" });
  const unread = useMeetingUnread(import.meta.env, "student");
  const [menu, setMenu] = useState(false);
  const [filter, setFilter] = useState<Filter>("Upcoming");
  const [query, setQuery] = useState("");
  const [selectedDay, setSelectedDay] = useState("");
  const today = palestineParts(new Date()).date;
  const [month, setMonth] = useState(today.slice(0, 7));
  const project = mt.options[0];
  const upcoming = [...mt.groups.upcoming].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const next = upcoming[0];
  const matches = (item: { title: string; agenda: string; startsAt: string }) =>
    (!selectedDay || dayKey(item.startsAt) === selectedDay) &&
    `${item.title} ${item.agenda}`.toLowerCase().includes(query.trim().toLowerCase());
  const list: MeetingSummary[] =
    filter === "Upcoming"
      ? upcoming
      : filter === "Invitations"
        ? mt.groups.invitations
        : filter === "Past"
          ? mt.groups.previous
          : filter === "Cancelled"
            ? mt.groups.cancelled
            : filter === "All"
              ? [...mt.meetings].sort((a, b) => a.startsAt.localeCompare(b.startsAt))
              : [];
  const visible = list.filter(matches);
  const requests = mt.requests.filter(matches);
  useVisibleMeetingUpdates(
    mt.client,
    !mt.loading && !mt.error,
    filter,
    filter === "Requests" ? [] : visible.map((m) => m.id),
    filter === "Requests" ? requests.map((r) => r.id) : [],
    meetingNotificationsChanged,
  );
  const [y = 1970, mo = 1] = month.split("-").map(Number);
  const offset = (new Date(Date.UTC(y, mo - 1, 1)).getUTCDay() + 6) % 7,
    daysInMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const monthYear = new Date(Date.UTC(y, mo - 1, 1, 12)).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  });
  const counts: Record<Filter, number> = {
    Upcoming: unread.upcoming,
    Invitations: unread.invitations,
    Requests: unread.requests,
    Past: unread.past,
    Cancelled: unread.cancelled,
    All: unread.all,
  };

  return (
    <div className="meetings-background min-h-screen">
      <div className="insight-shell">
        {menu && (
          <button
            aria-label="Close navigation overlay"
            className="fixed inset-0 z-30 bg-foreground/20 lg:hidden"
            onClick={() => setMenu(false)}
          />
        )}
        <WorkspaceSidebar
          active="Meetings"
          open={menu}
          onClose={() => setMenu(false)}
          onSelect={(label) => {
            if (label === "Dashboard") void navigate({ to: "/" });
            else if (label === "My Project") void navigate({ to: "/project" });
            else if (label === "3D Lab") void navigate({ to: "/lab" });
            else if (label === "Component Catalog") void navigate({ to: "/catalog" });
            else if (label === "Team") void navigate({ to: "/project", search: { tab: "team" } });
            else if (label === "Reports")
              void navigate({ to: "/project", search: { tab: "reports" } });
          }}
          className="lg:sticky lg:top-4 lg:h-[calc(100vh-32px)]"
        />
        <main className="insight-main meetings-main">
          <header className="project-page-heading">
            <div className="flex items-center gap-3">
              <button className="lg:hidden" aria-label="Open menu" onClick={() => setMenu(true)}>
                <Menu />
              </button>
              <div>
                <p className="insight-eyebrow">YOUR WORKSPACE / MAKE TIME TOGETHER</p>
                <h1>Meetings</h1>
              </div>
            </div>
            <Button onClick={mt.openRequest} disabled={!mt.options.length}>
              <Plus size={16} />
              Request Meeting
            </Button>
          </header>
          <section className="meeting-hero">
            <div>
              <span className="meeting-project-label">
                <Users size={14} />
                {project?.name ?? "No active project group"}
              </span>
              <h2>
                A shared moment.
                <br />
                <em>A clearer next step.</em>
              </h2>
              <p>Bring your questions, review the progress, and leave with a plan.</p>
              <div className="meeting-hero-stats">
                <span>
                  <b>{upcoming.length}</b>Upcoming
                </span>
                <span>
                  <b>{mt.groups.invitations.length}</b>Invitations
                </span>
                <span>
                  <b>{project?.students.length ?? 0}</b>Teammates
                </span>
              </div>
            </div>
            <div className="meeting-next-card">
              <MeetingCalendarVisual {...(next ? { startsAt: next.startsAt } : {})} />
              <small>NEXT ON YOUR CALENDAR</small>
              {next ? (
                <>
                  <h3>{next.title}</h3>
                  <p>
                    {dateLabel(next.startsAt)} · {palestineParts(next.startsAt).time}
                  </p>
                  <span>
                    {minutes(next)} min · {statusLabel(next.status)}
                  </span>
                  <button onClick={() => mt.select(next.id)}>
                    View meeting <ChevronRight size={15} />
                  </button>
                </>
              ) : (
                <>
                  <h3>A little space to plan.</h3>
                  <p>No upcoming meetings.</p>
                  <button onClick={mt.openRequest} disabled={!mt.options.length}>
                    Request your next meeting <Plus size={15} />
                  </button>
                </>
              )}
            </div>
          </section>
          {mt.notice && (
            <p className="reports-notice" role="status">
              {mt.notice}
            </p>
          )}
          {mt.error && !mt.form && (
            <p className="reports-notice lab-meetings-error" role="alert">
              {mt.error}{" "}
              <button
                onClick={() => {
                  mt.setError("");
                  void mt.reload();
                }}
              >
                Retry
              </button>
            </p>
          )}
          {!mt.loading && !mt.options.length && (
            <p className="reports-notice">
              You are not in an active project group, so you cannot request meetings.
            </p>
          )}
          <div className="meetings-layout">
            <section className="meetings-list-panel">
              <div className="meetings-list-top">
                <h2>Your meetings</h2>
                <label className="meetings-search">
                  <Search size={16} />
                  <input
                    aria-label="Search meetings"
                    placeholder="Search meetings…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              </div>
              <div className="meetings-filters">
                {(
                  ["Upcoming", "Invitations", "Requests", "Past", "Cancelled", "All"] as Filter[]
                ).map((value) => (
                  <button
                    key={value}
                    aria-pressed={filter === value}
                    onClick={() => setFilter(value)}
                  >
                    {value}
                    {counts[value] ? ` (${counts[value]})` : ""}
                  </button>
                ))}
              </div>
              {selectedDay && (
                <button className="meetings-day-filter" onClick={() => setSelectedDay("")}>
                  {selectedDay}
                  <X size={13} />
                  Clear date
                </button>
              )}
              <div className="meetings-cards">
                {filter === "Requests"
                  ? requests.map((r) => <RequestCard key={r.id} request={r} mt={mt} />)
                  : visible.map((item) => (
                      <button
                        className={`meeting-card ${item.status === "CANCELLED" ? "is-cancelled" : ""}`}
                        key={item.id}
                        onClick={() => mt.select(item.id)}
                      >
                        <span className="meeting-date-tile">
                          <small>{tile(item.startsAt, "month")}</small>
                          <b>{tile(item.startsAt, "day")}</b>
                        </span>
                        <span className="meeting-card-copy">
                          <span className="meeting-card-labels">
                            <small className="meeting-kind kind-team">
                              {meetingTypeLabel(item.type)}
                            </small>
                            <small className={`meeting-state ${stateClass(item.status)}`}>
                              {statusLabel(item.status)}
                            </small>
                            {item.status === "PENDING" && item.myResponse !== "ACCEPTED" && (
                              <small className="meeting-sample">Your answer needed</small>
                            )}
                            {item.seriesId && (
                              <small className="meeting-kind kind-individual">
                                <Repeat size={10} /> Weekly {item.seriesIndex}/{item.seriesSize}
                              </small>
                            )}
                          </span>
                          <strong>{item.title}</strong>
                          <span>
                            <Clock3 size={12} />
                            {palestineParts(item.startsAt).time} · {minutes(item)} min{" "}
                            <span className="meeting-location">
                              <MapPin size={12} />
                              {item.type === "ONLINE"
                                ? "Google Meet"
                                : item.location || meetingTypeLabel(item.type)}
                            </span>
                          </span>
                          <span className="meeting-card-people">
                            <Users size={12} />
                            {item.acceptedCount}/{item.participants.length} accepted ·{" "}
                            {item.organizer.fullName}
                          </span>
                        </span>
                        <ChevronRight size={18} />
                      </button>
                    ))}
                {!mt.loading && (filter === "Requests" ? !requests.length : !visible.length) && (
                  <div className="meetings-empty">
                    <CalendarDays size={35} />
                    <h3>
                      {filter === "Requests"
                        ? "Your group has not requested any meetings."
                        : filter === "Invitations"
                          ? "No pending invitations."
                          : "No meetings here yet."}
                    </h3>
                    <p>Try another filter or request a time to get together.</p>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setSelectedDay("");
                        setQuery("");
                        setFilter("All");
                      }}
                    >
                      Show all meetings
                    </Button>
                  </div>
                )}
              </div>
            </section>
            <aside className="meetings-calendar-panel">
              <header>
                <h2>{monthYear}</h2>
                <div>
                  <button
                    aria-label="Previous month"
                    onClick={() => setMonth(shiftMonth(month, -1))}
                  >
                    <ChevronLeft size={17} />
                  </button>
                  <button aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}>
                    <ChevronRight size={17} />
                  </button>
                </div>
              </header>
              <div className="meeting-calendar-grid">
                {["M", "T", "W", "T", "F", "S", "S"].map((day, i) => (
                  <small key={i}>{day}</small>
                ))}
                {Array.from({ length: offset }, (_, i) => (
                  <span key={`empty-${i}`} />
                ))}
                {Array.from({ length: daysInMonth }, (_, i) => {
                  const key = `${month}-${String(i + 1).padStart(2, "0")}`;
                  const has = mt.meetings.some(
                    (item) => item.status !== "CANCELLED" && dayKey(item.startsAt) === key,
                  );
                  const requested = mt.openRequests.some(
                    (r) => dayKey(r.proposedStartsAt ?? r.startsAt) === key,
                  );
                  return (
                    <button
                      key={key}
                      aria-label={`${key}${has ? ", has meetings" : ""}${requested ? ", has requests" : ""}`}
                      aria-pressed={selectedDay === key}
                      className={`${today === key ? "is-today" : ""} ${has || requested ? "has-meetings" : ""}`}
                      onClick={() => {
                        setSelectedDay(key === selectedDay ? "" : key);
                        if (filter !== "Requests") setFilter("All");
                      }}
                    >
                      {i + 1}
                      {(has || requested) && <i className={!has ? "lab-request-dot" : undefined} />}
                    </button>
                  );
                })}
              </div>
              <p className="meeting-calendar-key">
                <i />
                Meeting scheduled <span>Palestine time</span>
              </p>
              <button
                className="meeting-calendar-today"
                onClick={() => {
                  setMonth(today.slice(0, 7));
                  setSelectedDay("");
                }}
              >
                Back to this month
              </button>
              <section className="meeting-tip">
                <span>
                  <MessageCircle size={19} />
                </span>
                <h3>Make the time count.</h3>
                <p>
                  Add an agenda before you meet. Keep the decisions and next steps in your meeting
                  notes.
                </p>
                <button onClick={() => void navigate({ to: "/messages" })}>
                  Open team conversation <ChevronRight size={14} />
                </button>
              </section>
            </aside>
          </div>
        </main>
      </div>
      <Dialog open={!!mt.form} onOpenChange={(open) => !open && mt.setForm(null)}>
        <DialogContent className="meeting-dialog">
          <DialogHeader>
            <DialogTitle>{meetingFormHeading(mt)}</DialogTitle>
            <DialogDescription>
              {project?.name ?? "Meetings"} · Choose a time and give everyone a clear agenda.
            </DialogDescription>
          </DialogHeader>
          <MeetingFormBody mt={mt} onCancel={() => mt.setForm(null)} />
        </DialogContent>
      </Dialog>
      <Dialog open={!!mt.selected} onOpenChange={(open) => !open && mt.select("")}>
        <DialogContent className="meeting-dialog">
          <DialogHeader>
            <DialogTitle>{mt.detail?.title ?? "Meeting"}</DialogTitle>
            <DialogDescription>
              {mt.detail
                ? formatMeetingTime(mt.detail.startsAt, mt.detail.endsAt)
                : "Loading meeting…"}
            </DialogDescription>
          </DialogHeader>
          {mt.detail && (
            <MeetingDetailBody
              mt={mt}
              meeting={mt.detail}
              onClose={() => mt.select("")}
              onOpenChat={() => {
                mt.select("");
                void navigate({ to: "/messages" });
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RequestCard({
  request: r,
  mt,
}: {
  request: MeetingRequest;
  mt: ReturnType<typeof useMeetings>;
}) {
  const open = r.status === "PENDING" || r.status === "CHANGES_PROPOSED";
  return (
    <article className="meeting-card lab-request-card">
      <span className="meeting-date-tile">
        <small>{tile(r.startsAt, "month")}</small>
        <b>{tile(r.startsAt, "day")}</b>
      </span>
      <span className="meeting-card-copy">
        <span className="meeting-card-labels">
          <small className="meeting-kind kind-individual">Request</small>
          <small
            className={`meeting-state ${r.status === "DECLINED" || r.status === "WITHDRAWN" ? "state-cancelled" : r.status === "ACCEPTED" ? "state-completed" : "lab-state-pending"}`}
          >
            {statusLabel(r.status)}
          </small>
          <small className="meeting-kind kind-team">{meetingTypeLabel(r.type)}</small>
          {r.occurrences && r.occurrences > 1 ? (
            <small className="meeting-sample">Weekly × {r.occurrences}</small>
          ) : null}
        </span>
        <strong>{r.title}</strong>
        <span>
          <Clock3 size={12} />
          {formatMeetingTime(r.startsAt, r.endsAt)} · to {r.supervisor.fullName}
        </span>
        {r.status === "CHANGES_PROPOSED" && r.proposedStartsAt && r.proposedEndsAt && (
          <span className="lab-request-proposal">
            Supervisor suggests {formatMeetingTime(r.proposedStartsAt, r.proposedEndsAt)}
            {r.proposedType ? ` · ${meetingTypeLabel(r.proposedType)}` : ""}
          </span>
        )}
        {r.responseNote && <span>Supervisor note: {r.responseNote}</span>}
        <span className="lab-request-actions">
          {open && (
            <button className="lab-mt-btn" disabled={mt.busy} onClick={() => mt.adoptRequest(r)}>
              {r.status === "CHANGES_PROPOSED" ? "Use suggestion / edit" : "Edit request"}
            </button>
          )}
          {open && (
            <button
              className="lab-mt-btn danger"
              disabled={mt.busy}
              onClick={() => void mt.withdrawRequest(r)}
            >
              Withdraw
            </button>
          )}
          {r.meetingId && (
            <button className="lab-mt-btn" onClick={() => mt.select(r.meetingId!)}>
              Open meeting
            </button>
          )}
        </span>
      </span>
    </article>
  );
}
