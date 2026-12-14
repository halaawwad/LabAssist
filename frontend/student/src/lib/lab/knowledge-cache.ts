import type { WiringKnowledge } from "../../../../../backend/api/src/circuit-advisory/knowledge-types";
export type ApprovedKnowledgeSnapshot = {
  knowledge: WiringKnowledge;
  checksum: string;
  source: string;
};
const ordered = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(ordered)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.entries(v)
            .sort(([a], [b]) => a.localeCompare(b, "en"))
            .map(([k, x]) => [k, ordered(x)]),
        )
      : v;
export async function verifyKnowledgeSnapshot(raw: unknown): Promise<ApprovedKnowledgeSnapshot> {
  const x = raw as ApprovedKnowledgeSnapshot;
  if (
    !x ||
    x.source !== "approved-versioned-database" ||
    !/^[a-f0-9]{64}$/.test(x.checksum) ||
    !Array.isArray(x.knowledge?.facts) ||
    !Array.isArray(x.knowledge?.evidence) ||
    !Array.isArray(x.knowledge?.componentSpecs)
  )
    throw Error("Invalid approved knowledge snapshot");
  const encoded = new TextEncoder().encode(JSON.stringify(ordered(x.knowledge)));
  if (encoded.length > 2_000_000) throw Error("Knowledge cache bound");
  const actual = [...new Uint8Array(await crypto.subtle.digest("SHA-256", encoded))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  if (actual !== x.checksum) throw Error("Knowledge checksum mismatch");
  return x;
}
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("labassist-approved-electrical-knowledge", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("snapshots");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function readApprovedKnowledge() {
  const db = await database();
  try {
    const raw = await new Promise<unknown>((resolve, reject) => {
      const req = db.transaction("snapshots").objectStore("snapshots").get("approved");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return raw ? verifyKnowledgeSnapshot(raw) : undefined;
  } finally {
    db.close();
  }
}
export async function cacheApprovedKnowledge(snapshot: ApprovedKnowledgeSnapshot) {
  await verifyKnowledgeSnapshot(snapshot);
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("snapshots", "readwrite");
      tx.objectStore("snapshots").put(snapshot, "approved");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
