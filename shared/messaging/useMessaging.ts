import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MessagingRealtime } from './realtime';
import type {
  CommunicationConversation as Thread,
  CommunicationMediaFile,
  CommunicationMuteDuration,
  CommunicationUser as User,
  DirectMessagePreview as Message,
} from '../contracts/communication';

/** The authenticated client each portal already uses (SessionClient or the mobile auth client). */
export type MessagingClient = {
  authorizedRequest<T>(path: string, method?: string, body?: unknown): Promise<T>;
  getCurrentAccount(): Promise<{ id: string } | null>;
  getAccessToken(): Promise<string | null>;
  refreshAccess?(): Promise<unknown>;
};
export type MessagingMember = { id: string; fullName: string; role: string; accountNumber?: string | null };
export type MessagingPreview = { url: string; mime: string; name: string };
export type MessagingVoice = { file: File; url: string; durationMs: number };
export type { Thread as MessagingThread, Message as MessagingMessage, User as MessagingUser };

export const MAX_ATTACHMENTS = 10;
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const section = (kind: Thread['kind']) => (kind === 'DIRECT' ? 'direct' : kind === 'GROUP' ? 'groups' : 'projects');
export const threadName = (thread: Pick<Thread, 'peerName' | 'name'> | undefined) => thread?.peerName || thread?.name || 'Conversation';
export const initialsOf = (name: string) =>
  name.replace(/^Dr\.?\s+/i, '').trim().split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toUpperCase() || '?';
export const roleLabel = (role: string | null | undefined) =>
  role === 'WORKSHOP_MANAGER' ? 'Workshop Manager' : role === 'DEPARTMENT_HEAD' ? 'Department Head' : role === 'SUPERVISOR' ? 'Supervisor' : role === 'STUDENT' ? 'Student' : role || '';
export const formatTime = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { timeZone: 'Asia/Hebron', hour: '2-digit', minute: '2-digit' });

/**
 * All Sprint 5 messaging behaviour without any presentation: conversations, history, realtime sync,
 * typing, read receipts, replies, edits, forwards, deletes, reactions, pins, mute, search, groups,
 * attachments, previews and voice notes. Each portal renders its original design on top of it.
 */
export function useMessaging({ client, base, initialConversation = '', initialDraft = '', enabled = true }: {
  client: MessagingClient;
  base: string;
  initialConversation?: string;
  initialDraft?: string;
  enabled?: boolean;
}) {
  const apiBase = base.replace(/\/$/, '');
  const [threads, setThreads] = useState<Thread[]>([]);
  const [active, setActiveState] = useState(initialConversation);
  const [messages, setMessages] = useState<Message[]>([]);
  const [account, setAccount] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [connected, setConnected] = useState(true);
  const [typing, setTyping] = useState(false);
  const [members, setMembers] = useState<MessagingMember[]>([]);
  const [starredMessages, setStarredMessages] = useState<{ id: string; conversationId: string; senderId: string; createdAt: string; body: string | null }[]>([]);
  const [pins, setPins] = useState<string[]>([]);
  const [media, setMedia] = useState<CommunicationMediaFile[]>([]);
  const [results, setResults] = useState<{ id: string; body: string }[] | null>(null);
  const [draft, setDraftState] = useState(initialDraft);
  const [reply, setReplyState] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [voice, setVoice] = useState<MessagingVoice | null>(null);
  const [recording, setRecording] = useState(false);
  const [sending, setSending] = useState(false);
  const [preview, setPreview] = useState<MessagingPreview | null>(null);
  const [fileUrls, setFileUrls] = useState<Record<string, string>>({});
  const realtime = useRef<MessagingRealtime | null>(null);
  const reloadRef = useRef<() => Promise<void>>(async () => {});
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const recordEpoch = useRef(0);
  const requested = useRef(new Set<string>());
  const pending = useRef<{ id: string; key: string } | null>(null);
  const current = threads.find((thread) => thread.id === active);

  const load = useCallback(async () => {
    if (!enabled) return;
    try {
      await client.authorizedRequest('/communication/self', 'POST');
      const [rows, me] = await Promise.all([
        client.authorizedRequest<Thread[]>('/communication/conversations'),
        client.getCurrentAccount(),
      ]);
      const selected = rows.find((row) => row.id === active);
      let history: Message[] = [];
      if (selected) {
        history = await client.authorizedRequest<Message[]>(`/communication/${section(selected.kind)}/${active}/messages`);
        if (history.length && selected.unread > 0) {
          await client.authorizedRequest(`/communication/conversations/${active}/read`, 'POST', { messageId: history[0]!.id });
          if (typeof window !== 'undefined') window.dispatchEvent(new Event('labassist:messages-read'));
        }
        if (selected.kind !== 'PROJECT') {
          const [list, pinned] = await Promise.all([
            client.authorizedRequest<CommunicationMediaFile[]>(`/communication/conversations/${active}/files`),
            client.authorizedRequest<{ messageId: string }[]>(`/communication/conversations/${active}/pins`),
          ]);
          setMedia(list);
          setPins(pinned.map((pin) => pin.messageId));
        }
      }
      setStarredMessages(await client.authorizedRequest('/communication/starred-messages'));
      setAccount(me?.id ?? '');
      setThreads(rows.filter((row) => row.kind !== 'PROJECT' || row.id === active).map((row) => (row.id === active ? { ...row, unread: 0 } : row)));
      setMessages([...history].reverse());
      setError('');
    } catch {
      setError('Unable to load messages. Please retry.');
    } finally {
      setLoading(false);
    }
  }, [active, client, enabled]);
  useEffect(() => { reloadRef.current = load; }, [load]);
  useEffect(() => {
    if (!enabled) return;
    const first = setTimeout(() => void load(), 0);
    const timer = setInterval(() => void load(), 15000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [load, enabled]);
  useEffect(() => {
    if (!enabled) return;
    const transport = new MessagingRealtime(apiBase, client as ConstructorParameters<typeof MessagingRealtime>[1], (event) => {
      if (event.type === 'state') { setConnected(event.connected); if (event.connected) void reloadRef.current(); }
      else if (event.type === 'change') void reloadRef.current();
      else if (event.type === 'typing') setTyping(event.active);
    });
    realtime.current = transport;
    transport.start();
    return () => { realtime.current = null; transport.stop(); };
  }, [apiBase, client, enabled]);
  useEffect(() => {
    if (!active) return;
    const connection = realtime.current;
    connection?.subscribe(active);
    return () => {
      if (typingTimer.current) clearTimeout(typingTimer.current);
      connection?.typing(active, false);
      connection?.unsubscribe(active);
    };
  }, [active]);
  const loadMembers = useCallback(async () => {
    try { setMembers(await client.authorizedRequest<MessagingMember[]>(`/communication/groups/${active}/members`)); }
    catch { setError('Unable to load group members.'); }
  }, [active, client]);
  useEffect(() => {
    let live = true;
    if (current?.kind === 'GROUP') {
      void client.authorizedRequest<MessagingMember[]>(`/communication/groups/${active}/members`).then((rows) => { if (live) setMembers(rows); }).catch(() => {});
    } else {
      const timer = setTimeout(() => { if (live) setMembers([]); }, 0);
      return () => { live = false; clearTimeout(timer); };
    }
    return () => { live = false; };
  }, [active, current?.kind, client]);
  useEffect(() => () => { recordEpoch.current++; stream.current?.getTracks().forEach((track) => track.stop()); }, []);
  useEffect(() => () => { if (voice) URL.revokeObjectURL(voice.url); }, [voice]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);
  useEffect(() => () => { Object.values(fileUrls).forEach((url) => URL.revokeObjectURL(url)); }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = useCallback((id: string) => {
    recordEpoch.current++;
    if (recorder.current?.state === 'recording') recorder.current.stop();
    stream.current?.getTracks().forEach((track) => track.stop());
    requested.current.clear();
    setActiveState(id);
    setRecording(false); setFiles([]); setVoice(null); setReplyState(null); setEditing(null); setTyping(false);
    setPins([]); setMedia([]); setResults(null); setPreview(null); setFileUrls({}); setDraftState('');
    setThreads((rows) => rows.map((row) => (row.id === id ? { ...row, unread: 0 } : row)));
  }, []);
  const perform = useCallback(async (action: () => Promise<unknown>, failure = 'Unable to complete the action. Please retry.') => {
    try { setError(''); await action(); await load(); return true; }
    catch { setError(failure); return false; }
  }, [load]);
  const requestId = () => client.authorizedRequest<{ id: string }>('/communication/request-id');

  const setDraft = (value: string) => {
    setDraftState(value);
    if (!active) return;
    realtime.current?.typing(active, true);
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => realtime.current?.typing(active, false), 1200);
  };
  const setReply = (message: Message | null) => { setEditing(null); setReplyState(message); };
  const startEdit = (message: Message) => { setReplyState(null); setEditing(message); setDraftState(message.body ?? ''); };
  const cancelCompose = () => { setReplyState(null); if (editing) setDraftState(''); setEditing(null); };
  const addFiles = (list: File[]) => {
    const next = [...files, ...list];
    if (next.length > MAX_ATTACHMENTS) { setError(`Attach up to ${MAX_ATTACHMENTS} files at a time.`); return false; }
    if (list.some((file) => file.size > MAX_ATTACHMENT_BYTES)) { setError('Each file must be 25 MB or smaller.'); return false; }
    setError(''); setFiles(next); pending.current = null; return true;
  };
  const removeFile = (index: number) => { setFiles((list) => list.filter((_, i) => i !== index)); pending.current = null; };

  const startRecording = async () => {
    try {
      const epoch = recordEpoch.current;
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (epoch !== recordEpoch.current) { media.getTracks().forEach((track) => track.stop()); return; }
      stream.current = media;
      const instance = new MediaRecorder(media);
      recorder.current = instance;
      const chunks: BlobPart[] = [], started = Date.now();
      instance.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      instance.onstop = () => {
        media.getTracks().forEach((track) => track.stop());
        if (stream.current === media) stream.current = null;
        if (epoch !== recordEpoch.current) return;
        setRecording(false);
        if (!chunks.length) return;
        const mime = instance.mimeType.split(';')[0] || 'audio/webm';
        const ext = mime === 'audio/ogg' ? 'ogg' : mime === 'audio/mp4' ? 'm4a' : 'weba';
        const file = new File(chunks, `voice.${ext}`, { type: mime });
        pending.current = null;
        setVoice({ file, url: URL.createObjectURL(file), durationMs: Math.min(Date.now() - started, 86_400_000) });
      };
      setVoice(null); instance.start(); setRecording(true);
    } catch { setError('Microphone unavailable or permission denied.'); }
  };
  const stopRecording = () => { if (recorder.current?.state === 'recording') recorder.current.stop(); };
  const cancelVoice = () => {
    if (recorder.current?.state === 'recording') { recordEpoch.current++; recorder.current.stop(); setRecording(false); }
    setVoice(null); pending.current = null;
  };

  const upload = async (file: File, token: string) => {
    const data = new FormData();
    data.append('file', file);
    const response = await fetch(`${apiBase}/communication/conversations/${active}/files`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: data });
    if (!response.ok) throw Error('upload');
    return ((await response.json()) as { id: string }).id;
  };
  const canSend = !!current && current.kind !== 'PROJECT' && !sending && !recording && (!!draft.trim() || files.length > 0 || !!voice);
  const send = async () => {
    if (!current || current.kind === 'PROJECT' || sending || recording) return false;
    if (editing) {
      if (!draft.trim()) return false;
      const target = editing;
      setSending(true);
      const ok = await perform(() => client.authorizedRequest(`/communication/conversations/${active}/messages/${target.id}`, 'PATCH', { body: draft.trim() }), 'Unable to edit this message.');
      if (ok) { setEditing(null); setDraftState(''); }
      setSending(false);
      return ok;
    }
    const attachments = [...files, ...(voice ? [voice.file] : [])];
    if (!draft.trim() && !attachments.length) return false;
    if (attachments.length && reply) { setError('Send the reply and attachments separately.'); return false; }
    setSending(true);
    try {
      const key = `${active}|${draft}|${attachments.map((file) => `${file.name}:${file.size}`).join(',')}|${reply?.id ?? ''}`;
      const id = pending.current?.key === key ? pending.current.id : (await requestId()).id;
      pending.current = { id, key };
      if (attachments.length) {
        const token = await client.getAccessToken();
        if (!token) throw Error('session');
        const ids: string[] = [];
        for (const file of attachments) ids.push(await upload(file, token));
        await client.authorizedRequest(`/communication/conversations/${active}/files/messages`, 'POST', {
          requestId: id, files: ids, body: draft,
          ...(voice ? { voiceFileId: ids[ids.length - 1], durationMs: voice.durationMs } : {}),
        });
      } else if (reply) {
        await client.authorizedRequest(`/communication/conversations/${active}/replies`, 'POST', { requestId: id, body: draft, replyToId: reply.id });
      } else {
        await client.authorizedRequest(`/communication/${section(current.kind)}/${active}/messages`, 'POST', { requestId: id, body: draft });
      }
      pending.current = null;
      setDraftState(''); setFiles([]); setVoice(null); setReplyState(null);
      if (typingTimer.current) clearTimeout(typingTimer.current);
      realtime.current?.typing(active, false);
      await load();
      return true;
    } catch {
      setError('Unable to send. Your message is preserved; please try again.');
      return false;
    } finally { setSending(false); }
  };

  const forward = (message: Message, destination: string) =>
    perform(async () => {
      const id = await requestId();
      await client.authorizedRequest(`/communication/conversations/${destination}/forwards`, 'POST', { requestId: id.id, sourceMessageId: message.id });
    }, 'Unable to forward this message.');
  const remove = (message: Message, everyone: boolean) =>
    perform(() => client.authorizedRequest(`/communication/conversations/${active}/messages/${message.id}${everyone ? '/everyone' : ''}`, 'DELETE'));
  const react = (message: Message, reaction: string | null) =>
    perform(() => client.authorizedRequest(`/communication/conversations/${active}/messages/${message.id}/reaction`, reaction ? 'PUT' : 'DELETE', reaction ? { reaction } : undefined));
  const togglePin = (message: Message) => {
    const pinned = pins.includes(message.id);
    setPins((list) => (pinned ? list.filter((id) => id !== message.id) : [...list, message.id]));
    return perform(() => client.authorizedRequest(`/communication/conversations/${active}/messages/${message.id}/pin`, pinned ? 'DELETE' : 'PUT'));
  };
  const toggleStar = (message: Message) => perform(() => client.authorizedRequest(`/communication/conversations/${active}/messages/${message.id}/star`, message.starred ? 'DELETE' : 'PUT'), 'Unable to update the star. Please retry.');
  const copy = async (message: Message) => {
    try { await navigator.clipboard.writeText(message.body ?? ''); return true; }
    catch { setError('Unable to copy this message.'); return false; }
  };
  const mute = (duration: CommunicationMuteDuration) =>
    perform(() => client.authorizedRequest(`/communication/conversations/${active}/mute`, 'PUT', { duration }));
  const search = async (query: string) => {
    if (!query.trim()) { setResults(null); return; }
    try { setResults(await client.authorizedRequest(`/communication/conversations/${active}/search?q=${encodeURIComponent(query.trim())}`)); }
    catch { setError('Unable to search messages.'); }
  };
  const clearResults = () => setResults(null);

  const searchUsers = (query: string, filter: string) =>
    client.authorizedRequest<User[]>(`/communication/users?filter=${encodeURIComponent(filter)}&q=${encodeURIComponent(query)}`);
  const openUser = (user: Pick<User, 'id'>) =>
    perform(async () => { const thread = await client.authorizedRequest<{ id: string }>('/communication/direct', 'POST', { peerId: user.id }); open(thread.id); }, 'Unable to open this conversation.');
  const createGroup = (name: string, memberIds: string[]) =>
    perform(async () => {
      if (!name.trim()) throw Error('name');
      const thread = await client.authorizedRequest<{ id: string }>('/communication/groups', 'POST', { name: name.trim(), members: memberIds });
      open(thread.id);
    }, 'Unable to create the group.');
  const rename = (name: string) => perform(() => client.authorizedRequest(`/communication/groups/${active}`, 'PATCH', { name: name.trim() }));
  const addMember = (accountId: string) => perform(async () => { await client.authorizedRequest(`/communication/groups/${active}/members`, 'POST', { accountId }); await loadMembers(); });
  const removeMember = (accountId: string) => perform(async () => { await client.authorizedRequest(`/communication/groups/${active}/members/${accountId}`, 'DELETE'); await loadMembers(); });
  const leave = () => perform(async () => { await client.authorizedRequest(`/communication/groups/${active}/leave`, 'POST'); open(''); });

  const fetchFile = async (fileId: string) => {
    const token = await client.getAccessToken();
    if (!token) throw Error('session');
    const response = await fetch(`${apiBase}/communication/conversations/${active}/files/${fileId}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw Error('file');
    return URL.createObjectURL(await response.blob());
  };
  const openFile = async (fileId: string, name: string, mime: string) => {
    try { setPreview({ url: await fetchFile(fileId), name, mime }); }
    catch { setError('Unable to open this file.'); }
  };
  /** Loads an inline image or voice note once and returns its local URL when ready. */
  const fileUrl = (fileId: string) => {
    if (fileUrls[fileId]) return fileUrls[fileId];
    if (!requested.current.has(fileId) && active) {
      requested.current.add(fileId);
      void fetchFile(fileId).then((url) => setFileUrls((map) => ({ ...map, [fileId]: url }))).catch(() => requested.current.delete(fileId));
    }
    return undefined;
  };

  const nameOf = useCallback((id: string) => {
    if (id === account) return 'You';
    return members.find((member) => member.id === id)?.fullName || (id === current?.peerId ? current?.peerName : null) || 'Member';
  }, [account, members, current?.peerId, current?.peerName]);
  const seenBy = (message: Message) => message.readByAccountIds.filter((id) => id !== account).map(nameOf);
  const replyTo = (message: Message) => (message.replyToId ? messages.find((item) => item.id === message.replyToId) ?? null : null);
  const totals = useMemo(() => ({
    unread: threads.filter((thread) => thread.unread > 0).length,
    individual: threads.filter((thread) => thread.kind === 'DIRECT').length,
    groups: threads.filter((thread) => thread.kind !== 'DIRECT').length,
  }), [threads]);

  return {
    threads, active, open, current, messages, account, loading, error, setError, connected, typing, reload: load, totals,
    members, loadMembers, rename, addMember, removeMember, leave, searchUsers, openUser, createGroup,
    draft, setDraft, reply, setReply, editing, startEdit, cancelCompose, files, addFiles, removeFile,
    voice, recording, startRecording, stopRecording, cancelVoice, sending, canSend, send,
    forward, remove, react, togglePin, pins, toggleStar, starredMessages, copy, mute, search, results, clearResults,
    media, openFile, preview, closePreview: () => setPreview(null), fileUrl, nameOf, seenBy, replyTo,
    readOnly: current?.kind === 'PROJECT',
  };
}
export type Messaging = ReturnType<typeof useMessaging>;
