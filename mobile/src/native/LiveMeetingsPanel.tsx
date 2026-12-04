import { notificationsChanged, useMeetingUnread } from "@/features/shared/notificationInbox";
import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { AppText, Button } from "@/components";
import { Panel, useCopy } from "@/components/MobileKit";
import { MobileInput as TextInput } from "@/components/MobileInput";
import { authClient } from "@/features/auth/client";
import { StudentMeetingsPanel } from "@/features/student/StudentMeetingsPanel";
import { WorkspaceOverride } from "@/state/WorkspaceProvider";
import { LiveMeetingsContext, type LiveMeetingsExtras } from "./liveMeetings";
import { router } from "@/native/router";
import type { Action, Meeting, Project, Role, User } from "@/domain/workspace";
import type {
  MeetingNote,
  MeetingRequest,
  MeetingSummary,
  MeetingType,
} from "../../../shared/contracts/meetings";
import { meetingErrorText, toWindow, useMeetings } from "../../../shared/meetings/useMeetings";
import { MEET_URL_PATTERN, formatMeetingTime, palestineParts } from "../../../shared/meetings/time";
import { useVisibleMeetingUpdates } from "../../../shared/meetings/visible-updates";

type LiveRole = "student" | "supervisor";

const TYPE_LABEL: Record<MeetingType, [string, string]> = {
  ONLINE: ["Online (Google Meet)", "عن بُعد (Google Meet)"],
  WORKSHOP: ["Workshop", "الورشة"],
  SUPERVISOR_OFFICE: ["Supervisor office", "مكتب المشرف"],
};
const typeFor = (location: string): MeetingType =>
  MEET_URL_PATTERN.test(location.trim())
    ? "ONLINE"
    : /workshop|lab|ورشة|مختبر/i.test(location)
      ? "WORKSHOP"
      : "SUPERVISOR_OFFICE";
const endTime = (time: string, minutes: number) => {
  const [h, m] = time.split(":").map(Number);
  const total = Math.min(h * 60 + m + minutes, 23 * 60 + 59);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
};

/**
 * The original mobile meetings screen (StudentMeetingsPanel + MeetingCalendar) backed by the Sprint 5
 * meetings API, followed by the meeting requests list in the same visual language.
 */
export function LiveMeetingsPanel({ role }: { role: LiveRole }) {
  const t = useCopy();
  const unread = useMeetingUnread(role);
  const mt = useMeetings({
    env: {},
    role,
    client: authClient as unknown as Parameters<typeof useMeetings>[0]["client"],
  });
  const [me, setMe] = useState<{ id: string; name: string } | null>(null);
  const [notes, setNotes] = useState<Record<string, MeetingNote[]>>({});
  useEffect(() => {
    void authClient.getCurrentAccount().then((a) => a && setMe({ id: a.id, name: a.fullName }));
  }, []);
  const actorId = me?.id ?? "me";

  const workspace = useMemo(() => {
    const users = new Map<string, User>();
    const user = (id: string, name: string, r: string): User => ({
      id,
      name,
      role: (r === "SUPERVISOR" ? "supervisor" : "student") as Role,
      email: "",
      bio: "",
    });
    if (me)
      users.set(me.id, user(me.id, me.name, role === "supervisor" ? "SUPERVISOR" : "STUDENT"));
    const projects: Project[] = mt.options.map((o) => {
      o.students.forEach((s) => users.set(s.id, user(s.id, s.fullName, "STUDENT")));
      o.supervisors.forEach((s) => users.set(s.id, user(s.id, s.fullName, "SUPERVISOR")));
      const studentIds = o.students.map((s) => s.id);
      if (role === "supervisor" && !studentIds.includes(actorId)) studentIds.unshift(actorId);
      return {
        id: o.id,
        title: o.name,
        description: "",
        studentIds,
        supervisorIds: o.supervisors.map((s) => s.id),
      } as unknown as Project;
    });
    const meetings: Meeting[] = mt.meetings.map((m) => {
      users.set(
        m.organizer.id,
        users.get(m.organizer.id) ?? user(m.organizer.id, m.organizer.fullName, "SUPERVISOR"),
      );
      m.participants.forEach((p) =>
        users.set(p.accountId, users.get(p.accountId) ?? user(p.accountId, p.fullName, p.role)),
      );
      const start = palestineParts(m.startsAt);
      const responses: Meeting["responses"] = {};
      m.participants.forEach((p) => {
        if (p.response === "ACCEPTED") responses[p.accountId] = "accepted";
        if (p.response === "DECLINED") responses[p.accountId] = "declined";
      });
      return {
        id: m.id,
        title: m.title,
        creatorId: m.organizer.id,
        inviteeIds: m.participants.map((p) => p.accountId).filter((id) => id !== m.organizer.id),
        date: start.date,
        time: start.time,
        duration: Math.max(15, Math.round((Date.parse(m.endsAt) - Date.parse(m.startsAt)) / 60000)),
        location: m.meetingUrl || m.location || t(...TYPE_LABEL[m.type]),
        agenda: m.agenda,
        responses,
        cancelled: m.status === "CANCELLED",
        completed:
          m.status === "COMPLETED" || (m.status !== "CANCELLED" && Date.parse(m.endsAt) < mt.now),
        meetingType: "team",
        projectId: m.projectId,
        notes: "",
      };
    });
    return { users: [...users.values()], projects, meetings, threads: [] };
  }, [mt.meetings, mt.options, mt.now, me, role, actorId, t]);

  const find = (id: string) => mt.meetings.find((m) => m.id === id);
  const loadNotes = async (id: string) => {
    try {
      const full = await authClient.authorizedRequest<MeetingSummary>(`/meetings/${id}`);
      setNotes((all) => ({ ...all, [id]: full.notes ?? [] }));
    } catch {
      /* the detail stays without notes */
    }
  };

  const schedule = async (a: Extract<Action, { type: "meeting.create" | "meeting.update" }>) => {
    const duration = "duration" in a && a.duration ? a.duration : 30;
    const type = typeFor(a.location);
    const window = toWindow({ date: a.date, start: a.time, end: endTime(a.time, duration) });
    const meetingUrl = type === "ONLINE" ? a.location.trim() : undefined;
    const location = type === "ONLINE" ? "" : a.location.trim();
    const projectId = a.projectId ?? mt.options[0]?.id;
    const requestId = async () =>
      (await authClient.authorizedRequest<{ id: string }>("/communication/request-id")).id;
    try {
      if (a.type === "meeting.update") {
        const m = find(a.id);
        if (!m) return false;
        await authClient.authorizedRequest(`/meetings/${m.id}`, "PATCH", {
          expectedRevision: m.revision,
          title: a.title,
          agenda: a.agenda,
          type,
          ...window,
          location,
          meetingUrl: meetingUrl ?? null,
        });
      } else if (role === "supervisor") {
        await authClient.authorizedRequest("/meetings", "POST", {
          requestId: await requestId(),
          projectId,
          title: a.title,
          agenda: a.agenda,
          type,
          ...window,
          location,
          meetingUrl,
        });
      } else {
        const supervisorId = mt.options.find((o) => o.id === projectId)?.supervisors[0]?.id;
        if (!projectId || !supervisorId) throw Object.assign(new Error(), { status: 403 });
        await authClient.authorizedRequest("/meeting-requests", "POST", {
          requestId: await requestId(),
          projectId,
          supervisorId,
          title: a.title,
          agenda: a.agenda,
          type,
          ...window,
        });
      }
      await mt.reload();
      mt.setError("");
      return true;
    } catch (e) {
      mt.setError(meetingErrorText(e, "schedule"));
      return false;
    }
  };

  const act = async (a: Action): Promise<boolean> => {
    switch (a.type) {
      case "meeting.create":
      case "meeting.update":
        return schedule(a);
      case "meeting.respond": {
        const m = find(a.id);
        return m ? mt.respond(m, a.response === "accepted" ? "ACCEPTED" : "DECLINED", "") : false;
      }
      case "meeting.cancel": {
        const m = find(a.id);
        return m ? mt.cancel(m, t("Cancelled by the organizer.", "ألغاه منظم الاجتماع.")) : false;
      }
      case "meeting.notes":
        return true;
      default:
        return false;
    }
  };

  const extras: LiveMeetingsExtras = {
    unread,
    loading: mt.loading,
    notes: (id) => {
      if (!notes[id]) void loadNotes(id);
      return notes[id] ?? [];
    },
    addNote: async (id, body, visibility) => {
      const m = find(id);
      if (!m || !(await mt.addNote(m, body, visibility))) return false;
      await loadNotes(id);
      return true;
    },
    deleteNote: async (id, note) => {
      const m = find(id);
      if (!m || !(await mt.deleteNote(m, note))) return false;
      await loadNotes(id);
      return true;
    },
    cancel: async (id, reason) => {
      const m = find(id);
      return m ? mt.cancel(m, reason) : false;
    },
    openChat: () => router.push(`/native/${role}/messages` as import("expo-router").Href),
    typeLabel: (id) => {
      const m = find(id);
      return m ? t(...TYPE_LABEL[m.type]) : "";
    },
    error: mt.error,
  };

  if (!me) return null;
  return (
    <WorkspaceOverride state={workspace} actorId={actorId} act={act}>
      <LiveMeetingsContext.Provider value={extras}>
        <StudentMeetingsPanel />
        <MeetingRequests role={role} requests={mt.requests} mt={mt} unread={unread.requests} />
      </LiveMeetingsContext.Provider>
    </WorkspaceOverride>
  );
}

function MeetingRequests({
  role,
  requests,
  mt,
  unread,
}: {
  role: LiveRole;
  unread: number;
  requests: MeetingRequest[];
  mt: ReturnType<typeof useMeetings>;
}) {
  const t = useCopy();
  const [declining, setDeclining] = useState<string | null>(null),
    [note, setNote] = useState("");
  const displayed = requests;
  useVisibleMeetingUpdates(authClient, !mt.loading && !mt.error, 'requests', [], displayed.map(r => r.id), notificationsChanged);
  const status: Record<string, [string, string]> = {
    PENDING: ["Waiting for supervisor", "بانتظار المشرف"],
    CHANGES_PROPOSED: ["New time proposed", "تم اقتراح وقت جديد"],
    ACCEPTED: ["Accepted", "مقبول"],
    DECLINED: ["Declined", "مرفوض"],
    WITHDRAWN: ["Withdrawn", "مسحوب"],
  };
  return (
    <Panel title={`${t("Meeting requests", "طلبات الاجتماعات")}${unread ? ` (${unread})` : ""}`}>
      {!displayed.length && (
        <AppText tone="muted">
          {t("No meeting requests.", "لا توجد طلبات اجتماعات.")}
        </AppText>
      )}
      {displayed.map((r) => (
        <View
          key={r.id}
          style={{ gap: 6, paddingVertical: 10, borderTopWidth: 1, borderColor: "#e4e9dc" }}
        >
          <AppText weight="bold">{r.title}</AppText>
          <AppText tone="muted">
            {r.projectName} ·{" "}
            {role === "supervisor" ? r.requestedBy.fullName : r.supervisor.fullName}
          </AppText>
          <AppText>
            {formatMeetingTime(r.proposedStartsAt ?? r.startsAt, r.proposedEndsAt ?? r.endsAt)}
          </AppText>
          <AppText tone="muted">{t(...(status[r.status] ?? [r.status, r.status]))}</AppText>
          {!!r.responseNote && <AppText>{r.responseNote}</AppText>}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {role === "supervisor" && r.status === "PENDING" && (
              <Button
                title={t("Accept", "قبول")}
                size="sm"
                onPress={() => void mt.acceptRequest(r)}
              />
            )}
            {role === "student" && r.status === "CHANGES_PROPOSED" && (
              <Button
                title={t("Accept new time", "قبول الوقت الجديد")}
                size="sm"
                onPress={() => void mt.adoptRequest(r)}
              />
            )}
            {role === "supervisor" && (r.status === "PENDING" || r.status === "CHANGES_PROPOSED") && (
              <Button
                title={t("Decline", "رفض")}
                size="sm"
                variant="ghost"
                onPress={() => setDeclining(r.id)}
              />
            )}
            {role === "student" && (r.status === "PENDING" || r.status === "CHANGES_PROPOSED") && (
              <Button
                title={t("Withdraw", "سحب الطلب")}
                size="sm"
                variant="ghost"
                onPress={() => void mt.withdrawRequest(r)}
              />
            )}
          </View>
          {declining === r.id && (
            <View style={{ gap: 6 }}>
              <TextInput
                accessibilityLabel={t("Reason for declining", "سبب الرفض")}
                placeholder={t("Reason for declining", "سبب الرفض")}
                value={note}
                onChangeText={setNote}
                maxLength={500}
              />
              <Button
                title={t("Confirm decline", "تأكيد الرفض")}
                size="sm"
                variant="danger"
                disabled={!note.trim()}
                onPress={async () => {
                  if (await mt.declineRequest(r, note.trim())) {
                    setDeclining(null);
                    setNote("");
                  }
                }}
              />
            </View>
          )}
        </View>
      ))}
      {mt.form && (mt.form.mode === "accept" || mt.form.mode === "request") && mt.form.targetId && (
        <View style={{ gap: 8, paddingTop: 10 }}>
          <AppText weight="bold">
            {mt.form.mode === "accept"
              ? t("Schedule this request?", "جدولة هذا الطلب؟")
              : t("Accept the proposed time?", "قبول الوقت المقترح؟")}
          </AppText>
          <AppText>
            {mt.form.draft.title} · {mt.form.draft.date} {mt.form.draft.start}–{mt.form.draft.end}
          </AppText>
          {mt.form.mode === "accept" && mt.form.draft.type === "ONLINE" && (
            <TextInput
              accessibilityLabel={t("Google Meet link", "رابط Google Meet")}
              placeholder="https://meet.google.com/abc-defg-hij"
              value={mt.form.draft.meetingUrl}
              onChangeText={(meetingUrl) =>
                mt.form && mt.setDraft({ ...mt.form.draft, meetingUrl })
              }
              autoCapitalize="none"
            />
          )}
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button
              title={t("Confirm", "تأكيد")}
              size="sm"
              disabled={mt.busy}
              onPress={() => void mt.submit()}
            />
            <Button
              title={t("Back", "رجوع")}
              size="sm"
              variant="soft"
              onPress={() => mt.setForm(null)}
            />
          </View>
        </View>
      )}
      {!!mt.error && (
        <AppText tone="danger" accessibilityRole="alert">
          {mt.error}
        </AppText>
      )}
      {!!mt.notice && <AppText tone="primary">{mt.notice}</AppText>}
    </Panel>
  );
}
