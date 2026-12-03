import { webClient, apiMode } from '../../../../shared/auth/web-session'
import { useSearchParams } from 'react-router-dom'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Send } from 'lucide-react'
import { Avatar } from '../components/Avatar'
import { FilterChips } from '../components/FilterChips'
import { PageHeader } from '../components/PageHeader'
import type { Conversation, ConversationKind } from '../data/messages'
import { useI18n } from '../i18n/i18nContext'
import { useWorkshop } from '../state/workshopContext'

type Filter = ConversationKind | 'all'
const kinds: ConversationKind[] = ['student', 'group', 'supervisor']

export function MessagesPage() {
  const { t, formatRelative } = useI18n()
  const { conversations: localConversations, sendMessage, openConversation } = useWorkshop()
  const real = apiMode(import.meta.env)
  const [params] = useSearchParams()
  const [live, setLive] = useState<Conversation[]>([]), [error, setError] = useState('')
  const conversations = real ? live : localConversations
  const [filter, setFilter] = useState<Filter>('all')
  const [activeId, setActiveId] = useState(params.get('chat') ?? conversations[0]?.id ?? '')
  const [draft, setDraft] = useState(params.get('draft') ?? '')
  const threadRef = useRef<HTMLOListElement>(null)

  const listed = conversations.filter((item) => filter === 'all' || item.kind === filter)
  const active = conversations.find((item) => item.id === activeId)

  useEffect(() => {
    if (!real) { if (activeId) openConversation(activeId); return }
    let alive = true
    const refresh = async () => {
      try {
        const client = webClient(import.meta.env)
        const rows = await client.authorizedRequest<{ id: string; peerName: string; peerRole: string; unread: number; lastMessage: string | null }[]>('/messages')
        const messages = activeId ? await client.authorizedRequest<{ id: string; body: string; mine: boolean; createdAt: string }[]>(`/messages/${activeId}`) : []
        if (activeId && rows.some(row => row.id === activeId && row.unread > 0)) window.dispatchEvent(new Event('labassist:messages-read'))
        if (alive) { setLive(rows.map(row => ({ id: row.id, kind: row.peerRole === 'STUDENT' ? 'student' : 'supervisor', name: row.peerName, detail: row.peerRole, unread: row.id === activeId ? 0 : row.unread, messages: row.id === activeId ? messages.map(m => ({ id: m.id, text: m.body, fromMe: m.mine, at: m.createdAt })) : row.lastMessage ? [{ id: 'last', text: row.lastMessage, fromMe: false, at: new Date().toISOString() }] : [] }))); setError('') }
      } catch { if (alive) setError('Could not load messages. Please retry.') }
    }
    void refresh(); const timer = window.setInterval(() => void refresh(), 15000)
    return () => { alive = false; window.clearInterval(timer) }
  }, [activeId, openConversation, real])

  useEffect(() => {
    threadRef.current?.lastElementChild?.scrollIntoView({ block: 'end' })
  }, [active?.messages.length, activeId])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!active || !draft.trim()) return
    if (!real) { sendMessage(active.id, draft.trim()); setDraft(''); return }
    const text = draft.trim(); const client = webClient(import.meta.env)
    void client.authorizedRequest<{ id: string }>('/messages/request-id').then(request => client.authorizedRequest(`/messages/${active.id}`, 'POST', { requestId: request.id, body: text })).then(() => { setDraft(''); return client.authorizedRequest<{ id: string; body: string; mine: boolean; createdAt: string }[]>(`/messages/${active.id}`) }).then(messages => setLive(rows => rows.map(row => row.id === active.id ? { ...row, messages: messages.map(m => ({ id: m.id, text: m.body, fromMe: m.mine, at: m.createdAt })) } : row))).catch(() => setError('Could not send message. Please retry.'))
  }

  return (
    <div className="page">
      <PageHeader title={t('messages.title')} subtitle={t('messages.subtitle')} />
      {error && <p role="alert">{error}</p>}
      <div className="page-toolbar">
        <FilterChips
          label={t('messages.title')}
          value={filter}
          onChange={setFilter}
          options={[
            { id: 'all', label: t('messages.all') },
            ...kinds.map((kind) => ({ id: kind, label: t(`messages.kinds.${kind}`) })),
          ]}
        />
      </div>

      <div className="messages-layout">
        <section className="panel conversation-list" aria-label={t('messages.title')}>
          <ul>
            {listed.map((item) => {
              const last = item.messages[item.messages.length - 1]
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    className={item.id === activeId ? 'is-active' : ''}
                    style={item.unread > 0 && item.id !== activeId ? { backgroundColor: '#edf4e9' } : undefined}
                    aria-current={item.id === activeId ? 'true' : undefined}
                    onClick={() => setActiveId(item.id)}
                  >
                    <Avatar name={item.name} />
                    <span className="conversation-text">
                      <strong>{item.name}</strong>
                      <span>{last?.text}</span>
                    </span>
                    {item.unread ? <span className="unread-dot">{item.unread}</span> : null}
                  </button>
                </li>
              )
            })}
          </ul>
        </section>

        <section className="panel thread" aria-label={active?.name ?? t('messages.title')}>
          {active ? (
            <>
              <header className="thread-header">
                <Avatar name={active.name} />
                <div>
                  <strong>{active.name}</strong>
                  <span>
                    {t(`messages.kinds.${active.kind}`)} · {active.detail}
                  </span>
                </div>
              </header>
              <ol className="thread-messages" ref={threadRef}>
                {active.messages.map((message) => (
                  <li key={message.id} className={message.fromMe ? 'is-mine' : ''}>
                    <p>{message.text}</p>
                    <time dateTime={message.at}>
                      {message.fromMe ? `${t('messages.you')} · ` : ''}
                      {formatRelative(message.at)}
                    </time>
                  </li>
                ))}
              </ol>
              <form className="composer" onSubmit={submit}>
                <input
                  className="input"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder={t('messages.placeholder')}
                  aria-label={t('messages.placeholder')}
                  maxLength={500}
                />
                <button className="btn btn-primary" type="submit" disabled={!draft.trim()}>
                  <Send size={17} className="flip-rtl" />
                  {t('messages.send')}
                </button>
              </form>
            </>
          ) : (
            <p className="empty-note">{t('messages.select')}</p>
          )}
        </section>
      </div>
    </div>
  )
}
