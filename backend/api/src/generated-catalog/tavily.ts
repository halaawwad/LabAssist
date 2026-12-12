/**
 * Minimal server-side Tavily Search client for technical source discovery.
 *
 * - The key comes from TAVILY_API_KEY, is sent only in the Authorization header and is
 *   never logged or included in an error.
 * - "basic" depth costs one API credit per query (free tier friendly); callers make at
 *   most two queries per Generate request.
 * - Search results are only candidate URLs. Nothing in a result is treated as evidence
 *   until the document itself is downloaded and validated.
 */
export const TAVILY_SEARCH_URL = "https://api.tavily.com/search";

export interface TavilyResult {
  url: string;
  title: string;
  content: string;
  score: number;
}
export interface TavilyImage {
  url: string;
  description: string;
}
export interface TavilySearchResponse {
  results: TavilyResult[];
  images: TavilyImage[];
}
export type TavilyFailure = "missing-key" | "invalid-key" | "rate-limit" | "timeout" | "network" | "unavailable" | "bad-response";

export class TavilyError extends Error {
  constructor(
    readonly reason: TavilyFailure,
    readonly status?: number,
  ) {
    super(`Technical source search failed: ${reason}`);
    this.name = "TavilyError";
  }
}

export interface TavilySearchOptions {
  apiKey: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxResults?: number;
  includeImages?: boolean;
}

export type TavilySearch = (query: string, options?: { includeImages?: boolean }) => Promise<TavilySearchResponse>;

const httpsUrl = (value: unknown): value is string => {
  if (typeof value !== "string" || value.length > 2000) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
};
const clip = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** One search request; no automatic retry, so a rate limit never multiplies usage. */
export async function tavilySearch(query: string, options: TavilySearchOptions): Promise<TavilySearchResponse> {
  if (!options.apiKey) throw new TavilyError("missing-key");
  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(TAVILY_SEARCH_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${options.apiKey}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        query: query.slice(0, 380),
        search_depth: "basic",
        topic: "general",
        max_results: Math.min(Math.max(options.maxResults ?? 8, 1), 10),
        include_answer: false,
        include_raw_content: false,
        include_images: options.includeImages ?? false,
        include_image_descriptions: options.includeImages ?? false,
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 12000),
    });
  } catch (error) {
    const name = (error as { name?: string } | null)?.name;
    throw new TavilyError(name === "TimeoutError" || name === "AbortError" ? "timeout" : "network");
  }
  if (response.status === 401 || response.status === 403) throw new TavilyError("invalid-key", response.status);
  // 429: too many requests; 432/433: plan or pay-as-you-go limit reached.
  if (response.status === 429 || response.status === 432 || response.status === 433) throw new TavilyError("rate-limit", response.status);
  if (response.status >= 500) throw new TavilyError("unavailable", response.status);
  if (!response.ok) throw new TavilyError("bad-response", response.status);
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new TavilyError("bad-response", response.status);
  }
  if (!body || typeof body !== "object" || !Array.isArray((body as { results?: unknown }).results))
    throw new TavilyError("bad-response", response.status);
  const record = body as { results: unknown[]; images?: unknown };
  const results = record.results.flatMap((item): TavilyResult[] => {
    if (!item || typeof item !== "object") return [];
    const value = item as Record<string, unknown>;
    if (!httpsUrl(value["url"])) return [];
    return [{
      url: value["url"],
      title: clip(value["title"], 200),
      content: clip(value["content"], 1500),
      score: typeof value["score"] === "number" && Number.isFinite(value["score"]) ? value["score"] : 0,
    }];
  });
  const nestedImages = record.results.flatMap((item) => item && typeof item === "object" && Array.isArray((item as Record<string, unknown>)["images"]) ? (item as {images:unknown[]}).images : []);
  const images = [...(Array.isArray(record.images) ? record.images : []), ...nestedImages].flatMap((item): TavilyImage[] => {
    if (httpsUrl(item)) return [{ url: item, description: "" }];
    if (item && typeof item === "object" && httpsUrl((item as Record<string, unknown>)["url"]))
      return [{ url: (item as { url: string }).url, description: clip((item as Record<string, unknown>)["description"], 300) }];
    return [];
  });
  return { results, images: images.filter((item, index) => images.findIndex(other => other.url === item.url) === index) };
}

/** A search function bound to the configured key, or undefined when Tavily is not configured. */
export function configuredTavilySearch(env: NodeJS.ProcessEnv = process.env): TavilySearch | undefined {
  const apiKey = env["TAVILY_API_KEY"]?.trim();
  if (!apiKey) return undefined;
  return (query, options) => tavilySearch(query, { apiKey, ...(options?.includeImages ? { includeImages: true } : {}) });
}
