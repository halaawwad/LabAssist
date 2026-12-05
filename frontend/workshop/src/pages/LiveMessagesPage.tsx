import { StarredMessages } from "../../../../shared/messaging/StarredMessages";
import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Copy,
  FileText,
  Forward,
  Images,
  LogOut,
  MessageSquarePlus,
  Mic,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Pin,
  Reply,
  Search,
  Send,
  Square,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { Avatar } from '../components/Avatar'
import { FilterChips } from '../components/FilterChips'
import { Modal } from '../components/Modal'
import { PageHeader } from '../components/PageHeader'
import { useI18n } from '../i18n/i18nContext'
import { webClient } from '../../../../shared/auth/web-session'
import { ActionMenu, ReactionPicker } from '../../../../shared/messaging/ActionMenu'
import { PEOPLE_FILTERS, PEOPLE_FILTER_LABELS, usePeopleSearch } from '../../../../shared/messaging/usePeopleSearch'
import { roleLabel, threadName, useMessaging, type Messaging, type MessagingMessage } from '../../../../shared/messaging/useMessaging'
import './live-messages.css'

type Filter = 'all' | 'unread' | 'student' | 'group' | 'supervisor'
type Dialog = 'new' | 'members' | 'media' | 'pins' | 'rename' | 'forward' | null
const L = {
  en: { unread: 'Unread', newMessage: 'New message', search: 'Search in conversation', searchPlaceholder: 'Search messages…', results: 'results', noResults: 'No messages match.', pins: 'Pinned messages', noPins: 'No pinned messages yet.', members: 'Members', media: 'Media & Files', noMedia: 'No files shared yet.', more: 'More options', actions: 'Message actions', reply: 'Reply', forward: 'Forward', copy: 'Copy', pin: 'Pin', unpin: 'Unpin', edit: 'Edit', deleteMe: 'Delete for me', deleteAll: 'Delete for everyone', removeReaction: 'Remove reaction', unmute: 'Unmute', mute8h: 'Mute for 8 hours', mute1w: 'Mute for 1 week', muteForever: 'Mute until I unmute', rename: 'Rename group', leave: 'Leave group', addMembers: 'Add members', remove: 'Remove', attach: 'Attach files', voice: 'Record a voice note', stop: 'Stop recording', cancelVoice: 'Cancel voice note', recording: 'Recording…', replying: 'Replying to', editing: 'Editing your message', cancel: 'Cancel', save: 'Save', deleted: 'This message was deleted.', edited: 'Edited', forwarded: 'Forwarded', seenBy: 'Seen by', readOnly: 'Project conversations are read only.', forwardText: 'Choose a conversation. The original sender stays private.', searchPeople: 'Name, student or employee number…', groupName: 'Group name', createGroup: 'Create group', newText: 'Find a student, supervisor or staff member. Tick people to create a group.', message: 'Message', copied: 'Message copied.', voiceNote: 'Voice note', preview: 'Preview', download: 'Download', noPreview: 'Preview is not available for this file type.', typing: 'typing…', reconnecting: 'Reconnecting…', attachment: 'Attachment', group: 'Group conversation', project: 'Project updates · read only', noPeople: 'No matching people.', retry: 'Retry', staff: 'Staff' },
  ar: { unread: 'غير مقروءة', newMessage: 'رسالة جديدة', search: 'البحث في المحادثة', searchPlaceholder: 'ابحث في الرسائل…', results: 'نتائج', noResults: 'لا توجد رسائل مطابقة.', pins: 'الرسائل المثبتة', noPins: 'لا توجد رسائل مثبتة بعد.', members: 'الأعضاء', media: 'الوسائط والملفات', noMedia: 'لا توجد ملفات مشتركة بعد.', more: 'خيارات أخرى', actions: 'إجراءات الرسالة', reply: 'رد', forward: 'إعادة توجيه', copy: 'نسخ', pin: 'تثبيت', unpin: 'إلغاء التثبيت', edit: 'تعديل', deleteMe: 'حذف لدي', deleteAll: 'حذف لدى الجميع', removeReaction: 'إزالة التفاعل', unmute: 'إلغاء الكتم', mute8h: 'كتم لمدة 8 ساعات', mute1w: 'كتم لمدة أسبوع', muteForever: 'كتم حتى إلغائه', rename: 'إعادة تسمية المجموعة', leave: 'مغادرة المجموعة', addMembers: 'إضافة أعضاء', remove: 'إزالة', attach: 'إرفاق ملفات', voice: 'تسجيل رسالة صوتية', stop: 'إيقاف التسجيل', cancelVoice: 'إلغاء الرسالة الصوتية', recording: 'جارٍ التسجيل…', replying: 'رد على', editing: 'تعديل رسالتك', cancel: 'إلغاء', save: 'حفظ', deleted: 'تم حذف هذه الرسالة.', edited: 'معدلة', forwarded: 'معاد توجيهها', seenBy: 'شاهدها', readOnly: 'محادثات المشروع للقراءة فقط.', forwardText: 'اختر محادثة. يبقى المرسل الأصلي خاصًا.', searchPeople: 'الاسم أو الرقم الجامعي أو الوظيفي…', groupName: 'اسم المجموعة', createGroup: 'إنشاء مجموعة', newText: 'ابحث عن طالب أو مشرف أو موظف. حدد أشخاصًا لإنشاء مجموعة.', message: 'مراسلة', copied: 'تم نسخ الرسالة.', voiceNote: 'رسالة صوتية', preview: 'معاينة', download: 'تنزيل', noPreview: 'المعاينة غير متاحة لهذا النوع.', typing: 'يكتب الآن…', reconnecting: 'جارٍ إعادة الاتصال…', attachment: 'مرفق', group: 'محادثة جماعية', project: 'تحديثات المشروع · للقراءة فقط', noPeople: 'لا يوجد أشخاص مطابقون.', retry: 'إعادة المحاولة', staff: 'الموظفون' },
}
type Labels = (typeof L)['en']

const kindOf = (thread: { kind: string; peerRole: string | null }): Exclude<Filter, 'all' | 'unread'> =>
  thread.kind !== 'DIRECT' ? 'group' : thread.peerRole === 'STUDENT' ? 'student' : 'supervisor'

/** The original Workshop Manager Messages page, connected to the Sprint 5 communication API. */
export function LiveMessagesPage({ initialConversation = '', initialDraft = '' }: { initialConversation?: string; initialDraft?: string }) {
  const { t, formatRelative, language } = useI18n()
  const l = L[language === 'ar' ? 'ar' : 'en']
  const env = import.meta.env
  const chat = useMessaging({ client: webClient(env), base: String(env['VITE_API_URL'] || (env.DEV ? 'http://127.0.0.1:3100/v1' : '')), initialConversation, initialDraft })
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [dialog, setDialog] = useState<Dialog>(null)
  const [forwarding, setForwarding] = useState<MessagingMessage | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [toast, setToast] = useState('')
  const threadRef = useRef<HTMLOListElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const draftRef = useRef<HTMLInputElement>(null)
  const atBottom = useRef(true)
  const active = chat.current
  const firstId = chat.threads[0]?.id
  useEffect(() => {
    if (!chat.active && firstId) chat.open(firstId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstId])
  useEffect(() => {
    const thread = threadRef.current
    if (thread && atBottom.current) thread.scrollTop = thread.scrollHeight
  })
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 3000)
    return () => window.clearTimeout(timer)
  }, [toast])
  useEffect(() => {
    setSearchOpen(false)
    setSearchQuery('')
    atBottom.current = true
  }, [chat.active])

  const listed = chat.threads.filter(
    (item) =>
      (filter === 'all' || (filter === 'unread' ? item.unread > 0 : kindOf(item) === filter)) &&
      `${threadName(item)} ${item.lastMessage ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()),
  )
  const count = (f: Filter) => chat.threads.filter((item) => (f === 'unread' ? item.unread > 0 : kindOf(item) === f)).length
  const readOnly = active?.kind === 'PROJECT'
  const composing = chat.editing ?? chat.reply
  const jump = (id: string) => document.getElementById(`live-message-${id}`)?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    atBottom.current = true
    void chat.send()
  }
  const closeSearch = () => {
    setSearchOpen(false)
    setSearchQuery('')
    chat.clearResults()
  }
  const subtitle = !active ? '' : chat.typing ? l.typing : active.kind === 'DIRECT' ? roleLabel(active.peerRole) : active.kind === 'PROJECT' ? l.project : `${chat.members.length || ''} ${l.members}`.trim()

  return (
    <div className="page live-workshop-messages">
      <PageHeader title={t('messages.title')} subtitle={t('messages.subtitle')} search={{ value: query, onChange: setQuery }} />
      <StarredMessages chat={chat} />
      <div className="page-toolbar">
        <FilterChips
          label={t('messages.title')}
          value={filter}
          onChange={setFilter}
          options={[
            { id: 'all', label: t('messages.all') },
            { id: 'unread', label: l.unread, count: count('unread') || undefined },
            { id: 'student', label: t('messages.kinds.student') },
            { id: 'group', label: t('messages.kinds.group') },
            { id: 'supervisor', label: `${t('messages.kinds.supervisor')} / ${l.staff}` },
          ]}
        />
        <button className="btn btn-primary" type="button" onClick={() => setDialog('new')}>
          <MessageSquarePlus size={17} /> {l.newMessage}
        </button>
      </div>

      <div className="messages-layout">
        <section className="panel conversation-list" aria-label={t('messages.title')}>
          <ul>
            {listed.map((item) => (
              <li key={item.id}>
                <button type="button" className={item.id === chat.active ? 'is-active' : ''} style={item.unread > 0 && item.id !== chat.active ? { backgroundColor: '#edf4e9' } : undefined} aria-current={item.id === chat.active ? 'true' : undefined} onClick={() => chat.open(item.id)}>
                  <Avatar name={threadName(item)} />
                  <span className="conversation-text">
                    <strong>
                      {threadName(item)}
                      {item.muted ? <BellOff size={12} className="live-muted-mark" aria-label={l.mute8h} /> : null}
                    </strong>
                    <span>{item.lastMessage || (item.lastActivity ? l.attachment : '')}</span>
                  </span>
                  {item.unread ? <span className="unread-dot">{item.unread}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel thread" aria-label={active ? threadName(active) : t('messages.title')}>
          {active ? (
            <>
              <header className="thread-header">
                <Avatar name={threadName(active)} />
                <div>
                  <strong>{threadName(active)}</strong>
                  <span>
                    {subtitle}
                    {!chat.connected ? <> · <span className="live-reconnecting" role="status">{l.reconnecting}</span></> : null}
                  </span>
                </div>
                {!readOnly ? (
                  <span className="live-thread-tools">
                    <button className="live-icon-btn" type="button" aria-pressed={searchOpen} aria-label={l.search} title={l.search} onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}>
                      <Search size={18} />
                    </button>
                    <ActionMenu
                      label={l.more}
                      triggerClassName="live-icon-btn"
                      trigger={<MoreHorizontal size={18} />}
                      items={[
                        { label: l.pins, icon: <Pin size={15} />, onSelect: () => setDialog('pins') },
                        { label: l.media, icon: <Images size={15} />, onSelect: () => setDialog('media') },
                        { label: l.members, icon: <Users size={15} />, onSelect: () => setDialog('members'), hidden: active.kind !== 'GROUP' },
                        { label: l.rename, icon: <Pencil size={15} />, onSelect: () => setDialog('rename'), hidden: active.kind !== 'GROUP' },
                        ...(active.muted
                          ? [{ label: l.unmute, icon: <Bell size={15} />, onSelect: () => void chat.mute('off') }]
                          : [
                              { label: l.mute8h, icon: <BellOff size={15} />, onSelect: () => void chat.mute('8h') },
                              { label: l.mute1w, icon: <BellOff size={15} />, onSelect: () => void chat.mute('1w') },
                              { label: l.muteForever, icon: <BellOff size={15} />, onSelect: () => void chat.mute('indefinite') },
                            ]),
                        { label: l.leave, icon: <LogOut size={15} />, onSelect: () => void chat.leave(), danger: true, hidden: active.kind !== 'GROUP' },
                      ]}
                    />
                  </span>
                ) : null}
              </header>
              {searchOpen ? (
                <form className="live-thread-search" onSubmit={(event) => { event.preventDefault(); void chat.search(searchQuery) }}>
                  <Search size={15} aria-hidden="true" />
                  <input className="input" type="search" autoFocus value={searchQuery} placeholder={l.searchPlaceholder} aria-label={l.search} onChange={(event) => setSearchQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); closeSearch() } }} />
                  {chat.results ? <small>{chat.results.length} {l.results}</small> : null}
                  <button className="live-icon-btn" type="button" aria-label={l.cancel} onClick={closeSearch}><X size={15} /></button>
                </form>
              ) : null}
              {chat.results ? (
                <ul className="live-search-results">
                  {chat.results.map((result) => (
                    <li key={result.id}><button type="button" onClick={() => jump(result.id)}>{result.body}</button></li>
                  ))}
                  {!chat.results.length ? <li className="empty-note">{l.noResults}</li> : null}
                </ul>
              ) : null}

              <ol className="thread-messages" ref={threadRef} aria-live="polite" onLoadCapture={() => { const box = threadRef.current; if (box && atBottom.current) box.scrollTop = box.scrollHeight }} onScroll={(event) => { const box = event.currentTarget; atBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80 }}>
                {chat.messages.map((message, index) => {
                  const mine = message.senderId === chat.account
                  const previous = chat.messages[index - 1]
                  const quoted = chat.replyTo(message)
                  const seen = chat.seenBy(message)
                  const myReaction = message.reactions.find((r) => r.accountId === chat.account)?.reaction
                  const grouped = Object.entries(message.reactions.reduce<Record<string, number>>((all, r) => ({ ...all, [r.reaction]: (all[r.reaction] ?? 0) + 1 }), {}))
                  const pinned = chat.pins.includes(message.id)
                  return (
                    <li key={message.id} id={`live-message-${message.id}`} className={mine ? 'is-mine' : ''}>
                      {!mine && active.kind !== 'DIRECT' && previous?.senderId !== message.senderId ? <strong className="live-sender">{chat.nameOf(message.senderId)}</strong> : null}
                      <div className={`live-bubble ${message.deletedForEveryone ? 'is-deleted' : ''}`}>
                        {!message.deletedForEveryone && !readOnly ? (
                          <span className="live-bubble-tools">
                            <button type="button" aria-label={l.reply} title={l.reply} onClick={() => { chat.setReply(message); draftRef.current?.focus() }}><Reply size={14} /></button>
                            <button type="button" aria-label={l.forward} title={l.forward} onClick={() => { setForwarding(message); setDialog('forward') }}><Forward size={14} /></button>
                            <ActionMenu
                              label={l.actions}
                              align={mine ? 'end' : 'start'}
                              trigger={<MoreHorizontal size={14} />}
                              header={<ReactionPicker current={myReaction} onPick={(emoji) => void chat.react(message, emoji)} />}
                              items={[
                                { label: l.removeReaction, icon: <X size={15} />, onSelect: () => void chat.react(message, null), hidden: !myReaction },
                                { label: l.copy, icon: <Copy size={15} />, onSelect: () => void chat.copy(message).then((ok) => ok && setToast(l.copied)), hidden: !message.body },
                                { label: message.starred ? 'Unstar' : 'Star', icon: <span>&#9733;</span>, onSelect: () => void chat.toggleStar(message) },
                                { label: pinned ? l.unpin : l.pin, icon: <Pin size={15} />, onSelect: () => void chat.togglePin(message) },
                                { label: l.edit, icon: <Pencil size={15} />, onSelect: () => { chat.startEdit(message); draftRef.current?.focus() }, hidden: !mine || !message.body },
                                { label: l.deleteMe, icon: <Trash2 size={15} />, onSelect: () => void chat.remove(message, false) },
                                { label: l.deleteAll, icon: <Trash2 size={15} />, onSelect: () => void chat.remove(message, true), danger: true, hidden: !mine },
                              ]}
                            />
                          </span>
                        ) : null}
                        {message.forwarded ? <span className="live-forwarded"><Forward size={12} aria-hidden="true" /> {l.forwarded}</span> : null}
                        {message.replyToId ? (
                          <button type="button" className="live-quote" onClick={() => jump(message.replyToId!)}>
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
                                <button key={file.fileId} className="live-file" type="button" onClick={() => void chat.openFile(file.fileId, file.name, file.mimeType)}>
                                  {file.mimeType.startsWith('image/') && chat.fileUrl(file.fileId) ? <img src={chat.fileUrl(file.fileId)} alt="" /> : <FileText size={18} aria-hidden="true" />}
                                  <span>{file.name}</span>
                                </button>
                              ),
                            )
                          : null}
                        {message.deletedForEveryone ? <p className="live-deleted">{l.deleted}</p> : message.body ? <p dir="auto">{message.body}</p> : null}
                        {grouped.length ? (
                          <span className="live-reactions">
                            {grouped.map(([emoji, n]) => <span key={emoji} className={myReaction === emoji ? 'is-mine' : ''}>{emoji}{n > 1 ? ` ${n}` : ''}</span>)}
                          </span>
                        ) : null}
                      </div>
                      <time dateTime={message.createdAt}>
                        {message.starred ? <span aria-label="Starred">&#9733;</span> : null}
                    {pinned ? <Pin size={11} aria-label={l.pin} /> : null}
                        {mine ? `${t('messages.you')} · ` : ''}
                        {message.edited && !message.deletedForEveryone ? `${l.edited} · ` : ''}
                        {formatRelative(message.createdAt)}
                        {mine ? seen.length ? <CheckCheck size={13} className="live-seen" aria-label={`${l.seenBy} ${seen.join(', ')}`} /> : <Check size={12} aria-hidden="true" /> : null}
                      </time>
                      {mine && active.kind !== 'DIRECT' && seen.length ? <small className="live-seen-by">{l.seenBy} {seen.join(', ')}</small> : null}
                    </li>
                  )
                })}
              </ol>

              {readOnly ? (
                <p className="empty-note">{l.readOnly}</p>
              ) : (
                <>
                  {composing ? (
                    <div className="live-compose-context">
                      {chat.editing ? <Pencil size={15} aria-hidden="true" /> : <Reply size={15} aria-hidden="true" />}
                      <span>
                        <strong>{chat.editing ? l.editing : `${l.replying} ${chat.nameOf(chat.reply!.senderId)}`}</strong>
                        <small>{composing.body || composing.attachments[0]?.name}</small>
                      </span>
                      <button className="live-icon-btn" type="button" aria-label={l.cancel} onClick={chat.cancelCompose}><X size={15} /></button>
                    </div>
                  ) : null}
                  {chat.files.map((file, index) => (
                    <div className="live-compose-context" key={`${file.name}-${index}`}>
                      <Paperclip size={15} aria-hidden="true" />
                      <span><strong>{file.name}</strong></span>
                      <button className="live-icon-btn" type="button" aria-label={`${l.remove} ${file.name}`} onClick={() => chat.removeFile(index)}><X size={15} /></button>
                    </div>
                  ))}
                  {chat.voice || chat.recording ? (
                    <div className="live-compose-context">
                      <Mic size={15} aria-hidden="true" />
                      {chat.recording ? <span className="live-recording">{l.recording}</span> : <audio controls src={chat.voice!.url} aria-label={l.voiceNote} />}
                      <button className="live-icon-btn" type="button" aria-label={l.cancelVoice} onClick={chat.cancelVoice}><X size={15} /></button>
                    </div>
                  ) : null}
                  <form className="composer" onSubmit={submit}>
                    <input className="visually-hidden" ref={fileRef} type="file" multiple tabIndex={-1} aria-hidden="true" onChange={(event) => { chat.addFiles(Array.from(event.target.files ?? [])); event.target.value = '' }} />
                    <button className="live-icon-btn" type="button" aria-label={l.attach} title={l.attach} disabled={!!chat.editing} onClick={() => fileRef.current?.click()}><Paperclip size={18} /></button>
                    <input className="input" ref={draftRef} value={chat.draft} onChange={(event) => chat.setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') chat.cancelCompose() }} placeholder={t('messages.placeholder')} aria-label={t('messages.placeholder')} maxLength={4000} />
                    {chat.recording ? (
                      <button className="live-icon-btn live-recording" type="button" aria-label={l.stop} title={l.stop} onClick={chat.stopRecording}><Square size={16} /></button>
                    ) : (
                      <button className="live-icon-btn" type="button" aria-label={l.voice} title={l.voice} disabled={!!chat.editing} onClick={() => void chat.startRecording()}><Mic size={18} /></button>
                    )}
                    <button className="btn btn-primary" type="submit" disabled={!chat.canSend && !(chat.editing && chat.draft.trim())}>
                      <Send size={17} className="flip-rtl" />
                      {chat.editing ? l.save : t('messages.send')}
                    </button>
                  </form>
                </>
              )}
            </>
          ) : (
            <p className="empty-note">{t('messages.select')}</p>
          )}
        </section>
      </div>
      {chat.error ? (
        <p className="live-error" role="alert">
          {chat.error} <button className="btn btn-sm btn-soft" type="button" onClick={() => { chat.setError(''); void chat.reload() }}>{l.retry}</button>
        </p>
      ) : null}
      {toast ? <p className="live-toast" role="status">{toast}</p> : null}

      {dialog === 'new' ? <NewConversation chat={chat} l={l} onClose={() => setDialog(null)} /> : null}
      {dialog === 'members' && active ? <Members chat={chat} l={l} onClose={() => setDialog(null)} /> : null}
      {dialog === 'forward' && forwarding ? (
        <Modal title={l.forward} subtitle={l.forwardText} icon={<Forward size={20} />} onClose={() => setDialog(null)}>
          <ul className="live-pick-list">
            {chat.threads.filter((c) => c.kind !== 'PROJECT').map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => { void chat.forward(forwarding, c.id).then((ok) => ok && setToast(`${l.forwarded}: ${threadName(c)}`)); setDialog(null) }}>
                  <Avatar name={threadName(c)} size="sm" />
                  <span><strong>{threadName(c)}</strong><small>{c.kind === 'DIRECT' ? roleLabel(c.peerRole) : l.group}</small></span>
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      ) : null}
      {dialog === 'pins' && active ? (
        <Modal title={l.pins} subtitle={threadName(active)} icon={<Pin size={20} />} onClose={() => setDialog(null)}>
          <ul className="live-pick-list">
            {chat.messages.filter((m) => chat.pins.includes(m.id)).map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => { setDialog(null); setTimeout(() => jump(m.id), 60) }}>
                  <Pin size={15} aria-hidden="true" />
                  <span><strong>{chat.nameOf(m.senderId)}</strong><small>{m.body || m.attachments.map((f) => f.name).join(', ')}</small></span>
                </button>
              </li>
            ))}
            {!chat.pins.length ? <li className="empty-note">{l.noPins}</li> : null}
          </ul>
        </Modal>
      ) : null}
      {dialog === 'media' && active ? (
        <Modal title={l.media} subtitle={threadName(active)} icon={<Images size={20} />} onClose={() => setDialog(null)}>
          <ul className="live-pick-list">
            {chat.media.map((file) => (
              <li key={`${file.messageId}:${file.fileId}`}>
                <button type="button" onClick={() => void chat.openFile(file.fileId, file.name, file.mime)}>
                  <FileText size={16} aria-hidden="true" />
                  <span><strong>{file.name}</strong><small>{l.preview}</small></span>
                </button>
              </li>
            ))}
            {!chat.media.length ? <li className="empty-note">{l.noMedia}</li> : null}
          </ul>
        </Modal>
      ) : null}
      {dialog === 'rename' && active ? (
        <Modal title={l.rename} subtitle={threadName(active)} icon={<Pencil size={20} />} onClose={() => setDialog(null)}>
          <form className="live-group-form" onSubmit={(event) => { event.preventDefault(); const name = String(new FormData(event.currentTarget).get('name') ?? '').trim(); if (name) void chat.rename(name); setDialog(null) }}>
            <input className="input" name="name" required maxLength={80} defaultValue={active.name} aria-label={l.groupName} />
            <button className="btn btn-primary" type="submit">{l.save}</button>
          </form>
        </Modal>
      ) : null}
      {chat.preview ? (
        <Modal title={chat.preview.name} subtitle={l.preview} icon={<FileText size={20} />} size="lg" onClose={chat.closePreview} footer={<a className="btn btn-soft" href={chat.preview.url} download={chat.preview.name}>{l.download}</a>}>
          <div className="live-preview">
            {chat.preview.mime.startsWith('image/') ? <img src={chat.preview.url} alt={chat.preview.name} /> : chat.preview.mime === 'application/pdf' ? <iframe title={chat.preview.name} src={chat.preview.url} /> : chat.preview.mime.startsWith('audio/') ? <audio controls src={chat.preview.url} /> : <p>{l.noPreview}</p>}
          </div>
        </Modal>
      ) : null}
    </div>
  )
}

function Members({ chat, l, onClose }: { chat: Messaging; l: Labels; onClose: () => void }) {
  const [adding, setAdding] = useState(false)
  const people = usePeopleSearch(chat.searchUsers, adding)
  return (
    <Modal title={l.members} subtitle={threadName(chat.current)} icon={<Users size={20} />} onClose={onClose} footer={adding ? null : <button className="btn btn-soft" type="button" onClick={() => setAdding(true)}><UserPlus size={16} /> {l.addMembers}</button>}>
      <ul className="live-pick-list">
        {chat.members.map((m) => (
          <li key={m.id}>
            <Avatar name={m.fullName} size="sm" />
            <span className="live-member"><strong>{m.fullName}</strong><small>{roleLabel(m.role)}</small></span>
            {m.id !== chat.account ? <button className="live-icon-btn" type="button" aria-label={`${l.remove} ${m.fullName}`} onClick={() => void chat.removeMember(m.id)}><UserMinus size={15} /></button> : null}
          </li>
        ))}
      </ul>
      {adding ? (
        <>
          <input className="input" type="search" autoFocus placeholder={l.searchPeople} aria-label={l.searchPeople} value={people.query} onChange={(event) => people.setQuery(event.target.value)} />
          <ul className="live-pick-list">
            {people.people.filter((p) => !chat.members.some((m) => m.id === p.id)).slice(0, 8).map((p) => (
              <li key={p.id}>
                <button type="button" aria-label={`${l.addMembers}: ${p.fullName}`} onClick={() => void chat.addMember(p.id)}>
                  <Avatar name={p.fullName} size="sm" />
                  <span><strong>{p.fullName}</strong><small>{[roleLabel(p.role), p.accountNumber].filter(Boolean).join(' · ')}</small></span>
                  <UserPlus size={15} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Modal>
  )
}

function NewConversation({ chat, l, onClose }: { chat: Messaging; l: Labels; onClose: () => void }) {
  const { language } = useI18n()
  const people = usePeopleSearch(chat.searchUsers, true)
  const [selected, setSelected] = useState<string[]>([])
  const [groupName, setGroupName] = useState('')
  return (
    <Modal title={l.newMessage} subtitle={l.newText} icon={<MessageSquarePlus size={20} />} onClose={onClose}>
      <input className="input" type="search" placeholder={l.searchPeople} aria-label={l.searchPeople} value={people.query} onChange={(event) => people.setQuery(event.target.value)} />
      <FilterChips label={l.searchPeople} value={people.filter} onChange={people.setFilter} options={PEOPLE_FILTERS.map((id) => ({ id, label: PEOPLE_FILTER_LABELS[id][language === 'ar' ? 'ar' : 'en'] }))} />
      <ul className="live-pick-list">
        {people.people.map((p) => (
          <li key={p.id}>
            <button type="button" aria-label={`${l.message} ${p.fullName}`} onClick={() => void chat.openUser(p).then((ok) => ok && onClose())}>
              <Avatar name={p.fullName} size="sm" />
              <span><strong>{p.fullName}</strong><small>{[roleLabel(p.role), p.accountNumber].filter(Boolean).join(' · ')}</small></span>
            </button>
            <input type="checkbox" aria-label={`${l.createGroup}: ${p.fullName}`} checked={selected.includes(p.id)} onChange={() => setSelected((list) => (list.includes(p.id) ? list.filter((id) => id !== p.id) : [...list, p.id]))} />
          </li>
        ))}
        {!people.people.length ? <li className="empty-note">{l.noPeople}</li> : null}
      </ul>
      {selected.length ? (
        <form className="live-group-form" onSubmit={(event) => { event.preventDefault(); void chat.createGroup(groupName, selected).then((ok) => ok && onClose()) }}>
          <input className="input" value={groupName} required maxLength={80} placeholder={l.groupName} aria-label={l.groupName} onChange={(event) => setGroupName(event.target.value)} />
          <button className="btn btn-primary" type="submit" disabled={!groupName.trim()}><Users size={16} /> {l.createGroup} ({selected.length})</button>
        </form>
      ) : null}
    </Modal>
  )
}
