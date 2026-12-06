import { useEffect, useState } from "react";
import { apiMode, webClient } from "./web-session";
import { MessagingRealtime } from "../messaging/realtime";

export function useUnreadMessages(env: Parameters<typeof apiMode>[0]) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!apiMode(env)) return;
    let alive = true, revision = 0;
    const client = webClient(env);
    const refresh = () => {
      const request = ++revision;
      void client.authorizedRequest<{ kind: string; unread: number }[]>("/communication/conversations")
        .then(rows => { if (alive && request === revision) setCount(rows.filter(row => row.kind !== 'PROJECT').reduce((sum, row) => sum + row.unread, 0)); })
        .catch(() => undefined);
    };
    const base = String(env['VITE_API_URL'] || (env.DEV ? 'http://127.0.0.1:3100/v1' : ''));
    const realtime = new MessagingRealtime(base, client, event => { if (event.type === 'change' || (event.type === 'state' && event.connected)) refresh(); });
    refresh(); realtime.start();
    const timer = window.setInterval(refresh, 10000);
    window.addEventListener("labassist:messages-read", refresh);
    window.addEventListener("focus", refresh);
    return () => { alive = false; realtime.stop(); window.clearInterval(timer); window.removeEventListener("labassist:messages-read", refresh); window.removeEventListener("focus", refresh); };
  }, [env]);
  return count;
}
