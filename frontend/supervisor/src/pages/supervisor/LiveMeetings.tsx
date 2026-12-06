import { useMeetingUnread } from '../../../../../shared/auth/useMeetingAttention'
import { useState } from 'react'
import { CalendarDays, CalendarX2, ChevronDown, ChevronRight, Clock, Inbox, MapPin, Plus, Repeat, X } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { SupervisorTopBar } from '../../components/supervisor/SupervisorTopBar'
import { Notice } from '../../components/supervisor/account/Notice'
import { MeetingCalendar } from '../../components/supervisor/meetings/MeetingCalendar'
import { ActionDialog } from '../../components/supervisor/tasks/ActionDialog'
import type { SupervisorMeeting } from '../../data/supervisor/meetingsMockData'
import { useI18n } from '../../i18n/i18nContext'
import type { MeetingRequest, MeetingSummary } from '../../../../../shared/contracts/meetings'
import { MeetingDetailBody, MeetingFormBody, meetingFormHeading, meetingTypeLabel, statusLabel } from '../../../../../shared/meetings/MeetingPanels'
import { formatMeetingTime, palestineParts } from '../../../../../shared/meetings/time'
import { useMeetings } from '../../../../../shared/meetings/useMeetings'
import { useVisibleMeetingUpdates } from '../../../../../shared/meetings/visible-updates'
import { useTextDialog } from '../../../../../shared/ui/useTextDialog'
import './live-meetings.css'

type Tab = 'upcoming' | 'awaiting' | 'requests' | 'past' | 'cancelled' | 'all'
const TABS: [Tab, string][] = [['upcoming', 'Upcoming'], ['awaiting', 'Awaiting students'], ['requests', 'Requests'], ['past', 'Past'], ['cancelled', 'Cancelled'], ['all', 'All']]
const meetingNotificationsChanged = () => window.dispatchEvent(new Event('labassist:notifications-changed'))
const tones = ['blue', 'violet', 'gold', 'coral', 'green'] as const
const toneOf = (id: string) => tones[[...id].reduce((sum, c) => sum + c.charCodeAt(0), 0) % tones.length]!
const statusClass = (s: string) => (s === 'CANCELLED' ? 'is-past lab-is-cancelled' : s === 'CONFIRMED' ? 'is-upcoming' : s === 'COMPLETED' ? 'is-past' : 'is-today lab-is-pending')

/** The original supervisor Meetings page, connected to the Sprint 5 meetings API. */
export function LiveMeetings() {
  const { formatDate } = useI18n()
  const navigate = useNavigate()
  const mt = useMeetings({ env: import.meta.env, role: 'supervisor' })
  const unread = useMeetingUnread(import.meta.env, 'supervisor')
  const prompt = useTextDialog()
  const [tab, setTab] = useState<Tab>('upcoming')
  const [date, setDate] = useState<string | null>(null)
  const [project, setProject] = useState('all')
  const inProject = (projectId: string) => project === 'all' || projectId === project
  const onDay = (iso: string) => !date || palestineParts(iso).date === date
  const base: MeetingSummary[] =
    date ? mt.meetings
      : tab === 'upcoming' ? [...mt.groups.upcoming].sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      : tab === 'awaiting' ? mt.groups.invitations
      : tab === 'past' ? mt.groups.previous
      : tab === 'cancelled' ? mt.groups.cancelled
      : tab === 'all' ? [...mt.meetings].sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      : []
  const visible = base.filter((m) => inProject(m.projectId) && onDay(m.startsAt))
  const requests = mt.requests.filter((r) => inProject(r.projectId) && onDay(r.proposedStartsAt ?? r.startsAt))
  const calendar = mt.meetings
    .filter((m) => m.status !== 'CANCELLED')
    .map((m) => ({ id: m.id, title: m.title, date: palestineParts(m.startsAt).date, start: palestineParts(m.startsAt).time, end: palestineParts(m.endsAt).time, tone: toneOf(m.projectId) }) as unknown as SupervisorMeeting)
  const showRequests = tab === 'requests' && !date
  useVisibleMeetingUpdates(mt.client, !mt.loading && !mt.error, `${tab}:${date ?? ''}:${project}`, showRequests ? [] : visible.map(m => m.id), showRequests ? requests.map(r => r.id) : [], meetingNotificationsChanged)
  const detailsOpen = !!mt.selected

  return (
    <>
      <SupervisorTopBar />
      <section className="meetings-page live-supervisor-meetings" aria-labelledby="meetings-title">
        <header className="meetings-heading">
          <span className="meetings-heading-icon" aria-hidden="true">
            <CalendarDays size={26} strokeWidth={1.8} />
          </span>
          <div>
            <h1 id="meetings-title">Meetings</h1>
            <p>Plan reviews with your project teams. Times are in Palestine time.</p>
          </div>
          <button className="meetings-primary-button meetings-schedule-button" type="button" disabled={!mt.options.length} onClick={mt.openCreate}>
            <Plus size={19} aria-hidden="true" />
            Schedule Meeting
          </button>
        </header>
        {mt.error && !mt.form ? (
          <p className="tasks-notice lab-meetings-error" role="alert">
            {mt.error} <button type="button" onClick={() => { mt.setError(''); void mt.reload() }}>Retry</button>
          </p>
        ) : null}
        {!mt.loading && !mt.options.length ? <p className="tasks-notice">You do not supervise an active project, so you cannot schedule meetings.</p> : null}

        <div className={`meetings-layout ${detailsOpen ? 'is-details-open' : ''}`}>
          <section className="glass-panel meetings-list-panel" aria-label="Meetings list">
            <div className="meetings-controls">
              <div className="meetings-tabs" role="group" aria-label="Meeting views">
                {TABS.map(([id, label]) => {
                  const count = id === 'awaiting' ? unread.invitations : unread[id]
                  return (
                    <button type="button" aria-pressed={date === null && tab === id} onClick={() => { setTab(id); setDate(null) }} key={id}>
                      {label}
                      {count ? <span className="notifications-filter-count">{count}</span> : null}
                    </button>
                  )
                })}
              </div>
              <div className="meetings-controls-end">
                {date ? (
                  <span className="meetings-date-chip">
                    {formatDate(date, { weekday: 'short', month: 'short', day: 'numeric' })}
                    <button type="button" aria-label="Clear date" title="Clear date" onClick={() => setDate(null)}>
                      <X size={14} />
                    </button>
                  </span>
                ) : null}
                <MeetingCalendar meetings={calendar} selectedDate={date} onSelectDate={setDate} />
                <label className="meetings-project-filter">
                  <span className="visually-hidden">Project</span>
                  <select value={project} onChange={(event) => setProject(event.target.value)}>
                    <option value="all">All projects</option>
                    {mt.options.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
                  </select>
                  <ChevronDown size={17} aria-hidden="true" />
                </label>
              </div>
            </div>

            <ul className="meetings-list">
              {showRequests
                ? requests.map((r) => <RequestRow key={r.id} request={r} mt={mt} onDecline={() => prompt.open('Reason for declining (shared with the group)', '', (note) => void mt.declineRequest(r, note))} />)
                : visible.map((m) => (
                    <li key={m.id}>
                      <button className={`meetings-row tone-${toneOf(m.projectId)} ${mt.selected === m.id ? 'is-selected' : ''} ${m.status === 'CANCELLED' || new Date(m.endsAt).getTime() < mt.now ? 'is-past' : ''}`} type="button" aria-current={mt.selected === m.id ? 'true' : undefined} onClick={() => mt.select(m.id)}>
                        <span className="meetings-row-date">
                          <strong>{formatDate(palestineParts(m.startsAt).date, { day: 'numeric' })}</strong>
                          <span>{formatDate(palestineParts(m.startsAt).date, { month: 'short' })}</span>
                          <small>{formatDate(palestineParts(m.startsAt).date, { weekday: 'short' })}</small>
                        </span>
                        <span className="meetings-row-copy">
                          <strong>{m.title}</strong>
                          <span>
                            <Clock size={16} aria-hidden="true" />
                            {palestineParts(m.startsAt).time} – {palestineParts(m.endsAt).time} · {m.acceptedCount}/{m.participants.length} accepted
                          </span>
                          <span>
                            <MapPin size={16} aria-hidden="true" />
                            {meetingTypeLabel(m.type)}{m.location ? ` · ${m.location}` : ''} · {m.projectName}
                            {m.seriesId ? <><Repeat size={13} aria-hidden="true" /> {m.seriesIndex}/{m.seriesSize}</> : null}
                          </span>
                        </span>
                        <span className={`meetings-status ${statusClass(m.status)}`}>{statusLabel(m.status)}</span>
                        <ChevronRight className="meetings-row-arrow" size={20} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
            </ul>

            {!mt.loading && (showRequests ? !requests.length : !visible.length) ? (
              <div className="meetings-empty">
                {showRequests ? <Inbox size={34} strokeWidth={1.5} aria-hidden="true" /> : <CalendarX2 size={34} strokeWidth={1.5} aria-hidden="true" />}
                <p>{showRequests ? 'No meeting requests from your project groups.' : date ? 'No meetings on this day.' : 'No meetings here yet.'}</p>
                {date || project !== 'all' ? (
                  <button className="dialog-secondary-button" type="button" onClick={() => { setDate(null); setProject('all'); setTab('upcoming') }}>
                    Show upcoming meetings
                  </button>
                ) : null}
              </div>
            ) : null}
          </section>

          {detailsOpen ? (
            <div className="meetings-details-slot">
              <aside className="glass-panel meetings-details-panel" aria-labelledby="meeting-details-title">
                <header className="meetings-details-header">
                  <h2 id="meeting-details-title">Meeting details</h2>
                  <button className="tasks-menu meetings-details-close" type="button" aria-label="Close details" title="Close details" onClick={() => mt.select('')}>
                    <X size={19} />
                  </button>
                </header>
                <div className="meetings-details-scroll lab-meeting-portable">
                  {mt.detail ? (
                    <>
                      <div className="meetings-details-hero">
                        <span className={`meetings-details-icon tone-${toneOf(mt.detail.projectId)}`} aria-hidden="true">
                          <CalendarDays size={26} strokeWidth={1.7} />
                        </span>
                        <div>
                          <h3>{mt.detail.title}</h3>
                          <span className={`meetings-status ${statusClass(mt.detail.status)}`}>{statusLabel(mt.detail.status)}</span>
                        </div>
                      </div>
                      <MeetingDetailBody mt={mt} meeting={mt.detail} onClose={() => mt.select('')} onOpenChat={() => navigate('/supervisor/messages')} />
                    </>
                  ) : (
                    <p className="meetings-empty">Loading meeting…</p>
                  )}
                </div>
              </aside>
            </div>
          ) : null}
        </div>
      </section>

      {mt.form ? (
        <ActionDialog className="lab-meeting-portable live-meeting-dialog" title={meetingFormHeading(mt)} description="Choose a time and give everyone a clear agenda. Times are in Palestine time." icon={CalendarDays} onClose={() => mt.setForm(null)}>
          <MeetingFormBody mt={mt} onCancel={() => mt.setForm(null)} />
        </ActionDialog>
      ) : null}
      {prompt.dialog}
      <Notice message={mt.notice} />
    </>
  )
}

function RequestRow({ request: r, mt, onDecline }: { request: MeetingRequest; mt: ReturnType<typeof useMeetings>; onDecline: () => void }) {
  const { formatDate } = useI18n()
  const open = r.status === 'PENDING' || r.status === 'CHANGES_PROPOSED'
  const day = palestineParts(r.startsAt).date
  return (
    <li>
      <div className={`meetings-row lab-request-row tone-${toneOf(r.projectId)} ${open ? '' : 'is-past'}`}>
        <span className="meetings-row-date">
          <strong>{formatDate(day, { day: 'numeric' })}</strong>
          <span>{formatDate(day, { month: 'short' })}</span>
          <small>{formatDate(day, { weekday: 'short' })}</small>
        </span>
        <span className="meetings-row-copy">
          <strong>{r.title}</strong>
          <span>
            <Clock size={16} aria-hidden="true" />
            {formatMeetingTime(r.startsAt, r.endsAt)}{r.occurrences && r.occurrences > 1 ? ` · weekly × ${r.occurrences}` : ''}
          </span>
          <span>
            <MapPin size={16} aria-hidden="true" />
            {meetingTypeLabel(r.type)} · {r.projectName} · requested by {r.requestedBy.fullName}
          </span>
          {r.agenda ? <span className="lab-request-agenda">{r.agenda}</span> : null}
          {r.responseNote ? <span className="lab-request-agenda">Your note: {r.responseNote}</span> : null}
          <span className="lab-request-actions">
            {open ? <button className="dialog-primary-button" type="button" disabled={mt.busy} onClick={() => mt.acceptRequest(r)}>Accept & schedule</button> : null}
            {open ? <button className="dialog-secondary-button" type="button" disabled={mt.busy} onClick={() => mt.proposeRequest(r)}>Suggest another time</button> : null}
            {open ? <button className="dialog-secondary-button lab-danger" type="button" disabled={mt.busy} onClick={onDecline}>Decline</button> : null}
            {r.meetingId ? <button className="dialog-secondary-button" type="button" onClick={() => mt.select(r.meetingId!)}>Open meeting</button> : null}
          </span>
        </span>
        <span className={`meetings-status ${r.status === 'ACCEPTED' ? 'is-upcoming' : open ? 'is-today lab-is-pending' : 'is-past'}`}>{statusLabel(r.status)}</span>
      </div>
    </li>
  )
}
