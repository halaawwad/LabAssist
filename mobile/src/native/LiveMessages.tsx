import { notificationsChanged } from "@/features/shared/notificationInbox";
import { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { ConversationComposer, ConversationComposerRow, ConversationHeader, ConversationInboxRow, ConversationText } from "@/components/ConversationUI";
import { MessageBubble } from "@/components/MessageBubble";
import { MobileInput } from "@/components/MobileInput";
import { AppText, Button } from "@/components";
import { Panel, useCopy } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";

type Thread = { id: string; peerName: string; peerRole: string; lastMessage: string | null; unread: number };
type Message = { id: string; body: string; mine: boolean; createdAt: string };
export function LiveMessages({ onConversationChange }: { onConversationChange?: (open: boolean) => void }) {
  const t = useCopy();
  const params = useLocalSearchParams<{ chat?: string; draft?: string }>();
  const [threads, setThreads] = useState<Thread[]>([]), [active, setActive] = useState(params.chat ?? ""), [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState(params.draft ?? ""), [loading, setLoading] = useState(true), [error, setError] = useState(false), [sending, setSending] = useState(false);
  const request = useRef<{ id: string; text: string } | null>(null);
  const reload = useCallback(async () => {
    try {
      const rows = await authClient.authorizedRequest<Thread[]>("/messages");
      const history = active ? await authClient.authorizedRequest<Message[]>(`/messages/${active}`) : [];
      if (active && rows.some(row => row.id === active && row.unread > 0)) notificationsChanged();
      setThreads(rows.map(row => row.id === active ? { ...row, unread: 0 } : row)); setMessages(history); setError(false);
    } catch { setError(true); } finally { setLoading(false); }
  }, [active]);
  useEffect(() => { const timer = setTimeout(() => void reload(), 0); const poll = setInterval(() => void reload(), 10000); return () => { clearTimeout(timer); clearInterval(poll); }; }, [reload]);
  useEffect(() => { onConversationChange?.(!!active); }, [active, onConversationChange]);
  const send = async () => {
    if (!active || !draft.trim() || sending) return;
    setSending(true); setError(false);
    try {
      const text = draft.trim();
      if (!request.current || request.current.text !== text) { const id = await authClient.authorizedRequest<{ id: string }>("/messages/request-id"); request.current = { id: id.id, text }; }
      await authClient.authorizedRequest(`/messages/${active}`, "POST", { requestId: request.current.id, body: text });
      request.current = null; setDraft(""); await reload();
    } catch { setError(true); } finally { setSending(false); }
  };
  return <View style={{ flex: 1, backgroundColor: "#fff", padding: 12 }}>
    {error && <Panel><AppText accessibilityRole="alert">{t("Could not update messages.", "تعذر تحديث الرسائل.")}</AppText><Button title={t("Retry", "إعادة المحاولة")} onPress={() => void reload()} /></Panel>}
    {loading && <AppText>{t("Loading…", "جارٍ التحميل…")}</AppText>}
    {!active ? <ScrollView>{threads.map(row => <ConversationInboxRow key={row.id} name={row.peerName} avatar={<View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: "#dfe9d8", alignItems: "center", justifyContent: "center" }}><AppText>{row.peerName.slice(0, 1)}</AppText></View>} preview={row.lastMessage ?? ""} unread={row.unread} onPress={() => { setActive(row.id); setDraft(""); request.current = null; }} />)}{!loading && !threads.length && <AppText>{t("No conversations yet.", "لا توجد محادثات بعد.")}</AppText>}</ScrollView> : <>
      <ConversationHeader><Button title={t("Back", "رجوع")} variant="ghost" onPress={() => { setActive(""); setDraft(""); request.current = null; }} /><AppText weight="bold">{threads.find(row => row.id === active)?.peerName ?? t("Conversation", "محادثة")}</AppText></ConversationHeader>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 8, padding: 12 }}>{messages.map(message => <MessageBubble key={message.id} style={{ alignSelf: message.mine ? "flex-end" : "flex-start", backgroundColor: message.mine ? "#dcead3" : "#f2f4ef" }}><ConversationText>{message.body}</ConversationText><AppText variant="caption">{new Date(message.createdAt).toLocaleString()}</AppText></MessageBubble>)}</ScrollView>
      <ConversationComposer><ConversationComposerRow><MobileInput accessibilityLabel={t("Message", "الرسالة")} value={draft} onChangeText={value => { setDraft(value); if (request.current?.text !== value.trim()) request.current = null; }} multiline style={{ flex: 1 }} /><Button title={t("Send", "إرسال")} disabled={sending || !draft.trim()} onPress={() => void send()} /></ConversationComposerRow></ConversationComposer>
    </>}
  </View>;
}
