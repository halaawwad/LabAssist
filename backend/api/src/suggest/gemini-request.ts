/**
 * Offline checks for Gemini `generateContent` requests: schema compatibility,
 * schema size metrics, inline payload size, and a sanitized view of provider errors.
 *
 * Background (Sprint 6 Part 2): a live LM393P extraction failed with HTTP 400 and the
 * provider message was discarded, so the cause could not be established. These helpers
 * make the request shape checkable before sending and keep the provider's own error
 * classification (status, error code, message) after a failure, without credentials.
 */
import { ApiError } from "@google/genai";
import { redact } from "./diagnostics";

type JsonSchema = Record<string, unknown>;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Rewrites constructs that the Gemini structured-output subset does not document into
 * documented equivalents. Today: a nullable enum written as
 * `{ type: [T, "null"], enum: [..., null] }` becomes
 * `{ anyOf: [{ type: T, enum: [...] }, { type: "null" }] }`. The documented subset lists
 * type arrays with "null" and `anyOf`, but does not list `null` as an enum value.
 * Validation semantics are unchanged: the same values are accepted.
 */
export function sanitizeGeminiSchema<T>(schema: T): T {
  const visit = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(visit);
    if (!isRecord(node)) return node;
    const output: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(node)) {
      output[key] = key === "enum" ? child : visit(child);
    }
    const enumValues = output["enum"];
    const type = output["type"];
    if (Array.isArray(enumValues) && enumValues.includes(null)) {
      const values = enumValues.filter((value) => value !== null);
      const baseTypes = (Array.isArray(type) ? type : type ? [type] : []).filter((value) => value !== "null");
      const { type: _type, enum: _enum, ...rest } = output;
      const branch: Record<string, unknown> = { ...(baseTypes.length === 1 ? { type: baseTypes[0] } : baseTypes.length ? { type: baseTypes } : {}), enum: values };
      return { ...rest, anyOf: [branch, { type: "null" }] };
    }
    return output;
  };
  return visit(schema) as T;
}

/** Keywords the Gemini JSON-schema subset documents (other keywords are stripped or rejected). */
const SUPPORTED_KEYWORDS = new Set([
  "type", "properties", "required", "additionalProperties", "items", "prefixItems", "enum", "anyOf",
  "format", "title", "description", "minItems", "maxItems", "minimum", "maximum", "$ref", "$defs",
  "propertyOrdering",
]);
const TYPES = new Set(["string", "number", "integer", "boolean", "object", "array", "null"]);

/**
 * Structural problems that would make the request unreliable or invalid. Each issue is a
 * short JSON-pointer-like path plus a rule name; an empty list means none were found.
 */
export function geminiSchemaIssues(schema: unknown): string[] {
  const issues: string[] = [];
  const walk = (node: unknown, path: string, inProperties = false) => {
    if (!isRecord(node)) return;
    if (inProperties) {
      for (const [name, child] of Object.entries(node)) walk(child, `${path}/${name}`);
      return;
    }
    for (const key of Object.keys(node)) if (!SUPPORTED_KEYWORDS.has(key)) issues.push(`${path}: unsupported keyword ${key}`);
    const types = Array.isArray(node["type"]) ? node["type"] : node["type"] !== undefined ? [node["type"]] : [];
    for (const type of types) if (typeof type !== "string" || !TYPES.has(type)) issues.push(`${path}: unknown type ${String(type)}`);
    if (Array.isArray(node["enum"])) {
      if (!node["enum"].length) issues.push(`${path}: empty enum`);
      if (node["enum"].some((value) => value === null)) issues.push(`${path}: null enum value`);
      if (new Set(node["enum"]).size !== node["enum"].length) issues.push(`${path}: duplicate enum value`);
    }
    if (types.includes("object") && isRecord(node["properties"])) {
      const props = node["properties"];
      for (const name of Array.isArray(node["required"]) ? node["required"] : [])
        if (typeof name !== "string" || !(name in props)) issues.push(`${path}: required ${String(name)} is not a property`);
      walk(props, `${path}/properties`, true);
    }
    if (types.includes("array") && !node["items"] && !node["prefixItems"]) issues.push(`${path}: array without items`);
    if (node["items"]) walk(node["items"], `${path}/items`);
    if (Array.isArray(node["anyOf"])) node["anyOf"].forEach((branch, index) => walk(branch, `${path}/anyOf/${index}`));
  };
  walk(schema, "#");
  return issues;
}

/** Size metrics recorded with each request so a provider rejection can be correlated. */
export function schemaComplexity(schema: unknown) {
  let properties = 0, optionalProperties = 0, enumValues = 0, depth = 0, objects = 0;
  const walk = (node: unknown, level: number) => {
    if (!isRecord(node)) return;
    depth = Math.max(depth, level);
    if (isRecord(node["properties"])) {
      objects++;
      const names = Object.keys(node["properties"]);
      const required = new Set(Array.isArray(node["required"]) ? node["required"] : []);
      properties += names.length;
      optionalProperties += names.filter((name) => !required.has(name)).length;
      for (const child of Object.values(node["properties"])) walk(child, level + 1);
    }
    if (Array.isArray(node["enum"])) enumValues += node["enum"].length;
    if (node["items"]) walk(node["items"], level + 1);
    if (Array.isArray(node["anyOf"])) for (const branch of node["anyOf"]) walk(branch, level);
  };
  walk(schema, 0);
  return { properties, optionalProperties, objects, enumValues, depth, bytes: JSON.stringify(schema).length };
}

/** Raw (decoded) bytes and base64 characters of all inline parts of a request. */
export function inlinePayload(contents: unknown) {
  let rawBytes = 0, base64Chars = 0, parts = 0;
  const list = Array.isArray(contents) ? contents : [];
  for (const content of list) {
    const items = isRecord(content) && Array.isArray(content["parts"]) ? content["parts"] : [];
    for (const part of items) {
      const inline = isRecord(part) && isRecord(part["inlineData"]) ? part["inlineData"] : null;
      if (!inline || typeof inline["data"] !== "string") continue;
      parts++;
      base64Chars += inline["data"].length;
      rawBytes += Buffer.byteLength(inline["data"], "base64");
    }
  }
  return { parts, rawBytes, base64Chars };
}

/**
 * Upper bound for the serialized inline data of one request. The Gemini API documents a
 * limit for the whole inline request; we stay well below 20 MB so that a request is never
 * rejected for its size, and larger evidence is reduced before sending.
 */
export const MAX_INLINE_BASE64_CHARS = 18 * 1024 * 1024;

export interface ProviderErrorDetails {
  /** HTTP status of the response. */
  httpStatus: number | null;
  /** Provider status code, e.g. INVALID_ARGUMENT. */
  providerStatus: string | null;
  /** Provider message, credentials redacted, at most 600 characters. */
  message: string | null;
  /** `@type` of structured error details, and field names from BadRequest violations. */
  detailTypes: string[];
  fieldViolations: { field: string; description: string }[];
}

/**
 * Extracts the provider's own error classification from an SDK error. The SDK's ApiError
 * message is the JSON error body; it is parsed, never shown to students, and stripped of
 * keys and query strings before it is logged or stored.
 */
export function providerErrorDetails(error: unknown, apiKey?: string): ProviderErrorDetails | null {
  if (!(error instanceof ApiError)) return null;
  const clean = (value: unknown, max: number) =>
    typeof value === "string"
      ? redact(value, apiKey).replace(/([?&](?:key|api_key|access_token)=)[^&\s"]+/gi, "$1[redacted]").replace(/[\u0000-\u001f]+/g, " ").slice(0, max)
      : null;
  let body: Record<string, unknown> | null = null;
  const start = error.message.indexOf("{");
  if (start >= 0) {
    try {
      const parsed = JSON.parse(error.message.slice(start));
      body = isRecord(parsed) && isRecord(parsed["error"]) ? parsed["error"] : isRecord(parsed) ? parsed : null;
    } catch {
      body = null;
    }
  }
  const details = body && Array.isArray(body["details"]) ? body["details"] : [];
  const fieldViolations = details.flatMap((detail) =>
    isRecord(detail) && Array.isArray(detail["fieldViolations"])
      ? detail["fieldViolations"].filter(isRecord).map((violation) => ({
          field: clean(violation["field"], 200) ?? "",
          description: clean(violation["description"], 300) ?? "",
        }))
      : [],
  ).slice(0, 10);
  const statusText = body && typeof body["status"] === "string" && /^[A-Z_]{2,60}$/.test(body["status"]) ? body["status"] : null;
  return {
    httpStatus: Number.isInteger(error.status) ? error.status : null,
    providerStatus: statusText,
    message: clean(body?.["message"] ?? error.message, 600),
    detailTypes: details.flatMap((detail) => (isRecord(detail) && typeof detail["@type"] === "string" ? [detail["@type"].slice(0, 120)] : [])).slice(0, 10),
    fieldViolations,
  };
}

/**
 * Reduces the number of constrained-decoding states of a response schema without
 * changing what the validator accepts (confirmed provider error on 2026-12-06:
 * "The specified schema produces a constraint that has too many states for serving").
 * - removes the named optional properties (e.g. pageNumber) everywhere;
 * - turns a nullable enum into a plain string enum with an "unknown" member instead of
 *   an anyOf branch (callers' validators already map unknown values to null).
 */
export function compactGeminiSchema<T>(schema: T, drop: string[] = []): T {
  const visit = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(visit);
    if (!isRecord(node)) return node;
    const output: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(node)) {
      if (key === "properties" && isRecord(child)) {
        output[key] = Object.fromEntries(Object.entries(child).filter(([name]) => !drop.includes(name)).map(([name, value]) => [name, visit(value)]));
      } else if (key === "required" && Array.isArray(child)) {
        output[key] = child.filter((name) => !drop.includes(name as string));
      } else output[key] = key === "enum" ? child : visit(child);
    }
    if (Array.isArray(output["enum"]) && (output["enum"] as unknown[]).includes(null)) {
      const values = (output["enum"] as unknown[]).filter((value) => value !== null);
      const types = (Array.isArray(output["type"]) ? output["type"] : [output["type"]]).filter((value) => value && value !== "null");
      return { ...output, type: types.length === 1 ? types[0] : types, enum: [...values, ...(values.includes("unknown") ? [] : ["unknown"])] };
    }
    return output;
  };
  return visit(schema) as T;
}
