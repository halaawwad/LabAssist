import { useEffect, useState } from 'react'
import { apiMode, webClient } from '../../../../../shared/auth/web-session'
import { attendanceNoticeText } from '../../../../../shared/attendance/notice'
import { isMeetingNotification, meetingNotificationTitle } from '../../../../../shared/meetings/notifications'
import {
  CalendarDays,
  Check,
  CheckCheck,
  FileText,
  Mail,
  Megaphone,
  TriangleAlert,
  UserX,
  type LucideIcon,
} from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { SupervisorTopBar } from '../../components/supervisor/SupervisorTopBar'
import {
  notificationTypes,
  type NotificationType,
} from '../../data/supervisor/notificationsMockData'
import { useI18n } from '../../i18n/i18nContext'
import {
  useNotifications,
  type NotificationItem,
} from '../../state/supervisor/notificationsContext'

type ReadFilter = 'all' | 'unread'

const typeIcons: Record<NotificationType, LucideIcon> = {
  meeting: CalendarDays,
  report: FileText,
  attendance: UserX,
  issue: TriangleAlert,
  workshop: Megaphone,
}

export function Notifications() {
  return apiMode(import.meta.env) ? <LiveAttendanceNotifications /> : <DemoNotifications />
}

function LiveAttendanceNotifications() {
  type Notice = { id: string; kind?: string; data?: Record<string, unknown>; category: string | null; body: string | null; title?: string | null; priority?: 'URGENT' | 'IMPORTANT' | 'NORMAL' | null; createdAt: string; readAt: string | null }
  const [notices, setNotices] = useState<Notice[] | null>(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [readFilter, setReadFilter] = useState<ReadFilter>('all')
  const [attendanceFilter, setAttendanceFilter] = useState(false)
  const [meetingFilter, setMeetingFilter] = useState(false)
  const { language } = useI18n()
  const ar = language === 'ar'
  useEffect(() => {
    let active = true
    webClient(import.meta.env).authorizedRequest<Notice[]>('/notifications')
      .then((rows) => { if (active) { setNotices(rows.filter(row => row.category === 'attendance' || row.category === 'announcement' || ['repeatedAbsence','notWorking','readyMade','misuse','unsafe','general','positive'].includes(row.category ?? '') || isMeetingNotification(row.kind))); setError(false) } }).catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [attempt])
  const visible = (notices ?? []).filter(n => (readFilter === 'all' || !n.readAt) && (!attendanceFilter || n.category === 'attendance') && (!meetingFilter || isMeetingNotification(n.kind)))
  const mark = (id: string) => { void webClient(import.meta.env).authorizedRequest(`/notifications/${id}/read`, 'POST').then(() => setAttempt(value => value + 1)).catch(() => setError(true)) }
  return <><SupervisorTopBar /><section className="account-page notifications-page" dir={ar ? 'rtl' : 'ltr'}>
    <header className="account-heading"><div><h1>{ar ? 'الإشعارات' : 'Notifications'}</h1><p>{ar ? 'إشعارات الحضور والاجتماعات' : 'Attendance and meeting notifications'}</p></div></header>
    <div className="notifications-toolbar"><div className="tasks-filters" role="group" aria-label={ar ? 'تصفية القراءة' : 'Read filter'}><button aria-pressed={readFilter === 'all'} onClick={() => setReadFilter('all')}>{ar ? 'الكل' : 'All'}</button><button aria-pressed={readFilter === 'unread'} onClick={() => setReadFilter('unread')}>{ar ? 'غير مقروء' : 'Unread'}</button></div><div className="tasks-filters notifications-type-filters"><button aria-pressed={attendanceFilter} onClick={() => setAttendanceFilter(!attendanceFilter)}><UserX size={15} /> {ar ? 'الحضور' : 'Attendance'}</button><button aria-pressed={meetingFilter} onClick={() => setMeetingFilter(!meetingFilter)}><CalendarDays size={15} /> {ar ? 'الاجتماعات' : 'Meetings'}</button></div></div>
    <section className="glass-panel notifications-panel">{error ? <><p role="alert">{ar ? 'تعذر تحميل الإشعارات.' : 'Could not load notifications.'}</p><button className="dialog-secondary-button" onClick={() => setAttempt(v => v + 1)}>{ar ? 'إعادة المحاولة' : 'Retry'}</button></> : !notices ? <p role="status">{ar ? 'جارٍ التحميل…' : 'Loading…'}</p> : <ul className="notification-list">{visible.map(n => <li className={`notification-row ${n.readAt ? '' : 'is-unread'}`} key={n.id}>{isMeetingNotification(n.kind) ? <Link className="notification-open" to="/supervisor/meetings" onClick={() => { if (!n.readAt) mark(n.id) }}><span className="notification-icon type-meeting"><CalendarDays size={20} /></span><span className="notification-copy"><strong>{meetingNotificationTitle(n.kind, ar ? 'ar' : 'en', n.data)}</strong><span>{n.body}</span><small><time dateTime={n.createdAt}>{n.createdAt.slice(0, 10)}</time></small></span>{!n.readAt && <i className="notification-dot" />}</Link> : (n.category === 'announcement' || ['repeatedAbsence','notWorking','readyMade','misuse','unsafe','general','positive'].includes(n.category ?? '')) ? <button className="notification-open" onClick={() => mark(n.id)}><span className="notification-icon type-workshop"><Megaphone size={20} /></span><span className="notification-copy"><strong>{n.title || (ar ? 'ملاحظة من الورشة' : 'Workshop observation')}</strong><small style={{ color: n.priority === 'URGENT' ? '#b42318' : n.priority === 'IMPORTANT' ? '#b54708' : '#386640' }}>{n.priority}</small><span>{n.body}</span><small><time dateTime={n.createdAt}>{n.createdAt.slice(0, 10)}</time></small></span>{!n.readAt && <i className="notification-dot" />}</button> : <Link className="notification-open" to="/supervisor/students" onClick={() => { if (!n.readAt) mark(n.id) }}><span className="notification-icon type-attendance"><UserX size={20} /></span><span className="notification-copy"><strong>{ar ? 'الحضور' : 'Attendance'}</strong><span>{attendanceNoticeText(n.body ?? '', ar)}</span><small><time dateTime={n.createdAt}>{n.createdAt.slice(0, 10)}</time></small></span>{!n.readAt && <i className="notification-dot" />}</Link>}</li>)}{!visible.length && <li className="tasks-empty">{ar ? 'لا توجد إشعارات.' : 'No notifications.'}</li>}</ul>}</section>
  </section></>
}

function DemoNotifications() {
  const { t, tp } = useI18n()
  const { notifications, unreadCount, mutedTypes, setRead, markAllRead } = useNotifications()
  const navigate = useNavigate()
  const [readFilter, setReadFilter] = useState<ReadFilter>('all')
  const [typeFilter, setTypeFilter] = useState<NotificationType | null>(null)

  const visibleTypes = notificationTypes.filter((type) => !mutedTypes.includes(type))
  const visible = notifications.filter(
    (item) =>
      (readFilter === 'all' || !item.read) && (typeFilter === null || item.type === typeFilter),
  )

  const open = (item: NotificationItem) => {
    setRead(item.id, true)
    navigate(item.target)
  }

  return (
    <>
      <SupervisorTopBar />

      <section className="account-page notifications-page" aria-labelledby="notifications-title">
        <header className="account-heading">
          <div>
            <h1 id="notifications-title">{t('notifications.title')}</h1>
            <p>{t('notifications.subtitle')}</p>
          </div>
          <button
            className="dialog-secondary-button account-heading-action"
            type="button"
            disabled={unreadCount === 0}
            title={unreadCount === 0 ? t('notifications.allCaughtUp') : undefined}
            onClick={markAllRead}
          >
            <CheckCheck size={18} aria-hidden="true" />
            {t('notifications.markAllRead')}
          </button>
        </header>

        <div className="notifications-toolbar">
          <div className="tasks-filters" role="group" aria-label={t('notifications.filterAria')}>
            <button
              type="button"
              aria-pressed={readFilter === 'all'}
              onClick={() => setReadFilter('all')}
            >
              {t('notifications.filters.all')}
            </button>
            <button
              type="button"
              aria-pressed={readFilter === 'unread'}
              onClick={() => setReadFilter('unread')}
            >
              {t('notifications.filters.unread')}
              {unreadCount > 0 ? (
                <span className="notifications-filter-count">{unreadCount}</span>
              ) : null}
            </button>
          </div>

          <div
            className="tasks-filters notifications-type-filters"
            role="group"
            aria-label={t('notifications.filterAria')}
          >
            {visibleTypes.map((type) => {
              const Icon = typeIcons[type]
              const isActive = typeFilter === type
              return (
                <button
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setTypeFilter(isActive ? null : type)}
                  key={type}
                >
                  <Icon size={15} aria-hidden="true" />
                  {t(`notifications.types.${type}`)}
                </button>
              )
            })}
          </div>
        </div>

        <section
          className="glass-panel notifications-panel"
          aria-label={t('notifications.listAria')}
        >
          <p className="notifications-summary" role="status">
            {unreadCount > 0
              ? tp('notifications.unreadCount', unreadCount)
              : t('notifications.allCaughtUp')}
          </p>

          <ul className="notification-list">
            {visible.map((item) => (
              <NotificationRow
                item={item}
                onOpen={open}
                onToggleRead={() => setRead(item.id, !item.read)}
                key={item.id}
              />
            ))}
            {visible.length === 0 ? (
              <li className="tasks-empty">{t('notifications.empty')}</li>
            ) : null}
          </ul>

          {mutedTypes.length > 0 ? (
            <p className="notifications-muted">
              {tp('notifications.mutedHint', mutedTypes.length)}{' '}
              <Link to="/supervisor/settings#notification-preferences-title">
                {t('notifications.manage')}
              </Link>
            </p>
          ) : null}
        </section>
      </section>
    </>
  )
}

type NotificationRowProps = {
  item: NotificationItem
  onOpen: (item: NotificationItem) => void
  onToggleRead: () => void
}

function NotificationRow({ item, onOpen, onToggleRead }: NotificationRowProps) {
  const { t, formatDate, formatTime, formatRelative } = useI18n()
  const Icon = typeIcons[item.type]

  // Dates and times in the template values follow the current language.
  const params = { ...item.params }
  if (typeof params.date === 'string') params.date = formatDate(params.date)
  if (typeof params.time === 'string') params.time = formatTime(params.time)
  if (typeof params.closesAt === 'string') params.closesAt = formatTime(params.closesAt)

  return (
    <li className={`notification-row ${item.read ? '' : 'is-unread'}`}>
      <button className="notification-open" type="button" onClick={() => onOpen(item)}>
        <span className={`notification-icon type-${item.type}`} aria-hidden="true">
          <Icon size={20} strokeWidth={1.9} />
        </span>
        <span className="notification-copy">
          <strong>{t(`notifications.templates.${item.template}.title`, params)}</strong>
          <span>{t(`notifications.templates.${item.template}.body`, params)}</span>
          <small>
            {t(`notifications.types.${item.type}`)} ·{' '}
            <time dateTime={item.createdAt}>{formatRelative(item.createdAt)}</time>
          </small>
        </span>
        {item.read ? null : (
          <i className="notification-dot">
            <span className="visually-hidden">{t('notifications.unread')}</span>
          </i>
        )}
      </button>
      <button
        className="tasks-menu notification-toggle"
        type="button"
        aria-label={item.read ? t('notifications.markUnread') : t('notifications.markRead')}
        title={item.read ? t('notifications.markUnread') : t('notifications.markRead')}
        onClick={onToggleRead}
      >
        {item.read ? <Mail size={18} /> : <Check size={18} />}
      </button>
    </li>
  )
}
