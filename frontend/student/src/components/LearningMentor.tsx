import { useCallback, useEffect, useMemo, useState } from "react";
import { Bookmark, MessageSquarePlus, RotateCcw, Search, Send, Share2, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { webClient } from "../../../../shared/auth/web-session";
import { SourceLinks } from "./LearningSources";
import { LessonDiagramView } from "./LessonDiagram";
import { MarkdownText, MentorChecklist } from "./MarkdownText";
import { lessonBlockLabels } from "../../../../shared/learning-hub/lesson-view";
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
  LearningPlanTask,
  MentorConversation,
  MentorConversationSummary,
  MentorImageInput,
  MentorMessage,
  MentorMode,
} from "../../../../shared/contracts/learning-hub";

const request = <T,>(path: string, method?: string, body?: unknown) =>
  webClient(import.meta.env).authorizedRequest<T>(path, method, body);
const apiBase = () =>
  String(
    import.meta.env["VITE_API_URL"] || (import.meta.env.DEV ? "http://127.0.0.1:3100/v1" : ""),
  ).replace(/\/$/, "");

/** Wiring photos are served only to members who may read the conversation, so they load with the session token. */
function MentorPhoto({ path, name }: { path: string; name: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let revoked = "";
    let active = true;
    void (async () => {
      const token = await webClient(import.meta.env).getAccessToken();
      const res = await fetch(apiBase() + path, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok || !active) return;
      revoked = URL.createObjectURL(await res.blob());
      setUrl(revoked);
    })().catch(() => undefined);
    return () => {
      active = false;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [path]);
  return url ? (
    <img src={url} alt={name} className="max-h-48 rounded-xl border object-contain" />
  ) : (
    <span className="text-xs text-muted-foreground">{name}</span>
  );
}

const readImage = (file: File) =>
  new Promise<MentorImageInput>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve({ name: file.name, dataBase64: String(reader.result).split(",")[1] ?? "" });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

/** AI mentor: private or shared conversations, general or per task, with troubleshooting in the same history. */
const mentorTitle = (topic: string, ar: boolean) =>
  `${ar ? "درس" : "Lesson"}: ${topic}`.slice(0, 120);

export function LearningMentor({
  workspaceId,
  archived,
  ar,
  initial,
  circuit,
}: {
  circuit?: {
    revisionKey?: string | undefined;
    getSnapshot: () =>
      import("../../../../shared/contracts/learning-hub").MentorCircuitInput | undefined;
  };
  workspaceId: string;
  archived: boolean;
  ar: boolean;
  /** Opened from a lesson: prefills a new conversation about that topic and task (sent only on request). */
  initial?: { taskId?: string; title: string } | null;
}) {
  const t = (en: string, arText: string) => (ar ? arText : en);
  const api = useMemo(() => mentorApi(request, workspaceId), [workspaceId]);
  const [list, setList] = useState<MentorConversationSummary[] | null>(null);
  const [query, setQuery] = useState("");
  const [tasks, setTasks] = useState<LearningPlanTask[]>([]);
  const [current, setCurrent] = useState<MentorConversation | null>(null);
  const [newTitle, setNewTitle] = useState(initial ? mentorTitle(initial.title, ar) : "");
  const [newTask, setNewTask] = useState(initial?.taskId ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<MentorMode>("CHAT");
  const [body, setBody] = useState("");
  const [code, setCode] = useState("");
  const [log, setLog] = useState("");
  const [images, setImages] = useState<MentorImageInput[]>([]);
  const [clientKey, setClientKey] = useState(newClientKey);
  const [attachCircuit, setAttachCircuit] = useState(!!circuit);
  useEffect(() => {
    if (circuit) setClientKey(newClientKey());
  }, [circuit?.revisionKey]);
  const [sharing, setSharing] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [noteFor, setNoteFor] = useState<{ id: string; text: string; shared: boolean } | null>(
    null,
  );
  const [notice, setNotice] = useState("");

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
  const send = async () => {
    if (!current || !body.trim()) return;
    const attached = attachCircuit ? circuit?.getSnapshot() : undefined;
    if (attachCircuit && !attached) {
      setError(t("Wait for current local circuit analysis.", "انتظر اكتمال فحص الدارة الحالية."));
      return;
    }
    const ok = await run(() =>
      api.send(current.id, {
        ...(attached ? { circuit: attached } : {}),
        clientKey,
        body,
        mode,
        ...(mode === "TROUBLESHOOT" ? { code, serialLog: log, images } : {}),
      }),
    );
    // The question is stored even when the AI is unavailable; start a fresh attempt either way.
    setClientKey(newClientKey());
    if (ok) {
      setBody("");
      setCode("");
      setLog("");
      setImages([]);
    } else setBody("");
  };

  return (
    <div className="space-y-3">
      <section className="insight-paper space-y-2">
        <h2>{t("AI Mentor", "المرشد الذكي")}</h2>
        <p className="text-xs text-muted-foreground">
          {t(
            "Hardware and embedded programming only. Conversations are private unless you share them.",
            "للعتاد والبرمجة المدمجة فقط. المحادثات خاصة ما لم تشاركها.",
          )}
        </p>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void load(query);
          }}
        >
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Search conversations", "ابحث في المحادثات")}
            aria-label={t("Search conversations", "ابحث في المحادثات")}
          />
          <Button type="submit" variant="ghost" size="sm">
            <Search size={14} /> {t("Search", "بحث")}
          </Button>
        </form>
        {!archived && (
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="max-w-xs"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={t("New conversation title (optional)", "عنوان المحادثة (اختياري)")}
              aria-label={t("New conversation title", "عنوان المحادثة الجديدة")}
            />
            <select
              className="rounded-md border bg-background p-2 text-sm"
              value={newTask}
              onChange={(e) => setNewTask(e.target.value)}
              aria-label={t("About", "حول")}
            >
              <option value="">{t("General workspace chat", "محادثة عامة للمساحة")}</option>
              {tasks.map((task) => (
                <option key={task.id} value={task.id}>
                  {task.key} · {task.title}
                </option>
              ))}
            </select>
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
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
            >
              <MessageSquarePlus size={14} /> {t("New conversation", "محادثة جديدة")}
            </Button>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm">
            {notice}
          </p>
        )}
        {list && !list.length && (
          <p className="text-sm text-muted-foreground">
            {t("No conversations yet.", "لا توجد محادثات بعد.")}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {list?.map((c) => (
            <Button
              key={c.id}
              size="sm"
              variant={current?.id === c.id ? "default" : "ghost"}
              onClick={() => void run(() => api.get(c.id))}
            >
              {c.title} · {c.visibility === "SHARED" ? t("Shared", "مشتركة") : t("Private", "خاصة")}
              {c.visibility === "SHARED" ? ` · ${c.owner.fullName}` : ""}
            </Button>
          ))}
        </div>
      </section>

      {current && (
        <section className="insight-paper space-y-3" aria-label={current.title}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2>{current.title}</h2>
              <p className="text-xs text-muted-foreground">
                {current.visibility === "SHARED"
                  ? t("Shared with the team", "مشتركة مع الفريق")
                  : t("Private to you", "خاصة بك")}
                {current.task ? ` · ${current.task.label}` : ""}
              </p>
            </div>
            {current.canShare && (
              <Button size="sm" variant="ghost" onClick={() => setSharing(true)}>
                <Share2 size={14} /> {t("Share with team", "مشاركة مع الفريق")}
              </Button>
            )}
          </div>
          {current.messages.map((message) => (
            <MessageView
              key={message.id}
              currentCircuitRevision={circuit?.revisionKey}
              message={message}
              ar={ar}
              api={api}
              unanswered={current.unanswered.includes(message.id)}
              busy={busy}
              canPost={current.canPost}
              onRetry={() => void run(() => api.retry(current.id, message.id))}
              onSave={() => setNoteFor({ id: message.id, text: message.body, shared: false })}
            />
          ))}
          {noteFor && (
            <div className="glass-inset space-y-2 rounded-2xl p-3.5">
              <strong className="text-sm">{t("Save as note", "حفظ كملاحظة")}</strong>
              <p className="text-xs text-muted-foreground">
                {t(
                  "Keep the whole response or delete text to keep an exact excerpt. Notes cannot be edited later.",
                  "احتفظ بالرد كاملًا أو احذف نصًا لتبقي مقتطفًا مطابقًا. لا يمكن تعديل الملاحظات لاحقًا.",
                )}
              </p>
              <Textarea
                value={noteFor.text}
                onChange={(e) => setNoteFor({ ...noteFor, text: e.target.value })}
                rows={4}
              />
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={noteFor.shared}
                  onChange={(e) => setNoteFor({ ...noteFor, shared: e.target.checked })}
                />
                {t("Share this note with the team", "مشاركة الملاحظة مع الفريق")}
              </label>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={busy || !noteFor.text.trim()}
                  onClick={() =>
                    void run(async () => {
                      await api.saveNote(noteFor.id, noteFor.text, noteFor.shared);
                      setNoteFor(null);
                      setNotice(t("Note saved.", "تم حفظ الملاحظة."));
                    })
                  }
                >
                  <Bookmark size={14} /> {t("Save note", "حفظ الملاحظة")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setNoteFor(null)}>
                  {t("Cancel", "إلغاء")}
                </Button>
              </div>
            </div>
          )}
          {current.canPost && (
            <div className="space-y-2 border-t pt-3">
              <div className="flex gap-2" role="group" aria-label={t("Mode", "الوضع")}>
                {(["CHAT", "TROUBLESHOOT"] as MentorMode[]).map((m) => (
                  <Button
                    key={m}
                    size="sm"
                    variant={mode === m ? "default" : "ghost"}
                    aria-pressed={mode === m}
                    onClick={() => setMode(m)}
                  >
                    {m === "TROUBLESHOOT" && <Wrench size={14} />} {mentorModeLabels[m][ar ? 1 : 0]}
                  </Button>
                ))}
              </div>
              <Textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={3}
                aria-label={t("Message to the mentor", "رسالة إلى المرشد")}
                placeholder={
                  mode === "TROUBLESHOOT"
                    ? t(
                        "Describe what you expected and what happens instead…",
                        "صف ما تتوقعه وما يحدث فعلًا…",
                      )
                    : t(
                        "Ask about your hardware or firmware…",
                        "اسأل عن العتاد أو البرنامج المدمج…",
                      )
                }
              />
              {mode === "TROUBLESHOOT" && (
                <>
                  <Textarea
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    rows={4}
                    dir="ltr"
                    className="font-mono text-xs"
                    aria-label={t("Embedded code (optional)", "الكود المدمج (اختياري)")}
                    placeholder={t("Paste embedded code (optional)", "الصق الكود المدمج (اختياري)")}
                  />
                  <Textarea
                    value={log}
                    onChange={(e) => setLog(e.target.value)}
                    rows={3}
                    dir="ltr"
                    className="font-mono text-xs"
                    aria-label={t("Serial log (optional)", "سجل المنفذ التسلسلي (اختياري)")}
                    placeholder={t(
                      "Paste serial monitor output (optional)",
                      "الصق مخرجات الشاشة التسلسلية (اختياري)",
                    )}
                  />
                  <label className="flex flex-wrap items-center gap-2 text-sm">
                    {t("Wiring photos (up to 3)", "صور التوصيل (حتى 3)")}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      multiple
                      onChange={async (e) => {
                        const files = [...(e.target.files ?? [])].slice(0, 3);
                        setImages(await Promise.all(files.map(readImage)));
                      }}
                    />
                    {images.length > 0 && (
                      <span className="text-xs">{images.map((i) => i.name).join(", ")}</span>
                    )}
                  </label>
                </>
              )}
              {circuit && (
                <label className="text-xs">
                  <input
                    type="checkbox"
                    checked={attachCircuit}
                    onChange={(e) => setAttachCircuit(e.target.checked)}
                  />
                  {t(
                    "Attach current wiring snapshot. It follows conversation sharing permissions.",
                    "إرفاق لقطة التشبيك الحالية؛ تتبع صلاحيات مشاركة المحادثة.",
                  )}
                </label>
              )}
              <Button
                disabled={busy || !body.trim() || (attachCircuit && !circuit?.revisionKey)}
                onClick={() => void send()}
              >
                <Send size={14} /> {busy ? t("Thinking…", "جارٍ التفكير…") : t("Send", "إرسال")}
              </Button>
            </div>
          )}
        </section>
      )}

      <Dialog
        open={sharing}
        onOpenChange={(open) => {
          setSharing(open);
          if (!open) setUnderstood(false);
        }}
      >
        <DialogContent className="glass-panel glass-strong">
          <DialogHeader>
            <DialogTitle>
              {t("Share the whole conversation?", "مشاركة المحادثة كاملة؟")}
            </DialogTitle>
            <DialogDescription>
              {current && shareHistoryWarning(current.messageCount, ar)}
            </DialogDescription>
          </DialogHeader>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={understood}
              onChange={(e) => setUnderstood(e.target.checked)}
            />
            {t(
              "I understand the entire history becomes visible.",
              "أفهم أن السجل كاملًا سيصبح مرئيًا.",
            )}
          </label>
          <Button
            disabled={!understood || busy || !current}
            onClick={() =>
              current &&
              void run(() => api.share(current.id, current.messageCount)).then(() => {
                setSharing(false);
                setUnderstood(false);
              })
            }
          >
            <Share2 size={14} /> {t("Share with team", "مشاركة مع الفريق")}
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function MessageView({
  currentCircuitRevision,
  message,
  ar,
  api,
  unanswered,
  busy,
  canPost,
  onRetry,
  onSave,
}: {
  currentCircuitRevision?: string | undefined;
  message: MentorMessage;
  ar: boolean;
  api: ReturnType<typeof mentorApi>;
  unanswered: boolean;
  busy: boolean;
  canPost: boolean;
  onRetry: () => void;
  onSave: () => void;
}) {
  const t = (en: string, arText: string) => (ar ? arText : en);
  const mentor = message.role === "ASSISTANT";
  return (
    <article
      className={`glass-inset space-y-1 rounded-2xl p-3.5 ${mentor ? "" : "ms-6"}`}
      aria-label={mentor ? t("Mentor reply", "رد المرشد") : message.author?.fullName}
    >
      {message.circuitContext && (
        <p data-testid="mentor-circuit-snapshot" className="text-xs text-muted-foreground">
          {message.circuitContext.revisionKey === currentCircuitRevision
            ? t("Current circuit snapshot", "لقطة الدارة الحالية")
            : t(
                "Earlier circuit snapshot; recheck current wiring",
                "لقطة سابقة؛ افحص التشبيك الحالي",
              )}
          {" · "}
          {message.circuitContext.parts} / {message.circuitContext.wires}
          {" · "}
          {message.circuitContext.status}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {mentor ? t("AI Mentor", "المرشد الذكي") : message.author?.fullName} ·{" "}
        {message.createdAt.slice(0, 16).replace("T", " ")}
        {message.mode === "TROUBLESHOOT" ? ` · ${mentorModeLabels.TROUBLESHOOT[ar ? 1 : 0]}` : ""}
      </p>
      {mentor ? (
        <MarkdownText text={message.body} />
      ) : (
        <p className="whitespace-pre-wrap text-sm" dir="auto">
          {message.body}
        </p>
      )}
      {mentor &&
        message.analysis?.diagrams?.map((d, i) => (
          <LessonDiagramView key={i} diagram={d} ar={ar} />
        ))}
      {mentor && !!message.analysis?.checklist?.length && (
        <MentorChecklist
          items={message.analysis.checklist}
          title={lessonBlockLabels.checklist[ar ? 1 : 0]}
        />
      )}
      {message.code && (
        <pre
          className="max-h-40 overflow-auto rounded-md border bg-background p-2 text-xs"
          dir="ltr"
        >
          <code>{message.code}</code>
        </pre>
      )}
      {message.serialLog && (
        <pre
          className="max-h-32 overflow-auto rounded-md border bg-background p-2 text-xs"
          dir="ltr"
        >
          {message.serialLog}
        </pre>
      )}
      {message.images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {message.images.map((image) => (
            <MentorPhoto key={image.id} path={api.photoPath(image.id)} name={image.name} />
          ))}
        </div>
      )}
      {message.analysis?.findings.map((f, i) => (
        <div key={i} className="rounded-xl border p-2 text-sm">
          <strong>
            {findingLabels[f.category][ar ? 1 : 0]} · {confidenceLabels[f.confidence][ar ? 1 : 0]}
          </strong>
          <p dir="auto">{f.issue}</p>
          {f.evidence && (
            <p className="text-xs text-muted-foreground" dir="auto">
              {t("Evidence", "الدليل")}: {f.evidence}
            </p>
          )}
          <p dir="auto">
            {t("Correction", "التصحيح")}: {f.correction}
          </p>
        </div>
      ))}
      {message.analysis?.needsClarification && message.analysis.questions.length > 0 && (
        <ul
          className="list-disc ps-5 text-sm"
          dir="auto"
          aria-label={t("Questions from the mentor", "أسئلة المرشد")}
        >
          {message.analysis.questions.map((q) => (
            <li key={q}>{q}</li>
          ))}
        </ul>
      )}
      {mentor && message.sources.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t("Sources", "المصادر")}: <SourceLinks sources={message.sources} ar={ar} />
        </p>
      )}
      {mentor && message.mode === "TROUBLESHOOT" && (
        <p className="text-xs text-muted-foreground">{safetyNotice[ar ? 1 : 0]}</p>
      )}
      {mentor && (
        <Button size="sm" variant="ghost" onClick={onSave}>
          <Bookmark size={14} /> {t("Save as note", "حفظ كملاحظة")}
        </Button>
      )}
      {unanswered && canPost && (
        <Button size="sm" variant="ghost" disabled={busy} onClick={onRetry}>
          <RotateCcw size={14} /> {t("No answer yet — ask again", "لا يوجد رد بعد — اسأل مجددًا")}
        </Button>
      )}
    </article>
  );
}
