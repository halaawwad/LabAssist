import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { HardwareLab } from "@/components/lab/HardwareLab";
import { useEffect, useState } from "react";
import { CATALOG_MAP } from "@/lib/lab/catalog";
import { webClient } from "../../../../shared/auth/web-session";
import type { CircuitWorkspace } from "../../../../shared/circuits/contracts";
import {
  normalizeGeneratedDefinition,
  resolvePinIndex,
} from "../../../../shared/lab/generatedComponent";
import { loadComponentAssets } from "../../../../shared/lab/componentAsset";

const PROJECT_KEY = "hardwaremate.lab.project.v1";

/**
 * Re-points saved wires that recorded a stable pin id at that pin's current index, so a
 * globally replaced generated model keeps every saved connection on the same terminal.
 */
function reconcileSavedWires() {
  const raw = localStorage.getItem(PROJECT_KEY);
  if (!raw) return;
  const project = JSON.parse(raw);
  let changed = false;
  for (const circuit of project?.circuits ?? []) {
    for (const data of [
      circuit.data,
      ...(circuit.versions ?? []).map((v: { data: unknown }) => v.data),
    ]) {
      const types = new Map<string, string>(
        (data?.parts ?? []).map((part: { id: string; type: string }) => [part.id, part.type]),
      );
      for (const wire of data?.wires ?? [])
        for (const end of [wire.from, wire.to]) {
          const def = CATALOG_MAP[types.get(end?.partId) ?? ""];
          if (!def || !end?.pinId) continue;
          const index = resolvePinIndex(def, end);
          const safeIndex = index ?? -1;
          if (safeIndex !== end.pin) {
            end.pin = safeIndex;
            changed = true;
          }
        }
    }
  }
  if (changed) localStorage.setItem(PROJECT_KEY, JSON.stringify(project));
}
import { useMarketClient } from "@/lib/market/session";

export const Route = createFileRoute("/lab")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { add?: string; request?: string; circuit?: string; version?: string } => ({
    ...(typeof search["circuit"] === "string" ? { circuit: search["circuit"] } : {}),
    ...(typeof search["version"] === "string" ? { version: search["version"] } : {}),
    ...(typeof search["add"] === "string" ? { add: search["add"] } : {}),
    ...(typeof search["request"] === "string" ? { request: search["request"] } : {}),
  }),
  ssr: false,
  head: () => ({
    meta: [
      { title: "3D Virtual Hardware Lab · LabAssist" },
      {
        name: "description",
        content:
          "Assemble and wire electronics circuits in 3D, then validate power, ground, pin types and shorts.",
      },
      { property: "og:title", content: "3D Virtual Hardware Lab · LabAssist" },
      {
        property: "og:description",
        content: "Assemble and wire electronics circuits in 3D with instant wiring validation.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: LabPage,
});

function LabPage() {
  const search = Route.useSearch();
  const client = useMarketClient();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setReady(false);
    setError("");
    const ids = new Set<string>();
    if (search.add?.startsWith("generated-")) ids.add(search.add);
    try {
      const project = JSON.parse(localStorage.getItem(PROJECT_KEY) || "null");
      for (const circuit of project?.circuits ?? []) {
        for (const data of [
          circuit.data,
          ...(circuit.versions ?? []).map((v: { data: unknown }) => v.data),
        ]) {
          for (const part of data?.parts ?? [])
            if (typeof part.type === "string" && part.type.startsWith("generated-"))
              ids.add(part.type);
        }
      }
    } catch {
      if (active) setError("Could not read saved lab components.");
      return;
    }
    // Server-saved circuits do not live in the legacy browser draft. Load their stored
    // generated identities before the viewer decodes any circuit or saved version.
    void webClient(import.meta.env)
      .authorizedRequest<CircuitWorkspace>("/circuits/workspace")
      .then((workspace) => {
        for (const circuit of workspace.circuits.filter((item) => !item.retiredAt)) {
          for (const data of [circuit.data, ...circuit.versions.map((version) => version.data)]) {
            for (const part of data.parts)
              if (part.type.startsWith("generated-")) ids.add(part.type);
          }
        }
        return Promise.all(
          [...ids].map(async (id) => {
            const part = await client.part(id);
            if (!part.generated || part.generated.id !== id)
              throw new Error("Generated model is unavailable.");
            return [id, part.generated] as const;
          }),
        );
      })
      .then(async (models) => {
        // Ready-made package models are fetched from the LabAssist API and verified before
        // the lab opens; any failure keeps the procedural model for that part.
        await loadComponentAssets(
          models.map(([, model]) => model),
          (uri) => client.componentAsset(uri),
        );
        return models;
      })
      .then((models) => {
        if (!active) return;
        for (const [id, model] of models) CATALOG_MAP[id] = normalizeGeneratedDefinition(model);
        try {
          reconcileSavedWires();
        } catch {
          // An unreadable project is reported by the lab itself; nothing is rewritten here.
        }
        setReady(true);
      })
      .catch(() => {
        if (active)
          setError(
            "Could not load a saved generated model. Reconnect and retry to protect your circuit.",
          );
      });
    return () => {
      active = false;
    };
  }, [client, search.add, retry]);
  return (
    <div className="lab-page-theme relative">
      {ready ? (
        <HardwareLab addComponent={search.add} addRequest={search.request} />
      ) : (
        <p role={error ? "alert" : "status"}>
          {error || "Loading lab models…"}{" "}
          {error && <button onClick={() => setRetry((v) => v + 1)}>Retry</button>}
        </p>
      )}
      <Link
        to="/"
        className="fixed bottom-4 right-[336px] z-50 inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground shadow-lg hover:bg-accent"
      >
        <ArrowLeft className="size-4" /> Dashboard
      </Link>
    </div>
  );
}
