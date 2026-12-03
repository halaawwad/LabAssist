import React, { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ request: vi.fn(), push: vi.fn(), changed: vi.fn(), role: 'STUDENT', rtl: false }))
vi.mock('expo-router', () => ({ useFocusEffect: (effect: () => void) => useEffect(effect, [effect]) }))
vi.mock('react-native', () => {
  const View = ({ children }: { children: React.ReactNode }) => <div>{children}</div>
  return { View, ScrollView: View, RefreshControl: () => null, ActivityIndicator: () => <div>Loading</div>, StyleSheet: { create: (styles: unknown) => styles } }
})
vi.mock('lucide-react-native', () => ({ Bell: () => null, CalendarCheck: () => null, FileText: () => null, Megaphone: () => null, MessageSquare: () => null }))
vi.mock('@/components', () => ({ AppText: ({ children }: { children: React.ReactNode }) => <span>{children}</span>, Button: ({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) => <button disabled={disabled} onClick={onPress}>{title}</button> }))
vi.mock('@/components/TouchTarget', () => ({ TouchTarget: ({ children, onPress, accessibilityLabel, disabled }: { children: React.ReactNode; onPress: () => void; accessibilityLabel?: string; disabled?: boolean }) => <button aria-label={accessibilityLabel} disabled={disabled} onClick={onPress}>{children}</button> }))
vi.mock('@/components/MobileKit', () => ({ useCopy: () => (en: string) => en }))
vi.mock('@/features/auth/client', () => ({ authClient: { authorizedRequest: state.request } }))
vi.mock('@/i18n', () => ({ useLanguage: () => ({ language: 'en', isRTL: state.rtl, formatRelative: (date: string) => date }) }))
vi.mock('@/theme', () => ({ colors: { primary: 'green' } }))
vi.mock('@/state/NativeSession', () => ({ useNativeSession: () => ({ account: { role: state.role } }) }))
vi.mock('@/native/router', () => ({ router: { push: state.push } }))
vi.mock('../../../mobile/src/features/shared/notificationInbox', () => ({ notificationsChanged: state.changed }))
import { NotificationCenter } from '../../../mobile/src/features/shared/NotificationCenter'

const row = (id: string, readAt: string | null) => ({ id, kind: 'WORKSHOP_UPDATE', category: 'table', body: id, createdAt: '2026-01-01', readAt })
let host: HTMLDivElement
let root: Root
async function flush() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) }) }
async function click(label: string) {
  const button = [...host.querySelectorAll('button')].find(item => item.getAttribute('aria-label') === label || item.textContent === label)
  if (!button) throw new Error(`Missing button: ${label}`)
  await act(async () => button.click()); await flush()
}
describe('notification map navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks(); state.role = 'STUDENT'; state.rtl = false; Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    state.request.mockImplementation(async (path: string) => path === '/notifications' ? [row('unread', null), row('older', '2026-01-02')] : {})
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
  })
  afterEach(async () => { await act(async () => root.unmount()); host.remove() })
  it('marks unread table notices and opens the current map even for old notices', async () => {
    await act(async () => root.render(<NotificationCenter />)); await flush()
    await click('Workshop update. unread')
    expect(state.request).toHaveBeenCalledWith('/notifications/unread/read', 'POST')
    expect(state.push).toHaveBeenCalledWith('/native/student/map')
    state.request.mockClear(); state.push.mockClear()
    await click('Workshop update. older')
    expect(state.push).toHaveBeenCalledWith('/native/student/map')
    expect(state.request).not.toHaveBeenCalledWith('/notifications/older/read', 'POST')
  })
  it('does not route other roles and displays retry on a failed inbox request', async () => {
    state.role = 'SUPERVISOR'
    await act(async () => root.render(<NotificationCenter />)); await flush()
    await click('Workshop update. older')
    expect(state.push).not.toHaveBeenCalled()
    state.request.mockRejectedValueOnce(new Error('offline'))
    await click('Mark all as read')
    expect(host.textContent).toContain('Could not update notifications.')
    await click('Retry')
    expect(host.textContent).not.toContain('Could not update notifications.')
  })
  it('filters unread notices and persists mark-all through the inbox API', async () => {
    await act(async () => root.render(<NotificationCenter />)); await flush()
    await click('Unread')
    expect(host.textContent).not.toContain('older')
    await click('Mark all as read')
    expect(state.request).toHaveBeenCalledWith('/notifications/read-all', 'POST')
    expect(state.changed).toHaveBeenCalled()
  })
  it('shows announcement titles and priority separately from unread state', async () => {
    state.request.mockImplementation(async (path: string) => path === '/notifications' ? [
      { ...row('urgent', null), category: 'announcement', title: 'Safety', priority: 'URGENT', body: 'Wear goggles' },
      { ...row('important', '2026-01-02'), category: 'announcement', title: 'Tools', priority: 'IMPORTANT', body: 'Return tools' },
      { ...row('normal', null), category: 'announcement', title: 'Hours', priority: 'NORMAL', body: 'Opening hours' },
      { ...row('no-title', null), category: 'announcement', title: null, priority: null },
    ] : {})
    await act(async () => root.render(<NotificationCenter />)); await flush()
    for (const text of ['Safety', 'Urgent', 'Tools', 'Important', 'Hours', 'Normal', 'Workshop update']) expect(host.textContent).toContain(text)
    await click('Safety. Wear goggles')
    expect(state.request).toHaveBeenCalledWith('/notifications/urgent/read', 'POST')
    expect(state.push).not.toHaveBeenCalled()
  })
  it('renders attendance, meeting, message and report notices and unresolved supervisor assignments', async () => {
    state.rtl = true
    state.request.mockImplementation(async (path: string) => path.endsWith('/unresolved') ? [{ studentId: 's', termId: 't', name: 'Sara' }] : path === '/notifications' ? [
      { ...row('absence', null), category: 'attendance', body: 'Absence recorded' },
      { ...row('message', null), kind: 'MESSAGE' },
      { ...row('meeting', null), kind: 'MEETING_CHANGED' },
      { ...row('report', null), kind: 'REPORT_REVIEWED' },
      { ...row('fallback', null), kind: 'UNKNOWN', body: null },
    ] : {})
    await act(async () => root.render(<NotificationCenter showUnresolved />)); await flush()
    for (const text of ['Workshop attendance', 'New message', 'Meeting update', 'Report update', 'You have an update.', 'Sara']) expect(host.textContent).toContain(text)
    await click('Workshop attendance. Absence recorded')
    expect(state.push).not.toHaveBeenCalled()
  })
  it('shows an empty state and disables mark-all with no unread notifications', async () => {
    state.request.mockResolvedValue([])
    await act(async () => root.render(<NotificationCenter />)); await flush()
    expect(host.textContent).toContain('No notifications to show.')
    expect([...host.querySelectorAll('button')].find(button => button.textContent === 'Mark all as read')?.disabled).toBe(true)
  })
})
