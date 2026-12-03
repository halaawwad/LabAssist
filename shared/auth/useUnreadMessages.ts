import { useEffect, useState } from "react";
import { apiMode, webClient } from "./web-session";

export function useUnreadMessages(env: Parameters<typeof apiMode>[0]) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!apiMode(env)) return;
    let alive = true;
    const refresh = () => {
      void webClient(env).authorizedRequest<{ unread: number }[]>("/messages")
        .then(rows => { if (alive) setCount(rows.reduce((sum, row) => sum + row.unread, 0)); })
        .catch(() => { if (alive) setCount(0); });
    };
    refresh();
    const timer = window.setInterval(refresh, 10000);
    window.addEventListener("labassist:messages-read", refresh);
    window.addEventListener("focus", refresh);
    return () => { alive = false; window.clearInterval(timer); window.removeEventListener("labassist:messages-read", refresh); window.removeEventListener("focus", refresh); };
  }, [env]);
  return count;
}
