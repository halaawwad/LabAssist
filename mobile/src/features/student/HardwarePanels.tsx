import { Disclosure } from "@/components/Disclosure";
import {
  normalizeGeneratedDefinition,
  reconcileIndexedWires,
} from "../../../../shared/lab/generatedComponent";
import { MobileModal as Modal } from "@/components/MobileModal";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppText, Button } from "@/components";
import { Chips, Field, Panel, kit, useCopy, SearchField } from "@/components/MobileKit";
import { useWorkspace } from "@/state/WorkspaceProvider";
import { projectFor, type Circuit } from "@/domain/workspace";
import { checkWireFit, translatedWireFit } from "@/lib/hardware/wireCompatibility";
import { CATALOG_MAP, type PartDef } from "@/lib/hardware/catalog";
import { useMarketClient } from "@/lib/market/session";
import { useDebouncedValue } from "@/lib/market/useMarketData";
import type { Part } from "@/lib/market/client";
import { WIRE_TYPES, type WireType } from "@/lib/hardware/types";
import { LabView } from "@/components/LabView";
import hardware from "../../../assets/data/hardware.json";
import { colors } from "@/theme";
export { LabView } from "@/components/LabView";

type Nodes = Circuit["versions"][number]["nodes"];
type Wires = Circuit["versions"][number]["wires"];
export { CatalogPanel } from "./StudentCatalog";
export function CircuitLabPanel() {
  const { state, actorId, act } = useWorkspace();
  const t = useCopy();
  const project = projectFor(state, actorId);
  const [name, setName] = useState("My circuit");
  const [id, setId] = useState<string | undefined>();
  const [nodes, setNodes] = useState<Nodes>([
    { model: "arduino-uno", x: -3, z: 0 },
    { model: "led-red", x: 3, z: 0 },
    { model: "resistor-220", x: 1, z: 2 },
  ]);
  const [wires, setWires] = useState<Wires>([]);
  const [search, setSearch] = useState("");
  const client = useMarketClient();
  const searchValue = useDebouncedValue(search.trim());
  const [catalogMatches, setCatalogMatches] = useState<Part[]>([]);
  const [generated, setGenerated] = useState<Record<string, PartDef>>({});
  const [modelError, setModelError] = useState("");
  const [retryModels, setRetryModels] = useState(0);
  // A stored generated part opened from the catalog (`?add=generated-…`) is placed once.
  const { add: requested } = useLocalSearchParams<{ add?: string }>();
  const placed = useRef<string | null>(null);
  useEffect(() => {
    if (typeof requested !== "string" || !requested.startsWith("generated-") || placed.current === requested) return;
    placed.current = requested;
    setNodes((old) => old.length < 20 ? [...old, { model: requested, x: (old.length % 4) * 3 - 4, z: Math.floor(old.length / 4) * 4 }] : old);
  }, [requested]);
  const nodesRef = useRef(nodes);
  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);
  const generatedIds = useMemo(() => [...new Set(nodes.map(n => n.model).filter(id => id.startsWith("generated-")))].sort().join(","), [nodes]);
  const generatedModels = useMemo(() => Object.values(generated), [generated]);
  const missingModels = generatedIds.split(",").filter(id => id && !generated[id]);
  useEffect(() => {
    if (searchValue.length < 2) return;
    const abort = new AbortController();
    void client.parts({ search: searchValue, limit: 24 }, abort.signal).then(page => {
      setCatalogMatches(page.items.filter(item => item.key.startsWith("generated-")));
    }).catch(() => { if (!abort.signal.aborted) setCatalogMatches([]); });
    return () => abort.abort();
  }, [client, searchValue]);
  useEffect(() => {
    const ids = generatedIds.split(",").filter(Boolean);
    if (!ids.length) return;
    let active = true;
    void Promise.all(ids.map(async id => {
      if (CATALOG_MAP[id]) return CATALOG_MAP[id];
      const result = await client.part(id);
      if (!result.generated || result.generated.id !== id) throw new Error("Generated model unavailable");
      return normalizeGeneratedDefinition(result.generated);
    })).then(defs => {
      if (!active) return;
      setModelError("");
      defs.forEach(def => { CATALOG_MAP[def.id] = def; });
      // Saved wires that recorded stable pin ids follow their terminals in the loaded models.
      setWires(old => reconcileIndexedWires(old, i => CATALOG_MAP[nodesRef.current[i]?.model ?? ""]));
      setGenerated(old => Object.fromEntries([...Object.entries(old), ...defs.map(def => [def.id, def])]));
    }).catch(() => { if (active) setModelError("Could not load a saved generated component. Reconnect and retry before saving."); });
    return () => { active = false; };
  }, [client, generatedIds, retryModels]);
  const [part, setPart] = useState("0");
  const [from, setFrom] = useState("0");
  const [to, setTo] = useState("1");
  const [fromPin, setFromPin] = useState("0");
  const [toPin, setToPin] = useState("0");
  const [wireKind, setWireKind] = useState("power");
  const [color, setColor] = useState("#e5484d");
  const [notice, setNotice] = useState("");
  /** First terminal chosen by touch in the 3D view; the next tap connects to it. */
  const [pending, setPending] = useState<{ node: number; pin: number } | null>(null);
  const [full, setFull] = useState(false);
  const [fullHeight, setFullHeight] = useState(300);
  const [tab, setTab] = useState("editor");
  const [version, setVersion] = useState("");
  const circuit = state.circuits.find((c) => c.id === id);
  const available = state.circuits.filter(
    (c) => c.ownerId === actorId || (c.shared && c.projectId === project?.id),
  );
  const library = state.circuits.filter(
    (c) =>
      c.published !== "private" &&
      `${c.name} ${state.users.find((u) => u.id === c.ownerId)?.name} ${state.projects.find((p) => p.id === c.projectId)?.title} ${c.versions
        .at(-1)
        ?.nodes.map((n) => CATALOG_MAP[n.model]?.name)
        .join(" ")}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  function connect() {
    connectPins(Number(from), Number(fromPin), Number(to), Number(toPin));
  }
  /** Plain-language description of one terminal for the touch selection notice. */
  function describePin(node: number, pin: number) {
    const def = CATALOG_MAP[nodes[node]?.model ?? ""],
      p = def?.pins[pin];
    if (!def || !p) return "";
    const role = p.unverified
      ? t("function not documented", "وظيفة غير موثقة")
      : `${p.kind}${p.dir ? ` · ${p.dir}` : ""}${p.voltage !== undefined ? ` · ${p.voltage} V` : ""}`;
    const where = p.positionSource && p.positionSource !== "documented" ? ` · ${t("position", "الموقع")}: ${p.positionSource}` : "";
    return `${def.name} · ${p.physicalNumber ? `${t("pin", "الطرف")} ${p.physicalNumber} · ` : ""}${p.name} (${role}${where})`;
  }
  function pressPin(node: number, pin: number) {
    if (pending && !(pending.node === node && pending.pin === pin)) {
      connectPins(pending.node, pending.pin, node, pin);
      setPending(null);
      return;
    }
    if (pending) {
      setPending(null);
      setNotice(t("Selection cleared.", "أُلغي التحديد."));
      return;
    }
    setPending({ node, pin });
    setFrom(String(node));
    setFromPin(String(pin));
    setNotice(`${t("Selected", "تم اختيار")}: ${describePin(node, pin)}. ${t("Tap another terminal to connect.", "اضغط طرفًا آخر للتوصيل.")}`);
  }
  function connectPins(a: number, ap: number, b: number, bp: number) {
    if (!nodes[a] || !nodes[b] || (a === b && ap === bp)) return;
    const data = {
      parts: nodes.map((n, i) => ({ id: String(i), type: n.model, x: n.x, z: n.z, rot: n.rot ?? 0 })),
      wires: [],
    };
    const fit = checkWireFit(
      data,
      { partId: String(a), pin: ap },
      { partId: String(b), pin: bp },
      wireKind as WireType,
    );
    const translated = translatedWireFit(fit, t("en", "ar") as "en" | "ar");
    setNotice(`${translated.title} · ${translated.message}`);
    const fromPinId = CATALOG_MAP[nodes[a]!.model]?.pins[ap]?.id,
      toPinId = CATALOG_MAP[nodes[b]!.model]?.pins[bp]?.id;
    if (fit.ok)
      setWires((old) => [
        ...old,
        {
          from: a,
          fromPin: ap,
          to: b,
          toPin: bp,
          color,
          kind: wireKind,
          ...(fromPinId ? { fromPinId } : {}),
          ...(toPinId ? { toPinId } : {}),
        },
      ]);
  }
  async function save() {
    if (missingModels.length) { setModelError("Load generated components before saving this circuit."); return; }
    if (await act({ type: "circuit.save", id, name, nodes, wires })) {
      if (!id) {
        setNotice(
          t(
            "Circuit saved. Open it from Saved circuits to continue editing.",
            "حُفظت الدارة. افتحها من الدارات المحفوظة لمتابعة تعديلها.",
          ),
        );
        setTab("saved");
      } else setNotice(t("New version saved", "تم حفظ نسخة جديدة"));
    }
  }
  return (
    <View style={kit.stack}>
      <Chips
        value={tab}
        onChange={setTab}
        options={[
          { id: "editor", label: t("Workbench", "مساحة العمل") },
          { id: "saved", label: t("Saved circuits", "الدارات المحفوظة") },
          { id: "library", label: t("Student library", "مكتبة الطلاب") },
        ]}
      />
      {tab === "editor" ? (
        <>
          <Field label={t("Circuit name", "اسم الدارة")} value={name} onChangeText={setName} />
          <LabView
            nodes={nodes}
            wires={wires}
            generated={generatedModels}
            selected={pending ? [pending] : []}
            onPinPress={pressPin}
          />
          {!!generatedIds && <AppText tone="muted">{t("AI-generated models are approximate; their pinouts are unverified. Consult the manufacturer before wiring.", "النماذج المولدة تقريبية وتوزيع أطرافها غير مؤكد. راجع الشركة المصنعة قبل التوصيل.")}</AppText>}
          {!!modelError && <><AppText tone="danger">{modelError}</AppText><Button title={t("Retry loading", "إعادة التحميل")} variant="soft" onPress={() => setRetryModels(n => n + 1)} /></>}
          <AppText variant="caption" tone="muted">
            {t(
              "Drag to orbit. Pinch to zoom. Tap a terminal, then another terminal, to connect them. No electrical simulation runs here.",
              "اسحب للدوران وكبّر بإصبعين. اضغط طرفًا ثم طرفًا آخر لتوصيلهما. لا توجد محاكاة كهربائية هنا.",
            )}
          </AppText>
          <View style={kit.wrap}>
            <Button
              title={t("Full screen", "ملء الشاشة")}
              variant="soft"
              onPress={() => setFull(true)}
            />
            <Button title={t("Save version", "حفظ نسخة")} onPress={save} />
            <Button
              title={t("New circuit", "دارة جديدة")}
              variant="ghost"
              onPress={() => {
                setId(undefined);
                setName("My circuit");
                setNodes([]);
                setWires([]);
              }}
            />
          </View>
          <Panel title={t("Add a component", "إضافة قطعة")}>
            <SearchField
              label={t("Search models", "البحث في الموديلات")}
              placeholder={t("Search saved models by name…", "ابحث في الموديلات المحفوظة بالاسم…")}
              value={search}
              onChangeText={setSearch}
            />
            {searchValue.length >= 2 && !!catalogMatches.length && <Chips
              value=""
              onChange={(model) => {
                if (nodes.length < 20) setNodes(old => [...old, { model, x: (old.length % 4) * 3 - 4, z: Math.floor(old.length / 4) * 4 }]);
              }}
              options={catalogMatches.map(item => ({ id: item.key, label: `${item.nameEn} (AI, approximate)` }))}
            />}
            <Chips
              value=""
              onChange={(model) => {
                if (nodes.length < 20)
                  setNodes((old) => [
                    ...old,
                    { model, x: (old.length % 4) * 3 - 4, z: Math.floor(old.length / 4) * 4 },
                  ]);
              }}
              options={hardware.models
                .filter((m) => m.name.toLowerCase().includes(search.toLowerCase()))
                .slice(0, search ? 12 : 6)
                .map((m) => ({ id: m.id, label: m.name }))}
            />
          </Panel>
          {!!nodes.length && (
            <Disclosure title={t("Position component", "تحريك القطعة")}>
              <Chips
                value={part}
                onChange={setPart}
                options={nodes.map((n, i) => ({
                  id: String(i),
                  label: `${i + 1}. ${CATALOG_MAP[n.model]?.name ?? n.model}`,
                }))}
              />
              <View style={kit.wrap}>
                {[
                  { label: "←", x: -0.5, z: 0 },
                  { label: "→", x: 0.5, z: 0 },
                  { label: "↑", x: 0, z: -0.5 },
                  { label: "↓", x: 0, z: 0.5 },
                ].map((move) => (
                  <Button
                    key={move.label}
                    title={move.label}
                    variant="soft"
                    onPress={() =>
                      setNodes((old) =>
                        old.map((n, i) =>
                          i === Number(part) ? { ...n, x: n.x + move.x, z: n.z + move.z } : n,
                        ),
                      )
                    }
                  />
                ))}
                <Button
                  title="⟳"
                  variant="soft"
                  onPress={() =>
                    setNodes((old) =>
                      old.map((n, i) => (i === Number(part) ? { ...n, rot: ((n.rot ?? 0) + 1) % 4 } : n)),
                    )
                  }
                />
                <Button
                  title={t("Remove", "إزالة")}
                  variant="danger"
                  onPress={() => {
                    const i = Number(part);
                    setNodes((old) => old.filter((_, j) => i !== j));
                    setWires((old) =>
                      old
                        .filter((w) => w.from !== i && w.to !== i)
                        .map((w) => ({
                          ...w,
                          from: w.from > i ? w.from - 1 : w.from,
                          to: w.to > i ? w.to - 1 : w.to,
                        })),
                    );
                    setPart("0");
                  }}
                />
              </View>
            </Disclosure>
          )}
          {nodes.length > 1 && (
            <Panel title={t("Connect a wire", "توصيل سلك")}>
              <AppText>{t("From component", "من القطعة")}</AppText>
              <Chips
                value={from}
                onChange={(v) => {
                  setFrom(v);
                  setFromPin("0");
                }}
                options={nodes.map((n, i) => ({
                  id: String(i),
                  label: `${i + 1}. ${CATALOG_MAP[n.model]?.name ?? n.model}`,
                }))}
              />
              <Chips
                value={fromPin}
                onChange={setFromPin}
                options={(CATALOG_MAP[nodes[Number(from)]?.model]?.pins ?? [])
                  .slice(0, 90)
                  .map((p, i) => ({ id: String(i), label: p.unverified ? `${p.name} (${t("function unknown", "وظيفة غير موثقة")})` : p.name }))}
              />
              <AppText>{t("To component", "إلى القطعة")}</AppText>
              <Chips
                value={to}
                onChange={(v) => {
                  setTo(v);
                  setToPin("0");
                }}
                options={nodes.map((n, i) => ({
                  id: String(i),
                  label: `${i + 1}. ${CATALOG_MAP[n.model]?.name ?? n.model}`,
                }))}
              />
              <Chips
                value={toPin}
                onChange={setToPin}
                options={(CATALOG_MAP[nodes[Number(to)]?.model]?.pins ?? [])
                  .slice(0, 90)
                  .map((p, i) => ({ id: String(i), label: p.unverified ? `${p.name} (${t("function unknown", "وظيفة غير موثقة")})` : p.name }))}
              />
              <Chips
                value={wireKind}
                onChange={setWireKind}
                options={WIRE_TYPES.map((w) => ({ id: w.value, label: w.label }))}
              />
              <Chips
                value={color}
                onChange={setColor}
                options={["#e5484d", "#2b2f33", "#12a594", "#3e9bf0", "#8e4ec6"].map((c) => ({
                  id: c,
                  label: c,
                }))}
              />
              <Button title={t("Connect", "توصيل")} onPress={connect} />
              <AppText>
                {wires.length} {t("wires", "أسلاك")}
              </AppText>
              <Button
                title={t("Remove last wire", "إزالة آخر سلك")}
                disabled={!wires.length}
                variant="ghost"
                onPress={() => setWires((old) => old.slice(0, -1))}
              />
            </Panel>
          )}
          {!!notice && (
            <Panel>
              <AppText>{notice}</AppText>
            </Panel>
          )}
        </>
      ) : (
        <>
          <SearchField
            label={t("Search student, project or component", "ابحث بالطالب أو المشروع أو القطعة")}
            placeholder={t(
              "Search student, project or component…",
              "ابحث بالطالب أو المشروع أو القطعة…",
            )}
            value={search}
            onChangeText={setSearch}
          />
          {(tab === "saved" ? available : library).map((c) => (
            <Panel key={c.id}>
              <AppText variant="heading">{c.name}</AppText>
              <AppText tone="muted">
                {state.users.find((u) => u.id === c.ownerId)?.name} · {c.versions.length}{" "}
                {t("versions", "نسخ")}
              </AppText>
              <Button
                title={t("Open latest version", "فتح آخر نسخة")}
                variant="soft"
                onPress={() => {
                  const v = (
                    tab === "library"
                      ? c.versions.find((v) => v.id === c.publishedVersionId)
                      : c.versions.at(-1)
                  )!;
                  setId(c.id);
                  setName(c.name);
                  setNodes(v.nodes);
                  setWires(reconcileIndexedWires(v.wires, (i) => CATALOG_MAP[v.nodes[i]?.model ?? ""]));
                  setTab("editor");
                  setNotice("");
                }}
              />
              {c.ownerId === actorId && (
                <>
                  <Button
                    title={
                      c.shared
                        ? t("Make private to you", "خاصة بك")
                        : t("Share with team", "مشاركة مع الفريق")
                    }
                    variant="ghost"
                    onPress={async () =>
                      await act({
                        type: "circuit.share",
                        id: c.id,
                        shared: !c.shared,
                        published: c.published,
                      })
                    }
                  />
                  <Chips
                    value={c.published}
                    onChange={async (published) =>
                      await act({
                        type: "circuit.share",
                        id: c.id,
                        shared: c.shared,
                        published: published as Circuit["published"],
                      })
                    }
                    options={[
                      { id: "private", label: t("Private", "خاصة") },
                      { id: "view", label: t("Publish: view only", "نشر للمشاهدة") },
                      { id: "copy", label: t("Publish: allow copies", "نشر مع السماح بالنسخ") },
                    ]}
                  />
                </>
              )}
              {c.ownerId !== actorId && c.published === "copy" && (
                <Button
                  title={t("Create your own copy", "إنشاء نسخة خاصة")}
                  onPress={async () => await act({ type: "circuit.copy", id: c.id })}
                />
              )}
            </Panel>
          ))}
        </>
      )}
      {circuit && tab === "editor" && (
        <Panel title={t("Version history", "النسخ المحفوظة")}>
          <Chips
            value={version}
            onChange={(v) => {
              setVersion(v);
              const snapshot = circuit.versions.find((x) => x.id === v)!;
              setNodes(snapshot.nodes);
              setWires(
                reconcileIndexedWires(snapshot.wires, (i) => CATALOG_MAP[snapshot.nodes[i]?.model ?? ""]),
              );
            }}
            options={circuit.versions.map((v, i) => ({
              id: v.id,
              label: `${i + 1} · ${new Date(v.createdAt).toLocaleTimeString()}`,
            }))}
          />
        </Panel>
      )}
      <Modal visible={full} presentationStyle="fullScreen" onRequestClose={() => setFull(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
          <Button
            title={t("Close full screen", "إغلاق ملء الشاشة")}
            variant="soft"
            onPress={() => setFull(false)}
          />
          <View
            style={{ flex: 1 }}
            onLayout={(event) => setFullHeight(event.nativeEvent.layout.height)}
          >
            <LabView
              nodes={nodes}
              wires={wires}
              generated={generatedModels}
              height={fullHeight}
              selected={pending ? [pending] : []}
              onPinPress={pressPin}
            />
            {!!generatedIds && <AppText tone="muted">{t("AI-generated models are approximate and pinouts are unverified.", "??????? ??????? ??إعادة التحميل ??? ?????.")}</AppText>}
          </View>
        </SafeAreaView>
      </Modal>
    </View>
  );
}
