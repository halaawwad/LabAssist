import {validModuleSettings} from '../circuit-advisory/module-models';
import { BadRequestException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { ArchiveData } from "../../../../shared/contracts/circuits";
type Model = { id: string; version: number; pins: { index: number; name: string }[] };
export async function normalizeCircuitInput(
  tx: Prisma.TransactionClient,
  raw: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const bad = (message: string): never => {
    throw new BadRequestException(message);
  };
  if (!Array.isArray(raw.parts) || !Array.isArray(raw.wires))
    return bad("Circuit parts and wires arrays required");
  if (raw.parts.length > 1000 || raw.wires.length > 5000) return bad("Circuit is too large");
  const data = structuredClone(raw) as unknown as ArchiveData;
  const rows = await tx.$queryRaw<
    Model[]
  >`SELECT m.id,m.version,COALESCE((SELECT jsonb_agg(jsonb_build_object('index',p.pin_index,'name',p.name)) FROM labassist_student.catalog_pins p WHERE p.model_id=m.id AND p.model_version=m.version),'[]'::jsonb) AS pins FROM labassist_student.catalog_models m WHERE m.sealed`;
  const parts = new Map<string, { part: ArchiveData["parts"][number]; model: Model }>();
  const validId = (id: unknown) => typeof id === "string" && id.length > 0 && id.length <= 128;
  const finite = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 100000;
  for (const p of data.parts) {
    if (
      !p ||
      !validId(p.id) ||
      parts.has(p.id) ||
      !finite(p.x) ||
      !finite(p.z) ||
      ![0, 1, 2, 3].includes(p.rot)
    )
      return bad("Invalid or duplicate circuit part");
    const model = rows.find((m) => m.id === p.type && m.version === (p.modelVersion ?? 1));
    if (!model) return bad("Unknown sealed catalog model");
    for (const key of ["voltage", "resistance"] as const)
      if (p[key] !== undefined && (!finite(p[key]) || p[key]! < 0))
        return bad("Invalid component value");
    if (p.potentiometerPosition !== undefined && (p.type !== "potentiometer" || !finite(p.potentiometerPosition) || p.potentiometerPosition < 0 || p.potentiometerPosition > 1)) return bad("Invalid potentiometer position");
    if (p.enabled !== undefined && typeof p.enabled !== "boolean")
      return bad("Invalid switch state");
    if(!validModuleSettings(p))return bad("Invalid or unbound module jumper setting");
    parts.set(p.id, { part: p, model });
  }
  const wires = new Set<string>();
  for (const w of data.wires) {
    if (!w || !validId(w.id) || wires.has(w.id) || !/^#[0-9a-f]{6}$/i.test(w.color))
      return bad("Invalid or duplicate circuit wire");
    wires.add(w.id);
    if (
      w.type !== undefined &&
      !["jumper-mm", "jumper-mf", "jumper-fm", "jumper-ff", "power"].includes(w.type)
    )
      return bad("Invalid wire type");
    if (w.gauge !== undefined && ![18, 20, 22].includes(w.gauge)) return bad("Invalid wire gauge");
    const ctrl = (w as typeof w & { ctrl?: unknown }).ctrl;
    if (ctrl !== undefined && (!Array.isArray(ctrl) || ctrl.length !== 2 || !ctrl.every(finite)))
      return bad("Invalid wire control point");
    for (const end of [w.from, w.to]) {
      if (!end || !Number.isInteger(end.pin) || end.pin < 0) return bad("Invalid wire endpoint");
      const model = parts.get(end.partId)?.model,
        pin = model?.pins.find((p) => p.index === end.pin);
      if (!pin) return bad("Unverified wire endpoint");
      if (end.pinName !== undefined && end.pinName !== pin.name)
        return bad("Pin name does not match the verified endpoint");
      end.pinName = pin.name;
    }
    if (w.from.partId === w.to.partId && w.from.pin === w.to.pin)
      return bad("A wire requires two different endpoints");
  }
  return data as unknown as Record<string, unknown>;
}
