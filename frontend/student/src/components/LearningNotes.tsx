import { useCallback, useEffect, useMemo, useState } from "react";
import { Search, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { webClient } from "../../../../shared/auth/web-session";
import { SourceLinks } from "./LearningSources";
import { MarkdownText } from "./MarkdownText";
import { learningError, mentorApi } from "../../../../shared/learning-hub/client";
import type { LearningNote } from "../../../../shared/contracts/learning-hub";

/** Saved mentor excerpts: own private notes and notes shared with the team. Notes are never edited. */
export function LearningNotes({
  workspaceId,
  ar,
  accountId,
}: {
  workspaceId: string;
  ar: boolean;
  accountId?: string | undefined;
}) {
  const t = (en: string, arText: string) => (ar ? arText : en);
  const api = useMemo(
    () =>
      mentorApi(
        (path, method, body) => webClient(import.meta.env).authorizedRequest(path, method, body),
        workspaceId,
      ),
    [workspaceId],
  );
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
    <section className="insight-paper space-y-2">
      <h2>{t("Notes", "الملاحظات")}</h2>
      <p className="text-xs text-muted-foreground">
        {t(
          "Save mentor responses from the AI Mentor. Notes stay private unless you share them.",
          "احفظ ردود المرشد من قسم المرشد الذكي. تبقى الملاحظات خاصة ما لم تشاركها.",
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
          aria-label={t("Search notes", "ابحث في الملاحظات")}
          placeholder={t("Search notes", "ابحث في الملاحظات")}
        />
        <Button type="submit" size="sm" variant="ghost">
          <Search size={14} /> {t("Search", "بحث")}
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {notes && !notes.length && (
        <p className="text-sm text-muted-foreground">
          {t("No notes yet.", "لا توجد ملاحظات بعد.")}
        </p>
      )}
      {notes?.map((note) => (
        <article
          key={note.id}
          className="glass-inset space-y-1 rounded-2xl p-3.5"
          aria-label={t("Note", "ملاحظة")}
        >
          <MarkdownText text={note.excerpt} />
          {note.sources.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {t("Sources", "المصادر")}: <SourceLinks sources={note.sources} ar={ar} />
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {note.visibility === "SHARED" ? t("Shared", "مشتركة") : t("Private", "خاصة")} ·{" "}
            {note.owner.fullName} · {note.createdAt.slice(0, 10)}
            {note.conversation ? ` · ${note.conversation.title}` : ""}
          </p>
          {note.visibility === "PRIVATE" && note.owner.id === accountId && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                api.shareNote(note.id).then(setNotes, (e) => setError(learningError(e, ar)))
              }
            >
              <Share2 size={14} /> {t("Share with team", "مشاركة مع الفريق")}
            </Button>
          )}
        </article>
      ))}
    </section>
  );
}
