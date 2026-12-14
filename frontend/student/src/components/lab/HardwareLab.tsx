import { learningRevisionKey } from "../../../../../shared/circuits/learning-revision";
import "./lab-electrical.css";
import { LabLearningMentor } from "./LabLearningMentor";
import {
  circuitLearningContext,
  circuitLearningChannel,
} from "../../../../../shared/circuits/learning-context";
import { isElectricalGuidance } from "../../../../../shared/circuits/diagnostic-status";
import { OperatingModesPanel } from "./OperatingModesPanel";
import { WireColorPicker } from "./WireColorPicker";
import { LabSidebarSection } from "./LabSidebarSection";
import { WiringConnections } from "./WiringConnections";
import { ELECTRICAL_LAB_POLICY } from "../../../../../shared/circuits/electrical-policy";
import { previewElectricalPins } from "../../../../../shared/circuits/electrical-live";
import { useLiveElectrical } from "@/lib/lab/useLiveElectrical";
import type {
  ElectricalAnalysisConditions,
  WiringLanguage,
  WiringCorrection,
} from "../../../../../shared/contracts/circuit-advisory";
import { CircuitReviewPanel } from "./CircuitReviewPanel";
import { circuitDataForServer } from "../../../../../shared/circuits/contracts";
import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { generatedStatusText } from "../../../../../shared/lab/generatedComponent";
import { LabAssistBrand } from "../../../../../shared/web/LabAssistBrand";
import {
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  FilePlus2,
  Grid3x3,
  History,
  Magnet,
  Maximize,
  Pencil,
  Redo2,
  RotateCw,
  Save,
  Upload,
  Search,
  ShieldCheck,
  Trash2,
  Undo2,
  XCircle,
  ZoomIn,
  ZoomOut,
  Bookmark,
  Cable,
  PanelLeft,
  PanelRight,
  ChevronsLeftRight,
  X,
} from "lucide-react";
import {
  CATALOG,
  CATALOG_MAP,
  placedDefinition,
  CATEGORIES,
  PIN_COLORS,
  type Category,
} from "@/lib/lab/catalog";
import { usePartPreviews } from "@/lib/lab/usePartPreviews";
import { LabEngine, type Selection } from "@/lib/lab/engine";
import { uid, WIRE_COLORS, wireRadius, type PinRef } from "@/lib/lab/types";
import { useProject } from "@/lib/lab/useProject";
import { connectorFor, connectorLabels } from "@/lib/lab/wireCompatibility";
import { validate, type ValidationResult, type Issue } from "@/lib/lab/validate";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import type * as THREE from "three";

type DialogKind = null | "new" | "rename" | "version" | "history";
// Engine internals read by the development-only browser acceptance hook.
type AcceptanceEngine = {
  camera: THREE.Camera;
  parts: Map<string, { group: THREE.Object3D; pins: THREE.Object3D[] }>;
  wireMeshes: Map<string, THREE.Mesh<THREE.TubeGeometry>>;
};
type AcceptanceWindow = Window & { __labAcceptance?: unknown };

export function HardwareLab({
  addComponent,
  addRequest,
  verificationFixture,
  onVerificationReview,
  verificationHybridMode,
  verificationModels,
  onVerificationHybrid,
}: {
  addComponent?: string | undefined;
  addRequest?: string | undefined;
  verificationFixture?: {
    id: string;
    data: import("@/lib/lab/types").CircuitData;
    conditions?: ElectricalAnalysisConditions;
  };
  verificationHybridMode?: "local" | "rag" | "openai";
  verificationModels?: import("../../../../../shared/circuits/contracts").CircuitModel[];
  onVerificationHybrid?: (
    id: string,
    result: ReturnType<typeof useLiveElectrical>["hybrid"],
  ) => void;
  onVerificationReview?: (
    id: string,
    review: import("../../../../../shared/contracts/circuit-advisory").WiringReview,
  ) => void;
} = {}) {
  const P = useProject();
  const [leftOpen, setLeftOpen] = useState(
      () => typeof window === "undefined" || window.innerWidth >= 900,
    ),
    [rightOpen, setRightOpen] = useState(
      () => typeof window === "undefined" || window.innerWidth >= 1100,
    );
  const [leftWidth, setLeftWidth] = useState(256),
    [rightWidth, setRightWidth] = useState(320),
    [resizing, setResizing] = useState(false);
  const panelLayout = useRef<HTMLDivElement>(null),
    restorePanels = useRef({ left: true, right: true });
  const resizePanel = (side: "left" | "right", clientX: number) => {
    const rect = panelLayout.current?.getBoundingClientRect();
    if (!rect) return;
    const other = side === "left" ? (rightOpen ? rightWidth : 0) : leftOpen ? leftWidth : 0;
    const min = side === "left" ? 190 : 220;
    const max = Math.max(min, Math.min(440, rect.width - other - 290));
    const value = side === "left" ? clientX - rect.left : rect.right - clientX;
    (side === "left" ? setLeftWidth : setRightWidth)(Math.max(min, Math.min(max, value)));
  };
  const keyboardResize = (side: "left" | "right", key: string) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
    const rect = panelLayout.current?.getBoundingClientRect();
    if (!rect) return;
    const current = side === "left" ? leftWidth : rightWidth;
    const delta = (key === "ArrowRight" ? 1 : -1) * (side === "left" ? 1 : -1) * 20;
    const width =
      key === "Home" ? (side === "left" ? 190 : 220) : key === "End" ? 440 : current + delta;
    resizePanel(side, side === "left" ? rect.left + width : rect.right - width);
  };
  const toggleFocus = () => {
    if (leftOpen || rightOpen) {
      restorePanels.current = { left: leftOpen, right: rightOpen };
      setLeftOpen(false);
      setRightOpen(false);
    } else {
      setLeftOpen(restorePanels.current.left);
      setRightOpen(restorePanels.current.right);
    }
  };
  useEffect(() => {
    const fit = () => {
      if (innerWidth < 700) {
        setLeftOpen(false);
        setRightOpen(false);
      }
    };
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, []);
  const appliedRequest = useRef<string | null>(null);
  useEffect(() => {
    if (!addComponent || !CATALOG_MAP[addComponent]) return;
    const key = addRequest ?? addComponent;
    if (appliedRequest.current === key) return;
    appliedRequest.current = key;
    addPart(addComponent, 0, 0);
  }, [addComponent, addRequest]);
  const previews = usePartPreviews();
  const { active } = P;
  const electricalDeveloper =
    import.meta.env.DEV && new URLSearchParams(location.search).get("electricalDeveloper") === "1";
  const [correctionPreview, setCorrectionPreview] = useState<{
    fix: WiringCorrection;
    key: string;
  } | null>(null);
  const [locatedTerminal, setLocatedTerminal] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [liveLanguage, setLiveLanguage] = useState<WiringLanguage>("mixed");
  const [operatingConditions, setOperatingConditions] = useState<ElectricalAnalysisConditions>({});
  const [electricalVariants, setElectricalVariants] = useState<Record<string, string>>({});
  useEffect(() => setElectricalVariants({}), [active.id]);
  const activeElectricalVariants = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(electricalVariants).filter(([id]) =>
          active.data.parts.some((p) => p.id === id),
        ),
      ),
    [electricalVariants, active.data.parts],
  );
  const activeOperatingConditions = useMemo(
    () => ({
      ...operatingConditions,
      virtualProfiles: true,
      boardPowerModes: Object.fromEntries(
        Object.entries(operatingConditions.boardPowerModes ?? {}).filter(([id]) =>
          active.data.parts.some((p) => p.id === id),
        ),
      ),
      pinFunctions: Object.fromEntries(
        Object.entries(operatingConditions.pinFunctions ?? {}).filter(([id]) =>
          active.data.parts.some((p) => p.id === id),
        ),
      ),
      firmwareLibraries: Object.fromEntries(
        Object.entries(operatingConditions.firmwareLibraries ?? {}).filter(([id]) =>
          active.data.parts.some((p) => p.id === id),
        ),
      ),
    }),
    [operatingConditions, active.data.parts],
  );
  const live = useLiveElectrical(
    active.data,
    (import.meta.env.DEV && verificationModels) || P.models,
    liveLanguage,
    activeElectricalVariants,
    activeOperatingConditions,
    import.meta.env.DEV && verificationFixture ? (verificationHybridMode ?? "local") : undefined,
  );
  const learningContextOwner = useRef(Symbol("mounted-circuit-lab"));
  useEffect(() => {
    circuitLearningChannel.publish(
      learningContextOwner.current,
      circuitLearningContext(
        active.data,
        CATALOG_MAP,
        live.localComplete ? live.review : undefined,
      ),
    );
  }, [active.data, live.review, live.localComplete]);
  useEffect(() => {
    const owner = learningContextOwner.current;
    return () => circuitLearningChannel.clear(owner);
  }, []);
  const mentorRevision = useMemo(() => learningRevisionKey(live.key), [live.key]);
  const mentorCircuitState = {
    data: active.data,
    models: P.models,
    conditions: {
      ...activeOperatingConditions,
      componentVariants: {
        ...activeOperatingConditions.componentVariants,
        ...activeElectricalVariants,
      },
    },
    revision: mentorRevision,
    review: live.localComplete ? live.review : undefined,
  };
  const mentorCircuitRef = useRef(mentorCircuitState);
  mentorCircuitRef.current = mentorCircuitState;
  // Explicit development-only fixture loader: never available on the remote student workspace.
  const verificationLoaded = useRef<string>("");
  useEffect(() => {
    if (
      !import.meta.env.DEV ||
      P.remote ||
      !verificationFixture ||
      verificationLoaded.current === verificationFixture.id
    )
      return;
    verificationLoaded.current = verificationFixture.id;
    setRightOpen(true);
    setLeftOpen(false);
    P.edit(() => structuredClone(verificationFixture.data));
    setOperatingConditions(verificationFixture.conditions ?? {});
  }, [verificationFixture, P.remote]);
  useEffect(() => {
    if (
      import.meta.env.DEV &&
      !P.remote &&
      verificationFixture &&
      JSON.stringify(operatingConditions) ===
        JSON.stringify(verificationFixture.conditions ?? {}) &&
      live.localComplete &&
      live.review &&
      JSON.stringify(active.data) === JSON.stringify(verificationFixture.data)
    )
      onVerificationReview?.(verificationFixture.id, live.review);
  }, [
    live.review,
    live.localComplete,
    verificationFixture,
    active.data,
    operatingConditions,
    P.remote,
    onVerificationReview,
  ]);

  useEffect(() => {
    if (
      import.meta.env.DEV &&
      verificationFixture &&
      live.hybrid &&
      JSON.stringify(active.data) === JSON.stringify(verificationFixture.data) &&
      JSON.stringify(operatingConditions) === JSON.stringify(verificationFixture.conditions ?? {})
    )
      onVerificationHybrid?.(verificationFixture.id, live.hybrid);
  }, [live.hybrid, verificationFixture, onVerificationHybrid, active.data, operatingConditions]);
  const hostRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<LabEngine | null>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [grid, setGrid] = useState(true);
  const [snap, setSnap] = useState(true);
  const [rotateView, setRotateView] = useState(false);
  const [pinInfo, setPinInfo] = useState<{
    ref: PinRef;
    x: number;
    y: number;
    compact?: boolean;
  } | null>(null);
  const [result, setResult] = useState<ValidationResult | null>(null);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<Category | "All">("All");
  const [wireColor, setWireColor] = useState<string>(WIRE_COLORS[2]!);
  const wireSpecRef = useRef({
    type: ELECTRICAL_LAB_POLICY.virtualWireType,
    gauge: ELECTRICAL_LAB_POLICY.virtualWireGauge,
  });
  const pRef = useRef(P);
  pRef.current = P;
  const colorRef = useRef(wireColor);
  colorRef.current = wireColor;

  const [pinStart, setPinStart] = useState<PinRef | null>(null);
  const [pinSearch, setPinSearch] = useState({ partId: "", query: "" });
  function connectPins(from: PinRef, to: PinRef) {
    if (pRef.current.readOnly) return;

    const exists = pRef.current.active.data.wires.some(
      (w) =>
        (w.from.partId === from.partId &&
          w.from.pin === from.pin &&
          w.to.partId === to.partId &&
          w.to.pin === to.pin) ||
        (w.to.partId === from.partId &&
          w.to.pin === from.pin &&
          w.from.partId === to.partId &&
          w.from.pin === to.pin),
    );
    if (exists) {
      toast("These pins are already connected");
      return;
    }
    const id = uid();
    pRef.current.edit((d) => ({
      ...d,
      wires: [
        ...d.wires,
        {
          id,
          from,
          to,
          color: colorRef.current,
          type: wireSpecRef.current.type,
          ...(wireSpecRef.current.type === "power" ? { gauge: wireSpecRef.current.gauge } : {}),
        },
      ],
    }));
    setSelection({ kind: "wire", id });
  }
  function choosePin(ref: PinRef) {
    if (!pinStart) {
      setPinStart(ref);
      return;
    }
    if (pinStart.partId === ref.partId && pinStart.pin === ref.pin) {
      setPinStart(null);
      return;
    }
    if (pRef.current.active.data.parts.some((p) => p.id === pinStart.partId))
      connectPins(pinStart, ref);
    setPinStart(null);
  }
  // engine lifecycle
  useEffect(() => {
    const eng = new LabEngine(hostRef.current!, {
      onSelect: setSelection,
      onWireStart: (pin) => {
        if (!pin) {
          engineRef.current?.setDestinationHints(new Map());
          return;
        }
        const models = Object.entries(CATALOG_MAP).map(([id, m]) => ({
          id,
          version: 1,
          definition: m,
          pins: m.pins.map((p, index) => ({ index, name: p.name, kind: p.kind, direction: p.dir })),
        }));
        engineRef.current?.setDestinationHints(
          previewElectricalPins(pRef.current.active.data, models, pin),
        );
      },
      onMovePart: (id, x, z) =>
        pRef.current.edit((d) => ({
          ...d,
          parts: d.parts.map((p) => (p.id === id ? { ...p, x, z } : p)),
        })),
      onConnect: connectPins,
      onPinInfo: setPinInfo,
      onDropPart: (type, x, z) => addPart(type, x, z),
      onWireCtrl: (id, ctrl) =>
        pRef.current.edit((d) => ({
          ...d,
          wires: d.wires.map((w) => (w.id === id ? { ...w, ctrl } : w)),
        })),
    });
    engineRef.current = eng;
    // Read-only coordinates and state for the real browser acceptance test.
    // This hook is absent from ordinary development and production builds.
    if (import.meta.env.DEV && import.meta.env["VITE_LAB_E2E"] === "1") {
      (window as AcceptanceWindow).__labAcceptance = {
        data: () => structuredClone(pRef.current.active.data),
        pin: (ref: PinRef) => eng.connectionScreenPoint(ref),
        center: (id: string) => {
          const state = eng as unknown as AcceptanceEngine,
            group = state.parts.get(id)?.group;
          if (!group) return null;
          const point = group.position.clone();
          point.y += 0.1;
          point.project(state.camera);
          return {
            x: ((point.x + 1) * hostRef.current!.clientWidth) / 2,
            y: ((1 - point.y) * hostRef.current!.clientHeight) / 2,
          };
        },
        wireGaps: () => {
          const state = eng as unknown as AcceptanceEngine;
          return pRef.current.active.data.wires.map((w) => {
            const wire = state.wireMeshes.get(w.id);
            return [w.from, w.to].map((end, index) => {
              const pin = state.parts.get(end.partId)?.pins[end.pin];
              return pin && wire
                ? pin
                    .getWorldPosition(pin.position.clone())
                    .distanceTo(wire.geometry.parameters.path.getPoint(index))
                : null;
            });
          });
        },
      };
    }
    return () => {
      delete (window as AcceptanceWindow).__labAcceptance;
      eng.dispose();
    };
  }, []);

  useEffect(() => {
    const wires = new Map<string, string>(),
      parts = new Map<string, string>(),
      pins = new Map<string, string>();
    for (const f of [...live.findings].sort(
      (a, b) => (a.severity === "error" ? 1 : 0) - (b.severity === "error" ? 1 : 0),
    )) {
      const color =
        f.state === "confirmed"
          ? "#e5484d"
          : f.state === "conditional"
            ? "#f59e0b"
            : isElectricalGuidance(f.code)
              ? "#3b82f6"
              : "#687583";
      f.wireIds.forEach((id) => wires.set(id, color));
      f.pins.forEach((id) => pins.set(id, color));
    }
    if (selection?.kind === "wire") {
      const wire = active.data.wires.find((w) => w.id === selection.id);
      for (const e of wire ? [wire.from, wire.to] : []) {
        const p = active.data.parts.find((p) => p.id === e.partId),
          name = p ? CATALOG_MAP[p.type]?.pins[e.pin]?.name : undefined;
        if (name && !pins.has(e.partId + ":" + name)) pins.set(e.partId + ":" + name, "#0d9488");
      }
    }
    if (locatedTerminal) pins.set(locatedTerminal, "#3980b1");
    engineRef.current?.setElectricalHighlights(wires, parts, pins);
  }, [live.findings, selection, locatedTerminal, active.data]);
  const flagged = useMemo(() => {
    const s = new Set<string>();
    result?.issues
      .filter((i) => i.severity === "error")
      .forEach((i) => i.partIds.forEach((p) => s.add(p)));
    return s;
  }, [result]);

  useEffect(() => {
    engineRef.current?.setData(structuredClone(active.data), selection, flagged);
  }, [active.data, selection, flagged]);
  useEffect(
    () =>
      engineRef.current?.setDraftWireRadius(
        wireRadius(ELECTRICAL_LAB_POLICY.virtualWireType, ELECTRICAL_LAB_POLICY.virtualWireGauge),
      ),
    [],
  );
  useEffect(() => engineRef.current?.setGrid(grid), [grid]);
  useEffect(() => engineRef.current?.setSnap(snap), [snap]);
  useEffect(
    () => engineRef.current?.setCameraMode(P.readOnly || P.archiveLoading || rotateView),
    [P.readOnly, P.archiveLoading, rotateView],
  );
  useEffect(() => {
    setResult(null);
    setSelection(null);
  }, [active.id]);

  function addPart(type: string, x?: number, z?: number) {
    const [cx, cz] = x === undefined ? engineRef.current!.centerPoint() : [x, z!];
    const id = uid();
    pRef.current.edit((d) => ({
      ...d,
      parts: [
        ...d.parts,
        {
          id,
          type,
          x: cx,
          z: cz,
          rot: 0,
          ...(type === "dc-motor"
            ? { electricalVariant: "mabuchi-fa130ra18100" }
            : type === "buzzer"
              ? { electricalVariant: "samesky-cmi1295-0585t-v103" }
              : {}),
          ...(type === "l298n"
            ? { moduleSettings: { regulatorEnabled: true } }
            : ["relay-2", "relay-8"].includes(type)
              ? { moduleSettings: { relaySupplyJumper: true } }
              : {}),
          ...(type === "power-source" ? { voltage: 5 } : {}),
        },
      ],
    }));
    setSelection({ kind: "part", id });
  }
  const rotateSel = () => {
    if (selection?.kind !== "part") return;
    P.edit((d) => ({
      ...d,
      parts: d.parts.map((p) => (p.id === selection.id ? { ...p, rot: (p.rot + 1) % 4 } : p)),
    }));
  };
  const deleteSel = () => {
    if (!selection) return;
    if (selection.kind === "part") {
      P.edit((d) => ({
        parts: d.parts.filter((p) => p.id !== selection.id),
        wires: d.wires.filter(
          (w) => w.from.partId !== selection.id && w.to.partId !== selection.id,
        ),
      }));
    } else P.edit((d) => ({ ...d, wires: d.wires.filter((w) => w.id !== selection.id) }));
    setSelection(null);
  };
  const runValidate = () => setReviewOpen(true);

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input,textarea")) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) P.redo();
        else P.undo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        P.redo();
      } else if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void Promise.resolve(P.save()).then((ok) => {
          if (ok !== false) toast.success("Circuit saved");
        });
      } else if (e.key === "r" || e.key === "R") rotateSel();
      else if (e.key === "Delete" || e.key === "Backspace") deleteSel();
      else if (e.key === "Escape") {
        setSelection(null);
        setPinInfo(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const parts = CATALOG.filter(
    (c) =>
      (!P.remote || P.models.some((m) => m.id === c.id)) &&
      !["resistor-220", "resistor-10k"].includes(c.id) &&
      (cat === "All" || c.category === cat) &&
      c.name.toLowerCase().includes(query.toLowerCase()),
  );
  const selPart =
    selection?.kind === "part" ? active.data.parts.find((p) => p.id === selection.id) : undefined;
  const selWire =
    selection?.kind === "wire" ? active.data.wires.find((w) => w.id === selection.id) : undefined;
  const pinLabel = (r: PinRef) => {
    const part = active.data.parts.find((p) => p.id === r.partId);
    const def = part && placedDefinition(part);
    return def ? `${def.name} · ${def.pins[r.pin]?.name}` : "?";
  };
  const pinConnections = (r: PinRef) =>
    active.data.wires.filter(
      (w) =>
        (w.from.partId === r.partId && w.from.pin === r.pin) ||
        (w.to.partId === r.partId && w.to.pin === r.pin),
    ).length;

  const openText = (k: DialogKind, initial = "") => {
    setText(initial);
    setDialog(k);
  };
  const submitText = async () => {
    const v = text.trim();
    if (!v) return;
    if (dialog === "new" && (await P.createCircuit(v)) === false) return;
    if (dialog === "rename" && (await P.renameCircuit(active.id, v)) === false) return;
    if (dialog === "version") {
      const ok = await P.saveVersion(v);
      if (ok === false) return;
      toast.success(`Version "${v}" saved`);
    }
    setDialog(null);
  };

  return (
    <div className="hardware-lab flex h-screen flex-col bg-background text-foreground">
      <Toaster position="bottom-center" />
      {active.data.parts.some((part) => part.type.startsWith("generated-")) && (
        <div role="status" className="border-b bg-amber-100 px-3 py-2 text-xs text-amber-950">
          <p>
            AI-generated component models are unverified. Grey pins have no documented function;
            wires to them cannot be confirmed as safe. Consult a manufacturer source before wiring.
          </p>
          {[...new Set(active.data.parts.map((part) => part.type))]
            .filter((type) => type.startsWith("generated-") && CATALOG_MAP[type])
            .map((type) => (
              <p key={type} className="mt-0.5">
                <b>{CATALOG_MAP[type]!.name}:</b> {generatedStatusText(CATALOG_MAP[type]!)}
              </p>
            ))}
        </div>
      )}
      {P.readOnly && (
        <div role="status" className="bg-mint px-4 py-2 text-xs">
          Read only · Open a personal circuit or create a new one from My Circuits
        </div>
      )}
      {P.archiveError && <div role="alert">{P.archiveError}</div>}

      <Dialog open={reviewOpen} onOpenChange={setReviewOpen}>
        <DialogContent className="circuit-advisory-dialog">
          <DialogHeader>
            <DialogTitle>Wiring review · مراجعة التسبيك</DialogTitle>
          </DialogHeader>
          <CircuitReviewPanel
            dataKey={JSON.stringify({
              data: active.data,
              componentVariants: activeElectricalVariants,
              operatingConditions: activeOperatingConditions,
            })}
            componentVariants={activeElectricalVariants}
            analysisConditions={activeOperatingConditions}
            localReview={live.localComplete ? live.review : undefined}
            models={P.models}
            readOnly={P.readOnly}
            onVariant={(id, variant) =>
              setElectricalVariants((old) => {
                const next = { ...old };
                if (variant === "generic-unverified") delete next[id];
                else next[id] = variant;
                return next;
              })
            }
            getData={() => circuitDataForServer(active.data, P.models, CATALOG_MAP)}
            onHighlight={(finding) => {
              const wire = finding.wireIds.find((id) => active.data.wires.some((w) => w.id === id));
              const part = finding.partIds.find((id) => active.data.parts.some((p) => p.id === id));
              if (wire) setSelection({ kind: "wire", id: wire });
              else if (part) setSelection({ kind: "part", id: part });
              setReviewOpen(false);
            }}
            onApply={(fix) => {
              P.edit((data) => {
                const next = structuredClone(data),
                  wire = next.wires.find((w) => w.id === fix.wireId),
                  part = next.parts.find((p) => p.id === fix.partId);
                if (!wire || !part) return data;
                const index =
                  CATALOG_MAP[part.type]?.pins.findIndex((p) => p.name === fix.pinName) ?? -1;
                if (index < 0) return data;
                wire[fix.end] = { partId: part.id, pin: index };
                return next;
              });
              toast("Correction applied to the draft. Recheck the circuit before continuing.");
            }}
          />
        </DialogContent>
      </Dialog>

      {P.remote && (
        <div className="flex justify-end px-3">
          <LabLearningMentor
            ar={liveLanguage !== "en"}
            revision={live.localComplete ? mentorRevision : undefined}
            getCircuit={() => {
              const v = mentorCircuitRef.current;
              if (!v.review) return undefined;
              return {
                revisionKey: v.revision,
                data: circuitDataForServer(v.data, v.models, CATALOG_MAP),
                analysisConditions: v.conditions,
              };
            }}
          />
        </div>
      )}
      {/* ===== Toolbar */}
      <header className="lab-main-toolbar flex h-14 shrink-0 items-center gap-1 border-b bg-panel px-3">
        <div className="flex items-center gap-2 pr-3">
          <div className="leading-tight">
            <div className="flex items-center gap-1">
              <LabAssistBrand size={11} />
              <span className="text-[11px] text-muted-foreground">· Lab</span>
            </div>
            <div className="text-xs text-muted-foreground">{P.project.name}</div>
          </div>
        </div>
        <Sep />
        <DropdownMenu>
          <DropdownMenuTrigger className="tool-btn max-w-56 font-semibold">
            <Cable className="size-4 text-primary" />
            <span className="truncate">{active.name}</span>
            {P.dirty && (
              <span className="size-1.5 rounded-full bg-warning" title="Unsaved changes" />
            )}
            <ChevronDown className="size-3.5 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="lab-ui-surface w-64">
            <DropdownMenuLabel>Circuits in this project</DropdownMenuLabel>
            {P.project.circuits.map((c) => (
              <DropdownMenuItem
                key={c.id}
                onClick={() => P.switchCircuit(c.id)}
                className="justify-between"
              >
                <span className={c.id === active.id ? "font-semibold text-primary" : ""}>
                  {c.name}
                </span>
                <span className="font-mono text-[10px] text-muted-foreground">
                  {c.data.parts.length} parts
                </span>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => openText("rename", active.name)}>
              <Pencil className="size-4" />
              Rename current
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={P.project.circuits.length < 2}
              onClick={() => P.deleteCircuit(active.id)}
              className="text-destructive"
            >
              <Trash2 className="size-4" />
              Archive current circuit
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Sep />
        <button
          className="tool-btn"
          disabled={P.busy || P.archiveLoading}
          onClick={() => openText("new", `Circuit ${P.project.circuits.length + 1}`)}
        >
          <FilePlus2 className="size-4" />
          New Circuit
        </button>
        <button
          className="tool-btn"
          disabled={P.readOnly || P.archiveLoading}
          onClick={() => {
            if (P.readOnly) return;
            void Promise.resolve(P.save()).then((ok) => {
              if (ok !== false) toast.success("Circuit saved");
            });
          }}
        >
          <Save className="size-4" />
          Save
        </button>
        {P.remote && (
          <button
            type="button"
            className="tool-btn"
            disabled={
              P.busy ||
              P.dirty ||
              P.readOnly ||
              !P.record ||
              P.record.ownerId !== P.workspace?.actorId
            }
            title={
              P.dirty
                ? "Save your edits before publishing · احفظ التعديلات قبل النشر"
                : "Publish a saved, view-only version · نشر نسخة محفوظة للعرض فقط. Copy permissions remain in My Circuits."
            }
            onClick={async () => {
              const record = P.record;
              if (
                !record ||
                P.dirty ||
                P.busy ||
                P.readOnly ||
                record.ownerId !== P.workspace?.actorId
              )
                return;
              const ok = await P.command({
                action: "publish",
                id: record.id,
                versionId: record.headVersion,
                name: record.name,
                mode: "VIEW",
              });
              if (ok)
                toast.success(
                  liveLanguage === "en"
                    ? "Published for viewing. Your saved versions remain unchanged."
                    : "تم نشر نسخة للعرض؛ النسخ المحفوظة بقيت كما هي.",
                );
            }}
          >
            <Upload className="size-4" />
            Publish
          </button>
        )}
        <Link
          className="tool-btn"
          to="/circuits"
          onClick={(event) => {
            if (P.dirty) {
              event.preventDefault();
              toast.error("Save your circuit changes before leaving the editor.");
            }
          }}
        >
          <History className="size-4" /> My Circuits
        </Link>
        <button
          className="tool-btn"
          disabled={P.readOnly}
          onClick={() => openText("version", `v${active.versions.length + 1}`)}
        >
          <Bookmark className="size-4" />
          Save Version
        </button>
        <button className="tool-btn" onClick={() => setDialog("history")}>
          <History className="size-4" />
          History
        </button>
        <Sep />
        <button className="tool-btn" title="Undo (Ctrl+Z)" disabled={!P.canUndo} onClick={P.undo}>
          <Undo2 className="size-4" />
        </button>
        <button className="tool-btn" title="Redo (Ctrl+Y)" disabled={!P.canRedo} onClick={P.redo}>
          <Redo2 className="size-4" />
        </button>
        <Sep />
        <button className="tool-btn" title="Zoom in" onClick={() => engineRef.current?.zoom(1.2)}>
          <ZoomIn className="size-4" />
        </button>
        <button
          className="tool-btn"
          title="Zoom out"
          onClick={() => engineRef.current?.zoom(1 / 1.2)}
        >
          <ZoomOut className="size-4" />
        </button>
        <button
          className="tool-btn"
          title="Reset view"
          onClick={() => engineRef.current?.resetView()}
        >
          <Maximize className="size-4" />
        </button>
        <button
          className="tool-btn"
          disabled={P.readOnly || P.archiveLoading}
          data-active={P.readOnly || rotateView}
          aria-pressed={P.readOnly || rotateView}
          title="Rotate freely around components; turn off to move parts and connect pins"
          onClick={() => {
            engineRef.current?.setCameraMode(P.readOnly || !rotateView);
            setRotateView(!rotateView);
          }}
        >
          <RotateCw className="size-4" />
          Rotate view
        </button>
        <button
          className="tool-btn"
          disabled={selection?.kind !== "part"}
          onClick={() => engineRef.current?.focusSelection()}
        >
          Focus part
        </button>
        <button
          className="tool-btn"
          title="View top of components"
          onClick={() => engineRef.current?.viewSide("top")}
        >
          Top
        </button>
        <button
          className="tool-btn"
          title="View underside and solder joints"
          onClick={() => engineRef.current?.viewSide("bottom")}
        >
          Underneath
        </button>
        <Sep />
        <button className="tool-btn" data-active={grid} onClick={() => setGrid(!grid)}>
          <Grid3x3 className="size-4" />
          Grid
        </button>
        <button className="tool-btn" data-active={snap} onClick={() => setSnap(!snap)}>
          <Magnet className="size-4" />
          Snap
        </button>
        <div className="flex-1" />
        <Button onClick={() => setReviewOpen(true)} size="sm">
          <ShieldCheck className="size-4" />
          Wiring review · مراجعة التسبيك
        </Button>
        <button className="tool-btn" onClick={runValidate}>
          Electrical details
        </button>
      </header>

      <div className="lab-panel-toolbar">
        <div>
          <button
            aria-controls="lab-library"
            aria-expanded={leftOpen}
            onClick={() => setLeftOpen((value) => !value)}
          >
            <PanelLeft size={15} />
            {leftOpen ? "Hide library" : "Show library"}
          </button>
          <button
            aria-controls="lab-inspector"
            aria-expanded={rightOpen}
            onClick={() => setRightOpen((value) => !value)}
          >
            <PanelRight size={15} />
            {rightOpen ? "Hide inspector" : "Show inspector"}
          </button>
        </div>
        <div className="lab-toolbar-wire-colors" role="group" aria-label="New wire color">
          <span>
            {selWire
              ? liveLanguage === "en"
                ? "Selected wire color"
                : "لون السلك المحدد"
              : liveLanguage === "en"
                ? "New wire color"
                : "لون السلك الجديد"}
          </span>
          <WireColorPicker
            value={selWire?.color ?? wireColor}
            disabled={Boolean(selWire && P.readOnly)}
            onChange={(color) => {
              setWireColor(color);
              if (selWire && !P.readOnly)
                P.edit((data) => ({
                  ...data,
                  wires: data.wires.map((w) => (w.id === selWire.id ? { ...w, color } : w)),
                }));
            }}
          />
        </div>
        <button
          className="lab-focus-button"
          aria-pressed={!leftOpen && !rightOpen}
          onClick={toggleFocus}
        >
          <ChevronsLeftRight size={15} />
          {leftOpen || rightOpen ? "Workspace only" : "Restore panels"}
        </button>
      </div>
      <div
        ref={panelLayout}
        className={`lab-panel-layout flex min-h-0 flex-1 ${resizing ? "lab-is-resizing" : ""}`}
      >
        {/* ===== Library */}
        <aside
          id="lab-library"
          className={`lab-side-panel lab-library-panel flex shrink-0 flex-col border-r bg-panel ${leftOpen ? "" : "lab-panel-hidden"}`}
          style={{ width: leftWidth }}
        >
          <div className="space-y-2 border-b p-3">
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold">Component Library</h2>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10px] text-muted-foreground">
                  {CATALOG.length} parts
                </span>
                <button
                  aria-label="Hide component library"
                  className="lab-panel-close"
                  onClick={() => setLeftOpen(false)}
                >
                  <X size={13} />
                </button>
              </div>
            </div>
            <div className="relative">
              <Search className="absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search parts…"
                className="h-8 pl-7 text-sm"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {(["All", ...CATEGORIES] as const).map((c) => (
                <button
                  key={c}
                  onClick={() => setCat(c)}
                  data-active={cat === c}
                  className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground data-[active=true]:border-primary data-[active=true]:bg-accent data-[active=true]:text-accent-foreground"
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-2">
            {parts.map((c) => (
              <div
                key={c.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData("application/x-part", c.id);
                  e.dataTransfer.effectAllowed = "copy";
                }}
                onDoubleClick={() => addPart(c.id)}
                title="Drag into the workspace (or double-click)"
                className="lab-library-item group mb-1 flex cursor-grab items-center gap-2.5 rounded-md border border-transparent p-2 hover:border-border hover:bg-card active:cursor-grabbing"
              >
                <div className="component-preview">
                  {previews[c.id] ? (
                    <img
                      src={previews[c.id]}
                      alt={c.name}
                      width={96}
                      height={72}
                      draggable={false}
                    />
                  ) : (
                    <span className="text-[9px] text-muted-foreground">Preview unavailable</span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium leading-snug">{c.name}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {c.category} · {c.pins.length} pins
                  </div>
                </div>
              </div>
            ))}
            {!parts.length && (
              <p className="p-4 text-center text-sm text-muted-foreground">No parts match.</p>
            )}
          </div>
          <div className="border-t p-3 text-[11px] leading-relaxed text-muted-foreground">
            Drag a pin onto another pin to wire it. Drag empty space to pan, scroll to zoom.{" "}
            <kbd className="font-mono">R</kbd> rotate · <kbd className="font-mono">Del</kbd> delete
          </div>
        </aside>

        {/* ===== Workspace */}
        {leftOpen && (
          <div
            className="lab-panel-resizer"
            role="separator"
            aria-label="Resize component library"
            aria-orientation="vertical"
            aria-valuemin={190}
            aria-valuemax={440}
            aria-valuenow={leftWidth}
            tabIndex={0}
            onKeyDown={(event) => {
              if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
                event.preventDefault();
                keyboardResize("left", event.key);
              }
            }}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              setResizing(true);
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId))
                resizePanel("left", event.clientX);
            }}
            onPointerUp={() => setResizing(false)}
            onLostPointerCapture={() => setResizing(false)}
          >
            <i />
          </div>
        )}
        <main className="lab-workspace relative min-w-0 flex-1">
          <div ref={hostRef} className="absolute inset-0" />
          {selPart && (
            <div
              className="lab-selected-part-actions"
              role="group"
              aria-label="Selected component controls"
            >
              <span>{placedDefinition(selPart).name}</span>
              <button
                type="button"
                disabled={P.readOnly || P.archiveLoading}
                onClick={rotateSel}
                title="Rotate selected component 90° · تدوير القطعة المحددة"
              >
                <RotateCw size={15} />
                {liveLanguage === "en" ? "Rotate part" : "تدوير القطعة"} <b>{selPart.rot * 90}°</b>
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.focusSelection()}
                title="Focus selected component · تقريب القطعة"
              >
                <Maximize size={15} />
                {liveLanguage === "en" ? "Focus" : "تقريب"}
              </button>
            </div>
          )}
          <div
            className="lab-view-navigation"
            role="group"
            aria-label="Move camera · تحريك المنظر"
            dir="ltr"
          >
            <button
              className="lab-view-up"
              type="button"
              aria-label="Move view up · تحريك المنظر للأعلى"
              title="Move view up · للأعلى"
              onClick={() => engineRef.current?.panView(0, 1)}
            >
              <ArrowUp size={17} />
            </button>
            <button
              className="lab-view-left"
              type="button"
              aria-label="Move view left · تحريك المنظر لليسار"
              title="Move view left · لليسار"
              onClick={() => engineRef.current?.panView(-1, 0)}
            >
              <ArrowLeft size={17} />
            </button>
            <button
              className="lab-view-center"
              type="button"
              aria-label="Center circuit · توسيط الدارة"
              title="Center circuit · إظهار الدارة كاملة"
              onClick={() => engineRef.current?.resetView()}
            >
              <Maximize size={16} />
            </button>
            <button
              className="lab-view-right"
              type="button"
              aria-label="Move view right · تحريك المنظر لليمين"
              title="Move view right · لليمين"
              onClick={() => engineRef.current?.panView(1, 0)}
            >
              <ArrowRight size={17} />
            </button>
            <button
              className="lab-view-down"
              type="button"
              aria-label="Move view down · تحريك المنظر للأسفل"
              title="Move view down · للأسفل"
              onClick={() => engineRef.current?.panView(0, -1)}
            >
              <ArrowDown size={17} />
            </button>
          </div>
          <div className="pointer-events-none absolute bottom-3 left-3 rounded-md border bg-card/90 px-2 py-1 font-mono text-[11px] text-muted-foreground backdrop-blur">
            {active.data.parts.length} parts · {active.data.wires.length} wires
          </div>
          {pinInfo &&
            (() => {
              const part = active.data.parts.find((p) => p.id === pinInfo.ref.partId);
              const def = part && placedDefinition(part);
              const pin = def?.pins[pinInfo.ref.pin];
              if (!pin || !def) return null;
              const host = hostRef.current!.getBoundingClientRect();
              if (pinInfo.compact)
                return (
                  <div
                    role="tooltip"
                    className="pin-hover-label"
                    style={{
                      left: Math.max(0, Math.min(pinInfo.x - host.left + 14, host.width - 240)),
                      top: Math.max(0, Math.min(pinInfo.y - host.top + 14, host.height - 48)),
                    }}
                  >
                    {pin.physicalNumber ? `Pin ${pin.physicalNumber} · ` : ""}
                    {pin.name}
                    {pin.label && pin.label !== pin.name ? ` (${pin.label})` : ""}
                  </div>
                );
              return (
                <div
                  className="pointer-events-none absolute z-20 w-52 rounded-lg border bg-popover p-3 text-sm shadow-lg"
                  style={{
                    left: Math.min(pinInfo.x - host.left + 12, host.width - 220),
                    top: pinInfo.y - host.top + 12,
                  }}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="size-2.5 rounded-full"
                      style={{ background: PIN_COLORS[pin.kind] }}
                    />
                    <span className="font-mono font-semibold">
                      {pin.physicalNumber ? `Pin ${pin.physicalNumber} · ${pin.name}` : pin.name}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-muted-foreground">{def.name}</div>
                  <dl className="mt-2 grid grid-cols-2 gap-y-1 font-mono text-xs">
                    <dt className="text-muted-foreground">Type</dt>
                    <dd className="uppercase">{pin.unverified ? "Unknown" : pin.kind}</dd>
                    {def.id.startsWith("generated-") && (
                      <>
                        <dt className="text-muted-foreground">Evidence</dt>
                        <dd>{pin.unverified ? "Not documented" : "Datasheet"}</dd>
                        <dt className="text-muted-foreground">Position</dt>
                        <dd>{pin.positionSource ?? "approximate"}</dd>
                      </>
                    )}
                    <dt className="text-muted-foreground">Connector</dt>
                    <dd>{connectorLabels[connectorFor(part!.type, pinInfo.ref.pin)]}</dd>
                    <dt className="text-muted-foreground">Direction</dt>
                    <dd className="uppercase">{pin.dir}</dd>
                    <dt className="text-muted-foreground">Voltage</dt>
                    <dd>
                      {pin.voltage !== undefined
                        ? `${pin.voltage} V`
                        : pin.kind === "ground"
                          ? "0 V"
                          : "—"}
                    </dd>
                    {pin.functions && (
                      <>
                        <dt className="text-muted-foreground">Functions</dt>
                        <dd className="break-words">{pin.functions}</dd>
                      </>
                    )}
                    {pin.maxCurrent !== undefined && (
                      <>
                        <dt className="text-muted-foreground">Max current</dt>
                        <dd>{pin.maxCurrent} mA</dd>
                      </>
                    )}
                    <dt className="text-muted-foreground">Wires</dt>
                    <dd>{pinConnections(pinInfo.ref)}</dd>
                  </dl>
                </div>
              );
            })()}
        </main>

        {/* ===== Right panel */}
        {rightOpen && (
          <div
            className="lab-panel-resizer"
            role="separator"
            aria-label="Resize inspector"
            aria-orientation="vertical"
            aria-valuemin={220}
            aria-valuemax={440}
            aria-valuenow={rightWidth}
            tabIndex={0}
            onKeyDown={(event) => {
              if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
                event.preventDefault();
                keyboardResize("right", event.key);
              }
            }}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              setResizing(true);
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId))
                resizePanel("right", event.clientX);
            }}
            onPointerUp={() => setResizing(false)}
            onLostPointerCapture={() => setResizing(false)}
          >
            <i />
          </div>
        )}
        <aside
          id="lab-inspector"
          className={`lab-side-panel lab-inspector-panel flex shrink-0 flex-col border-l bg-panel ${rightOpen ? "" : "lab-panel-hidden"}`}
          style={{ width: rightWidth }}
        >
          <div className="lab-sidebar-heading">
            <strong>{liveLanguage === "en" ? "Circuit workspace" : "لوحة الدارة"}</strong>
            <small>
              {liveLanguage === "en"
                ? "Open or collapse each section · scroll for more"
                : "افتح أو سكّر كل قسم · مرّر لباقي التفاصيل"}
            </small>
          </div>
          {pinStart && (
            <div className="lab-pin-start" role="status">
              {liveLanguage === "en"
                ? "Choose the destination pin"
                : "اختَر الطرف الثاني لإكمال السلك"}{" "}
              · {pinLabel(pinStart)}{" "}
              <button type="button" onClick={() => setPinStart(null)}>
                {liveLanguage === "en" ? "Cancel" : "إلغاء"}
              </button>
            </div>
          )}
          {electricalDeveloper && (
            <LabSidebarSection title="Developer electrical configuration" initiallyOpen={false}>
              <OperatingModesPanel
                data={active.data}
                value={activeOperatingConditions}
                onChange={setOperatingConditions}
                language={liveLanguage}
              />
            </LabSidebarSection>
          )}
          <LabSidebarSection
            title={liveLanguage === "en" ? "Connections" : "التوصيلات"}
            count={active.data.wires.length}
            revealKey={selWire?.id}
          >
            <WiringConnections
              data={active.data}
              selectedWire={selWire?.id}
              onSelectPart={(id) => setSelection({ kind: "part", id })}
              language={liveLanguage}
              onSelect={(id) => setSelection({ kind: "wire", id })}
              findings={live.findings}
              review={live.review}
              backgroundAnalysis={live.hybridPending}
              pending={live.pending}
              onLanguage={setLiveLanguage}
              readOnly={P.readOnly}
              onDetails={() => setReviewOpen(true)}
              technical={`${live.review?.engineVersion ?? "initializing"} · ${live.review?.runtime?.version ?? ""} · server ${live.serverRuntime?.version ?? "unavailable"} · database ${live.serverRuntime?.databaseVerified ? "verified" : "not verified"}`}
              onLocate={(id, name) => {
                setSelection({ kind: "part", id });
                setLocatedTerminal(name ? id + ":" + name : null);
              }}
              onPreview={(fix) => {
                setCorrectionPreview(fix ? { fix, key: live.key } : null);
                const wire = fix ? active.data.wires.find((w) => w.id === fix.wireId) : undefined;
                const part = fix ? active.data.parts.find((p) => p.id === fix.partId) : undefined;
                const index =
                  part && fix
                    ? CATALOG_MAP[part.type]?.pins.findIndex((p) => p.name === fix.pinName)
                    : -1;
                if (fix && wire && index !== undefined && index >= 0) {
                  const moved = { partId: fix.partId, pin: index };
                  engineRef.current?.previewConnection(
                    fix.end === "from" ? moved : wire.from,
                    fix.end === "to" ? moved : wire.to,
                  );
                } else engineRef.current?.previewConnection(null, null);
              }}
              onApply={(fix) => {
                if (
                  P.readOnly ||
                  correctionPreview?.key !== live.key ||
                  correctionPreview.fix.id !== fix.id ||
                  !live.review?.findings.some((f) => f.corrections.some((c) => c.id === fix.id))
                )
                  return;
                P.edit((data) => {
                  const next = structuredClone(data),
                    wire = next.wires.find((w) => w.id === fix.wireId),
                    part = next.parts.find((p) => p.id === fix.partId);
                  if (!wire || !part) return data;
                  const index =
                    CATALOG_MAP[part.type]?.pins.findIndex((p) => p.name === fix.pinName) ?? -1;
                  if (index < 0) return data;
                  wire[fix.end] = { partId: part.id, pin: index };
                  return next;
                });
                setCorrectionPreview(null);
                engineRef.current?.previewConnection(null, null);
              }}
            />
          </LabSidebarSection>
          <LabSidebarSection
            title={liveLanguage === "en" ? "Selected component or wire" : "القطعة أو السلك المحدد"}
            revealKey={selPart?.id ?? selWire?.id}
            initiallyOpen={false}
          >
            <section className="border-b p-3">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-semibold">Inspector</h2>
                <button
                  aria-label="Hide inspector panel"
                  className="lab-panel-close"
                  onClick={() => setRightOpen(false)}
                >
                  <X size={14} />
                </button>
              </div>
              {selPart ? (
                (() => {
                  const def = placedDefinition(selPart);
                  return (
                    <div className="space-y-3">
                      <div>
                        <div className="font-medium">{def.name}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">
                          x {selPart.x.toFixed(2)} · z {selPart.z.toFixed(2)} · {selPart.rot * 90}°
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <Button size="sm" variant="secondary" onClick={rotateSel}>
                          <RotateCw className="size-4" />
                          Rotate
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive"
                          onClick={deleteSel}
                        >
                          <Trash2 className="size-4" />
                          Delete
                        </Button>
                      </div>
                      {selPart.type === "dc-motor" && (
                        <label className="block text-xs">
                          {liveLanguage === "en"
                            ? "Motor electrical model"
                            : "النموذج الكهربائي للمحرك"}
                          <select
                            aria-label="Motor electrical model"
                            disabled={P.readOnly}
                            value={selPart.electricalVariant ?? ""}
                            onChange={(e) => {
                              const value = e.target.value;
                              P.edit((data) => ({
                                ...data,
                                parts: data.parts.map((part) => {
                                  if (part.id !== selPart.id) return part;
                                  const { electricalVariant: _, ...base } = part;
                                  return value ? { ...base, electricalVariant: value } : base;
                                }),
                              }));
                            }}
                          >
                            <option value="">
                              {liveLanguage === "en"
                                ? "Unspecified legacy motor; ratings required"
                                : "محرك سابق غير محدد؛ يلزم تصنيفه"}
                            </option>
                            <option value="mabuchi-fa130ra18100">
                              Mabuchi FA-130RA-18100 · 1.5–3V
                            </option>
                          </select>
                        </label>
                      )}
                      {["l298n", "relay-2", "relay-8"].includes(selPart.type) && (
                        <label className="block text-xs">
                          {liveLanguage === "en" ? "Module jumper" : "جمپر الموديول"}
                          <select
                            disabled={P.readOnly}
                            aria-label={
                              selPart.type === "l298n"
                                ? "5V regulator jumper"
                                : "VCC to JD-VCC jumper"
                            }
                            value={
                              (selPart.type === "l298n"
                                ? selPart.moduleSettings?.regulatorEnabled
                                : selPart.moduleSettings?.relaySupplyJumper) === undefined
                                ? "unknown"
                                : (
                                      selPart.type === "l298n"
                                        ? selPart.moduleSettings?.regulatorEnabled
                                        : selPart.moduleSettings?.relaySupplyJumper
                                    )
                                  ? "connected"
                                  : "removed"
                            }
                            onChange={(e) => {
                              const field =
                                  selPart.type === "l298n"
                                    ? "regulatorEnabled"
                                    : "relaySupplyJumper",
                                value = e.target.value;
                              P.edit((data) => ({
                                ...data,
                                parts: data.parts.map((part) => {
                                  if (part.id !== selPart.id) return part;
                                  const settings = { ...part.moduleSettings };
                                  if (value === "unknown") delete settings[field];
                                  else settings[field] = value === "connected";
                                  return { ...part, moduleSettings: settings };
                                }),
                              }));
                            }}
                          >
                            <option value="unknown">
                              {liveLanguage === "en"
                                ? "Unspecified saved state"
                                : "وضع محفوظ غير محدد"}
                            </option>
                            <option value="connected">
                              {liveLanguage === "en" ? "Connected" : "موصول"}
                            </option>
                            <option value="removed">
                              {liveLanguage === "en" ? "Removed" : "مفصول"}
                            </option>
                          </select>
                          <small>
                            {liveLanguage === "en"
                              ? "New virtual parts start connected; legacy states are preserved as unknown."
                              : "القطع الافتراضية الجديدة تبدأ موصولة؛ الحالات القديمة تبقى غير محددة."}
                          </small>
                        </label>
                      )}
                      {selPart.type === "potentiometer" && (
                        <label className="block text-xs">
                          Wiper position from END2 (%)
                          <Input
                            type="number"
                            min="0"
                            max="100"
                            step="any"
                            value={
                              selPart.potentiometerPosition === undefined
                                ? ""
                                : selPart.potentiometerPosition * 100
                            }
                            onChange={(e) => {
                              const text = e.target.value.trim();
                              if (!text) {
                                P.edit((data) => ({
                                  ...data,
                                  parts: data.parts.map((part) => {
                                    if (part.id !== selPart.id) return part;
                                    const { potentiometerPosition: _, ...unknown } = part;
                                    return unknown;
                                  }),
                                }));
                                return;
                              }
                              const value = Number(text);
                              if (!Number.isFinite(value) || value < 0 || value > 100) return;
                              P.edit((data) => ({
                                ...data,
                                parts: data.parts.map((part) =>
                                  part.id === selPart.id
                                    ? { ...part, potentiometerPosition: value / 100 }
                                    : part,
                                ),
                              }));
                            }}
                          />
                          <span>Unknown until set; ideal 10 kΩ virtual model.</span>
                        </label>
                      )}
                      {(["power-source", "xl4015"].includes(selPart.type) ||
                        selPart.type.startsWith("resistor-") ||
                        selPart.type === "ldr-bare") && (
                        <label className="block text-xs">
                          {selPart.type.startsWith("resistor-") || selPart.type === "ldr-bare"
                            ? "Resistance (Ω)"
                            : "Output voltage (V)"}
                          <Input
                            disabled={P.readOnly}
                            type="number"
                            min={
                              selPart.type.startsWith("resistor-")
                                ? 0
                                : selPart.type === "ldr-bare"
                                  ? 0.01
                                  : 0.1
                            }
                            max={
                              selPart.type.startsWith("resistor-") || selPart.type === "ldr-bare"
                                ? undefined
                                : ELECTRICAL_LAB_POLICY.maxEducationalDcVoltage
                            }
                            aria-invalid={
                              selPart.type === "power-source" &&
                              (selPart.voltage ?? 5) > ELECTRICAL_LAB_POLICY.maxEducationalDcVoltage
                            }
                            step="any"
                            value={
                              selPart.type.startsWith("resistor-") || selPart.type === "ldr-bare"
                                ? (selPart.resistance ??
                                  (selPart.type === "ldr-bare"
                                    ? ""
                                    : selPart.type === "resistor-10k"
                                      ? 10000
                                      : 220))
                                : (selPart.voltage ?? (selPart.type === "xl4015" ? 12 : 5))
                            }
                            onChange={(e) => {
                              if (selPart.type === "ldr-bare" && !e.target.value.trim()) {
                                P.edit((data) => ({
                                  ...data,
                                  parts: data.parts.map((part) => {
                                    if (part.id !== selPart.id) return part;
                                    const { resistance: _measurement, ...unmeasured } = part;
                                    return unmeasured;
                                  }),
                                }));
                                return;
                              }
                              const value = Number(e.target.value);
                              if (
                                !Number.isFinite(value) ||
                                value < 0 ||
                                (value === 0 && !selPart.type.startsWith("resistor-")) ||
                                (selPart.type === "xl4015" && value > 32)
                              )
                                return;
                              P.edit((data) => ({
                                ...data,
                                parts: data.parts.map((part) =>
                                  part.id === selPart.id
                                    ? {
                                        ...part,
                                        ...(selPart.type.startsWith("resistor-") ||
                                        selPart.type === "ldr-bare"
                                          ? { resistance: value }
                                          : { voltage: value }),
                                      }
                                    : part,
                                ),
                              }));
                            }}
                          />
                          {selPart.type === "power-source" &&
                            (selPart.voltage ?? 5) >
                              ELECTRICAL_LAB_POLICY.maxEducationalDcVoltage && (
                              <span className="lab-voltage-error" role="alert">
                                {selPart.voltage}V خارج نطاق المختبر. لا توصل التغذية؛ راجع جهد كل
                                طرف موصول. حد {ELECTRICAL_LAB_POLICY.maxEducationalDcVoltage}V هو
                                نطاق الفحص، وليس جهدًا مناسبًا لكل قطعة.
                              </span>
                            )}
                        </label>
                      )}
                      {["power-switch", "relay", "relay-2", "relay-8", "s-60-12"].includes(
                        selPart.type,
                      ) && (
                        <Button
                          variant="secondary"
                          onClick={() =>
                            P.edit((data) => ({
                              ...data,
                              parts: data.parts.map((part) =>
                                part.id === selPart.id
                                  ? {
                                      ...part,
                                      enabled: part.enabled === undefined ? true : !part.enabled,
                                    }
                                  : part,
                              ),
                            }))
                          }
                        >
                          {selPart.type === "s-60-12"
                            ? selPart.enabled === true
                              ? "Virtual DC output: 12V ON"
                              : "Enable virtual 12V DC output only"
                            : selPart.type === "power-switch"
                              ? selPart.enabled === false
                                ? "Switch OFF"
                                : "Switch ON"
                              : selPart.enabled === undefined
                                ? "Set virtual contacts: COM → NO"
                                : selPart.enabled
                                  ? "Virtual contacts: COM → NO"
                                  : "Virtual contacts: COM → NC"}
                        </Button>
                      )}
                      <div className="flex flex-wrap gap-1">
                        {def.pins.length > 60 && (
                          <label className="w-full text-xs">
                            {liveLanguage === "en"
                              ? "Find a pin (up to 60 matches shown)"
                              : "ابحث عن طرف (نعرض حتى 60 نتيجة)"}
                            <input
                              aria-label="Find component pin"
                              value={pinSearch.partId === selPart.id ? pinSearch.query : ""}
                              onChange={(e) =>
                                setPinSearch({ partId: selPart.id, query: e.target.value })
                              }
                              className="w-full rounded border p-2"
                            />
                          </label>
                        )}
                        {def.pins
                          .filter(
                            (p) =>
                              pinSearch.partId !== selPart.id ||
                              !pinSearch.query ||
                              p.name.toLowerCase().includes(pinSearch.query.toLowerCase()),
                          )
                          .slice(0, def.pins.length > 60 ? 60 : undefined)
                          .sort(
                            (a, b) =>
                              (a.physicalNumber ??
                                (a.headerRow ?? 0) * 2 + (a.headerSide === "right" ? 1 : 0)) -
                              (b.physicalNumber ??
                                (b.headerRow ?? 0) * 2 + (b.headerSide === "right" ? 1 : 0)),
                          )
                          .map((p, i) => (
                            <button
                              type="button"
                              disabled={P.readOnly}
                              aria-label={`Connect ${selPart.id}:${p.name}`}
                              aria-pressed={
                                pinStart?.partId === selPart.id &&
                                pinStart.pin === def.pins.findIndex((x) => x.name === p.name)
                              }
                              onClick={() =>
                                choosePin({
                                  partId: selPart.id,
                                  pin: def.pins.findIndex((x) => x.name === p.name),
                                })
                              }
                              key={i}
                              title={p.functions}
                              className="flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px]"
                            >
                              <span
                                className="size-1.5 rounded-full"
                                style={{ background: PIN_COLORS[p.kind] }}
                              />
                              {p.physicalNumber
                                ? `${p.physicalNumber}: ${p.name}`
                                : (p.label ?? p.name)}
                            </button>
                          ))}
                      </div>
                    </div>
                  );
                })()
              ) : selWire ? (
                <div className="space-y-3">
                  <div className="font-mono text-xs leading-relaxed">
                    <div>{pinLabel(selWire.from)}</div>
                    <div className="text-muted-foreground">↓</div>
                    <div>{pinLabel(selWire.to)}</div>
                  </div>
                  <div>
                    <div className="mb-2 text-xs font-semibold">Selected wire</div>
                    <WireOptions
                      color={selWire.color}
                      onColor={(color) =>
                        P.edit((data) => ({
                          ...data,
                          wires: data.wires.map((w) => (w.id === selWire.id ? { ...w, color } : w)),
                        }))
                      }
                    />
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Drag the teal handle on the wire to reshape its path.
                  </p>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!selWire.ctrl}
                      onClick={() =>
                        P.edit((d) => ({
                          ...d,
                          wires: d.wires.map((w) =>
                            w.id === selWire.id ? { ...w, ctrl: undefined } : w,
                          ),
                        }))
                      }
                    >
                      Reset path
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      onClick={deleteSel}
                    >
                      <Trash2 className="size-4" />
                      Delete
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">
                    Select a component or a connection from the list above. · اختَر قطعة أو سلكًا من
                    قائمة التوصيلات.
                  </p>
                </div>
              )}
            </section>
          </LabSidebarSection>
        </aside>
      </div>

      {/* ===== Dialogs */}
      <Dialog
        open={dialog === "new" || dialog === "rename" || dialog === "version"}
        onOpenChange={(o) => !o && setDialog(null)}
      >
        <DialogContent className="lab-ui-surface sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {dialog === "new"
                ? "New circuit"
                : dialog === "rename"
                  ? "Rename circuit"
                  : "Save version"}
            </DialogTitle>
          </DialogHeader>
          <Input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submitText()}
            placeholder={dialog === "version" ? "Version label" : "Circuit name"}
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button disabled={P.busy} onClick={submitText}>
              {dialog === "new" ? "Create" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "history"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="lab-ui-surface sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Version history · {active.name}</DialogTitle>
          </DialogHeader>
          <div className="max-h-80 space-y-1.5 overflow-y-auto">
            {!active.versions.length && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No saved versions yet. Use “Save Version” to create one.
              </p>
            )}
            {active.versions.map((v) => (
              <div key={v.id} className="flex items-center justify-between rounded-md border p-2.5">
                <div>
                  <div className="text-sm font-medium">{v.label}</div>
                  <div className="font-mono text-[11px] text-muted-foreground">
                    {new Date(v.date).toLocaleString()} · {v.data.parts.length} parts ·{" "}
                    {v.data.wires.length} wires
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={P.readOnly || P.dirty || P.busy}
                  onClick={() => {
                    void Promise.resolve(P.restoreVersion(v.id)).then((ok) => {
                      if (ok !== false) {
                        setDialog(null);
                        toast.success(`Restored "${v.label}"`);
                      }
                    });
                  }}
                >
                  Restore
                </Button>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Sep() {
  return <div className="mx-1 h-6 w-px bg-border" />;
}
function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-md border bg-card p-2 text-center">
      <div className={`font-mono text-lg font-semibold ${tone}`}>{value}</div>
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
    </div>
  );
}

function WireOptions({ color, onColor }: { color: string; onColor: (value: string) => void }) {
  return (
    <div className="lab-wire-options">
      <WireColorPicker value={color} onChange={onColor} />
      <p className="text-xs text-muted-foreground">
        اسحب من طرف إلى طرف. نفس أداة السلك لكل التوصيلات؛ اللون للتنظيم فقط.
      </p>
    </div>
  );
}
