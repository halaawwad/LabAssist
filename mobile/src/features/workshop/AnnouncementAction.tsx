import { useState } from "react";
import { AppText, Button } from "@/components";
import { Field, FormSheet, SelectField, useCopy } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";

type Group = { id: string; name: string; projectNumber: string | null; termId: string; termName: string };
type Audience = "STUDENTS" | "STUDENTS_AND_SUPERVISORS" | "GROUP";
type Priority = "URGENT" | "IMPORTANT" | "NORMAL";

export function AnnouncementAction() {
  const t = useCopy();
  const [open, setOpen] = useState(false), [groups, setGroups] = useState<Group[]>([]), [term, setTerm] = useState(""), [group, setGroup] = useState("");
  const [title, setTitle] = useState(""), [message, setMessage] = useState(""), [audience, setAudience] = useState<Audience>("STUDENTS"), [priority, setPriority] = useState<Priority>("NORMAL");
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(false), [confirm, setConfirm] = useState(false), [error, setError] = useState(false);
  const [requestId, setRequestId] = useState("");
  const load = async () => {
    setLoading(true); setError(false);
    try { const [rows, request] = await Promise.all([authClient.authorizedRequest<Group[]>("/workshop-announcements/groups"), requestId ? Promise.resolve({ id: requestId }) : authClient.authorizedRequest<{ id: string }>("/workshop-announcements/request-id")]); setRequestId(request.id); setGroups(rows); setTerm(rows[0]?.termId ?? ""); }
    catch { setError(true); }
    finally { setLoading(false); }
  };
  const send = async () => {
    setBusy(true); setError(false);
    try {
      await authClient.authorizedRequest("/workshop-announcements", "POST", { requestId, termId: term, audience, ...(audience === "GROUP" ? { groupId: group } : {}), title, message, priority });
      setRequestId(""); setOpen(false); setConfirm(false); setTitle(""); setMessage("");
    } catch { setError(true); setConfirm(false); }
    finally { setBusy(false); }
  };
  const terms = [...new Map(groups.map(item => [item.termId, item.termName])).entries()];
  return <>
    <Button title={t("Send announcement", "إرسال إعلان")} variant="soft" onPress={() => { setOpen(true); void load(); }} />
    <FormSheet visible={open} title={t("Send announcement", "إرسال إعلان")} busy={busy} onClose={() => { setRequestId(""); setOpen(false); setConfirm(false); }} footer={<Button title={confirm ? t("Confirm send", "تأكيد الإرسال") : t("Send", "إرسال")} disabled={busy || !requestId || !term || !title.trim() || !message.trim() || (audience === "GROUP" && !group)} onPress={() => confirm ? void send() : setConfirm(true)} />}>
      {loading && <AppText>{t("Loading…", "جارٍ التحميل…")}</AppText>}
      {error && <><AppText accessibilityRole="alert">{t("Could not complete the request.", "تعذر إكمال الطلب.")}</AppText><Button title={t("Retry", "إعادة المحاولة")} variant="soft" onPress={() => void load()} /></>}
      {!loading && !error && !groups.length && <AppText>{t("No eligible groups for the current term.", "لا توجد مجموعات مؤهلة للفصل الحالي.")}</AppText>}
      <SelectField label={t("Academic term", "الفصل الدراسي")} value={term} options={terms.map(([id, name]) => ({ id, label: name }))} onChange={value => { setTerm(value); setGroup(""); }} />
      <Field label={t("Title", "العنوان")} value={title} onChangeText={setTitle} maxLength={150} />
      <Field label={t("Message", "الرسالة")} value={message} onChangeText={setMessage} maxLength={5000} multiline />
      <SelectField<Audience> label={t("Recipients", "المستلمون")} value={audience} onChange={setAudience} options={[{ id: "STUDENTS", label: t("All students", "جميع الطلاب") }, { id: "STUDENTS_AND_SUPERVISORS", label: t("All students & supervisors", "جميع الطلاب والمشرفين") }, { id: "GROUP", label: t("Specific group", "مجموعة محددة") }]} />
      {audience === "GROUP" && <SelectField label={t("Group", "المجموعة")} value={group} onChange={setGroup} options={groups.filter(item => item.termId === term).map(item => ({ id: item.id, label: item.projectNumber || item.name }))} />}
      <SelectField<Priority> label={t("Priority", "الأولوية")} value={priority} onChange={setPriority} options={[{ id: "URGENT", label: t("Urgent", "عاجل") }, { id: "IMPORTANT", label: t("Important", "مهم") }, { id: "NORMAL", label: t("Normal", "عادي") }]} />
      {confirm && <AppText>{t("Send this announcement to the selected recipients?", "إرسال هذا الإعلان إلى المستلمين المحددين؟")}</AppText>}
    </FormSheet>
  </>;
}
