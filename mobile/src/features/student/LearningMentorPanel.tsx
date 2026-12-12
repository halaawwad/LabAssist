import { useCallback, useEffect, useMemo, useState } from "react";
import { Image, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { AppText, Button } from "@/components";
import { Chips, Field, Panel, kit, useCopy } from "@/components/MobileKit";
import { apiUrl, authClient } from "@/features/auth/client";
import { useLanguage } from "@/i18n";
import { SourceList } from "./TaskLearningPanel";
import { LessonDiagramNative } from "./LessonDiagramNative";
import { MarkdownNative, MentorChecklistNative } from "./MarkdownNative";
import { lessonBlockLabels } from "../../../../shared/learning-hub/lesson-view";
import { useNativeSession } from "@/state/NativeSession";
import {
  confidenceLabels,
  findingLabels,
  learningError,
  learningPlanApi,
  mentorApi,
  mentorModeLabels,
  newClientKey,
  safetyNotice,
  shareHistoryWarning,
} from "../../../../shared/learning-hub/client";
import type {
  LearningNote,
  LearningPlanTask,
  MentorConversation,
  MentorConversationSummary,
  MentorImageInput,
  MentorMessage,
  MentorMode,
} from "../../../../shared/contracts/learning-hub";

const request = <T,>(path: string, method?: string, body?: unknown) =>
  authClient.authorizedRequest<T>(path, method, body);

/** Photos are authorized per conversation, so they are fetched with the session token. */
function MentorPhoto({ path, name }: { path: string; name: string }) {
  const [uri, setUri] = useState("");
  useEffect(() => {
    let active = true;
    void (async () => {
      const token = await authClient.getAccessToken();
      const res = await fetch(apiUrl.replace(/\/$/, "") + path, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const reader = new FileReader();
      reader.onload = () => active && setUri(String(reader.result));
      reader.readAsDataURL(blob);
    })().catch(() => undefined);
    return () => {
      active = false;
    };
  }, [path]);
  return uri ? (
    <Image
      source={{ uri }}
      accessibilityLabel={name}
      style={{ width: 180, height: 140, borderRadius: 12 }}
      resizeMode="contain"
    />
  ) : (
    <AppText tone="muted">{name}</AppText>
  );
}

/** AI mentor on mobile (parity with web): conversations, troubleshooting, sharing and saving notes. */
const mentorTitle = (topic: string, ar: boolean) => `${ar ? "درس" : "Lesson"}: ${topic}`.slice(0, 120);

export function LearningMentorPanel({
  workspaceId,
  archived,
  initial,
}: {
  workspaceId: string;
  archived: boolean;
  /** Opened from a lesson: prefills a new conversation about that topic and task (sent only on request). */
  initial?: { taskId?: string; title: string } | null;
}) {
  const t = useCopy();
  const ar = useLanguage().language === "ar";
  const api = useMemo(() => mentorApi(request, workspaceId), [workspaceId]);
  const [list, setList] = useState<MentorConversationSummary[] | null>(null);
  const [query, setQuery] = useState("");
  const [tasks, setTasks] = useState<LearningPlanTask[]>([]);
  const [current, setCurrent] = useState<MentorConversation | null>(null);
  const [newTitle, setNewTitle] = useState(initial ? mentorTitle(initial.title, ar) : "");
  const [newTask, setNewTask] = useState(initial?.taskId ?? "");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<MentorMode>("CHAT");
  const [body, setBody] = useState("");
  const [code, setCode] = useState("");
  const [log, setLog] = useState("");
  const [images, setImages] = useState<MentorImageInput[]>([]);
  const [clientKey, setClientKey] = useState(newClientKey);
  const [confirmShare, setConfirmShare] = useState(false);
  const [noteFor, setNoteFor] = useState<{ id: string; text: string; shared: boolean } | null>(
    null,
  );

  const load = useCallback(
    (q = "") => api.list(q).then(setList, (e) => setError(learningError(e, ar))),
    [api, ar],
  );
  useEffect(() => {
    void load();
    learningPlanApi(request, workspaceId)
      .state()
      .then(
        (s) => setTasks(s.approved?.tasks ?? []),
        () => undefined,
      );
  }, [load, workspaceId]);

  const run = async (action: () => Promise<MentorConversation | void>) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const next = await action();
      if (next) setCurrent(next);
      void load(query);
      return true;
    } catch (e) {
      setError(learningError(e, ar));
      if (current) api.get(current.id).then(setCurrent, () => undefined);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const pickPhotos = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.6,
      base64: true,
      allowsMultipleSelection: true,
      selectionLimit: 3,
    });
    if (result.canceled) return;
    setImages(
      result.assets
        .slice(0, 3)
        .filter((a) => a.base64)
        .map((a, i) => ({ name: a.fileName ?? `wiring-${i + 1}.jpg`, dataBase64: a.base64! })),
    );
  };
  const send = async () => {
    if (!current || !body.trim()) return;
    const ok = await run(() =>
      api.send(current.id, {
        clientKey,
        body,
        mode,
        ...(mode === "TROUBLESHOOT" ? { code, serialLog: log, images } : {}),
      }),
    );
    setClientKey(newClientKey());
    setBody("");
    if (ok) {
      setCode("");
      setLog("");
      setImages([]);
    }
  };

  return (
    <View style={kit.stack}>
      <Panel title={t("AI Mentor", "المرشد الذكي")}>
        <AppText tone="muted">
          {t(
            "Hardware and embedded programming only. Conversations are private unless you share them.",
            "للعتاد والبرمجة المدمجة فقط. المحادثات خاصة ما لم تشاركها.",
          )}
        </AppText>
        <Field
          label={t("Search conversations", "ابحث في المحادثات")}
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={() => void load(query)}
          returnKeyType="search"
        />
        <Button
          title={t("Search", "بحث")}
          size="sm"
          variant="tertiary"
          onPress={() => void load(query)}
        />
        {!archived && (
          <>
            <Field
              label={t("New conversation title (optional)", "عنوان المحادثة (اختياري)")}
              value={newTitle}
              maxLength={160}
              onChangeText={setNewTitle}
            />
            <Chips
              accessibilityLabel={t("About", "حول")}
              value={newTask}
              onChange={setNewTask}
              options={[
                { id: "", label: t("General workspace chat", "محادثة عامة للمساحة") },
                ...tasks.map((task) => ({ id: task.id, label: `${task.key} · ${task.title}` })),
              ]}
            />
            <Button
              title={t("New conversation", "محادثة جديدة")}
              size="sm"
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  const created = await api.create({
                    ...(newTitle.trim() ? { title: newTitle.trim() } : {}),
                    ...(newTask ? { taskId: newTask } : {}),
                  });
                  setNewTitle("");
                  setNewTask("");
                  return created;
                })
              }
            />
          </>
        )}
        {!!error && (
          <AppText tone="danger" accessibilityRole="alert">
            {error}
          </AppText>
        )}
        {!!notice && <AppText tone="primary">{notice}</AppText>}
        {list && !list.length && (
          <AppText tone="muted">{t("No conversations yet.", "لا توجد محادثات بعد.")}</AppText>
        )}
        <View style={kit.wrap}>
          {list?.map((c) => (
            <Button
              key={c.id}
              size="sm"
              variant={current?.id === c.id ? "soft" : "tertiary"}
              title={`${c.title} · ${c.visibility === "SHARED" ? `${t("Shared", "مشتركة")} · ${c.owner.fullName}` : t("Private", "خاصة")}`}
              onPress={() => void run(() => api.get(c.id))}
            />
          ))}
        </View>
      </Panel>

      {current && (
        <Panel title={current.title}>
          <AppText tone="muted">
            {current.visibility === "SHARED"
              ? t("Shared with the team", "مشتركة مع الفريق")
              : t("Private to you", "خاصة بك")}
            {current.task ? ` · ${current.task.label}` : ""}
          </AppText>
          {current.canShare &&
            (confirmShare ? (
              <View style={kit.badge}>
                <AppText weight="semibold">
                  {t("Share the whole conversation?", "مشاركة المحادثة كاملة؟")}
                </AppText>
                <AppText>{shareHistoryWarning(current.messageCount, ar)}</AppText>
                <View style={kit.wrap}>
                  <Button
                    title={t("I understand, share", "أفهم ذلك، شارك")}
                    size="sm"
                    disabled={busy}
                    onPress={() =>
                      void run(() => api.share(current.id, current.messageCount)).then(() =>
                        setConfirmShare(false),
                      )
                    }
                  />
                  <Button
                    title={t("Cancel", "إلغاء")}
                    size="sm"
                    variant="tertiary"
                    onPress={() => setConfirmShare(false)}
                  />
                </View>
              </View>
            ) : (
              <Button
                title={t("Share with team", "مشاركة مع الفريق")}
                size="sm"
                variant="tertiary"
                onPress={() => setConfirmShare(true)}
              />
            ))}
          {current.messages.map((message) => (
            <MessageRow
              key={message.id}
              message={message}
              api={api}
              unanswered={current.unanswered.includes(message.id) && current.canPost}
              busy={busy}
              onRetry={() => void run(() => api.retry(current.id, message.id))}
              onSave={() => setNoteFor({ id: message.id, text: message.body, shared: false })}
            />
          ))}
          {noteFor && (
            <View style={kit.badge}>
              <Field
                label={t(
                  "Note text (keep all or an exact excerpt)",
                  "نص الملاحظة (كاملًا أو مقتطفًا مطابقًا)",
                )}
                value={noteFor.text}
                multiline
                onChangeText={(text) => setNoteFor({ ...noteFor, text })}
              />
              <Chips
                accessibilityLabel={t("Visibility", "الظهور")}
                value={noteFor.shared ? "shared" : "private"}
                onChange={(v) => setNoteFor({ ...noteFor, shared: v === "shared" })}
                options={[
                  { id: "private", label: t("Private", "خاصة") },
                  { id: "shared", label: t("Share with team", "مشاركة مع الفريق") },
                ]}
              />
              <View style={kit.wrap}>
                <Button
                  title={t("Save note", "حفظ الملاحظة")}
                  size="sm"
                  disabled={busy || !noteFor.text.trim()}
                  onPress={() =>
                    void run(async () => {
                      await api.saveNote(noteFor.id, noteFor.text, noteFor.shared);
                      setNoteFor(null);
                      setNotice(t("Note saved.", "تم حفظ الملاحظة."));
                    })
                  }
                />
                <Button
                  title={t("Cancel", "إلغاء")}
                  size="sm"
                  variant="tertiary"
                  onPress={() => setNoteFor(null)}
                />
              </View>
            </View>
          )}
          {current.canPost && (
            <View style={kit.stack}>
              <Chips
                accessibilityLabel={t("Mode", "الوضع")}
                value={mode}
                onChange={(v) => setMode(v as MentorMode)}
                options={(["CHAT", "TROUBLESHOOT"] as MentorMode[]).map((m) => ({
                  id: m,
                  label: mentorModeLabels[m][ar ? 1 : 0],
                }))}
              />
              <Field
                label={t("Message to the mentor", "رسالة إلى المرشد")}
                value={body}
                multiline
                maxLength={8000}
                onChangeText={setBody}
              />
              {mode === "TROUBLESHOOT" && (
                <>
                  <Field
                    label={t("Embedded code (optional)", "الكود المدمج (اختياري)")}
                    value={code}
                    multiline
                    autoCapitalize="none"
                    autoCorrect={false}
                    onChangeText={setCode}
                  />
                  <Field
                    label={t("Serial log (optional)", "سجل المنفذ التسلسلي (اختياري)")}
                    value={log}
                    multiline
                    autoCapitalize="none"
                    autoCorrect={false}
                    onChangeText={setLog}
                  />
                  <Button
                    title={
                      images.length
                        ? `${t("Wiring photos", "صور التوصيل")}: ${images.length}`
                        : t("Add wiring photos (up to 3)", "أضف صور التوصيل (حتى 3)")
                    }
                    size="sm"
                    variant="tertiary"
                    onPress={() => void pickPhotos()}
                  />
                </>
              )}
              <Button
                title={busy ? t("Thinking…", "جارٍ التفكير…") : t("Send", "إرسال")}
                disabled={busy || !body.trim()}
                onPress={() => void send()}
              />
            </View>
          )}
        </Panel>
      )}
    </View>
  );
}

function MessageRow({
  message,
  api,
  unanswered,
  busy,
  onRetry,
  onSave,
}: {
  message: MentorMessage;
  api: ReturnType<typeof mentorApi>;
  unanswered: boolean;
  busy: boolean;
  onRetry: () => void;
  onSave: () => void;
}) {
  const t = useCopy();
  const ar = useLanguage().language === "ar";
  const mentor = message.role === "ASSISTANT";
  return (
    <View
      style={kit.badge}
      accessibilityLabel={mentor ? t("Mentor reply", "رد المرشد") : message.author?.fullName}
    >
      <AppText tone="muted">
        {mentor ? t("AI Mentor", "المرشد الذكي") : message.author?.fullName} ·{" "}
        {message.createdAt.slice(0, 16).replace("T", " ")}
      </AppText>
      {mentor ? <MarkdownNative text={message.body} /> : <AppText selectable>{message.body}</AppText>}
      {mentor && message.analysis?.diagrams?.map((d, i) => <LessonDiagramNative key={i} diagram={d} ar={ar} />)}
      {mentor && !!message.analysis?.checklist?.length && (
        <MentorChecklistNative items={message.analysis.checklist} title={lessonBlockLabels.checklist[ar ? 1 : 0]} />
      )}
      {!!message.code && (
        <AppText selectable style={{ fontFamily: "monospace", writingDirection: "ltr" }}>
          {message.code.slice(0, 2000)}
        </AppText>
      )}
      {!!message.serialLog && (
        <AppText selectable style={{ fontFamily: "monospace", writingDirection: "ltr" }}>
          {message.serialLog.slice(-1500)}
        </AppText>
      )}
      {message.images.map((image) => (
        <MentorPhoto key={image.id} path={api.photoPath(image.id)} name={image.name} />
      ))}
      {message.analysis?.findings.map((f, i) => (
        <View key={i} style={kit.stack}>
          <AppText weight="semibold">
            {findingLabels[f.category][ar ? 1 : 0]} · {confidenceLabels[f.confidence][ar ? 1 : 0]}
          </AppText>
          <AppText>{f.issue}</AppText>
          {!!f.evidence && (
            <AppText tone="muted">
              {t("Evidence", "الدليل")}: {f.evidence}
            </AppText>
          )}
          <AppText>
            {t("Correction", "التصحيح")}: {f.correction}
          </AppText>
        </View>
      ))}
      {message.analysis?.needsClarification &&
        message.analysis.questions.map((q) => <AppText key={q}>• {q}</AppText>)}
      {mentor && message.sources.length > 0 && (
        <View>
          <AppText tone="muted">{t("Sources", "المصادر")}:</AppText>
          <SourceList sources={message.sources} ar={ar} />
        </View>
      )}
      {mentor && message.mode === "TROUBLESHOOT" && (
        <AppText tone="muted">{safetyNotice[ar ? 1 : 0]}</AppText>
      )}
      {mentor && (
        <Button
          title={t("Save as note", "حفظ كملاحظة")}
          size="sm"
          variant="tertiary"
          onPress={onSave}
        />
      )}
      {unanswered && (
        <Button
          title={t("No answer yet — ask again", "لا يوجد رد بعد — اسأل مجددًا")}
          size="sm"
          variant="tertiary"
          disabled={busy}
          onPress={onRetry}
        />
      )}
    </View>
  );
}

/** Saved notes (own private and team-shared), mobile parity with web. */
export function LearningNotesPanel({ workspaceId }: { workspaceId: string }) {
  const t = useCopy();
  const ar = useLanguage().language === "ar";
  const { account } = useNativeSession();
  const api = useMemo(() => mentorApi(request, workspaceId), [workspaceId]);
  const [notes, setNotes] = useState<LearningNote[] | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(
    (q = "") => api.notes(q).then(setNotes, (e) => setError(learningError(e, ar))),
    [api, ar],
  );
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <Panel title={t("Notes", "الملاحظات")}>
      <Field
        label={t("Search notes", "ابحث في الملاحظات")}
        value={query}
        onChangeText={setQuery}
        onSubmitEditing={() => void load(query)}
        returnKeyType="search"
      />
      <Button
        title={t("Search", "بحث")}
        size="sm"
        variant="tertiary"
        onPress={() => void load(query)}
      />
      {!!error && <AppText tone="danger">{error}</AppText>}
      {notes && !notes.length && (
        <AppText tone="muted">{t("No notes yet.", "لا توجد ملاحظات بعد.")}</AppText>
      )}
      {notes?.map((note) => (
        <View key={note.id} style={kit.badge} accessibilityLabel={t("Note", "ملاحظة")}>
          <MarkdownNative text={note.excerpt} />
          {note.sources.length > 0 && (
            <View>
              <AppText tone="muted">{t("Sources", "المصادر")}:</AppText>
              <SourceList sources={note.sources} ar={ar} />
            </View>
          )}
          <AppText tone="muted">
            {note.visibility === "SHARED" ? t("Shared", "مشتركة") : t("Private", "خاصة")} ·{" "}
            {note.owner.fullName} · {note.createdAt.slice(0, 10)}
            {note.conversation ? ` · ${note.conversation.title}` : ""}
          </AppText>
          {note.visibility === "PRIVATE" && note.owner.id === account?.id && (
            <Button
              title={t("Share with team", "مشاركة مع الفريق")}
              size="sm"
              variant="tertiary"
              onPress={() =>
                api.shareNote(note.id).then(setNotes, (e) => setError(learningError(e, ar)))
              }
            />
          )}
        </View>
      ))}
    </Panel>
  );
}
