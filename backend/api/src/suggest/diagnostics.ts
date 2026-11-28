export function redact(text: string, key = "") { return (key ? text.split(key).join("[redacted]") : text).replace(/AIza[0-9A-Za-z_-]{20,}/g, "[redacted]"); }
export function recordAiCall(_entry: { feature: string; model: string; durationMs: number; outcome: string; status?: number; detail?: string }) {}
