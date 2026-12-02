import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, ScrollView, StyleSheet, View, useWindowDimensions, type ScrollViewInstance } from "react-native";
import { useFocusEffect } from "expo-router";
import Svg, { Circle, G, Image as SvgImage, Rect, Text as SvgText } from "react-native-svg";
import { AppText, Button } from "@/components";
import { Chips, Panel, SearchField, useCopy } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";
import type { Role } from "@/domain/workspace";
import { tableHighlighted, visibleAssignments } from "./tableModel";

type Assignment = { projectId: string | null; name: string | null; projectNumber: string | null; revision: number; highlighted: boolean; members: { id: string; name: string }[] };
type Table = { id: string; shape: "RECT" | "ROUND"; capacity: number; geometry: { cx: number; cy: number; w: number; h: number }; assignments: Assignment[] };
type Term = { id: string; name: string; isCurrent: boolean; eligibleGroupCount: number };
type Project = { id: string; name: string; projectNumber: string | null; tableId: string | null; revision: number; members?: { id: string; name: string }[] };
type Clearance = { id: string; name: string; tableId: string; revision: number; outstanding: number; damaged: number; missing: number };

const room = require("../../../../frontend/workshop/src/assets/workshop-room-clean.png");
const rect = require("../../../../frontend/workshop/src/assets/workshop-table-rect.png");
const round = require("../../../../frontend/workshop/src/assets/workshop-table-round.png");

export function LiveWorkshopMap({ role }: { role: Role }) {
  const t = useCopy();
  const { width: screenWidth } = useWindowDimensions();
  const [tables, setTables] = useState<Table[] | null>(null);
  const [terms, setTerms] = useState<Term[]>([]);
  const [term, setTerm] = useState("");
  const [projects, setProjects] = useState<Project[]>([]);
  const [tableId, setTableId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [swapId, setSwapId] = useState("");
  const [capacity, setCapacity] = useState("1");
  const [clearance, setClearance] = useState<Clearance[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [zoom, setZoom] = useState(3);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const manager = role === "workshop";
  const refresh = useCallback(async () => {
    try {
      const data = await authClient.authorizedRequest<Table[]>("/workshop-tables");
      setTables(data); setError("");
      if (manager) {
        const available = await authClient.authorizedRequest<Term[]>("/workshop-tables/terms");
        setTerms(available);
        const current = term || available.find(item => item.isCurrent && item.eligibleGroupCount > 0)?.id || available.find(item => item.isCurrent)?.id || "";
        if (!term && current) setTerm(current);
        setProjects(current ? await authClient.authorizedRequest<Project[]>(`/workshop-tables/projects?termId=${encodeURIComponent(current)}`) : []);
      }
    } catch { setError("load"); }
  }, [manager, term]);
  useFocusEffect(useCallback(() => {
    void refresh();
    const sub = AppState.addEventListener("change", state => { if (state === "active") void refresh(); });
    return () => sub.remove();
  }, [refresh]));
  const mutate = async (path: string, method: string, body?: unknown, creation = false) => {
    if (busy) return false;
    setBusy(true); setError("");
    try { await authClient.authorizedRequest(path, method, body); await refresh(); return true; }
    catch (cause) { setError(creation && (cause as { status?: number }).status === 409 ? "space" : "save"); return false; }
    finally { setBusy(false); }
  };
  const selected = tables?.find(table => table.id === tableId);
  const project = projects.find(item => item.id === projectId);
  const swap = projects.find(item => item.id === swapId);
  const eligible = selected ? projects.filter(item => item.tableId === selected.id || selected.assignments.length < selected.capacity) : [];
  const projectLabel = (item: Project) => item.projectNumber || item.name || item.members?.map(member => member.name).join(", ") || t("Unnamed group", "مجموعة بلا اسم");
  const width = Math.max(screenWidth - 48, 280) * zoom;
  const height = width * 954 / 1496;
  const mapScroll = useRef<ScrollViewInstance>(null);
  const lastHighlight = useRef("");
  const highlightTable = tables?.find(item => tableHighlighted(item.assignments));
  useEffect(() => {
    if (!manager && highlightTable && lastHighlight.current !== highlightTable.id) {
      lastHighlight.current = highlightTable.id;
      const offset = Math.max(0, highlightTable.geometry.cx * width / 1496 - (screenWidth - 48) / 2);
      requestAnimationFrame(() => mapScroll.current?.scrollTo({ x: offset, animated: true }));
    }
  }, [highlightTable, manager, screenWidth, width]);
  return <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Panel title={t("Workshop map", "خريطة الورشة")}>
      {!manager && <AppText tone="muted">{t("Highlighted tables are assigned to you.", "الطاولات المميزة مخصصة لك.")}</AppText>}
      {error ? <View accessibilityRole="alert"><AppText tone="danger">{error === "space" ? t("No available space in the workshop.", "لا توجد مساحة متاحة في الورشة.") : t("Could not load or update the map.", "تعذر تحميل الخريطة أو تحديثها.")}</AppText><Button title={t("Retry", "إعادة المحاولة")} onPress={() => void refresh()} /></View> : null}
      {!tables && !error && <AppText>{t("Loading…", "جارٍ التحميل…")}</AppText>}
      <SearchField label={t("Search groups", "البحث عن المجموعات")} placeholder={t("Search groups", "البحث عن المجموعات")} value={query} onChangeText={setQuery} />
      <Chips value={filter} onChange={setFilter} options={[{ id: "all", label: t("All", "الكل") }, { id: "free", label: t("Free", "متاحة") }, { id: "assigned", label: t("Assigned", "مخصصة") }, { id: "shared", label: t("Shared", "مشتركة") }]} />
      <View style={styles.controls}><Button title="−" size="sm" variant="secondary" disabled={zoom <= 1} onPress={() => setZoom(Math.max(1, zoom - 0.5))} /><AppText>{Math.round(zoom * 100)}%</AppText><Button title="+" size="sm" variant="secondary" disabled={zoom >= 3} onPress={() => setZoom(Math.min(3, zoom + 0.5))} /></View>
      {tables && <ScrollView ref={mapScroll} horizontal nestedScrollEnabled><View style={{ width, height }}><Svg width={width} height={height} viewBox="0 0 1496 954">
        <SvgImage href={room} x="0" y="0" width="1496" height="954" />
        {tables.map(table => {
          const { cx, cy, w, h } = table.geometry;
          const highlight = tableHighlighted(table.assignments);
          const label = visibleAssignments(table.assignments).map(item => item.projectNumber || item.name || "").join(" · ");
          const status = table.assignments.length > 1 ? "shared" : table.assignments.length ? "assigned" : "free";
          const visible = (filter === "all" || filter === status) && (!query.trim() || table.assignments.some(item => [item.name || "", item.projectNumber || "", ...item.members.map(member => member.name)].some(value => value.toLowerCase().includes(query.trim().toLowerCase()))));
          return <ReactTable key={table.id} table={table} onSelect={() => { setTableId(table.id); setProjectId(""); setSwapId(""); }} highlight={highlight} label={label} visible={visible} cx={cx} cy={cy} w={w} h={h} />;
        })}
      </Svg></View></ScrollView>}
    </Panel>
    {manager && <Panel title={t("Add table", "إضافة طاولة")}>
      <AppText>{t("Capacity", "السعة")}</AppText><Chips value={capacity} onChange={setCapacity} options={[{ id: "1", label: "1" }, { id: "2", label: "2" }]} />
      <Button title={t("Add rectangular table", "إضافة طاولة مستطيلة")} disabled={busy} onPress={() => void mutate("/workshop-tables", "POST", { shape: "RECT", capacity: Number(capacity) }, true)} />
      <Button title={t("Add circular table", "إضافة طاولة دائرية")} disabled={busy} onPress={() => void mutate("/workshop-tables", "POST", { shape: "ROUND", capacity: Number(capacity) }, true)} />
      <AppText>{t("Term", "الفصل")}</AppText><Chips value={term} onChange={value => { setTerm(value); setProjects([]); setProjectId(""); }} options={terms.map(item => ({ id: item.id, label: item.name }))} />
      <Button title={t("Release all tables", "تحرير جميع الطاولات")} disabled={!term || busy} onPress={() => void authClient.authorizedRequest<Clearance[]>(`/workshop-tables/clearance?termId=${encodeURIComponent(term)}`).then(setClearance).catch(() => setError("load"))} />
      {clearance && <View>{clearance.map(item => <AppText key={item.id}>{item.name}: {t("Outstanding", "المستحق")} {item.outstanding} · {t("Damaged", "تالف")} {item.damaged} · {t("Missing", "مفقود")} {item.missing}</AppText>)}
        <Button title={t("Confirm release", "تأكيد التحرير")} disabled={busy || !clearance.length} onPress={() => void mutate("/workshop-tables/release-all", "POST", { termId: term, assignments: clearance.map(item => ({ projectId: item.id, expectedRevision: item.revision })) }).then(ok => { if (ok) setClearance(null); })} />
        <Button title={t("Cancel", "إلغاء")} variant="tertiary" onPress={() => setClearance(null)} />
      </View>}
    </Panel>}
    {selected && <Panel title={t("Table details", "تفاصيل الطاولة")}>
      {visibleAssignments(selected.assignments).map(item => <View key={item.projectId}><AppText weight="bold">{item.projectNumber || item.name}</AppText>{item.members.map(member => <AppText key={member.id}>{member.name}</AppText>)}{manager && <Button title={t("Release", "تحرير")} disabled={busy} onPress={() => void mutate("/workshop-tables/release", "POST", { projectId: item.projectId, expectedRevision: item.revision })} />}</View>)}
      {!selected.assignments.length && <AppText>{t("Available", "متاحة")}</AppText>}
      {!!selected.assignments.length && !selected.assignments.some(item => item.projectId) && <AppText>{t("Group details are not available.", "تفاصيل المجموعة غير متاحة.")}</AppText>}
      {manager && <>
        <AppText>{t("Capacity", "السعة")}: {selected.capacity}</AppText>
        <Chips value={String(selected.capacity)} onChange={value => void mutate(`/workshop-tables/${encodeURIComponent(selected.id)}/capacity`, "PATCH", { capacity: Number(value) })} options={[{ id: "1", label: "1" }, { id: "2", label: "2" }]} />
        <AppText>{t("Group", "المجموعة")}</AppText>
        <Chips value={projectId} onChange={setProjectId} options={eligible.map(item => ({ id: item.id, label: projectLabel(item) }))} />
        {!eligible.length && <AppText tone="muted">{t("No eligible groups for this term.", "لا توجد مجموعات مؤهلة لهذا الفصل.")}</AppText>}
        <Button title={t("Assign or reassign", "تخصيص أو إعادة تخصيص")} disabled={!project || !eligible.some(item => item.id === project.id) || project.tableId === selected.id || busy} onPress={() => project && void mutate("/workshop-tables/assign", "POST", { projectId: project.id, tableId: selected.id, expectedRevision: project.revision })} />
        <AppText>{t("Swap with group", "تبديل مع مجموعة")}</AppText><Chips value={swapId} onChange={setSwapId} options={projects.filter(item => item.tableId && item.id !== projectId).map(item => ({ id: item.id, label: projectLabel(item) }))} />
        <Button title={t("Swap tables", "تبديل الطاولات")} disabled={!project?.tableId || !swap?.tableId || busy} onPress={() => project && swap && void mutate("/workshop-tables/swap", "POST", { firstProjectId: project.id, secondProjectId: swap.id, firstRevision: project.revision, secondRevision: swap.revision })} />
        <Button title={t("Delete empty table", "حذف الطاولة الفارغة")} variant="tertiary" disabled={!!selected.assignments.length || busy} onPress={() => void mutate(`/workshop-tables/${encodeURIComponent(selected.id)}`, "DELETE").then(ok => { if (ok) setTableId(""); })} />
      </>}
    </Panel>}
  </ScrollView>;
}

function ReactTable({ table, onSelect, highlight, label, visible, cx, cy, w, h }: { table: Table; onSelect: () => void; highlight: boolean; label: string; visible: boolean; cx: number; cy: number; w: number; h: number }) {
  const portrait = table.shape === "RECT" && h > w;
  return <SvgImageGroup table={table} onSelect={onSelect} highlight={highlight} label={label} visible={visible} cx={cx} cy={cy} w={w} h={h} portrait={portrait} />;
}

function SvgImageGroup({ table, onSelect, highlight, label, visible, cx, cy, w, h, portrait }: { table: Table; onSelect: () => void; highlight: boolean; label: string; visible: boolean; cx: number; cy: number; w: number; h: number; portrait: boolean }) {
  const spriteWidth = table.shape === "ROUND" ? w * 1.5 : (portrait ? h : w) * 1.2;
  const spriteHeight = table.shape === "ROUND" ? h * 1.5 : (portrait ? w : h) * 1.5;
  return <G onPress={onSelect} opacity={visible ? 1 : .3} accessibilityRole="button" accessibilityLabel={label || "Workshop table"}>
    <SvgImage href={table.shape === "ROUND" ? round : rect} x={cx - spriteWidth / 2} y={cy - spriteHeight / 2} width={spriteWidth} height={spriteHeight} preserveAspectRatio="xMidYMid meet" transform={portrait ? `rotate(90 ${cx} ${cy})` : undefined} />
    {highlight && <Rect x={cx - w / 2} y={cy - h / 2} width={w} height={h} fill="none" stroke="#3ba354" strokeWidth="7" rx="12" />}
    {label.split(" · ").filter(Boolean).map((part, index, all) => <SvgText key={`${part}-${index}`} x={cx} y={cy + 5 + (index - (all.length - 1) / 2) * 18} textAnchor="middle" fontSize="14" fontWeight="bold" fill="#263b25">{part}</SvgText>)}
    <Circle cx={cx + w * .4} cy={cy - h * .35} r="7" fill={table.assignments.length > 1 ? "#f5a321" : table.assignments.length ? "#32a542" : "#9a9fa4"} />
    <Rect x={cx - w / 2} y={cy - h / 2} width={w} height={h} fill="transparent" />
  </G>;
}
const styles = StyleSheet.create({ content: { padding: 14, gap: 14, paddingBottom: 36 }, controls: { flexDirection: "row", alignItems: "center", gap: 10 } });
