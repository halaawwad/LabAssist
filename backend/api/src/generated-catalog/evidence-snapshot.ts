import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { normalizedIdentity } from "./catalog-identity";
import type { Evidence } from "./technical-sources";

/** Content-addressed evidence. A changed byte, including metadata, changes the ID. */
export type EvidenceSnapshot = { version: 1; name: string; evidence: Evidence };
const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const directory = () => resolve(process.env.COMPONENT_EVIDENCE_DIRECTORY || join(process.cwd(), "data", "component-evidence"));

function check(snapshot: EvidenceSnapshot) {
  if (snapshot.version !== 1 || !snapshot.name || !snapshot.evidence || !Array.isArray(snapshot.evidence.documents)) throw new Error("Invalid evidence snapshot");
  const images = snapshot.evidence.images ?? (snapshot.evidence.image ? [snapshot.evidence.image] : []);
  for (const image of images) {
    const bytes = Buffer.from(image.data, "base64");
    if (!bytes.length || !image.sha256 || digest(bytes) !== image.sha256) throw new Error("Evidence image checksum mismatch");
  }
  for (const document of snapshot.evidence.documents) {
    if (Buffer.from(document.data, "base64").subarray(0, 5).toString() !== "%PDF-") throw new Error("Invalid evidence PDF");
  }
}

export function saveEvidenceSnapshot(name: string, evidence: Evidence): string {
  const snapshot: EvidenceSnapshot = { version: 1, name, evidence };
  check(snapshot);
  const bytes = Buffer.from(JSON.stringify(snapshot), "utf8");
  // Never persist configured credentials, even if a source unexpectedly echoes one.
  for (const secret of [process.env.GEMINI_API_KEY, process.env.TAVILY_API_KEY, process.env.GROQ_API_KEY, process.env.OPENAI_API_KEY]) {
    const key=secret?.trim();
    if (key && bytes.includes(Buffer.from(key))) throw new Error("Evidence contains a credential");
  }
  const id = digest(bytes), dir = directory();
  mkdirSync(dir, { recursive: true });
  try { writeFileSync(join(dir, `${id}.json`), bytes, { flag: "wx", mode: 0o600 }); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
  // Also detect corruption of a previously existing file with the same name.
  loadEvidenceSnapshot(id, name);
  return id;
}

export function loadEvidenceSnapshot(id: string, name?: string): EvidenceSnapshot {
  if (!/^[a-f0-9]{64}$/.test(id)) throw new Error("Invalid evidence snapshot ID");
  const bytes = readFileSync(join(directory(), `${id}.json`));
  if (digest(bytes) !== id) throw new Error("Evidence snapshot checksum mismatch");
  const snapshot = JSON.parse(bytes.toString("utf8")) as EvidenceSnapshot;
  check(snapshot);
  if (name && normalizedIdentity(snapshot.name) !== normalizedIdentity(name)) throw new Error("Evidence snapshot identity mismatch");
  return snapshot;
}

/** Reuse only intact, exact-identity snapshots with both a reference image and documentary evidence. */
export function findReusableEvidenceSnapshot(name: string): { id: string; evidence: Evidence } | undefined {
  let files: string[];
  try {
    files = readdirSync(directory()).filter(file => /^[a-f0-9]{64}\.json$/.test(file))
      .sort((a, b) => statSync(join(directory(), b)).mtimeMs - statSync(join(directory(), a)).mtimeMs);
  } catch { return undefined; }
  for (const file of files) {
    try {
      const id = file.slice(0, -5), snapshot = loadEvidenceSnapshot(id, name), evidence = snapshot.evidence;
      const images = evidence.images ?? (evidence.image ? [evidence.image] : []);
      if (images.some(image => !image.crop) && (evidence.documents.length || evidence.pages?.length)) return { id, evidence };
    } catch { /* An unrelated or damaged snapshot must never be reused. */ }
  }
  return undefined;
}
