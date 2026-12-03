import { AccountRow } from "./DepartmentCards";
import { mobileAccounts, type Group } from "./departmentData";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { AppText, Button, TextField } from "@/components";
import { Chips, FormSheet, SearchField, SelectField, kit, useCopy } from "@/components/MobileKit";
import { useLanguage } from "@/i18n";
import { authClient } from "@/features/auth/client";
import { useAccountAdmin, type ProvisionInput } from "../../../../shared/auth/useAccountAdmin";
import type { Account } from "../../../../shared/auth/session-client";

export function AccountAdministration({
  onAccounts,
  onMessage,
  groups = [],
  termId,
  accountIds,readOnly=false,onChanged,onAddToTerm,onRemoveFromTerm,
}: {
  onAccounts: (rows: Account[]) => void;
  onMessage?: (id: string) => void;
  groups?: Group[];
  termId?: string;
  accountIds?:string[];readOnly?:boolean;onChanged?:()=>void|Promise<void>;onAddToTerm?:(id:string)=>Promise<void>;onRemoveFromTerm?:(id:string)=>Promise<void>;
}) {
  const t = useCopy();
  const { language } = useLanguage();
  const admin = useAccountAdmin(authClient, language === "ar");
  useEffect(() => {
    onAccounts(admin.accounts);
  }, [admin.accounts, onAccounts]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [draft, setDraft] = useState<ProvisionInput | null>(null);
  const [editing, setEditing] = useState<Account | null>(null);
  const [formError, setFormError] = useState("");
  const [existing,setExisting]=useState("");
  const [membershipError,setMembershipError]=useState("");
  const [removing, setRemoving] = useState<Account | null>(null);
  const roles = [
    { id: "STUDENT", label: t("Student", "طالب") },
    { id: "SUPERVISOR", label: t("Supervisor", "مشرف") },
    { id: "WORKSHOP_MANAGER", label: t("Workshop Manager", "مسؤول الورشة") },
  ];
  async function save() {
    if (!draft || readOnly) return;
    if (!draft.fullName.trim()) return setFormError(t("Enter a full name.", "أدخل الاسم الكامل."));
    const ok = editing
      ? await admin.rename(editing.id, draft.fullName.trim())
      : await admin.create({...draft,termId});
    if (ok) {
      await onChanged?.();
      setDraft(null);
      setEditing(null);
    }
  }
  const filtered = admin.accounts.filter(
    (a) =>
      (!accountIds||accountIds.includes(a.id)) && (filter === "all" || a.role === filter) &&
      `${a.fullName} ${a.email} ${a.universityNumber ?? a.employeeNumber}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <View style={kit.list}>
      <View style={kit.row}>
        <Button
          title={t("Add account", "إضافة حساب")}
          disabled={readOnly || !admin.ready || admin.busy}
          onPress={() => {
            setEditing(null);
            setFormError("");
            setDraft({ role: "STUDENT", fullName: "" });
          }}
        />
        <Button
          title={t("Refresh", "تحديث")}
          variant="secondary"
          disabled={admin.busy}
          onPress={() => void admin.reload()}
        />
      </View>
      {readOnly && <AppText>{t('Previous semester · Read only. Accounts and history are preserved.','فصل سابق · للقراءة فقط. الحسابات والسجلات محفوظة.')}</AppText>}
      {!readOnly && onAddToTerm && <View style={kit.stack}><SelectField label={t('Existing account','حساب موجود')} value={existing} options={[{id:'',label:t('Select account','اختاري الحساب')},...admin.accounts.filter(a=>!accountIds?.includes(a.id)).map(a=>({id:a.id,label:a.fullName+' · '+(a.universityNumber??a.employeeNumber)}))]} onChange={setExisting}/><Button title={t('Add to semester','إضافة للفصل')} disabled={!existing||admin.busy} onPress={async()=>{try{setMembershipError('');await onAddToTerm(existing);setExisting('');}catch(error){setMembershipError(error instanceof Error?error.message:'Could not add account.')}}}/></View>}
      {!!membershipError && <AppText tone="danger" accessibilityRole="alert">{membershipError}</AppText>}
      {!!admin.error && (
        <AppText accessibilityRole="alert" tone="danger">
          {admin.error}
        </AppText>
      )}
      {!!admin.notice && <AppText accessibilityLiveRegion="polite">{admin.notice}</AppText>}
      {!admin.ready && !admin.error && (
        <AppText>{t("Loading accounts…", "جارٍ تحميل الحسابات…")}</AppText>
      )}
      <SearchField
        label={t("Search accounts", "بحث في الحسابات")}
        placeholder={t("Name, number or email", "اسم أو رقم أو بريد")}
        value={query}
        onChangeText={setQuery}
      />
      <Chips
        value={filter}
        onChange={setFilter}
        options={[{ id: "all", label: t("All", "الكل") }, ...roles]}
      />
      {admin.ready && !filtered.length && (
        <AppText>{t("No matching accounts.", "لا توجد حسابات مطابقة.")}</AppText>
      )}
      {filtered.map((a) => (
        <View key={a.id}>
          <AccountRow
            termId={termId}
            account={
              mobileAccounts([
                {
                  id: a.id,
                  name: a.fullName,
                  email: a.email,
                  number: a.universityNumber ?? a.employeeNumber ?? "",
    demoIdentity: a.demoIdentity,
                  role:
                    a.role === "STUDENT"
                      ? "Student"
                      : a.role === "SUPERVISOR"
                        ? "Supervisor"
                        : "Workshop Manager",
                  active: a.status === "ACTIVE",
                  status: ["ACTIVE", "PENDING_ACTIVATION", "REFERENCE_ONLY"].includes(a.status)
                    ? (a.status as never)
                    : "DISABLED",
                  linked: false,
                  invited: false,
                },
              ])[0]
            }
            groups={groups}
            onOpen={() => {
              if(readOnly)return;
              setEditing(a);
              setDraft({ role: a.role as ProvisionInput["role"], fullName: a.fullName });
            }}
          />
          <View style={[kit.row, { flexWrap: "wrap" }]}>
            <Button
              title={t("Edit name", "تعديل الاسم")}
              size="sm"
              variant="secondary"
              disabled={readOnly || !admin.ready || admin.busy}
              onPress={() => {
                setEditing(a);
                setFormError("");
                setDraft({ role: a.role as ProvisionInput["role"], fullName: a.fullName });
              }}
            />
            {a.status === "PENDING_ACTIVATION" && (
              <Button
                title={t("Resend invitation", "إعادة إرسال التفعيل")}
                size="sm"
                disabled={readOnly || !admin.ready || admin.busy}
                onPress={() => void admin.invite(a.id)}
              />
            )}
          </View>
          <Button
            title={onRemoveFromTerm?t("Remove from semester","إزالة من الفصل"):t("Delete", "حذف")}
            variant="ghost"
            disabled={readOnly || admin.busy}
            onPress={() => setRemoving(a)}
          />
          {onMessage && (
            <Button title={t("Message", "رسالة")} variant="ghost" onPress={() => onMessage(a.id)} />
          )}
        </View>
      ))}
      <FormSheet
        visible={!!removing}
        title={onRemoveFromTerm?t("Remove from semester?","إزالة من الفصل؟"):t("Delete account?", "حذف الحساب؟")}
        busy={admin.busy}
        onClose={() => setRemoving(null)}
        footer={
          <Button
            title={t("Confirm", "تأكيد")}
            loading={admin.busy}
            disabled={!admin.ready}
            onPress={async () => {
              if(!removing||readOnly)return;
              if(onRemoveFromTerm){try{await onRemoveFromTerm(removing.id);setRemoving(null);}catch(error){setMembershipError(error instanceof Error?error.message:'Could not remove semester membership.');}}
              else if(await admin.remove(removing.id))setRemoving(null);
            }}
          />
        }
      >
        <AppText>
          {onRemoveFromTerm?t("Only semester membership is removed; the account and old records remain. Reassign active groups first.","تُزال عضوية الفصل فقط، ويبقى الحساب وسجلاته. أعيدي تعيين مجموعاته الحالية أولاً."):t("Accounts with history cannot be deleted.", "لا يمكن حذف حساب له سجلات.")}
        </AppText>
        {!!admin.error && (
          <AppText tone="danger" accessibilityRole="alert">
            {admin.error}
          </AppText>
        )}
        {!admin.ready && (
          <Button
            title={t("Reload accounts", "تحديث الحسابات")}
            onPress={() => void admin.reload()}
          />
        )}
      </FormSheet>
      <FormSheet
        visible={!!draft}
        title={editing ? t("Edit name", "تعديل الاسم") : t("Add account", "إضافة حساب")}
        busy={admin.busy}
        onClose={() => setDraft(null)}
        footer={
          <Button
            title={t("Save", "حفظ")}
            loading={admin.busy}
            disabled={!admin.ready}
            onPress={() => void save()}
          />
        }
      >
        {draft && (
          <View style={kit.list}>
            {!editing && (
              <Chips
                value={draft.role}
                options={roles}
                onChange={(role) =>
                  setDraft({ role: role as ProvisionInput["role"], fullName: draft.fullName })
                }
              />
            )}
            <TextField
              label={t("Full name", "الاسم الكامل")}
              value={draft.fullName}
              maxLength={160}
              editable={!admin.busy}
              onChangeText={(fullName) => setDraft({ ...draft, fullName })}
            />
            {!editing && (
              <>
                <TextField
                  label={t("University number", "الرقم الجامعي")}
                  value={
                    (draft.role === "STUDENT" ? draft.universityNumber : draft.employeeNumber) ?? ""
                  }
                  keyboardType="number-pad"
                  maxLength={draft.role === "STUDENT" ? 8 : draft.role === "SUPERVISOR" ? 4 : 5}
                  editable={!admin.busy}
                  onChangeText={(number) =>
                    setDraft({
                      ...draft,
                      ...(draft.role === "STUDENT"
                        ? { universityNumber: number }
                        : { employeeNumber: number }),
                    })
                  }
                />
                {draft.role === "STUDENT" ? (
                  <AppText>{`s${draft.universityNumber ?? ""}@stu.najah.edu`}</AppText>
                ) : (
                  <TextField
                    label={t("University email", "البريد الجامعي")}
                    value={draft.email ?? ""}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    editable={!admin.busy}
                    onChangeText={(email) =>
                      setDraft({ ...draft, email: email.trim().toLowerCase() })
                    }
                  />
                )}
                <AppText variant="caption">
                  {t(
                    "The owner chooses a password through the activation email.",
                    "صاحب الحساب يختار كلمة مروره عبر رابط التفعيل بالبريد.",
                  )}
                </AppText>
              </>
            )}
            {!!(formError || admin.error) && (
              <AppText accessibilityRole="alert" tone="danger">
                {formError || admin.error}
              </AppText>
            )}
            {!admin.ready && (
              <Button
                title={t("Reload accounts", "تحديث الحسابات")}
                onPress={() => void admin.reload()}
                disabled={admin.busy}
              />
            )}
          </View>
        )}
      </FormSheet>
    </View>
  );
}
