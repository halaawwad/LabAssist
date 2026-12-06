import { router } from "@/native/router";
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { SvgXml } from "react-native-svg";
import { AppText, Button } from "@/components";
import { Chips, Field, Panel, useCopy } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";
import { equipmentIllustrations } from "../../../../shared/equipment/illustrations";
import { equipmentNames, equipmentStatuses, type EquipmentGroup } from "../../../../shared/equipment/types";

export function EquipmentPanel({ manager = false }: { manager?: boolean }) {
  const t = useCopy();
  const [groups, setGroups] = useState<EquipmentGroup[]>([]), [error, setError] = useState(false), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [search, setSearch] = useState(""), [term, setTerm] = useState("all"), [status, setStatus] = useState("all");
  const [recipients, setRecipients] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<Record<string, string[]>>({}), [confirm, setConfirm] = useState<{ group: string; action: "handover" | "returns" } | null>(null);
  const load = useCallback(async () => { setLoading(true); setError(false); try { setGroups(await authClient.authorizedRequest<EquipmentGroup[]>("/workshop-equipment")); } catch { setError(true); } finally { setLoading(false); } }, []);
  useEffect(() => { let active = true; authClient.authorizedRequest<EquipmentGroup[]>("/workshop-equipment").then(rows => { if (active) setGroups(rows); }).catch(() => { if (active) setError(true); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, []);
  const submit = async () => {
    if (!confirm) return;
    setBusy(true); setError(false);
    try {
      const { id: requestId } = await authClient.authorizedRequest<{ id: string }>("/workshop-equipment/request-id");
      await authClient.authorizedRequest(`/workshop-equipment/${confirm.group}/${confirm.action}`, "POST", { requestId, ...(confirm.action === "returns" ? { items: selected[confirm.group] ?? [] } : {}) });
      setSelected(old => ({ ...old, [confirm.group]: [] })); setConfirm(null); await load();
    } catch { setError(true); } finally { setBusy(false); }
  };
  const remind = async (group: EquipmentGroup) => {
    const studentId = recipients[group.id]; if (!studentId) return;
    setBusy(true); setError(false);
    try {
      const chat = await authClient.authorizedRequest<{ id: string; outstanding: string[] }>("/messages/equipment-reminder", "POST", { projectId: group.id, studentId });
      const draft = `Please return the following equipment to the workshop:\n${chat.outstanding.map(item => `- ${item}`).join("\n")}\nThank you.`;
      router.push({ pathname: "/native/[...screen]", params: { screen: ["workshop", "messages"], chat: chat.id, draft } });
    } catch { setError(true); } finally { setBusy(false); }
  };
  const terms = [...new Map(groups.map(g => [g.termId, g.termName])).entries()];
  const rows = groups.filter(g => (term === "all" || g.termId === term) && (status === "all" || g.status === status) && `${g.name} ${g.projectNumber ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  const statusText = (value: string) => { const pair = equipmentStatuses[value]; return pair ? t(pair[0], pair[1]) : value; };
  return <View style={{ gap: 12 }}>
    {manager && <Panel title={t("Equipment & Returns", "المعدات والإرجاع")}>
      <Field label={t("Search group", "ابحث عن مجموعة")} value={search} onChangeText={setSearch} />
      <AppText>{t("Semester", "الفصل")}</AppText><Chips value={term} onChange={setTerm} options={[{ id: "all", label: t("All", "الكل") }, ...terms.map(([id, name]) => ({ id, label: name }))]} />
      <AppText>{t("Status", "الحالة")}</AppText><Chips value={status} onChange={setStatus} options={[{ id: "all", label: t("All", "الكل") }, ...["NOT_ISSUED", "ISSUED", "PARTIALLY_RETURNED", "FULLY_RETURNED"].map(id => ({ id, label: statusText(id) }))]} />
    </Panel>}
    {loading && <AppText>{t("Loading…", "جارٍ التحميل…")}</AppText>}
    {error && <Panel><AppText accessibilityRole="alert">{t("Could not complete the request.", "تعذر إكمال الطلب.")}</AppText><Button title={t("Retry", "إعادة المحاولة")} onPress={() => void load()} /></Panel>}
    {!loading && !error && !rows.length && <Panel><AppText>{t("No groups found.", "لا توجد مجموعات.")}</AppText></Panel>}
    {rows.map(group => <Panel key={group.id} title={`${group.projectNumber || group.name} · ${group.name}`}>
      <AppText>{group.termName} · {statusText(group.status)} · {group.items.filter(i => i.status === "RETURNED").length}/3</AppText>
      {manager && <AppText>{group.members.map(m => m.name).join("، ")}</AppText>}
      {group.issuedAt && <AppText>{t("Handed over", "تاريخ التسليم")}: {new Date(group.issuedAt).toLocaleDateString()}</AppText>}
      {group.items.map(item => <View key={item.name} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 }}>
        <SvgXml xml={equipmentIllustrations[item.name] ?? ""} width={40} height={40} />
        <View style={{ flex: 1 }}><AppText>{t(item.name, equipmentNames[item.name] ?? item.name)}</AppText><AppText style={{ color: item.status === "RETURNED" ? "#287347" : item.status === "NOT_RETURNED" ? "#b42318" : "#667085" }}>{statusText(item.status)}{item.returnedAt ? ` · ${new Date(item.returnedAt).toLocaleDateString()}` : ""}</AppText></View>
        {manager && item.status === "NOT_RETURNED" && <Button size="sm" variant="soft" title={(selected[group.id] ?? []).includes(item.name) ? t("Selected", "محدد") : t("Select", "اختيار")} onPress={() => setSelected(old => ({ ...old, [group.id]: (old[group.id] ?? []).includes(item.name) ? old[group.id].filter(x => x !== item.name) : [...(old[group.id] ?? []), item.name] }))} />}
      </View>)}
      {group.legacyRecords && <AppText accessibilityRole="alert">{t("Legacy equipment records require review.", "تتطلب سجلات المعدات السابقة مراجعة.")}</AppText>}
      {manager && group.status !== "NOT_ISSUED" && group.status !== "FULLY_RETURNED" && <><AppText>{t("Reminder recipient", "مستلم التذكير")}</AppText><Chips value={recipients[group.id] ?? ""} onChange={value => setRecipients(old => ({ ...old, [group.id]: value }))} options={group.members.filter(member => member.status === "ACTIVE").map(member => ({ id: member.id, label: member.name }))} /><Button title={t("Send Reminder", "إرسال تذكير")} disabled={busy || !recipients[group.id]} onPress={() => void remind(group)} /></>}
      {manager && group.status === "NOT_ISSUED" && <Button title={t("Hand Over Equipment", "تسليم المعدات")} disabled={busy || group.legacyRecords} onPress={() => setConfirm({ group: group.id, action: "handover" })} />}
      {manager && group.status !== "NOT_ISSUED" && group.status !== "FULLY_RETURNED" && <Button title={t("Record return", "تسجيل الإرجاع")} disabled={busy || !(selected[group.id]?.length)} onPress={() => setConfirm({ group: group.id, action: "returns" })} />}
      {confirm?.group === group.id && <><AppText>{confirm.action === "handover" ? t("Confirm handover of the three items?", "تأكيد تسليم المعدات الثلاث؟") : t("Confirm return of selected items?", "تأكيد إعادة المعدات المحددة؟")}</AppText><Button title={t("Confirm", "تأكيد")} disabled={busy} onPress={() => void submit()} /><Button variant="ghost" title={t("Cancel", "إلغاء")} onPress={() => setConfirm(null)} /></>}
    </Panel>)}
  </View>;
}
