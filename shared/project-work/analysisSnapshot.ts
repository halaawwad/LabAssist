type ObjectValue = Record<string, unknown>;
const object = (value: unknown): value is ObjectValue => !!value && typeof value === "object" && !Array.isArray(value);

/** Decode both persisted formats without dropping fields that this client does not know. */
export function decodeAnalysisSnapshot<R, D, E>(raw: unknown): { result: R; data: D; estimates: E } {
  if (!object(raw)) throw new Error("Unsupported saved analysis format");
  const result = object(raw["result"]) ? raw["result"] : raw;
  if (!Array.isArray(result["parts"]) || !Array.isArray(result["missing"])) throw new Error("Unsupported saved analysis format");
  if (object(raw["result"])) return { result, data: object(raw["data"]) ? raw["data"] : {}, estimates: object(raw["estimates"]) ? raw["estimates"] : {} } as { result: R; data: D; estimates: E };
  const part = (item: unknown, keyed: boolean) => {
    if (!object(item) || (keyed && typeof item["key"] !== "string")) throw new Error("Unsupported saved analysis component");
    return { ...item, name: typeof item["name"] === "string" ? item["name"] : String(item["key"] ?? "Unknown component"), quantity: typeof item["quantity"] === "number" ? item["quantity"] : 1, role: typeof item["role"] === "string" ? item["role"] : "", reason: typeof item["reason"] === "string" ? item["reason"] : "" };
  };
  return {
    result: { ...result, language: result["language"] === "ar" ? "ar" : "en", summary: typeof result["summary"] === "string" ? result["summary"] : "", dropped: typeof result["dropped"] === "number" ? result["dropped"] : 0, parts: result["parts"].map(item => part(item, true)), missing: result["missing"].map(item => part(item, false)) } as R,
    data: (object(raw["data"]) ? raw["data"] : {}) as D,
    estimates: (object(raw["estimates"]) ? raw["estimates"] : {}) as E,
  };
}

/** Keep the original representation and extension fields when persisting edits. */
export function encodeAnalysisSnapshot(raw: unknown, snapshot: { result: unknown; data: unknown; estimates: unknown }): unknown {
  if (!object(raw) || !object(snapshot.result)) throw new Error("Unsupported saved analysis format");
  if (object(raw["result"])) return { ...raw, ...snapshot, result: { ...raw["result"], ...snapshot.result } };
  return { ...raw, ...snapshot.result, data: snapshot.data, estimates: snapshot.estimates };
}
