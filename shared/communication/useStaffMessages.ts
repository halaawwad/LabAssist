import { useCallback, useEffect, useRef, useState } from "react";
import type { SessionClient } from "../auth/session-client";
type Message = { id: string; senderId: string; body: string; at: string; sequence: string };
export function useStaffMessages(client: SessionClient | null, peerId: string, active: boolean) {
  const accountId = client?.account?.id;
  const owner = useRef(accountId);
  const [messages, setMessages] = useState<(Message & { to: string })[]>([]),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  const sequence = useRef(0),
    busy = useRef(false),
    retry = useRef<{ peer: string; body: string; key: string } | undefined>(undefined);
  const reload = useCallback(async () => {
    if (!client || !active || !peerId) return;
    const version = ++sequence.current;
    try {
      const rows = await client.authorizedRequest<Message[]>(`/staff-messages/${peerId}`);
      if (version === sequence.current) {
        setMessages((old) => [
          ...old.filter((m) => m.to !== peerId),
          ...rows.map((m) => ({ ...m, to: peerId })),
        ]);
        setError("");
      }
    } catch {
      if (version === sequence.current) setError("Could not load messages. Retry.");
    }
  }, [client, active, peerId, accountId]);
  useEffect(() => {
    if (owner.current !== accountId) {
      owner.current = accountId;
      setMessages([]);
      retry.current = undefined;
      setError("");
    }
    void reload();
    const poll = client && active ? setInterval(() => void reload(), 10000) : undefined;
    return () => {
      ++sequence.current;
      if (poll) clearInterval(poll);
    };
  }, [reload, client, active]);
  async function send(body: string) {
    if (!client || !active || !peerId || busy.current || !body.trim()) return false;
    busy.current = true;
    setSaving(true);
    if (retry.current?.peer !== peerId || retry.current.body !== body)
      retry.current = { peer: peerId, body, key: crypto.randomUUID() };
    try {
      await client.authorizedRequest(`/staff-messages/${peerId}`, "POST", {
        body,
        requestKey: retry.current.key,
      });
      retry.current = undefined;
      await reload();
      return true;
    } catch {
      setError("Could not send the message. Your text is preserved; retry.");
      return false;
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  return { messages: owner.current === accountId ? messages : [], error, saving, reload, send };
}
