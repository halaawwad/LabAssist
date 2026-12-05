import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Linking, Platform, View } from "react-native";
import { colors } from "@/theme";
import { AppText, Button } from "@/components";
import { useLocalSearchParams } from "expo-router";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { apiUrl, authClient } from "@/features/auth/client";
import { useCopy } from "@/components/MobileKit";
import { WorkspaceOverride } from "@/state/WorkspaceProvider";
import type { Action, Message, Project, Role, Thread, User } from "@/domain/workspace";
import { useMessaging, type MessagingClient } from "../../../shared/messaging/useMessaging";
import { NativeMessages } from "./MessagesScreen";
import { VoiceNoteButton } from "./VoiceNoteButton";
import {
  LiveMessagingContext,
  type LiveAttachment,
  type LiveMessagingExtras,
} from "./liveMessaging";

const ROLE: Record<string, Role> = {
  STUDENT: "student",
  SUPERVISOR: "supervisor",
  WORKSHOP_MANAGER: "workshop",
  DEPARTMENT_HEAD: "department" as Role,
};
const ROLE_LABEL: Record<string, [string, string]> = {
  STUDENT: ["Student", "طالب"],
  SUPERVISOR: ["Supervisor", "مشرف"],
  WORKSHOP_MANAGER: ["Workshop Manager", "مدير الورشة"],
  DEPARTMENT_HEAD: ["Department Head", "رئيس القسم"],
};
const LIVE = "live:";
const base = apiUrl.replace(/\/$/, "");
type Upload = { uri: string; name: string; mime: string; file?: Blob };

/**
 * The original native Messages screen (NativeMessages) backed by the Sprint 5 communication API.
 * The presentation is unchanged; only the data source and actions are live.
 */
export function LiveNativeMessages({
  onConversationChange,
}: {
  onConversationChange?: (open: boolean) => void;
}) {
  const t = useCopy();
  const params = useLocalSearchParams<{ chat?: string; draft?: string }>();
  const chat = useMessaging({
    client: authClient as unknown as MessagingClient,
    base,
    initialConversation: params.chat ?? "",
  });
  const [me, setMe] = useState<User | null>(null);
  const [token, setToken] = useState("");
  const [directory, setDirectory] = useState<User[]>([]);
  const [stars, setStars] = useState<{ threads: string[]; messages: string[] }>({
    threads: [],
    messages: [],
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [voice, setVoice] = useState<{ uri: string; durationMs: number } | null>(null);
  const [voiceKey, setVoiceKey] = useState(0);
  const pending = useRef<{ key: string; id: string } | null>(null);

  const toUser = useCallback(
    (id: string, name: string, role: string | null | undefined, number?: string | null): User => ({
      id,
      name,
      role: ROLE[role ?? ""] ?? ("student" as Role),
      email: "",
      universityNumber: number ?? undefined,
      bio: role ? t(...(ROLE_LABEL[role] ?? [role, role])) : "",
    }),
    [t],
  );

  useEffect(() => {
    let live = true;
    void authClient.getCurrentAccount().then((account) => {
      if (live && account)
        setMe(
          toUser(
            account.id,
            account.fullName,
            account.role,
            account.universityNumber ?? account.employeeNumber,
          ),
        );
    });
    void authClient.getAccessToken().then((value) => live && setToken(value ?? ""));
    void chat
      .searchUsers("", "all")
      .then(
        (rows) =>
          live && setDirectory(rows.map((u) => toUser(u.id, u.fullName, u.role, u.accountNumber))),
      )
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [chat.active]); // eslint-disable-line react-hooks/exhaustive-deps

  const actorId = me?.id ?? chat.account ?? "me";
  const groupIds = (id: string) =>
    chat.active === id && chat.members.length
      ? chat.members.map((m) => m.id)
      : [actorId, `${id}:a`, `${id}:b`];

  const workspace = useMemo(() => {
    const users = new Map<string, User>();
    if (me) users.set(me.id, me);
    directory.forEach((u) => users.set(u.id, u));
    chat.members.forEach((m) => users.set(m.id, toUser(m.id, m.fullName, m.role, m.accountNumber)));
    const projects: Project[] = [];
    const threads: Thread[] = chat.threads.map((th) => {
      if (th.kind === "DIRECT" && th.peerId) {
        users.set(th.peerId, {
          ...(users.get(th.peerId) ?? toUser(th.peerId, th.peerName ?? th.name, th.peerRole)),
          name: th.peerName ?? th.name,
        });
        return {
          id: th.id,
          name: th.peerName ?? th.name,
          memberIds: [...new Set([actorId, th.peerId])],
          starredBy: stars.threads.includes(th.id) ? [actorId] : [],
        };
      }
      projects.push({
        id: th.id,
        title: th.name,
        description:
          th.kind === "PROJECT"
            ? t("Project conversation", "محادثة المشروع")
            : t("Group conversation", "محادثة جماعية"),
      } as Project);
      return {
        id: th.id,
        name: th.name,
        memberIds: groupIds(th.id),
        projectId: th.id,
        starredBy: stars.threads.includes(th.id) ? [actorId] : [],
      };
    });
    const messages: Message[] = [];
    chat.threads.forEach((th) => {
      if (th.id === chat.active) return;
      const count = Math.max(1, th.unread);
      if (!th.lastMessage && !th.unread) return;
      for (let i = 0; i < count; i++)
        messages.push({
          id: `preview:${th.id}:${i}`,
          threadId: th.id,
          senderId: th.peerId ?? `${th.id}:a`,
          body: th.lastMessage ?? "",
          createdAt: th.lastActivity ?? new Date(0).toISOString(),
          starredBy: [],
          seenBy: th.unread ? [] : [actorId],
        });
    });
    chat.messages.forEach((m) => {
      const files = m.deletedForEveryone ? [] : m.attachments.map(file => ({
        uri: `${LIVE}${chat.active}:${file.fileId}`,
        name: file.kind === "VOICE" ? t("Voice note", "رسالة صوتية") : file.name,
        mime: file.mimeType,
      }));
      messages.push({
        id: m.id,
        threadId: chat.active,
        senderId: m.senderId,
        body: m.deletedForEveryone
          ? t("This message was deleted", "تم حذف هذه الرسالة")
          : (m.body ?? ""),
        createdAt: m.createdAt,
        starredBy: m.starred ? [actorId] : [],
        seenBy: m.senderId === actorId ? m.readByAccountIds : [...m.readByAccountIds, actorId],
        replyTo: m.replyToId ?? undefined,
        forwarded: m.forwarded,
        attachment: files[0],
        attachments: files,
      });
    });
    return { users: [...users.values()], threads, messages, projects };
    // groupIds only reads chat.active and chat.members, which are listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    chat.threads,
    chat.messages,
    chat.members,
    chat.active,
    directory,
    me,
    stars,
    actorId,
    toUser,
    t,
  ]);

  const findMessage = (id: string) => chat.messages.find((m) => m.id === id);

  const upload = async (file: Upload, conversation: string) => {
    const access = await authClient.getAccessToken();
    if (!access) throw Error("session");
    const form = new FormData();
    let part: Blob;
    if (Platform.OS === "web") {
      const blob = file.file ?? (await (await fetch(file.uri)).blob());
      part = new globalThis.File([blob], file.name, { type: file.mime });
    } else part = { uri: file.uri, name: file.name, type: file.mime } as unknown as Blob;
    form.append("file", part);
    const response = await fetch(`${base}/communication/conversations/${conversation}/files`, {
      method: "POST",
      headers: { Authorization: `Bearer ${access}` },
      body: form,
    });
    if (!response.ok) throw Error("upload");
    return ((await response.json()) as { id: string }).id;
  };

  const send = async (action: Extract<Action, { type: "message.send" }>) => {
    const thread = chat.threads.find((th) => th.id === action.threadId);
    if (!thread || thread.kind === "PROJECT") return false;
    try {
      if (editingId) {
        await authClient.authorizedRequest(
          `/communication/conversations/${thread.id}/messages/${editingId}`,
          "PATCH",
          { body: action.body },
        );
        setEditingId(null);
        await chat.reload();
        return true;
      }
      const files: Upload[] = [];
      if (action.attachments?.length) files.push(...action.attachments);
      else if (action.attachment) files.push(action.attachment);
      if (voice) files.push({ uri: voice.uri, name: "voice.m4a", mime: "audio/mp4" });
      if (files.length > 10 || files.some(file => 'size' in file && typeof file.size === 'number' && file.size > 25 * 1024 * 1024)) throw Error("File limit");
      if (files.length && action.replyTo) throw Error("Attachments cannot be sent with a reply");
      const key = `${thread.id}|${action.body}|${files.map((f) => f.uri).join(",")}|${action.replyTo ?? ""}`;
      const id =
        pending.current?.key === key
          ? pending.current.id
          : (await authClient.authorizedRequest<{ id: string }>("/communication/request-id")).id;
      pending.current = { key, id };
      if (files.length) {
        const ids: string[] = [];
        for (const file of files) ids.push(await upload(file, thread.id));
        await authClient.authorizedRequest(
          `/communication/conversations/${thread.id}/files/messages`,
          "POST",
          {
            requestId: id,
            files: ids,
            body: action.body,
            ...(voice ? { voiceFileId: ids[ids.length - 1], durationMs: voice.durationMs } : {}),
          },
        );
      } else if (action.replyTo) {
        await authClient.authorizedRequest(
          `/communication/conversations/${thread.id}/replies`,
          "POST",
          { requestId: id, body: action.body, replyToId: action.replyTo },
        );
      } else {
        await authClient.authorizedRequest(
          `/communication/${thread.kind === "DIRECT" ? "direct" : "groups"}/${thread.id}/messages`,
          "POST",
          { requestId: id, body: action.body },
        );
      }
      pending.current = null;
      setVoice(null);
      setVoiceKey((k) => k + 1);
      await chat.reload();
      return true;
    } catch {
      return false;
    }
  };

  const act = async (action: Action): Promise<boolean> => {
    switch (action.type) {
      case "message.read":
        if (action.threadId !== chat.active) chat.open(action.threadId);
        setEditingId(null);
        return true;
      case "thread.create":
        return chat.openUser({ id: action.userId });
      case "message.send":
        return send(action);
      case "thread.edit":
        if (action.photo) return false;
        if (action.id !== chat.active) chat.open(action.id);
        return chat.rename(action.name);
      case "thread.star":
        setStars((s) => ({
          ...s,
          threads: s.threads.includes(action.id)
            ? s.threads.filter((x) => x !== action.id)
            : [...s.threads, action.id],
        }));
        return true;
      case "message.star": {
        const m = findMessage(action.id);
        return m ? chat.toggleStar(m) : false;
      }
      case "message.delete": {
        const m = findMessage(action.id);
        return m ? chat.remove(m, false) : false;
      }
      default:
        return false;
    }
  };

  const fileParts = (file: LiveAttachment) => {
    const [conversation, fileId] = file.uri.slice(LIVE.length).split(":");
    return {
      conversation,
      fileId,
      url: `${base}/communication/conversations/${conversation}/files/${fileId}`,
    };
  };
  const openFile = async (file: LiveAttachment) => {
    const { fileId, url } = fileParts(file);
    const access = await authClient.getAccessToken();
    const response = await fetch(url, { headers: { Authorization: `Bearer ${access}` } });
    if (!response.ok) throw Error("download");
    const blob = await response.blob();
    if (Platform.OS === "web") {
      await Linking.openURL(URL.createObjectURL(blob));
      return;
    }
    const local = new File(
      Paths.cache,
      `message-${fileId}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`,
    );
    local.create({ overwrite: true });
    local.write(new Uint8Array(await blob.arrayBuffer()));
    if (await Sharing.isAvailableAsync())
      await Sharing.shareAsync(local.uri, { mimeType: file.mime });
    else await Linking.openURL(local.uri);
  };

  const current = chat.current;
  const extras: LiveMessagingExtras = {
    readOnly: chat.readOnly,
    typing: chat.typing,
    connected: chat.connected,
    muted: !!current?.muted,
    isGroup: current?.kind === "GROUP",
    members: chat.members.map((m) => ({ id: m.id, name: m.fullName, role: m.role })),
    editingId,
    pinned: (id) => chat.pins.includes(id),
    pinnedIds: chat.pins,
    starredMessages: chat.starredMessages,
    edited: (id) => !!findMessage(id)?.edited,
    deleted: (id) => !!findMessage(id)?.deletedForEveryone,
    reactions: (id) => {
      const counts = new Map<string, { emoji: string; count: number; mine: boolean }>();
      findMessage(id)?.reactions.forEach((r) => {
        const row = counts.get(r.reaction) ?? { emoji: r.reaction, count: 0, mine: false };
        row.count++;
        row.mine ||= r.accountId === actorId;
        counts.set(r.reaction, row);
      });
      return [...counts.values()];
    },
    react: async (id, emoji) => {
      const m = findMessage(id);
      return m ? chat.react(m, emoji) : false;
    },
    togglePin: async (id) => {
      const m = findMessage(id);
      return m ? chat.togglePin(m) : false;
    },
    remove: async (id, everyone) => {
      const m = findMessage(id);
      return m ? chat.remove(m, everyone) : false;
    },
    forward: async (id, destination) => {
      const m = findMessage(id);
      return m ? chat.forward(m, destination) : false;
    },
    startEdit: (id) => {
      setEditingId(id);
      return findMessage(id)?.body ?? "";
    },
    cancelEdit: () => setEditingId(null),
    mute: chat.mute,
    leave: chat.leave,
    searchPeople: async (query) =>
      (await chat.searchUsers(query, "all")).map((u) => ({
        id: u.id,
        name: u.fullName,
        role: u.role,
      })),
    addMember: chat.addMember,
    removeMember: chat.removeMember,
    createGroup: chat.createGroup,
    openFile,
    imageSource: (file) => ({
      uri: fileParts(file).url,
      headers: { Authorization: `Bearer ${token}` },
    }),
    voice: chat.readOnly ? null : (
      <VoiceNoteButton
        key={`${chat.active}:${voiceKey}`}
        onVoice={(value) => {
          pending.current = null;
          setVoice(value);
        }}
        onError={() =>
          chat.setError(t("Could not record a voice note.", "تعذر تسجيل الرسالة الصوتية."))
        }
      />
    ),
    voiceReady: !!voice,
  };

  if (!me) return <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} />;
  return (
    <View style={{ flex: 1 }}>
      {chat.error ? <View><AppText accessibilityRole="alert">{chat.error}</AppText><Button title={t("Retry", "\u0625\u0639\u0627\u062f\u0629 \u0627\u0644\u0645\u062d\u0627\u0648\u0644\u0629")} onPress={() => void chat.reload()} /></View> : null}
    <WorkspaceOverride state={workspace} actorId={actorId} act={act}>
      <LiveMessagingContext.Provider value={extras}>
        <NativeMessages embedded onConversationChange={onConversationChange} />
      </LiveMessagingContext.Provider>
    </WorkspaceOverride>
    </View>
  );
}
