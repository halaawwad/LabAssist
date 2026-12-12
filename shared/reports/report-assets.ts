import { strToU8, strFromU8 } from "fflate";
import type { SessionClient } from "../auth/session-client";
export const REPORT_ASSET_PREFIX = "labassist-report-asset:v1:";
const CHUNK = 2 * 1024 * 1024;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function manifest(value: string): string[] | null {
  if (!value.startsWith(REPORT_ASSET_PREFIX)) return null;
  const ids: unknown = JSON.parse(value.slice(REPORT_ASSET_PREFIX.length));
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 128 ||
    !ids.every((id) => typeof id === "string" && uuid.test(id))
  )
    throw Error("Invalid report asset reference.");
  return ids;
}
function base64(bytes: Uint8Array) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 32768)
    text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
}
function bytes(value: string) {
  const raw = atob(value);
  return Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
}
/** Reuse the authenticated 5MB report-file boundary; never raise the API's JSON limit. */
export class ReportAssets {
  private encoded = new Map<string, { reference: string; ids: string[] }>();
  private decoded = new Map<string, string>();
  private client: SessionClient;
  private project: string;
  private owner: string | undefined;
  constructor(client: SessionClient, project: string, owner = client.account?.id) {
    this.client = client;
    this.project = project;
    this.owner = owner;
  }
  private account() {
    if (this.owner && this.client.account?.id !== this.owner)
      throw Error("The signed-in account changed.");
  }
  private chunks(value: string) {
    const data = strToU8(value),
      chunks: string[] = [];
    for (let start = 0; start < data.length;) {
      let end = Math.min(start + CHUNK, data.length);
      while (end < data.length && (data[end]! & 192) === 128) end--;
      chunks.push(base64(data.subarray(start, end)));
      start = end;
    }
    if (!chunks.length) throw Error("Empty report asset.");
    return chunks;
  }
  async encode<T>(content: T): Promise<{ content: T; assetIds: string[] }> {
    this.account();
    const ids = new Set<string>();
    const walk = async (value: any, path: string[]): Promise<any> => {
      if (
        typeof value === "string" &&
        (value.startsWith(REPORT_ASSET_PREFIX) ||
          value.startsWith("data:image/") ||
          (path.at(-1) === "package" && path.at(-2) === "imported"))
      ) {
        let asset = this.encoded.get(value);
        let chunks: string[] | undefined;
        if (!asset) {
          chunks = this.chunks(value);
          asset = { ids: chunks.map(() => crypto.randomUUID()), reference: "" };
          asset.reference = REPORT_ASSET_PREFIX + JSON.stringify(asset.ids);
          this.encoded.set(value, asset);
        }
        if (new Set([...ids, ...asset.ids]).size > 128)
          throw Error("Too many report asset chunks.");
        if (!this.decoded.has(asset.reference)) {
          chunks ??= this.chunks(value);
          for (let index = 0; index < chunks.length; index++) {
            this.account();
            await this.client.authorizedRequest(`/projects/${this.project}/report-files`, "POST", {
              id: asset.ids[index],
              name: `report-asset-${asset.ids[index]}.txt`,
              base64: chunks[index],
            });
            this.account();
          }
          this.decoded.set(asset.reference, value);
        }
        asset.ids.forEach((id) => ids.add(id));
        return asset.reference;
      }
      if (Array.isArray(value)) {
        const result = [];
        for (let i = 0; i < value.length; i++)
          result.push(await walk(value[i], [...path, String(i)]));
        return result;
      }
      if (value && typeof value === "object") {
        const result: Record<string, unknown> = {};
        for (const [key, item] of Object.entries(value))
          result[key] = await walk(item, [...path, key]);
        return result;
      }
      return value;
    };
    const encoded = await walk(content, []);
    if (ids.size > 128) throw Error("Too many report asset chunks.");
    return { content: encoded, assetIds: [...ids] };
  }
  async decode<T>(content: T): Promise<T> {
    this.account();
    const walk = async (value: any): Promise<any> => {
      if (typeof value === "string") {
        const ids = manifest(value);
        if (!ids) return value;
        const cached = this.decoded.get(value);
        if (cached !== undefined) return cached;
        const parts: Uint8Array[] = [];
        let total = 0;
        for (const id of ids) {
          this.account();
          const file = await this.client.authorizedRequest<{ base64: string }>(
            `/projects/${this.project}/report-files/${id}`,
          );
          this.account();
          const part = bytes(file.base64);
          total += part.length;
          if (part.length > CHUNK || total > 150 * 1024 * 1024)
            throw Error("Report asset exceeds the supported size.");
          parts.push(part);
        }
        const size = parts.reduce((sum, part) => sum + part.length, 0);
        if (size > 150 * 1024 * 1024) throw Error("Report asset exceeds the supported size.");
        const joined = new Uint8Array(size);
        let offset = 0;
        for (const part of parts) {
          joined.set(part, offset);
          offset += part.length;
        }
        const text = strFromU8(joined);
        this.decoded.set(value, text);
        this.encoded.set(text, { reference: value, ids });
        return text;
      }
      if (Array.isArray(value)) {
        const result = [];
        for (const item of value) result.push(await walk(item));
        return result;
      }
      if (value && typeof value === "object") {
        const result: Record<string, unknown> = {};
        for (const [key, item] of Object.entries(value)) result[key] = await walk(item);
        return result;
      }
      return value;
    };
    return walk(content);
  }
}
