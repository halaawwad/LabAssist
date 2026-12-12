import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { Bell, BookOpen, CalendarCheck, FileText, Megaphone, MessageSquare } from "lucide-react-native";
import { AppText, Button } from "@/components";
import { TouchTarget } from "@/components/TouchTarget";
import { useCopy } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";
import { useLanguage } from "@/i18n";
import { colors } from "@/theme";
import { attendanceNoticeText } from "../../../../shared/attendance/notice";
import { notificationsChanged } from "./notificationInbox";
import { groupNotifications, notificationTarget, type InboxNotification } from "./notificationModel";
import { isMeetingNotification, meetingNotificationTitle } from "../../../../shared/meetings/notifications";
import { useNativeSession } from "@/state/NativeSession";
import { router } from "@/native/router";

export function NotificationCenter({ showUnresolved = false }: { showUnresolved?: boolean }) {
  const t = useCopy();
  const { language, isRTL, formatRelative } = useLanguage();
  const { account } = useNativeSession();
  const [rows, setRows] = useState<InboxNotification[] | null>(null);
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [unresolved, setUnresolved] = useState<{ studentId: string; name: string; termId: string }[]>([]);
  const load = useCallback(async () => {
    setError(false);
    try { const [data, missing] = await Promise.all([authClient.authorizedRequest<InboxNotification[]>("/notifications"), showUnresolved ? authClient.authorizedRequest<typeof unresolved>("/workshop-attendance/unresolved") : Promise.resolve([])]); setRows([...data].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))); setUnresolved(missing); }
    catch { setError(true); }
  }, [showUnresolved]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const refresh = async () => { setRefreshing(true); await load(); setRefreshing(false); notificationsChanged(); };
  const mark = async (id?: string) => {
    if (busy) return;
    setBusy(true); setError(false);
    try { await authClient.authorizedRequest(id ? `/notifications/${id}/read` : "/notifications/read-all", "POST"); await load(); notificationsChanged(); }
    catch { setError(true); }
    finally { setBusy(false); }
  };
  const grouped = groupNotifications(rows ?? [], filter);
  const visible = grouped.unread.length + grouped.earlier.length;
  const groups = [{ title: t("New", "جديد"), rows: grouped.unread }, { title: t("Earlier", "سابقًا"), rows: grouped.earlier }];
  return <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} />}>
    <View style={[styles.controls, isRTL && styles.reverse]}>
      <View style={[styles.filters, isRTL && styles.reverse]}>
        {(["all", "unread"] as const).map(value => <TouchTarget key={value} accessibilityState={{ selected: filter === value }} onPress={() => setFilter(value)} style={[styles.filter, filter === value && styles.selected]}><AppText weight="semibold">{value === "all" ? t("All", "الكل") : t("Unread", "غير المقروء")}</AppText></TouchTarget>)}
      </View>
      <Button title={t("Mark all as read", "تحديد الكل كمقروء")} variant="tertiary" size="sm" disabled={busy || !rows?.some(row => !row.readAt)} onPress={() => void mark()} />
    </View>
    {error && <View accessibilityRole="alert" style={styles.message}><AppText>{t("Could not update notifications.", "تعذر تحديث الإشعارات.")}</AppText><Button title={t("Retry", "إعادة المحاولة")} onPress={() => void refresh()} /></View>}
    {!rows && !error ? <ActivityIndicator color={colors.primary} accessibilityLabel={t("Loading notifications", "جارٍ تحميل الإشعارات")} /> : rows && !visible ? <AppText tone="muted" style={styles.message}>{t("No notifications to show.", "لا توجد إشعارات للعرض.")}</AppText> : groups.map(group => group.rows.length > 0 && <View key={group.title}>
      <AppText weight="bold" style={styles.heading}>{group.title}</AppText>
      {group.rows.map(row => {
        const attendance = row.category === "attendance";
        const Icon = attendance ? CalendarCheck : row.kind === "MESSAGE" ? MessageSquare : row.kind.startsWith("MEETING") ? CalendarCheck : row.kind.startsWith("REPORT") ? FileText : row.kind === "WORKSHOP_UPDATE" ? Megaphone : row.kind === "LEARNING_HUB" ? BookOpen : Bell;
        const title = row.category === "announcement" && row.title ? row.title : attendance ? t("Workshop attendance", "حضور الورشة") : row.kind === "MESSAGE" ? t("New message", "رسالة جديدة") : isMeetingNotification(row.kind) ? meetingNotificationTitle(row.kind, language === "ar" ? "ar" : "en", row.data) : row.kind.startsWith("MEETING") ? t("Meeting update", "تحديث اجتماع") : row.kind.startsWith("REPORT") ? t("Report update", "تحديث تقرير") : row.kind === "LEARNING_HUB" ? t("Learning Hub", "مركز التعلم") : t("Workshop update", "تحديث الورشة");
        const body = attendance && row.body ? attendanceNoticeText(row.body, language === "ar") : row.body ?? t("You have an update.", "لديك تحديث جديد.");
        return <TouchTarget key={row.id} disabled={busy} onPress={() => { if (!row.readAt) void mark(row.id); const target = notificationTarget(row, account?.role); if (target) router.push(target as import("expo-router").Href); }} accessibilityLabel={`${title}. ${body}`} style={[styles.row, !row.readAt && styles.unread, isRTL && styles.reverse]}>
          <View style={styles.icon}><Icon size={21} color={colors.primary} /></View><View style={styles.text}><AppText weight={row.readAt ? "semibold" : "bold"}>{title}</AppText>{row.category === "announcement" && row.priority && <AppText variant="caption" style={{ color: row.priority === "URGENT" ? "#b42318" : row.priority === "IMPORTANT" ? "#b54708" : "#386640" }}>{row.priority === "URGENT" ? t("Urgent", "عاجل") : row.priority === "IMPORTANT" ? t("Important", "مهم") : t("Normal", "عادي")}</AppText>}<AppText>{body}</AppText><AppText tone="muted" variant="caption">{formatRelative(row.createdAt)}</AppText></View>{!row.readAt && <View accessibilityLabel={t("Unread", "غير مقروء")} style={styles.dot} />}
        </TouchTarget>;
      })}
    </View>)}
    {!!unresolved.length && <View style={styles.message}><AppText weight="bold">{t("Supervisor assignment required", "يلزم تحديد المشرف")}</AppText>{unresolved.map(item => <AppText key={`${item.termId}:${item.studentId}`}>{item.name}</AppText>)}</View>}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { paddingVertical: 12, paddingBottom: 32, width: "100%", maxWidth: 600, alignSelf: "center" },
  controls: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", paddingHorizontal: 14, gap: 4 },
  filters: { flexDirection: "row", gap: 4 }, reverse: { flexDirection: "row-reverse" },
  filter: { paddingHorizontal: 14, borderRadius: 22, justifyContent: "center" }, selected: { backgroundColor: "#dce8d5" },
  heading: { marginHorizontal: 16, marginTop: 16, marginBottom: 8, fontSize: 17 },
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 13, gap: 12, backgroundColor: "#ffffff" },
  unread: { backgroundColor: "#edf4e9" }, icon: { width: 42, height: 42, borderRadius: 21, backgroundColor: "#dce8d5", alignItems: "center", justifyContent: "center" },
  text: { flex: 1, gap: 2 }, dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.primary }, message: { margin: 16, gap: 8 },
});
