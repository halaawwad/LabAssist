export type MessagingRealtimeEvent =
  | { type: 'change'; id: string; conversationId: string; kind: string; subjectId: string | null }
  | { type: 'typing'; conversationId: string; accountId: string; active: boolean }
  | { type: 'state'; connected: boolean }
  | { type: 'notifications' };

type Credentials = { getAccessToken(): Promise<string | null>; refreshAccess(): Promise<unknown> };
/** One reconnecting transport shared by web and native clients. Cursors are scoped to an account/session. */
export class MessagingRealtime {
  private socket: WebSocket | null = null;
  private cursor: string | undefined;
  private closed = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private delay = 500;
  private subscribed = new Set<string>();
  private readonly base: string;
  private readonly credentials: Credentials;
  private readonly receive: (event: MessagingRealtimeEvent) => void;
  constructor(base: string, credentials: Credentials, receive: (event: MessagingRealtimeEvent) => void) { this.base = base; this.credentials = credentials; this.receive = receive; }
  start() { this.closed = false; void this.connect(); }
  stop() { this.closed = true; if (this.timer) clearTimeout(this.timer); this.socket?.close(); this.socket = null; this.subscribed.clear(); }
  subscribe(id: string) { this.subscribed.add(id); this.send({ type: 'subscribe', conversationId: id }); }
  unsubscribe(id: string) { this.subscribed.delete(id); this.send({ type: 'unsubscribe', conversationId: id }); }
  typing(id: string, active: boolean) { if (this.subscribed.has(id)) this.send({ type: 'typing', conversationId: id, active }); }
  private send(message: object) { if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message)); }
  private async connect() {
    if (this.closed) return;
    try {
      const token = await this.credentials.getAccessToken();
      if (!token || this.closed) throw new Error('Sign in required');
      const url = new URL(this.base.replace(/\/$/, '') + '/communication/realtime');
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(url.toString()); this.socket = socket;
      socket.onopen = () => this.send({ type: 'auth', token, ...(this.cursor === undefined ? {} : { cursor: this.cursor }) });
      socket.onmessage = event => {
        let data: any; try { data = JSON.parse(String(event.data)); } catch { return; }
        if (data.type === 'ready') {
          if (this.cursor === undefined && typeof data.cursor === 'string') this.cursor = data.cursor;
          this.delay = 500; this.receive({ type: 'state', connected: true });
          for (const id of this.subscribed) this.send({ type: 'subscribe', conversationId: id });
        } else if (data.type === 'change' && typeof data.id === 'string' && /^\d+$/.test(data.id) && typeof data.conversationId === 'string' && typeof data.kind === 'string') {
          if (this.cursor !== undefined && BigInt(data.id) <= BigInt(this.cursor)) return;
          this.receive(data as MessagingRealtimeEvent); this.cursor = data.id;
        } else if (data.type === 'notifications') this.receive({ type: 'notifications' });
        else if (data.type === 'typing' && typeof data.conversationId === 'string' && typeof data.accountId === 'string' && typeof data.active === 'boolean') this.receive(data as MessagingRealtimeEvent);
      };
      socket.onclose = event => { this.receive({ type: 'state', connected: false }); if (!this.closed) { if (event.code === 1008) { this.cursor = undefined; void this.credentials.refreshAccess().catch(() => undefined).finally(() => { if (!this.closed) this.schedule(); }); } else this.schedule(); } };
      socket.onerror = () => socket.close();
    } catch { if (!this.closed) this.schedule(); }
  }
  private schedule() { if (this.timer) clearTimeout(this.timer); this.timer = setTimeout(() => void this.connect(), this.delay); this.delay = Math.min(this.delay * 2, 30000); }
}
