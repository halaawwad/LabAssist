type HybridElectricalResponse = {
  review: WiringReview;
  mode: string;
  approvedKnowledgeChecksum?: string;
  retrievals?: { retrieval?: { passages?: unknown[] } }[];
};
import {
  readApprovedKnowledge,
  cacheApprovedKnowledge,
  verifyKnowledgeSnapshot,
  type ApprovedKnowledgeSnapshot,
} from "./knowledge-cache";
import { useEffect, useMemo, useRef, useState } from "react";
import { liveElectrical, type LiveFinding } from "../../../../../shared/circuits/electrical-live";
import { circuitDataForServer, type CircuitModel } from "../../../../../shared/circuits/contracts";
import { webClient } from "../../../../../shared/auth/web-session";
import type {
  ElectricalAnalysisConditions,
  WiringReview,
  WiringLanguage,
} from "../../../../../shared/contracts/circuit-advisory";
import type { CircuitData } from "./types";
import { CATALOG_MAP } from "./catalog";
const offlineModels = Object.entries(CATALOG_MAP).map(([id, m]) => ({
  id,
  version: 1,
  definition: {
    pins: m.pins.map((p) => ({
      name: p.name,
      kind: p.kind,
      dir: p.dir,
      ...(p.internalNet ? { internalNet: p.internalNet } : {}),
    })),
  },
  pins: m.pins.map((p, index) => ({ index, name: p.name, kind: p.kind, direction: p.dir })),
}));
export function useLiveElectrical(
  data: CircuitData,
  models: CircuitModel[],
  language: WiringLanguage,
  variants: Record<string, string> = {},
  extraConditions: ElectricalAnalysisConditions = {},
  mode: "local" | "rag" | "openai" | "auto" = (import.meta.env["VITE_WIRING_ANALYSIS_MODE"] as
    "local" | "rag" | "openai" | "auto" | undefined) ?? "auto",
) {
  const [knowledgeSnapshot, setKnowledgeSnapshot] = useState<ApprovedKnowledgeSnapshot>();
  const activeVariants = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(variants).filter(([id]) => data.parts.some((p) => p.id === id)),
      ),
    [variants, data.parts],
  );
  const key = useMemo(
    () =>
      JSON.stringify({
        parts: data.parts.map((p) => ({
          id: p.id,
          type: p.type,
          modelVersion: p.modelVersion ?? 1,
          voltage: p.voltage,
          resistance: p.resistance,
          potentiometerPosition: p.potentiometerPosition,
          enabled: p.enabled,
          moduleSettings: p.moduleSettings,
          electricalVariant: p.electricalVariant,
        })),
        wires: data.wires.map((w) => ({ id: w.id, from: w.from, to: w.to })),
        modelRevisions: data.parts.map((p) => ({
          id: p.type,
          version: p.modelVersion ?? models.find((m) => m.id === p.type)?.version ?? 1,
        })),
        variants: activeVariants,
        conditions: extraConditions,
        mode,
        knowledgeChecksum: knowledgeSnapshot?.checksum,
      }),
    [data, models, activeVariants, extraConditions, mode, knowledgeSnapshot?.checksum],
  );
  const current = useRef(key);
  current.current = key;
  const immediate = useMemo(() => liveElectrical(data, offlineModels, language), [key, language]);
  const [server, setServer] = useState<{
    key: string;
    language: WiringLanguage;
    review: WiringReview;
    hybrid?: HybridElectricalResponse;
  }>();
  const [offline, setOffline] = useState(false);
  const [hybridPendingKey, setHybridPendingKey] = useState<string>();
  const [retrieved, setRetrieved] = useState<{
    key: string;
    count: number;
  }>();
  const acquired = useRef(new Set<string>());
  useEffect(() => {
    let disposed = false,
      networkLoaded = false;
    void readApprovedKnowledge()
      .then((cached) => {
        if (cached && !disposed && !networkLoaded) setKnowledgeSnapshot(cached);
      })
      .catch(() => {});
    void webClient(import.meta.env)
      .authorizedRequest<unknown>("/circuits/advisory/knowledge", "GET")
      .then(verifyKnowledgeSnapshot)
      .then((snapshot) => {
        networkLoaded = true;
        if (!disposed) {
          setKnowledgeSnapshot(snapshot);
          void cacheApprovedKnowledge(snapshot).catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
    };
  }, []);
  useEffect(() => {
    const checksum = server?.hybrid?.approvedKnowledgeChecksum;
    if (!checksum || checksum === knowledgeSnapshot?.checksum) return;
    let disposed = false;
    void webClient(import.meta.env)
      .authorizedRequest<unknown>("/circuits/advisory/knowledge", "GET")
      .then(verifyKnowledgeSnapshot)
      .then((snapshot) => {
        if (!disposed) {
          setKnowledgeSnapshot(snapshot);
          void cacheApprovedKnowledge(snapshot).catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
    };
  }, [server?.hybrid?.approvedKnowledgeChecksum, knowledgeSnapshot?.checksum]);
  const [localFull, setLocalFull] = useState<{
    key: string;
    language: WiringLanguage;
    review: WiringReview;
  }>();
  const [localFailure, setLocalFailure] = useState<string>();
  const workerRef = useRef<Worker | undefined>(undefined);
  const currentLanguage = useRef(language);
  currentLanguage.current = language;
  useEffect(() => {
    if (typeof Worker === "undefined") return;
    const worker = new Worker(new URL("./electrical-worker.ts", import.meta.url), {
      type: "module",
    });
    workerRef.current = worker;
    worker.onmessage = (event) => {
      if (current.current !== event.data.key || currentLanguage.current !== event.data.language)
        return;
      if (event.data.review) {
        setLocalFull({
          key: event.data.key,
          language: event.data.language,
          review: event.data.review,
        });
        setLocalFailure(undefined);
      } else setLocalFailure(event.data.key);
    };
    worker.onerror = () => setLocalFailure(current.current);
    return () => {
      worker.terminate();
      workerRef.current = undefined;
    };
  }, []);
  useEffect(() => {
    const worker = workerRef.current;
    if (!worker) return;
    try {
      worker.postMessage({
        key,
        language,
        data: models.length ? circuitDataForServer(data, models, CATALOG_MAP) : data,
        models: models.length ? models : offlineModels,
        knowledge: knowledgeSnapshot?.knowledge,
        conditions: {
          ...extraConditions,
          componentVariants: { ...extraConditions.componentVariants, ...activeVariants },
        },
      });
    } catch {
      setLocalFailure(key);
    }
  }, [key, models, language, knowledgeSnapshot]);

  useEffect(() => {
    let stale = false;
    const abort = new AbortController(),
      snapshot = key;
    const timer = setTimeout(() => {
      setHybridPendingKey(mode === "local" ? undefined : snapshot);
      let canonical;
      try {
        canonical = circuitDataForServer(data, models, CATALOG_MAP);
      } catch {
        setOffline(true);
        return;
      }
      void webClient(import.meta.env)
        .authorizedRequest<HybridElectricalResponse>(
          "/circuits/advisory/hybrid",
          "POST",
          {
            data: canonical,
            language,
            mode,
            allowAi: false,
            analysisConditions: {
              ...extraConditions,
              componentVariants: { ...extraConditions.componentVariants, ...activeVariants },
            },
          },
          abort.signal,
        )
        .then((answer) => {
          if (
            stale ||
            current.current !== snapshot ||
            currentLanguage.current !== language ||
            !answer.review ||
            answer.mode !== mode
          )
            return;
          setServer({ key: snapshot, language, review: answer.review, hybrid: answer });
          setOffline(false);
          setHybridPendingKey(undefined);
          setRetrieved({
            key: snapshot,
            count: (answer.retrievals ?? []).reduce(
              (sum: number, x) => sum + (x.retrieval?.passages?.length ?? 0),
              0,
            ),
          });
        })
        .catch(() => {
          if (!stale) {
            setOffline(true);
            setHybridPendingKey(undefined);
          }
        });
    }, 550);
    return () => {
      stale = true;
      clearTimeout(timer);
      abort.abort();
    };
  }, [key, models, language, mode]);
  const full =
    localFull?.key === key && localFull.language === language ? localFull.review : undefined;
  const reviewed =
    (server?.key === key && server.language === language ? server.review : undefined) ?? full;
  const findings: LiveFinding[] = reviewed
    ? reviewed.findings.map((f) => ({
        ...f,
        state:
          f.severity === "error"
            ? "confirmed"
            : f.severity === "warning"
              ? "conditional"
              : "incomplete",
        confidence: f.severity === "error" ? "supported_rule" : "needs_information",
      }))
    : [...immediate];
  for (const local of full ? [] : immediate.filter((f) => f.state === "confirmed")) {
    const family: Record<string, string> = { SHORT: "SHORT_SOURCE", SUPPLY_RANGE: "VOLTAGE" };
    if (
      findings.some(
        (f) =>
          (f.code === local.code || f.code === family[local.code]) &&
          local.partIds.every((id) => f.partIds.includes(id)),
      )
    )
      continue;
    if (
      !findings.some(
        (f) =>
          f.code === local.code &&
          [...f.partIds].sort().join(",") === [...local.partIds].sort().join(","),
      )
    )
      findings.push(local);
  }
  if (localFailure === key && !reviewed)
    findings.push({
      id: "local-analysis-unavailable",
      code: "LOCAL_CONFIGURATION",
      severity: "information",
      state: "incomplete",
      confidence: "needs_information",
      partIds: [],
      wireIds: [],
      pins: [],
      evidenceIds: [],
      corrections: [],
      title:
        language === "en" ? "Complete local analysis unavailable" : "الفحص المحلي الكامل غير متاح",
      reason:
        language === "en"
          ? "Catalog mappings or operating modes could not be analyzed."
          : "تعذر تحليل خرائط الأطراف أو إعدادات الوظائف.",
      effect: language === "en" ? "Unknown is not safe." : "غياب المعلومات لا يعني صحة التشبيك.",
      action:
        language === "en"
          ? "Review component versions and selected operating modes."
          : "راجع نسخ القطع ووظائف الأطراف المختارة.",
    });
  return {
    key,
    findings,
    hybridPending: hybridPendingKey === key,
    review: reviewed,
    hybrid: server?.key === key && server.language === language ? server.hybrid : undefined,
    serverRuntime:
      server?.key === key && server.language === language ? server.review.runtime : undefined,
    localComplete: !!full,
    offline,
    retrievedCount: retrieved?.key === key ? retrieved.count : 0,
    pending: !reviewed && (typeof Worker !== "undefined" ? localFailure !== key : !offline),
  };
}
