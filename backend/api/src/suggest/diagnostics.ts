export function redact(text: string, key = "") { return (key ? text.split(key).join("[redacted]") : text).replace(/AIza[0-9A-Za-z_-]{20,}/g, "[redacted]"); }

export interface AiCallRecord {
  feature: string;
  model: string;
  durationMs: number;
  outcome: string;
  status?: number;
  detail?: string;
  /** Sanitized provider classification of a failed request (no credentials). */
  provider?: import("./gemini-request").ProviderErrorDetails;
  /** Request shape metrics (never prompt text or evidence). */
  request?: { schema: ReturnType<typeof import("./gemini-request").schemaComplexity>; inline: ReturnType<typeof import("./gemini-request").inlinePayload> };
}

const observers = new Set<(entry: AiCallRecord) => void>();
/**
 * Lets diagnostic tools (and tests) observe AI calls. Nothing is recorded by default;
 * observers receive metadata only: feature, model, timing, outcome and sanitized
 * provider error details, never prompts, evidence or keys.
 */
export function observeAiCalls(observer: (entry: AiCallRecord) => void) {
  observers.add(observer);
  return () => observers.delete(observer);
}
export function recordAiCall(entry: AiCallRecord) {
  for (const observer of observers) {
    try {
      observer(entry);
    } catch {
      /* A diagnostic observer never affects the request. */
    }
  }
}
