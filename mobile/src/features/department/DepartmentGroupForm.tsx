import type { ReactNode, Dispatch, SetStateAction } from "react";
import { View } from "react-native";
import { AppText, Button } from "@/components";
import {
  Field,
  Panel,
  SegmentedControl,
  FormSheet,
  useCopy,
  errorText,
} from "@/components/MobileKit";
import { effectiveAccountStatus } from "../../../../shared/web/domain";
import { readableNumber } from "./DepartmentCards";
import type { Account, Group } from "./departmentData";
interface Props {
  groupDraft: Group | null;
  setGroupDraft: Dispatch<SetStateAction<Group | null>>;
  accountDraft: boolean;
  demoMode: boolean;
  ready: boolean;
  saving: boolean;
  liveGroups: { saving: boolean; openTerms: { id: string; name: string }[] };
  saveGroup: () => void | Promise<void>;
  peopleQuery: string;
  setPeopleQuery: (value: string) => void;
  transfers: boolean;
  setTransfers: (value: boolean) => void;
  accounts: Account[];
  sources: Group[];
  error: string;
  store: { error: string };
  retry: ReactNode;
  onCreateAccount: (role: "student" | "supervisor") => void;
  roleName: (role: Account["role"]) => string;
  matches: (account: Account, value: string) => boolean;
}
export function DepartmentGroupForm({
  groupDraft,
  setGroupDraft,
  accountDraft,
  demoMode,
  ready,
  saving,
  liveGroups,
  saveGroup,
  peopleQuery,
  setPeopleQuery,
  transfers,
  setTransfers,
  accounts,
  sources,
  error,
  store,
  retry,
  onCreateAccount,
  roleName,
  matches,
}: Props) {
  const t = useCopy();
  return (
    <FormSheet
      visible={!!groupDraft && !accountDraft}
      title={t("Group details", "تفاصيل المجموعة")}
      busy={demoMode ? saving : liveGroups.saving}
      onClose={() => setGroupDraft(null)}
      footer={
        groupDraft ? (
          <Button
            title={t("Save group", "حفظ المجموعة")}
            disabled={demoMode ? !ready : !groupDraft.termId}
            loading={demoMode ? saving : liveGroups.saving}
            onPress={saveGroup}
          />
        ) : undefined
      }
    >
      {!!groupDraft && (
        <>
          {!demoMode && !groupDraft.updatedAt && (
            <SegmentedControl
              accessibilityLabel={t("Academic term", "الفصل الدراسي")}
              value={groupDraft.termId ?? ""}
              onChange={(termId) => {
                setGroupDraft({ ...groupDraft, termId });
                setTransfers(false);
              }}
              options={liveGroups.openTerms.map(({ id, name }) => ({ id, label: name }))}
            />
          )}
          <Field
            label={t("Project number", "رقم المشروع")}
            value={groupDraft.projectNumber ?? readableNumber(groupDraft)}
            onChangeText={(projectNumber) => setGroupDraft({ ...groupDraft, projectNumber })}
          />
          <Field
            label={t("Project name (optional)", "اسم المشروع (اختياري)")}
            value={groupDraft.title ?? ""}
            onChangeText={(title) => setGroupDraft({ ...groupDraft, title })}
          />
          <Field
            label={t("Find people", "البحث عن أشخاص")}
            value={peopleQuery}
            onChangeText={setPeopleQuery}
          />
          {(["student", "supervisor"] as const).map((role) => {
            const key = role === "student" ? "studentIds" : "supervisorIds";
            const eligible = accounts.filter(
              (a) =>
                a.role === role &&
                matches(a, peopleQuery) &&
                (groupDraft[key].includes(a.id) ||
                  effectiveAccountStatus(a) === "ACTIVE" ||
                  ((groupDraft.status ?? "DRAFT") === "DRAFT" &&
                    effectiveAccountStatus(a) === "PENDING_ACTIVATION")),
            );
            return (
              <View key={role} style={{ gap: 8 }}>
                <AppText weight="bold">
                  {roleName(role)} · {groupDraft[key].length}
                  {role === "student" ? "/3" : ""}
                </AppText>
                <Button
                  title={t("Create missing account", "إنشاء حساب جديد")}
                  variant="soft"
                  size="sm"
                  onPress={() => {
                    onCreateAccount(role);
                  }}
                />
                {!eligible.length && (
                  <AppText>{t("No matching accounts.", "لا توجد حسابات مطابقة.")}</AppText>
                )}
                {eligible.map((a) => (
                  <Button
                    key={a.id}
                    title={`${groupDraft[key].includes(a.id) ? "✓ " : ""}${a.name} · ${a.number}`}
                    accessibilityState={{ selected: groupDraft[key].includes(a.id) }}
                    variant={groupDraft[key].includes(a.id) ? "soft" : "ghost"}
                    disabled={
                      role === "student" &&
                      groupDraft.studentIds.length >= 3 &&
                      !groupDraft.studentIds.includes(a.id)
                    }
                    onPress={() => {
                      setGroupDraft({
                        ...groupDraft,
                        [key]: groupDraft[key].includes(a.id)
                          ? groupDraft[key].filter((id) => id !== a.id)
                          : [...groupDraft[key], a.id],
                      });
                      setTransfers(false);
                    }}
                  />
                ))}
              </View>
            );
          })}
          {groupDraft.studentIds.map((studentId) => (
            <View key={studentId} style={{ gap: 8 }}>
              <AppText weight="bold">{t("Responsible supervisor", "المشرف المسؤول")} · {accounts.find((a) => a.id === studentId)?.name ?? studentId}</AppText>
              <SegmentedControl
                accessibilityLabel={t("Responsible supervisor", "المشرف المسؤول")}
                value={groupDraft.studentSupervisors?.find((a) => a.studentId === studentId && groupDraft.supervisorIds.includes(a.supervisorId ?? ""))?.supervisorId ?? (groupDraft.supervisorIds.length === 1 ? groupDraft.supervisorIds[0] : "")}
                onChange={(supervisorId) => setGroupDraft({ ...groupDraft, studentSupervisors: [...(groupDraft.studentSupervisors ?? []).filter((a) => a.studentId !== studentId), { studentId, supervisorId }] })}
                options={groupDraft.supervisorIds.map((id) => ({ id, label: accounts.find((a) => a.id === id)?.name ?? id }))}
              />
            </View>
          ))}
          {sources.length > 0 && (
            <Panel title={t("Confirm student transfers", "تأكيد نقل الطلاب")}>
              {sources.map((source) => (
                <AppText key={source.id}>
                  {readableNumber(source) || source.title || t("Untitled project", "مشروع بلا اسم")}
                  :{" "}
                  {source.studentIds
                    .filter((id) => groupDraft.studentIds.includes(id))
                    .map((id) => accounts.find((a) => a.id === id)?.name)
                    .join(", ")}
                </AppText>
              ))}
              <Button
                title={
                  transfers
                    ? t("Transfers confirmed", "تم تأكيد النقل")
                    : t("Confirm transfers", "تأكيد النقل")
                }
                variant="soft"
                onPress={() => setTransfers(!transfers)}
              />
            </Panel>
          )}
          {!!error && (
            <AppText tone="danger" accessibilityRole="alert">
              {error}
            </AppText>
          )}
          {!!store.error && (
            <>
              <AppText tone="danger">{errorText(t, store.error)}</AppText>
              {retry}
            </>
          )}
        </>
      )}
    </FormSheet>
  );
}
