import type { ArchiveData, CircuitModel } from "../contracts/circuits";
export type {
  CircuitRecord,
  CircuitPublication,
  CircuitRequest,
  CircuitWorkspace,
  CircuitModel,
} from "../contracts/circuits";
/** Resolve renderer pin indexes by stable pin name; ordering is not portable. */
export function circuitDataForServer(
  data: ArchiveData,
  models: CircuitModel[],
  viewer: Record<string, { pins: { name: string }[] }>,
): ArchiveData {
  const parts = data.parts.map((p) => {
    const m = models.find(
      (m) => m.id === p.type && (!p.modelVersion || m.version === p.modelVersion),
    );
    if (!m) throw Error("Component is not available in the verified catalog: " + p.type);
    return { ...p, modelVersion: m.version };
  });
  return {
    ...data,
    parts,
    wires: data.wires.map((w) => {
      const endpoint = (e: typeof w.from) => {
        const p = parts.find((p) => p.id === e.partId);
        const m = models.find((m) => m.id === p?.type && m.version === p.modelVersion);
        const name = p ? viewer[p.type]?.pins[e.pin]?.name : undefined;
        const pin = m?.pins.find((pin) => pin.name === name);
        if (!pin) throw Error("Unverified wire endpoint");
        return { ...e, pin: pin.index, pinName: pin.name };
      };
      return { ...w, from: endpoint(w.from), to: endpoint(w.to) };
    }),
  };
}
export function circuitFailure(error: unknown) {
  const failure = error as { status?: number; detail?: string };
  if (failure?.status === 401)
    return "Your session expired. Sign in again; do not discard your screen edits.";
  if (failure?.status === 409)
    return failure.detail && /already published|Request key/.test(failure.detail)
      ? failure.detail
      : "Another teammate saved changes. Your edits are still here. Save them as an independent copy, or reload the latest version before saving.";
  if (failure?.detail) return failure.detail;
  if (failure?.status === 403)
    return "This circuit is read only or your access changed. Your edits are still here.";
  if (failure?.status === 0 || failure?.status === 503)
    return "Circuit storage is unavailable. Keep your edits and retry; nothing was discarded.";
  return error instanceof Error
    ? error.message
    : "Could not save circuits. Check the connection and retry.";
}
/** Decode a persisted circuit using the sealed model revision, including legacy unnamed pins. */
export function circuitDataForViewer(
  data: ArchiveData,
  models: CircuitModel[],
  viewer: Record<string, { pins: { name: string }[] }>,
): ArchiveData {
  const parts = new Map(data.parts.map((p) => [p.id, p]));
  for (const p of data.parts)
    if (!viewer[p.type])
      throw Error("This component is not supported by the installed viewer: " + p.type);
  return {
    ...data,
    wires: data.wires.map((w) => {
      const endpoint = (e: typeof w.from) => {
        const part = parts.get(e.partId),
          model =
            part &&
            models.find((m) => m.id === part.type && m.version === (part.modelVersion ?? 1));
        const savedPin = model?.pins.find((p) => p.index === e.pin);
        if (!part || !savedPin || (e.pinName !== undefined && e.pinName !== savedPin.name))
          throw Error("Saved circuit has an unverified pin; the source has not been changed.");
        const pin = viewer[part.type]!.pins.findIndex((p) => p.name === savedPin.name);
        if (pin < 0)
          throw Error("Saved circuit pin is unavailable in this viewer: " + savedPin.name);
        return { ...e, pin, pinName: savedPin.name };
      };
      return { ...w, from: endpoint(w.from), to: endpoint(w.to) };
    }),
  };
}
function intentFingerprint(body: Record<string, unknown>) {
  const value = JSON.parse(JSON.stringify(body)) as Record<string, unknown>;
  delete value["requestKey"];
  const stable = (v: unknown): string =>
    Array.isArray(v)
      ? "[" + v.map(stable).join(",") + "]"
      : v && typeof v === "object"
        ? "{" +
          Object.keys(v)
            .sort()
            .map((k) => JSON.stringify(k) + ":" + stable((v as Record<string, unknown>)[k]))
            .join(",") +
          "}"
        : JSON.stringify(v);
  return stable(value);
}
/** Keep one operation key across an uncertain network retry; a successful action gets a fresh key next time. */
export class CircuitIntents {
  private pending = new Map<string, string>();
  prepare(
    body: Record<string, unknown>,
    newKey: () => string,
  ): Record<string, unknown> & { requestKey: string } {
    const fingerprint = intentFingerprint(body);
    const key = this.pending.get(fingerprint) ?? newKey();
    this.pending.set(fingerprint, key);
    return { ...body, requestKey: key };
  }
  complete(body: Record<string, unknown>) {
    const fingerprint = intentFingerprint(body);
    if (this.pending.get(fingerprint) === body["requestKey"]) this.pending.delete(fingerprint);
  }
}
