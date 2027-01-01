import type {
  ApiRole,
  AccountResponse as Account,
  SessionResponse as Session,
  LoginRequest,
  RefreshRequest,
} from "../contracts/auth";
export type { ApiRole, AccountResponse as Account } from "../contracts/auth";
export type TokenStore = {
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
  clear(): Promise<void>;
};
type Transport = (
  url: string,
  options: RequestInit,
) => Promise<Pick<Response, "ok" | "status" | "json">>;
export class ApiError extends Error {
  status: number;
  requestId?: string;
  detail?: string;
  constructor(status: number, requestId?: string, detail?: string) {
    super(status === 0 ? "Connection unavailable" : `Account request failed (${status})`);
    this.status = status;
    if (detail && detail.length <= 350) this.detail = detail;
    if (requestId && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(requestId))
      this.requestId = requestId;
  }
}
/**
 * Sprint 8 AI generation routes (plan generate/discuss/reschedule, lessons, mentor and troubleshooting, document
 * reviews). Provider calls can take about a minute, so these POSTs get 120 s; reads on the same paths keep the default.
 */
export const LEARNING_AI_TIMEOUT_MS = 120000;
export function learningAiRoute(path: string, method: string) {
  if (method !== "POST") return false;
  const p = path.split("?")[0] ?? path;
  return (
    /^\/learning-hub\/workspaces\/[^/]+\/(?:plan\/(?:draft\/generate|draft\/messages|reschedule)|plan\/tasks\/[^/]+\/topics\/[^/]+\/lesson|mentor\/conversations\/[^/]+\/messages(?:\/[^/]+\/answer)?)$/.test(p) ||
    /^\/projects\/[^/]+\/report-workspaces\/(?:FINAL|PRESENTATION)\/ai-review$/.test(p)
  );
}
export class SessionClient {
  account: Account | null = null;
  private access: string | null = null;
  private refreshFlight: Promise<Account | null> | null = null;
  private logoutFlight: Promise<void> | null = null;
  private epoch = 0;
  private base: string;
  private store: TokenStore;
  private transport: Transport;
  constructor(
    base: string,
    store: TokenStore,
    transport: Transport = (url, options) => fetch(url, options),
  ) {
    this.base = base;
    this.store = store;
    this.transport = transport;
  }
  private async request(path: string, body?: unknown, access?: string | null, method?: string, signal?: AbortSignal) {
    if (!this.base) throw new ApiError(0);
    const abort = new AbortController();
    const cancel=()=>abort.abort();
    if(signal?.aborted)throw new ApiError(0);
    signal?.addEventListener("abort",cancel,{once:true});
    const uploadRequest = /^\/projects\/[^/]+\/report-imports\//.test(path);
    const multipart = typeof FormData !== "undefined" && body instanceof FormData;
    const aiRequest = /^\/projects\/[^/]+\/purchase-assistant\/(?:preview|transcribe)$/.test(path);
    const learningAi = learningAiRoute(path, method ?? (body === undefined ? "GET" : "POST"));
    const timeout = setTimeout(() => abort.abort(), learningAi ? LEARNING_AI_TIMEOUT_MS : path.split("?")[0] === "/circuits/advisory/hybrid" ? 120000 : uploadRequest || (path.split("?")[0]??path).endsWith("/report-sources/review") ? 60000 : aiRequest ? 45000 : 15000);
    try {
      const res = await this.transport(this.base + path, {
        method: method ?? (body === undefined ? "GET" : "POST"),
        headers: {
          ...(multipart ? {} : { "Content-Type": "application/json" }),
          ...(access ? { Authorization: `Bearer ${access}` } : {}),
        },
        ...(body === undefined
          ? {}
          : { body: multipart ? (body as FormData) : JSON.stringify(body) }),
        signal: abort.signal,
      });
      if (!res.ok) {
        let requestId: string | undefined;
        let circuitDetail: string | undefined;
        try {
          const detail: unknown = await res.json();
          if (
            (path.startsWith("/circuits/") || (/^\/workshop-tables\/plan\/(?:apply|preview-edits)$/.test(path) && (res.status===400||res.status===409))) &&
            detail &&
            typeof detail === "object" &&
            "message" in detail &&
            typeof detail.message === "string"
          )
            circuitDetail = detail.message;
          if (
            detail &&
            typeof detail === "object" &&
            "requestId" in detail &&
            typeof detail.requestId === "string"
          )
            requestId = detail.requestId;
        } catch {
          /* Non-JSON failures still retain their HTTP status. */
        }
        throw new ApiError(res.status, requestId, circuitDetail);
      }
      return await res.json();
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(0);
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort",cancel);
    }
  }
  publicRequest(path: string, body: unknown) {
    return this.request(path, body);
  }
  /** One pending Sprint 8 AI generation per route, so a double submission never starts a second paid call. */
  private pendingAi = new Map<string, { body: string; result: Promise<unknown> }>();
  authorizedRequest<T>(path: string, method = "GET", body?: unknown, signal?:AbortSignal): Promise<T> {
    if (!learningAiRoute(path, method)) return this.authorized<T>(path, method, body, signal);
    const key = path.split("?")[0] ?? path;
    const encoded = typeof FormData !== "undefined" && body instanceof FormData ? "" : JSON.stringify(body ?? null);
    const pending = this.pendingAi.get(key);
    if (pending) return pending.body === encoded ? (pending.result as Promise<T>) : Promise.reject(new ApiError(409));
    const result = this.authorized<T>(path, method, body).finally(() => this.pendingAi.delete(key));
    this.pendingAi.set(key, { body: encoded, result });
    return result;
  }
  private async authorized<T>(path: string, method = "GET", body?: unknown, signal?:AbortSignal): Promise<T> {
      if(signal?.aborted)throw new ApiError(0);
    const epoch = this.epoch;
    if (!this.access && !(await this.restore())) throw new ApiError(401);
    const attempted = this.access;
    const send = async (access: string | null): Promise<T> => {
      const result = await this.request(path, body, access, method, signal);
      if (epoch !== this.epoch) throw new ApiError(401);
      return result;
    };
    try {
      return await send(attempted);
    } catch (error) {
      // A 401 is rejected by the guard before mutation. Never replay a write after
      // a timeout, connection failure, conflict or application error.
      if (!(error instanceof ApiError) || error.status !== 401 || epoch !== this.epoch) throw error;
      if (this.access === attempted && !(await this.restore())) throw new ApiError(401);
      if (epoch !== this.epoch) throw new ApiError(401);
      return send(this.access);
    }
  }
  private async accept(session: Session, epoch: number) {
    if (epoch !== this.epoch) throw new ApiError(401);
    if (
      !session?.accessToken ||
      !session.refreshToken ||
      !session.account?.id ||
      session.account.status !== "ACTIVE"
    )
      throw new ApiError(401);
    await this.store.write(session.refreshToken);
    if (epoch !== this.epoch) {
      await this.store.clear();
      throw new ApiError(401);
    }
    this.access = session.accessToken;
    this.account = session.account;
    return session.account;
  }
  async login(role: ApiRole, identifier: string, password: string) {
    if (this.logoutFlight) await this.logoutFlight;
    const epoch = ++this.epoch;
    const input: LoginRequest = { role, identifier, password };
    const session = await this.request("/auth/login", input);
    return this.accept(session, epoch);
  }
  restore(): Promise<Account | null> {
    if (this.refreshFlight) return this.refreshFlight;
    const epoch = this.epoch;
    this.refreshFlight = (async () => {
      const token = await this.store.read();
      if (!token) return null;
      try {
        return await this.accept(
          await this.request("/auth/refresh", { refreshToken: token } satisfies RefreshRequest),
          epoch,
        );
      } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 400)) {
          if (epoch === this.epoch) {
            this.access = null;
            this.account = null;
            await this.store.clear();
          }
          return null;
        }
        throw error;
      }
    })().finally(() => {
      this.refreshFlight = null;
    });
    return this.refreshFlight;
  }
  async me(): Promise<Account> {
    const epoch = this.epoch;
    const attempted = this.access;
    const send = async (access: string | null): Promise<Account> => {
      const account = await this.request("/auth/me", undefined, access);
      if (epoch !== this.epoch) throw new ApiError(401);
      return account;
    };
    try {
      return await send(attempted);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401 || epoch !== this.epoch) throw error;
      if (this.access === attempted && !(await this.restore())) throw new ApiError(401);
      if (epoch !== this.epoch) throw new ApiError(401);
      return send(this.access);
    }
  }
  async getAccessToken(): Promise<string | null> {
    if (!this.access && !(await this.restore())) return null;
    return this.access;
  }
  async getCurrentAccount(): Promise<Account | null> {
    if (!this.account && !(await this.restore())) return null;
    return this.account;
  }
  async refreshAccess(): Promise<Account | null> {
    this.access = null;
    return this.restore();
  }
  logout(): Promise<void> {
    if (this.logoutFlight) return this.logoutFlight;
    ++this.epoch;
    const access = this.access;
    this.access = null;
    this.account = null;
    this.logoutFlight = (async () => {
      await this.store.clear();
      if (access) {
        try {
          await this.request("/auth/logout", {}, access);
        } catch {
          /* Local logout remains available offline. */
        }
      }
    })().finally(() => {
      this.logoutFlight = null;
    });
    return this.logoutFlight;
  }
}
