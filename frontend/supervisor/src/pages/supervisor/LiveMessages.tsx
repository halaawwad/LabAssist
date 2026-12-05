import { StarredMessages } from "../../../../../shared/messaging/StarredMessages";
import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react'
import {
  Bell,
  BellOff,
  CalendarDays,
  ChartColumn,
  Check,
  CheckCheck,
  Copy,
  FileText,
  Forward,
  Info,
  LogOut,
  MessageSquarePlus,
  MessagesSquare,
  Mic,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Pin,
  Reply,
  Search,
  SendHorizontal,
  Square,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { SupervisorTopBar } from '../../components/supervisor/SupervisorTopBar'
import { Notice } from '../../components/supervisor/account/Notice'
import { useNotice } from '../../components/supervisor/account/useNotice'
import { ChatAvatar } from '../../components/supervisor/messages/ConversationList'
import { ActionDialog } from '../../components/supervisor/tasks/ActionDialog'
import { useI18n } from '../../i18n/i18nContext'
import { webClient } from '../../../../../shared/auth/web-session'
import { ActionMenu, ReactionPicker } from '../../../../../shared/messaging/ActionMenu'
import { PEOPLE_FILTERS, PEOPLE_FILTER_LABELS, usePeopleSearch } from '../../../../../shared/messaging/usePeopleSearch'
import {
  initialsOf,
  roleLabel,
  threadName,
  useMessaging,
  type Messaging,
  type MessagingMessage,
  type MessagingThread,
} from '../../../../../shared/messaging/useMessaging'
import './live-messages.css'

const tones = ['blue', 'violet', 'gold', 'coral', 'green'] as const
const toneOf = (id: string) => tones[[...id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % tones.length]!
const wideLayoutQuery = '(min-width: 1281px)'
type Filter = 'all' | 'unread' | 'individual' | 'groups'
const L = {
  en: { individual: 'Individual', groups: 'Groups', typing: 'typing…', reconnecting: 'Reconnecting…', more: 'More options', actions: 'Message actions', reply: 'Reply', forward: 'Forward', copy: 'Copy', pin: 'Pin', unpin: 'Unpin', edit: 'Edit', deleteMe: 'Delete for me', deleteAll: 'Delete for everyone', removeReaction: 'Remove reaction', pins: 'Pinned messages', noPins: 'No pinned messages yet.', mute8h: 'Mute for 8 hours', mute1w: 'Mute for 1 week', muteForever: 'Mute until I unmute', rename: 'Rename group', leave: 'Leave group', addMembers: 'Add members', remove: 'Remove', voice: 'Record a voice note', stop: 'Stop recording', cancelVoice: 'Cancel voice note', recording: 'Recording…', replying: 'Replying to', editing: 'Editing your message', cancel: 'Cancel', deleted: 'This message was deleted.', edited: 'Edited', forwarded: 'Forwarded', seenBy: 'Seen by', readOnly: 'Project conversations are read only.', forwardTitle: 'Forward message', forwardText: 'Choose a conversation. The original sender stays private.', searchPeople: 'Name, student or employee number…', groupName: 'Group name', createGroup: 'Create group', newTitle: 'New Message', newText: 'Find a student, supervisor or staff member. Tick people to create a group.', message: 'Message', results: 'results', noResults: 'No messages match.', copied: 'Message copied.', voiceNote: 'Voice note', preview: 'Preview', download: 'Download', noPreview: 'Preview is not available for this file type.', pressEnter: 'Press Enter to search', groupConversation: 'Group conversation', projectUpdates: 'Project updates · read only', attachment: 'Attachment', noPeople: 'No matching people.' },
  ar: { individual: 'فردية', groups: 'مجموعات', typing: 'يكتب الآن…', reconnecting: 'جارٍ إعادة الاتصال…', more: 'خيارات أخرى', actions: 'إجراءات الرسالة', reply: 'رد', forward: 'إعادة توجيه', copy: 'نسخ', pin: 'تثبيت', unpin: 'إلغاء التثبيت', edit: 'تعديل', deleteMe: 'حذف لدي', deleteAll: 'حذف لدى الجميع', removeReaction: 'إزالة التفاعل', pins: 'الرسائل المثبتة', noPins: 'لا توجد رسائل مثبتة بعد.', mute8h: 'كتم لمدة 8 ساعات', mute1w: 'كتم لمدة أسبوع', muteForever: 'كتم حتى إلغائه', rename: 'إعادة تسمية المجموعة', leave: 'مغادرة المجموعة', addMembers: 'إضافة أعضاء', remove: 'إزالة', voice: 'تسجيل رسالة صوتية', stop: 'إيقاف التسجيل', cancelVoice: 'إلغاء الرسالة الصوتية', recording: 'جارٍ التسجيل…', replying: 'رد على', editing: 'تعديل رسالتك', cancel: 'إلغاء', deleted: 'تم حذف هذه الرسالة.', edited: 'معدلة', forwarded: 'معاد توجيهها', seenBy: 'شاهدها', readOnly: 'محادثات المشروع للقراءة فقط.', forwardTitle: 'إعادة توجيه الرسالة', forwardText: 'اختر محادثة. يبقى المرسل الأصلي خاصًا.', searchPeople: 'الاسم أو الرقم الجامعي أو الوظيفي…', groupName: 'اسم المجموعة', createGroup: 'إنشاء مجموعة', newTitle: 'رسالة جديدة', newText: 'ابحث عن طالب أو مشرف أو موظف. حدد أشخاصًا لإنشاء مجموعة.', message: 'مراسلة', results: 'نتائج', noResults: 'لا توجد رسائل مطابقة.', copied: 'تم نسخ الرسالة.', voiceNote: 'رسالة صوتية', preview: 'معاينة', download: 'تنزيل', noPreview: 'المعاينة غير متاحة لهذا النوع.', pressEnter: 'اضغط Enter للبحث', groupConversation: 'محادثة جماعية', projectUpdates: 'تحديثات المشروع · للقراءة فقط', attachment: 'مرفق', noPeople: 'لا يوجد أشخاص مطابقون.' },
}

/** The original supervisor Messages page, connected to the Sprint 5 communication API. */
export function LiveMessages({ initialConversation = '', initialDraft = '' }: { initialConversation?: string; initialDraft?: string }) {
  const { t, tp, language, formatTime, formatDate } = useI18n()
  const l = L[language === 'ar' ? 'ar' : 'en']
  const navigate = useNavigate()
  const env = import.meta.env
  const chat = useMessaging({ client: webClient(env), base: String(env['VITE_API_URL'] || (env.DEV ? 'http://127.0.0.1:3100/v1' : '')), initialConversation, initialDraft })
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [infoOpen, setInfoOpen] = useState(() => window.matchMedia?.(wideLayoutQuery).matches ?? false)
  const [dialog, setDialog] = useState<'new' | 'forward' | 'pins' | 'rename' | null>(null)
  const [forwarding, setForwarding] = useState<MessagingMessage | null>(null)
  const [notice, setNotice] = useNotice()
  const active = chat.current
  const firstId = chat.threads[0]?.id
  useEffect(() => {
    if (!chat.active && firstId) chat.open(firstId)
    // Opens the most recent conversation once, as the original page did.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstId])
  const visible = chat.threads.filter(
    (c) =>
      (filter === 'all' || (filter === 'unread' ? c.unread > 0 : filter === 'groups' ? c.kind !== 'DIRECT' : c.kind === 'DIRECT')) &&
      `${threadName(c)} ${c.lastMessage ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()),
  )
  const counts: Record<Filter, number> = { all: 0, unread: chat.totals.unread, individual: chat.totals.individual, groups: chat.totals.groups }
  const stamp = (iso: string | null) => {
    if (!iso) return ''
    const date = iso.slice(0, 10)
    return date === new Date().toISOString().slice(0, 10) ? formatTime(new Date(iso).toTimeString().slice(0, 5)) : formatDate(date)
  }

  return (
    <>
      <SupervisorTopBar />
      <section className="account-page messages-page live-supervisor-messages" aria-labelledby="messages-title">
        <header className="account-heading">
          <div>
            <h1 id="messages-title">{t('messages.title')}</h1>
            <p>{t('messages.subtitle')}</p>
          </div>
          <button className="new-project-button account-heading-action" type="button" onClick={() => setDialog('new')}>
            <MessageSquarePlus size={18} aria-hidden="true" />
            {t('messages.newMessage')}
          </button>
        </header>

        <StarredMessages chat={chat} />
        <div className={`messages-layout ${infoOpen && active ? 'is-info-open' : ''}`}>
          <section className="glass-panel messages-list-panel" aria-label={t('messages.listAria')}>
            <label className="messages-search">
              <Search size={18} aria-hidden="true" />
              <input type="search" value={query} placeholder={t('messages.searchPlaceholder')} aria-label={t('messages.searchPlaceholder')} onChange={(event) => setQuery(event.target.value)} />
            </label>
            <div className="tasks-filters messages-tabs" role="group" aria-label={t('messages.filterAria')}>
              {(['all', 'unread', 'individual', 'groups'] as Filter[]).map((item) => (
                <button type="button" aria-pressed={filter === item} onClick={() => setFilter(item)} key={item}>
                  {item === 'all' || item === 'unread' ? t(`messages.filters.${item}`) : l[item]}
                  {counts[item] > 0 ? <span className="notifications-filter-count">{counts[item]}</span> : null}
                </button>
              ))}
            </div>
            <ul className="messages-conversations">
              {visible.map((conversation) => {
                const isActive = conversation.id === chat.active
                return (
                  <li key={conversation.id}>
                    <button className={`messages-conversation ${isActive ? 'is-active' : ''} ${conversation.unread > 0 ? 'is-unread' : ''}`} type="button" aria-current={isActive ? 'true' : undefined} onClick={() => chat.open(conversation.id)}>
                      <ChatAvatar initials={initialsOf(threadName(conversation))} tone={toneOf(conversation.id)} team={conversation.kind !== 'DIRECT'} />
                      <span className="messages-conversation-copy">
                        <span className="messages-conversation-top">
                          <strong>{threadName(conversation)}</strong>
                          {conversation.muted ? <BellOff className="messages-muted-mark" size={13} aria-label={t('messages.muted')} /> : null}
                          {conversation.lastActivity ? <time dateTime={conversation.lastActivity}>{stamp(conversation.lastActivity)}</time> : null}
                        </span>
                        <small className="messages-conversation-project">{conversation.kind === 'DIRECT' ? roleLabel(conversation.peerRole) : conversation.kind === 'PROJECT' ? l.projectUpdates : l.groupConversation}</small>
                        <span className="messages-conversation-preview">
                          <span>{conversation.lastMessage || (conversation.lastActivity ? l.attachment : t('messages.noMessages'))}</span>
                          {conversation.unread > 0 ? <b className="messages-unread-badge" aria-label={t('messages.unreadBadge', { count: conversation.unread })}>{conversation.unread}</b> : null}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
              {!chat.loading && visible.length === 0 ? <li className="tasks-empty messages-empty">{t('messages.empty')}</li> : null}
            </ul>
          </section>

          {active ? (
            <LiveChatPanel
              key={active.id}
              chat={chat}
              conversation={active}
              infoOpen={infoOpen}
              l={l}
              onToggleInfo={() => setInfoOpen((open) => !open)}
              onForward={(message) => { setForwarding(message); setDialog('forward') }}
              onPins={() => setDialog('pins')}
              onRename={() => setDialog('rename')}
              onNotice={setNotice}
              subtitle={chat.typing ? l.typing : active.kind === 'DIRECT' ? roleLabel(active.peerRole) : active.kind === 'PROJECT' ? l.projectUpdates : tp('messages.memberCount', chat.members.length)}
            />
          ) : (
            <section className="glass-panel messages-chat-panel messages-chat-empty">
              <MessagesSquare size={40} strokeWidth={1.5} aria-hidden="true" />
              <p>{t('messages.selectConversation')}</p>
            </section>
          )}

          {active ? (
            <div className="messages-info-slot" inert={!infoOpen}>
              <aside className="glass-panel messages-info-panel" aria-label={t('messages.infoAria')}>
                <button className="tasks-menu messages-info-close" type="button" aria-label={t('messages.hideInfo')} onClick={() => setInfoOpen(false)}>
                  <X size={18} />
                </button>
                <div className="messages-info-profile">
                  <ChatAvatar initials={initialsOf(threadName(active))} tone={toneOf(active.id)} team={active.kind !== 'DIRECT'} size="lg" />
                  <h2>{threadName(active)}</h2>
                  <p>{active.kind === 'DIRECT' ? roleLabel(active.peerRole) : tp('messages.memberCount', chat.members.length)}</p>
                </div>
                <div className="messages-info-actions">
                  <button className="dialog-primary-button" type="button" onClick={() => navigate('/supervisor/meetings')}>
                    <CalendarDays size={17} aria-hidden="true" />
                    {t('messages.scheduleMeeting')}
                  </button>
                  <button className="dialog-secondary-button" type="button" onClick={() => navigate('/supervisor/progress')}>
                    <ChartColumn size={17} aria-hidden="true" />
                    {t('messages.viewProgress')}
                  </button>
                </div>
                {active.kind === 'GROUP' ? <LiveMembers chat={chat} l={l} roleText={(role) => roleLabel(role)} membersTitle={t('messages.members')} /> : null}
                {active.kind !== 'PROJECT' ? (
                  <section className="messages-info-section">
                    <h3>{t('messages.sharedFiles')}</h3>
                    {chat.media.length > 0 ? (
                      <ul className="messages-info-files">
                        {chat.media.map((file) => (
                          <li key={`${file.messageId}:${file.fileId}`}>
                            <button type="button" onClick={() => void chat.openFile(file.fileId, file.name, file.mime)} aria-label={t('messages.download', { name: file.name })}>
                              <FileText size={18} aria-hidden="true" />
                              <span>
                                <strong>{file.name}</strong>
                                <small>{l.preview}</small>
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="messages-info-empty">{t('messages.noFiles')}</p>
                    )}
                  </section>
                ) : null}
                {active.kind !== 'PROJECT' ? (
                  <div className="messages-info-footer">
                    <button type="button" onClick={() => setDialog('pins')}>
                      <Pin size={17} aria-hidden="true" />
                      {l.pins}
                    </button>
                    <button type="button" aria-pressed={active.muted} onClick={() => { void chat.mute(active.muted ? 'off' : '8h'); setNotice(t(active.muted ? 'messages.unmutedNotice' : 'messages.mutedNotice', { name: threadName(active) })) }}>
                      {active.muted ? <Bell size={17} aria-hidden="true" /> : <BellOff size={17} aria-hidden="true" />}
                      {active.muted ? t('messages.unmute') : l.mute8h}
                    </button>
                    {active.kind === 'GROUP' ? (
                      <button type="button" onClick={() => void chat.leave()}>
                        <LogOut size={17} aria-hidden="true" />
                        {l.leave}
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </aside>
            </div>
          ) : null}
        </div>
        {chat.error ? (
          <p className="live-messages-error" role="alert">
            {chat.error} <button type="button" onClick={() => { chat.setError(''); void chat.reload() }}>{t('common.retry' as never) || 'Retry'}</button>
          </p>
        ) : null}
      </section>

      {dialog === 'new' ? <NewConversationDialog chat={chat} l={l} onClose={() => setDialog(null)} /> : null}
      {dialog === 'forward' && forwarding ? (
        <ActionDialog title={l.forwardTitle} description={l.forwardText} icon={Forward} onClose={() => setDialog(null)}>
          <ul className="live-pick-list">
            {chat.threads.filter((c) => c.kind !== 'PROJECT').map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => { void chat.forward(forwarding, c.id).then((ok) => ok && setNotice(`${l.forwarded}: ${threadName(c)}`)); setDialog(null) }}>
                  <ChatAvatar initials={initialsOf(threadName(c))} tone={toneOf(c.id)} team={c.kind !== 'DIRECT'} size="sm" />
                  <span>
                    <strong>{threadName(c)}</strong>
                    <small>{c.kind === 'DIRECT' ? roleLabel(c.peerRole) : l.groupConversation}</small>
                  </span>
                  <Forward size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </ActionDialog>
      ) : null}
      {dialog === 'pins' && active ? (
        <ActionDialog title={l.pins} description={threadName(active)} icon={Pin} onClose={() => setDialog(null)}>
          <ul className="live-pick-list">
            {chat.messages.filter((m) => chat.pins.includes(m.id)).map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => { setDialog(null); setTimeout(() => document.getElementById(`live-message-${m.id}`)?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }), 60) }}>
                  <Pin size={16} aria-hidden="true" />
                  <span>
                    <strong>{chat.nameOf(m.senderId)}</strong>
                    <small>{m.body || m.attachments.map((f) => f.name).join(', ')}</small>
                  </span>
                </button>
              </li>
            ))}
            {!chat.pins.length ? <li className="messages-info-empty">{l.noPins}</li> : null}
          </ul>
        </ActionDialog>
      ) : null}
      {dialog === 'rename' && active ? (
        <ActionDialog title={l.rename} description={threadName(active)} icon={Pencil} submitLabel={t('common.save' as never) || 'Save'} onClose={() => setDialog(null)} onSubmit={(data) => { const name = String(data.get('name') ?? '').trim(); if (name) void chat.rename(name); setDialog(null) }}>
          <label className="dialog-field">
            <span>{l.groupName}</span>
            <input name="name" required maxLength={80} defaultValue={active.name} />
          </label>
        </ActionDialog>
      ) : null}
      {chat.preview ? (
        <ActionDialog className="live-preview-dialog" title={chat.preview.name} description={l.preview} icon={FileText} onClose={chat.closePreview}>
          {chat.preview.mime.startsWith('image/') ? <img src={chat.preview.url} alt={chat.preview.name} /> : chat.preview.mime === 'application/pdf' ? <iframe title={chat.preview.name} src={chat.preview.url} /> : chat.preview.mime.startsWith('audio/') ? <audio controls src={chat.preview.url} /> : <p>{l.noPreview}</p>}
          <a className="dialog-secondary-button" href={chat.preview.url} download={chat.preview.name}>{l.download}</a>
        </ActionDialog>
      ) : null}
      <Notice message={notice} />
    </>
  )
}

type Labels = (typeof L)['en']

function LiveChatPanel({ chat, conversation, infoOpen, l, subtitle, onToggleInfo, onForward, onPins, onRename, onNotice }: { chat: Messaging; conversation: MessagingThread; infoOpen: boolean; l: Labels; subtitle: string; onToggleInfo: () => void; onForward: (m: MessagingMessage) => void; onPins: () => void; onRename: () => void; onNotice: (text: string) => void }) {
  const { t, formatDay, formatTime } = useI18n()
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const threadRef = useRef<HTMLOListElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const draftRef = useRef<HTMLInputElement>(null)
  const atBottom = useRef(true)
  const stick = () => {
    const thread = threadRef.current
    if (thread && atBottom.current) thread.scrollTop = thread.scrollHeight
  }
  useEffect(stick)
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void chat.send()
  }
  const closeSearch = () => {
    setSearchOpen(false)
    setSearchQuery('')
    chat.clearResults()
  }
  const today = new Date().toISOString().slice(0, 10)
  const day = (iso: string) => iso.slice(0, 10)
  const hhmm = (iso: string) => new Date(iso).toTimeString().slice(0, 5)
  const readOnly = conversation.kind === 'PROJECT'
  const composing = chat.editing ?? chat.reply

  return (
    <section className="glass-panel messages-chat-panel" aria-label={t('messages.chatAria', { name: threadName(conversation) })}>
      <header className="messages-chat-header">
        <ChatAvatar initials={initialsOf(threadName(conversation))} tone={toneOf(conversation.id)} team={conversation.kind !== 'DIRECT'} />
        <div className="messages-chat-title">
          <h2>{threadName(conversation)}</h2>
          <p>
            <span className={chat.typing ? 'is-online' : ''}>{subtitle}</span>
            {!chat.connected ? <> · <span className="live-reconnecting" role="status">{l.reconnecting}</span></> : null}
          </p>
        </div>
        <div className="messages-chat-actions">
          {!readOnly ? (
            <button className="tasks-menu" type="button" aria-label={l.pins} title={l.pins} onClick={onPins}>
              <Pin size={19} />
            </button>
          ) : null}
          {!readOnly ? (
            <button className="tasks-menu" type="button" aria-pressed={searchOpen} aria-label={t('messages.searchInChat')} title={t('messages.searchInChat')} onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}>
              <Search size={19} />
            </button>
          ) : null}
          <button className="tasks-menu" type="button" aria-pressed={infoOpen} aria-label={infoOpen ? t('messages.hideInfo') : t('messages.showInfo')} title={infoOpen ? t('messages.hideInfo') : t('messages.showInfo')} onClick={onToggleInfo}>
            <Info size={19} />
          </button>
          {!readOnly ? (
            <ActionMenu
              label={l.more}
              triggerClassName="tasks-menu"
              trigger={<MoreHorizontal size={19} />}
              items={[
                ...(conversation.muted
                  ? [{ label: t('messages.unmute'), icon: <Bell size={15} />, onSelect: () => void chat.mute('off') }]
                  : [
                      { label: l.mute8h, icon: <BellOff size={15} />, onSelect: () => void chat.mute('8h') },
                      { label: l.mute1w, icon: <BellOff size={15} />, onSelect: () => void chat.mute('1w') },
                      { label: l.muteForever, icon: <BellOff size={15} />, onSelect: () => void chat.mute('indefinite') },
                    ]),
                { label: l.rename, icon: <Pencil size={15} />, onSelect: onRename, hidden: conversation.kind !== 'GROUP' },
                { label: l.leave, icon: <LogOut size={15} />, onSelect: () => void chat.leave(), danger: true, hidden: conversation.kind !== 'GROUP' },
              ]}
            />
          ) : null}
        </div>
      </header>

      {searchOpen ? (
        <form className="messages-chat-search" onSubmit={(event) => { event.preventDefault(); void chat.search(searchQuery) }}>
          <Search size={16} aria-hidden="true" />
          <input type="search" value={searchQuery} placeholder={t('messages.searchInChatPlaceholder')} aria-label={t('messages.searchInChat')} autoFocus onChange={(event) => setSearchQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); closeSearch() } }} />
          <small className="live-search-count">{chat.results ? `${chat.results.length} ${l.results}` : l.pressEnter}</small>
          <button className="tasks-menu" type="button" aria-label={t('messages.closeSearch')} onClick={closeSearch}>
            <X size={16} />
          </button>
        </form>
      ) : null}
      {chat.results ? (
        <ul className="live-search-results">
          {chat.results.map((result) => (
            <li key={result.id}>
              <button type="button" onClick={() => document.getElementById(`live-message-${result.id}`)?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })}>{result.body}</button>
            </li>
          ))}
          {!chat.results.length ? <li className="messages-info-empty">{l.noResults}</li> : null}
        </ul>
      ) : null}

      <ol className="messages-thread" ref={threadRef} aria-live="polite" onLoadCapture={stick} onScroll={(event) => { const box = event.currentTarget; atBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80 }}>
        {chat.messages.map((message, index) => {
          const previous = chat.messages[index - 1]
          const newDay = !previous || day(previous.createdAt) !== day(message.createdAt)
          const mine = message.senderId === chat.account
          const showSender = !mine && conversation.kind !== 'DIRECT' && (newDay || previous?.senderId !== message.senderId)
          const quoted = chat.replyTo(message)
          const seen = chat.seenBy(message)
          const myReaction = message.reactions.find((r) => r.accountId === chat.account)?.reaction
          const grouped = Object.entries(message.reactions.reduce<Record<string, number>>((all, r) => ({ ...all, [r.reaction]: (all[r.reaction] ?? 0) + 1 }), {}))
          const pinned = chat.pins.includes(message.id)
          return (
            <Fragment key={message.id}>
              {newDay ? (
                <li className="messages-day">
                  <span>{formatDay(day(message.createdAt), today)}</span>
                </li>
              ) : null}
              <li id={`live-message-${message.id}`} className={`messages-bubble-row ${mine ? 'is-mine' : ''}`}>
                <div className={`messages-bubble ${message.deletedForEveryone ? 'is-deleted' : ''}`}>
                  {!message.deletedForEveryone && !readOnly ? (
                    <span className="live-bubble-tools">
                      <button type="button" aria-label={l.reply} title={l.reply} onClick={() => { chat.setReply(message); draftRef.current?.focus() }}>
                        <Reply size={14} />
                      </button>
                      <button type="button" aria-label={l.forward} title={l.forward} onClick={() => onForward(message)}>
                        <Forward size={14} />
                      </button>
                      <ActionMenu
                        label={l.actions}
                        align={mine ? 'end' : 'start'}
                        trigger={<MoreHorizontal size={14} />}
                        header={<ReactionPicker current={myReaction} onPick={(emoji) => void chat.react(message, emoji)} />}
                        items={[
                          { label: l.removeReaction, icon: <X size={15} />, onSelect: () => void chat.react(message, null), hidden: !myReaction },
                          { label: l.copy, icon: <Copy size={15} />, onSelect: () => void chat.copy(message).then((ok) => ok && onNotice(l.copied)), hidden: !message.body },
                          { label: message.starred ? 'Unstar' : 'Star', icon: <span>&#9733;</span>, onSelect: () => void chat.toggleStar(message) },
                          { label: pinned ? l.unpin : l.pin, icon: <Pin size={15} />, onSelect: () => void chat.togglePin(message) },
                          { label: l.edit, icon: <Pencil size={15} />, onSelect: () => { chat.startEdit(message); draftRef.current?.focus() }, hidden: !mine || !message.body },
                          { label: l.deleteMe, icon: <Trash2 size={15} />, onSelect: () => void chat.remove(message, false) },
                          { label: l.deleteAll, icon: <Trash2 size={15} />, onSelect: () => void chat.remove(message, true), danger: true, hidden: !mine },
                        ]}
                      />
                    </span>
                  ) : null}
                  {showSender ? <strong className="messages-sender">{chat.nameOf(message.senderId)}</strong> : null}
                  {message.forwarded ? <span className="live-forwarded"><Forward size={12} aria-hidden="true" /> {l.forwarded}</span> : null}
                  {message.replyToId ? (
                    <button type="button" className="live-quote" onClick={() => document.getElementById(`live-message-${message.replyToId}`)?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })}>
                      <strong>{quoted ? chat.nameOf(quoted.senderId) : ''}</strong>
                      <span>{quoted ? (quoted.deletedForEveryone ? l.deleted : quoted.body || quoted.attachments[0]?.name) : '…'}</span>
                    </button>
                  ) : null}
                  {!message.deletedForEveryone
                    ? message.attachments.map((file) =>
                        file.kind === 'VOICE' ? (
                          <span className="live-voice" key={file.fileId}>
                            <Mic size={15} aria-hidden="true" />
                            {chat.fileUrl(file.fileId) ? <audio controls src={chat.fileUrl(file.fileId)} aria-label={l.voiceNote} /> : <small>{l.voiceNote}…</small>}
                          </span>
                        ) : (
                          <button key={file.fileId} className="messages-attachment" type="button" onClick={() => void chat.openFile(file.fileId, file.name, file.mimeType)}>
                            {file.mimeType.startsWith('image/') && chat.fileUrl(file.fileId) ? <img className="live-inline-image" src={chat.fileUrl(file.fileId)} alt="" /> : <FileText size={20} aria-hidden="true" />}
                            <span>
                              <b>{file.name}</b>
                              <small>{l.preview}</small>
                            </span>
                          </button>
                        ),
                      )
                    : null}
                  {message.deletedForEveryone ? <p className="live-deleted">{l.deleted}</p> : message.body ? <p dir="auto">{message.body}</p> : null}
                  {grouped.length ? (
                    <span className="live-reactions">
                      {grouped.map(([emoji, count]) => (
                        <span key={emoji} className={myReaction === emoji ? 'is-mine' : ''}>{emoji}{count > 1 ? ` ${count}` : ''}</span>
                      ))}
                    </span>
                  ) : null}
                  <time dateTime={message.createdAt}>
                    {message.starred ? <span aria-label="Starred">&#9733;</span> : null}
                    {pinned ? <Pin size={11} aria-label={l.pin} /> : null}
                    {message.edited && !message.deletedForEveryone ? `${l.edited} · ` : ''}
                    {formatTime(hhmm(message.createdAt))}
                    {mine ? seen.length ? <CheckCheck size={13} className="live-seen" aria-label={`${l.seenBy} ${seen.join(', ')}`} /> : <Check size={12} aria-hidden="true" /> : null}
                  </time>
                  {mine && conversation.kind !== 'DIRECT' && seen.length ? <small className="live-seen-by">{l.seenBy} {seen.join(', ')}</small> : null}
                </div>
              </li>
            </Fragment>
          )
        })}
        {chat.messages.length === 0 ? <li className="tasks-empty messages-empty">{t('messages.noMessages')}</li> : null}
      </ol>

      {readOnly ? (
        <p className="live-read-only">{l.readOnly}</p>
      ) : (
        <div className="live-composer-wrap">
          {composing ? (
            <div className="live-compose-context">
              {chat.editing ? <Pencil size={15} aria-hidden="true" /> : <Reply size={15} aria-hidden="true" />}
              <span>
                <strong>{chat.editing ? l.editing : `${l.replying} ${chat.nameOf(chat.reply!.senderId)}`}</strong>
                <small>{composing.body || composing.attachments[0]?.name}</small>
              </span>
              <button className="tasks-menu" type="button" aria-label={l.cancel} onClick={chat.cancelCompose}>
                <X size={15} />
              </button>
            </div>
          ) : null}
          {chat.files.map((file, index) => (
            <div className="live-compose-context" key={`${file.name}-${index}`}>
              <Paperclip size={15} aria-hidden="true" />
              <span><strong>{file.name}</strong></span>
              <button className="tasks-menu" type="button" aria-label={`${l.remove} ${file.name}`} onClick={() => chat.removeFile(index)}>
                <X size={15} />
              </button>
            </div>
          ))}
          {chat.voice || chat.recording ? (
            <div className="live-compose-context">
              <Mic size={15} aria-hidden="true" />
              {chat.recording ? <span className="live-recording">{l.recording}</span> : <audio controls src={chat.voice!.url} aria-label={l.voiceNote} />}
              <button className="tasks-menu" type="button" aria-label={l.cancelVoice} onClick={chat.cancelVoice}>
                <X size={15} />
              </button>
            </div>
          ) : null}
          <form className="messages-composer" onSubmit={submit}>
            <input className="visually-hidden" ref={fileRef} type="file" multiple tabIndex={-1} aria-hidden="true" onChange={(event) => { chat.addFiles(Array.from(event.target.files ?? [])); event.target.value = ''; draftRef.current?.focus() }} />
            <button className="tasks-menu messages-attach" type="button" aria-label={t('messages.attach')} title={t('messages.attach')} disabled={!!chat.editing} onClick={() => fileRef.current?.click()}>
              <Paperclip size={20} />
            </button>
            <input className="messages-input" ref={draftRef} type="text" value={chat.draft} maxLength={4000} placeholder={t('messages.inputPlaceholder')} aria-label={t('messages.inputAria')} onChange={(event) => chat.setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') chat.cancelCompose() }} />
            {chat.recording ? (
              <button className="tasks-menu messages-attach live-recording" type="button" aria-label={l.stop} title={l.stop} onClick={chat.stopRecording}>
                <Square size={18} />
              </button>
            ) : (
              <button className="tasks-menu messages-attach" type="button" aria-label={l.voice} title={l.voice} disabled={!!chat.editing} onClick={() => void chat.startRecording()}>
                <Mic size={20} />
              </button>
            )}
            <button className="messages-send" type="submit" disabled={!chat.canSend && !(chat.editing && chat.draft.trim())} aria-label={t('messages.send')} title={t('messages.send')}>
              <SendHorizontal size={19} />
              <span>{t('messages.send')}</span>
            </button>
          </form>
        </div>
      )}
    </section>
  )
}

function LiveMembers({ chat, l, roleText, membersTitle }: { chat: Messaging; l: Labels; roleText: (role: string) => string; membersTitle: string }) {
  const [adding, setAdding] = useState(false)
  const people = usePeopleSearch(chat.searchUsers, adding)
  return (
    <section className="messages-info-section">
      <h3>{membersTitle}</h3>
      <ul className="messages-info-members">
        {chat.members.map((member) => (
          <li key={member.id}>
            <ChatAvatar initials={initialsOf(member.fullName)} tone={toneOf(member.id)} size="sm" />
            <span>
              <strong>{member.id === chat.account ? 'You' : member.fullName}</strong>
              <small>{roleText(member.role)}</small>
            </span>
            {member.id !== chat.account ? (
              <button className="tasks-menu live-member-remove" type="button" aria-label={`${l.remove} ${member.fullName}`} title={l.remove} onClick={() => void chat.removeMember(member.id)}>
                <UserMinus size={15} />
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {adding ? (
        <div className="live-add-members">
          <label className="messages-search">
            <Search size={16} aria-hidden="true" />
            <input type="search" aria-label={l.searchPeople} placeholder={l.searchPeople} value={people.query} onChange={(event) => people.setQuery(event.target.value)} />
          </label>
          <ul className="live-pick-list">
            {people.people.filter((p) => !chat.members.some((m) => m.id === p.id)).slice(0, 8).map((p) => (
              <li key={p.id}>
                <button type="button" aria-label={`${l.addMembers}: ${p.fullName}`} onClick={() => void chat.addMember(p.id)}>
                  <ChatAvatar initials={initialsOf(p.fullName)} tone={toneOf(p.id)} size="sm" />
                  <span>
                    <strong>{p.fullName}</strong>
                    <small>{[roleText(p.role), p.accountNumber].filter(Boolean).join(' · ')}</small>
                  </span>
                  <UserPlus size={15} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <button className="dialog-secondary-button" type="button" onClick={() => setAdding(false)}>{l.cancel}</button>
        </div>
      ) : (
        <button className="dialog-secondary-button live-add-button" type="button" onClick={() => setAdding(true)}>
          <UserPlus size={16} aria-hidden="true" /> {l.addMembers}
        </button>
      )}
    </section>
  )
}

function NewConversationDialog({ chat, l, onClose }: { chat: Messaging; l: Labels; onClose: () => void }) {
  const { language } = useI18n()
  const people = usePeopleSearch(chat.searchUsers, true)
  const [selected, setSelected] = useState<string[]>([])
  const [groupName, setGroupName] = useState('')
  return (
    <ActionDialog className="live-new-dialog" title={l.newTitle} description={l.newText} icon={MessageSquarePlus} onClose={onClose}>
      <label className="messages-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" autoFocus aria-label={l.searchPeople} placeholder={l.searchPeople} value={people.query} onChange={(event) => people.setQuery(event.target.value)} />
      </label>
      <div className="tasks-filters messages-tabs live-people-filters" role="group">
        {PEOPLE_FILTERS.map((item) => (
          <button key={item} type="button" aria-pressed={people.filter === item} onClick={() => people.setFilter(item)}>{PEOPLE_FILTER_LABELS[item][language === 'ar' ? 'ar' : 'en']}</button>
        ))}
      </div>
      <ul className="live-pick-list">
        {people.people.map((p) => (
          <li key={p.id}>
            <button type="button" aria-label={`${l.message} ${p.fullName}`} onClick={() => void chat.openUser(p).then((ok) => ok && onClose())}>
              <ChatAvatar initials={initialsOf(p.fullName)} tone={toneOf(p.id)} size="sm" />
              <span>
                <strong>{p.fullName}</strong>
                <small>{[roleLabel(p.role), p.accountNumber].filter(Boolean).join(' · ')}</small>
              </span>
            </button>
            <input type="checkbox" aria-label={`${l.createGroup}: ${p.fullName}`} checked={selected.includes(p.id)} onChange={() => setSelected((list) => (list.includes(p.id) ? list.filter((id) => id !== p.id) : [...list, p.id]))} />
          </li>
        ))}
        {people.people.length === 0 ? <li className="messages-info-empty">{l.noPeople}</li> : null}
      </ul>
      {selected.length ? (
        <form className="live-group-form" onSubmit={(event) => { event.preventDefault(); void chat.createGroup(groupName, selected).then((ok) => ok && onClose()) }}>
          <label className="dialog-field">
            <span>{l.groupName}</span>
            <input value={groupName} required maxLength={80} onChange={(event) => setGroupName(event.target.value)} />
          </label>
          <button className="dialog-primary-button" type="submit" disabled={!groupName.trim()}>
            <Users size={16} aria-hidden="true" /> {l.createGroup} ({selected.length})
          </button>
        </form>
      ) : null}
    </ActionDialog>
  )
}
