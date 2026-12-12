import { Inject, Injectable, Optional } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Database } from "../database/database.service";
import type { LearningSource, LearningSourceType } from "../../../../shared/contracts/learning-hub";

type Tx = Prisma.TransactionClient | Database;
export type KnowledgeChunk = LearningSource & { text: string; score: number };

/**
 * Seam for Noor's circuit-advisory knowledge (branch `noor`). Bind `evidence` to
 * `retrieveEvidence(models, [], question)` and `cases` to `retrieveCases(knowledge, models, question, [])`
 * once that module is on this branch; until then no provider is registered and the source is skipped.
 */
export interface WiringKnowledgeAdapter {
  evidence(models: string[], question: string): { id: string; title: string; text: string }[];
  cases(models: string[], question: string): { id: string; titleAr: string; explanationAr: string }[];
}
export const WIRING_KNOWLEDGE = Symbol("WIRING_KNOWLEDGE");

export const MAX_CONTEXT_CHARS = 14000;
const LIMIT: Record<LearningSourceType, number> = {
  analysis: 3000, workspace: 1500, bom: 300, catalog: 600, datasheet: 300, guide: 900, lesson: 700, resource: 200, plan: 4000, wiring: 700,
  "team-lesson": 700, note: 600, conversation: 400,
};
/** Team knowledge is included only when it matches the question, never wholesale. */
const RELEVANT_ONLY = new Set<LearningSourceType>(["team-lesson", "note", "conversation"]);
const tokens = (text: string) => new Set((text.toLowerCase().match(/[\p{L}\p{N}_]{3,}/gu) ?? []).slice(0, 400));
const clip = (text: string, max: number) => (text.length > max ? text.slice(0, max - 1) + "…" : text);
const flat = (value: unknown, out: string[] = []): string[] => {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => flat(v, out));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => flat(v, out));
  return out;
};
const PART_KEY = /^[a-z0-9][a-z0-9_.-]{0,80}$/i;
/** Topic lessons: only the selected topic's parts and the project context that matches the topic. */
export type RetrievalFocus = { partKeys: string[] };
type Options = { planId?: string | null; tx?: Tx; actorId?: string; excludeConversationId?: string; focus?: RetrievalFocus };
type WorkspaceScope = { project_id: string; title: string; core_idea: string; implementation_notes: string; adopted_snapshot: any; source_analysis_id: string | null };

@Injectable()
export class LearningRetrievalService {
  constructor(
    private readonly db: Database,
    @Optional() @Inject(WIRING_KNOWLEDGE) private readonly wiring: WiringKnowledgeAdapter | null = null,
  ) {}

  /**
   * Database-first, scoped retrieval for one workspace. Only shared project knowledge is read: the adopted
   * analysis, workspace notes, the team BOM, catalog/datasheet/guide/lesson data for those parts and the plan.
   * No account names, personal notes, private drafts or chat messages are selected.
   */
  async retrieve(workspaceId: string, question: string, options: Options = {}) {
    const db = options.tx ?? this.db;
    const [w] = await db.$queryRaw<WorkspaceScope[]>`
      SELECT project_id,title,core_idea,implementation_notes,adopted_snapshot,source_analysis_id FROM labassist_student.learning_workspaces WHERE id=${workspaceId}::uuid`;
    return this.collect(db, w, workspaceId, question, options);
  }

  /**
   * Project scope without a Learning Hub workspace (Batch 5 review): the project's active analysis, team BOM and
   * verified catalog evidence only. The caller must have authorized the actor for the project.
   */
  async retrieveProject(projectId: string, question: string) {
    const [a] = await this.db.$queryRaw<{ id: string; title: string; description: string; snapshot: unknown }[]>`
      SELECT id,title,original_description AS description,snapshot FROM labassist_student.project_ai_analyses
      WHERE project_id=${projectId}::uuid AND active ORDER BY created_at DESC,id LIMIT 1`;
    const [p] = await this.db.$queryRaw<{ name: string }[]>`SELECT name FROM labassist_student.projects WHERE id=${projectId}::uuid`;
    if (!p) return { chunks: [] as KnowledgeChunk[], truncated: false };
    const scope: WorkspaceScope = {
      project_id: projectId,
      title: p.name,
      core_idea: a?.description ?? "",
      implementation_notes: "",
      adopted_snapshot: a ? { title: a.title, description: a.description, snapshot: a.snapshot } : null,
      source_analysis_id: a?.id ?? null,
    };
    return this.collect(this.db, scope, null, question, {});
  }

  private async collect(db: Tx, w: WorkspaceScope | undefined, workspaceId: string | null, question: string, options: Omit<Options, "tx">) {
    if (!w) return { chunks: [] as KnowledgeChunk[], truncated: false, parts: [] as { key: string; name: string }[] };
    const focus = options.focus;
    const asked = tokens(question);
    const required: KnowledgeChunk[] = [];
    const optional: KnowledgeChunk[] = [];
    const push = (list: KnowledgeChunk[], type: LearningSourceType, id: string, title: string, text: string, url?: string) =>
      list.push({ id: `${type}:${id}`, type, title: clip(title, 160), text: clip(text.replace(/\s+/g, " ").trim(), LIMIT[type]), ...(url ? { url } : {}), score: 0 });

    const snap = w.adopted_snapshot as { title?: string; description?: string; snapshot?: { summary?: string; parts?: { key?: string; quantity?: number; role?: string }[]; missing?: { name?: string; quantity?: number; role?: string }[] } } | null;
    if (snap && w.source_analysis_id) {
      const s = snap.snapshot ?? {};
      const parts = (s.parts ?? []).map((p) => `${p.key} x${p.quantity ?? 1}${p.role ? ` (${p.role})` : ""}`).join("; ");
      const missing = (s.missing ?? []).map((p) => `${p.name} x${p.quantity ?? 1}`).join("; ");
      if (focus) push(required, "analysis", w.source_analysis_id, snap.title ?? "Adopted project", clip(`Project idea: ${snap.description ?? w.core_idea}`, 500));
      else push(required, "analysis", w.source_analysis_id, snap.title ?? "Adopted project", `Idea: ${snap.description ?? w.core_idea}. Summary: ${s.summary ?? ""}. Catalog parts: ${parts || "none"}. Parts not in catalog: ${missing || "none"}.`);
    }
    // In focus mode the team's notes are context only when they match the topic.
    if (workspaceId && w.implementation_notes.trim()) push(focus ? optional : required, "workspace", workspaceId, "Team implementation adjustments", w.implementation_notes);

    const bom = await db.$queryRaw<{ id: string; name: string; quantity_required: number; owned_quantity: number; catalog_key: string | null; notes: string }[]>`
      SELECT id,name,quantity_required,owned_quantity,catalog_key,notes FROM labassist_student.project_bom_items
      WHERE project_id=${w.project_id}::uuid AND is_needed ORDER BY created_at,id LIMIT 60`;
    const projectKeys = [...new Set([...bom.map((b) => b.catalog_key), ...(snap?.snapshot?.parts ?? []).map((p) => p.key)].filter((k): k is string => typeof k === "string" && PART_KEY.test(k)))].slice(0, 40);
    let keys = projectKeys;
    const focusParts: { key: string; name: string }[] = [];
    if (focus) {
      // Topic parts: the topic's own part keys plus project parts the topic names; never the whole BOM.
      const names = projectKeys.length
        ? await db.$queryRaw<{ key: string; name_en: string }[]>`SELECT key,name_en FROM labassist_student.catalog_parts WHERE key=ANY(${projectKeys}::text[]) AND active`
        : [];
      const q0 = question.toLowerCase();
      for (const p of names) if (focus.partKeys.includes(p.key) || (p.name_en.length >= 3 && q0.includes(p.name_en.toLowerCase()))) focusParts.push({ key: p.key, name: p.name_en });
      keys = focusParts.map((p) => p.key);
    }
    for (const b of bom) {
      const overlap = [...tokens(b.name)].filter((t) => asked.has(t)).length;
      if (focus && !(b.catalog_key && keys.includes(b.catalog_key)) && overlap < 1) continue;
      push(required, "bom", b.id, b.name, `Needed ${b.quantity_required}, owned ${b.owned_quantity}${b.catalog_key ? `, catalog ${b.catalog_key}` : ""}${b.notes ? `. Notes: ${b.notes}` : ""}`);
    }

    const q = focus ? asked : tokens([question, w.title, w.core_idea, ...bom.map((b) => b.name)].join(" "));
    const models: string[] = [];
    if (keys.length) {
      const [parts, docs, guides, lessons] = await Promise.all([
        db.$queryRaw<{ key: string; name_en: string; description: string; model_id: string; typical_supply_voltage: Prisma.Decimal | null }[]>`
          SELECT key,name_en,description,model_id,typical_supply_voltage FROM labassist_student.catalog_parts WHERE key=ANY(${keys}::text[]) AND active`,
        db.$queryRaw<{ part_key: string; url: string; title: string; publisher: string; note: string }[]>`
          SELECT part_key,url,title,publisher,note FROM labassist_student.catalog_documents WHERE part_key=ANY(${keys}::text[]) ORDER BY part_key,title LIMIT 30`,
        db.$queryRaw<{ part_key: string; language: string; content: unknown }[]>`
          SELECT DISTINCT ON (part_key,language) part_key,language,content FROM labassist_student.catalog_guides WHERE part_key=ANY(${keys}::text[]) ORDER BY part_key,language,version DESC`,
        db.$queryRaw<{ id: string; title_en: string; expected_result_en: string; content: unknown }[]>`
          SELECT DISTINCT ON (l.id) l.id,l.title_en,l.expected_result_en,l.content FROM labassist_student.learning_lessons l
          JOIN labassist_student.learning_lesson_parts p ON p.lesson_id=l.id WHERE p.catalog_key=ANY(${keys}::text[]) AND l.published ORDER BY l.id LIMIT 10`,
      ]);
      for (const p of parts) {
        models.push(p.model_id);
        push(required, "catalog", p.key, p.name_en, `${p.description}${p.typical_supply_voltage != null ? `. Typical supply voltage: ${p.typical_supply_voltage} V` : ""}`);
      }
      if (focus && parts.length) {
        // Validated catalog pin definitions of the topic's parts: the ground truth for pin tables and verified wiring.
        const pins = await db.$queryRaw<{ key: string; name_en: string; name: string; kind: string; physical_number: number | null; functions: string }[]>`
          SELECT c.key,c.name_en,p.name,p.kind,p.physical_number,p.functions FROM labassist_student.catalog_parts c
          JOIN labassist_student.catalog_pins p ON p.model_id=c.model_id AND p.model_version=c.model_version
          WHERE c.key=ANY(${keys}::text[]) ORDER BY c.key,p.pin_index LIMIT 120`;
        for (const key of [...new Set(pins.map((p) => p.key))]) {
          const own = pins.filter((p) => p.key === key);
          push(required, "guide", `${key}:pins`, `${own[0]!.name_en} pin definitions`, own.map((p) => `${p.name}${p.physical_number != null ? ` (#${p.physical_number})` : ""}: ${p.kind}${p.functions && p.functions !== p.name ? `, ${p.functions}` : ""}`).join("; "));
        }
      }
      docs.forEach((d, i) => push(optional, "datasheet", `${d.part_key}:${i + 1}`, `${d.title} (${d.publisher})`, `${d.part_key}. ${d.note}`, d.url));
      for (const g of guides) push(optional, "guide", `${g.part_key}:${g.language}`, `${g.part_key} guide`, flat(g.content).join(" "));
      for (const l of lessons) push(optional, "lesson", l.id, l.title_en, `${l.expected_result_en} ${flat(l.content).join(" ")}`);
    }
    const terms = [...q].filter((t) => /^[\p{L}\p{N}_]+$/u.test(t)).slice(0, 12);
    if (terms.length) {
      const resources = await db.$queryRaw<{ id: string; title_en: string; url: string; publisher: string; kind: string }[]>`
        SELECT id,title_en,url,publisher,kind FROM labassist_student.learning_resources
        WHERE to_tsvector('simple',title_en||' '||title_ar) @@ to_tsquery('simple',${terms.join(" | ")}) LIMIT 5`;
      for (const r of resources) push(optional, "resource", r.id, r.title_en, `${r.kind} by ${r.publisher}`, r.url);
    }
    if (options.planId && workspaceId) {
      const [plan] = await db.$queryRaw<{ summary: string }[]>`SELECT summary FROM labassist_student.learning_plans WHERE id=${options.planId}::uuid AND workspace_id=${workspaceId}::uuid`;
      if (plan) {
        const tasks = await db.$queryRaw<{ task_key: string; week_number: number; title: string; category: string; status: string; depends_on: string[] }[]>`
          SELECT task_key,week_number,title,category,status,depends_on FROM labassist_student.learning_plan_tasks WHERE plan_id=${options.planId}::uuid ORDER BY week_number,task_key LIMIT 120`;
        push(required, "plan", options.planId, "Current plan", `${plan.summary} Tasks: ${tasks.map((t) => `${t.task_key} w${t.week_number} [${t.category}/${t.status}] ${t.title}${t.depends_on.length ? ` after ${t.depends_on.join(",")}` : ""}`).join("; ")}`);
      }
    }
    if (this.wiring && models.length) {
      for (const e of this.wiring.evidence(models, [...q].join(" ")).slice(0, 6)) push(optional, "wiring", e.id, e.title, e.text);
      for (const c of this.wiring.cases(models, [...q].join(" ")).slice(0, 3)) push(optional, "wiring", c.id, c.titleAr, c.explanationAr);
    }

    // Mentor context: stored team lessons, plus notes and conversations the asking member is allowed to read
    // (own private items or shared ones). Other members' private conversations and notes are never selected.
    if (options.actorId && workspaceId) {
      const actor = options.actorId;
      const [teamLessons, notes, messages] = await Promise.all([
        db.$queryRaw<{ topic_key: string; title: string; content: any }[]>`
          SELECT topic_key,title,content FROM labassist_student.learning_topic_lessons WHERE workspace_id=${workspaceId}::uuid AND status='READY' ORDER BY generated_at DESC LIMIT 40`,
        db.$queryRaw<{ id: string; excerpt: string }[]>`
          SELECT id,excerpt FROM labassist_student.learning_notes WHERE workspace_id=${workspaceId}::uuid AND (owner_id=${actor}::uuid OR visibility='SHARED') ORDER BY created_at DESC LIMIT 60`,
        db.$queryRaw<{ id: string; title: string; body: string }[]>`
          SELECT m.id,c.title,m.body FROM labassist_student.learning_mentor_messages m JOIN labassist_student.learning_mentor_conversations c ON c.id=m.conversation_id
          WHERE c.workspace_id=${workspaceId}::uuid AND (c.owner_id=${actor}::uuid OR c.visibility='SHARED') AND c.id IS DISTINCT FROM ${options.excludeConversationId ?? null}::uuid
          ORDER BY m.created_at DESC LIMIT 150`,
      ]);
      for (const l of teamLessons) push(optional, "team-lesson", l.topic_key, l.title, flat([l.content?.overview, (l.content?.sections ?? []).map((x: any) => `${x.heading}: ${x.body}`), l.content?.keyPoints]).join(" "));
      for (const n of notes) push(optional, "note", n.id, "Team note", n.excerpt);
      for (const m of messages) push(optional, "conversation", m.id, m.title, m.body);
    }

    for (const c of optional) c.score = [...tokens(c.title + " " + c.text)].filter((t) => q.has(t)).length;
    for (let i = optional.length - 1; i >= 0; i--) if ((RELEVANT_ONLY.has(optional[i].type) || (focus && optional[i].type === "workspace")) && optional[i].score < 2) optional.splice(i, 1);
    optional.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    const chunks: KnowledgeChunk[] = [];
    let used = 0,
      truncated = false;
    for (const c of [...required, ...optional]) {
      const size = c.title.length + c.text.length + 40;
      if (used + size > MAX_CONTEXT_CHARS || chunks.length >= 60) {
        truncated = true;
        continue;
      }
      used += size;
      chunks.push(c);
    }
    return { chunks, truncated, parts: focusParts };
  }
}

export const renderContext = (chunks: KnowledgeChunk[]) =>
  chunks.map((c) => `[${c.id}] (${c.type}) ${c.title}${c.url ? ` <${c.url}>` : ""}\n${c.text}`).join("\n\n");
export const sourceList = (chunks: KnowledgeChunk[]): LearningSource[] =>
  chunks.map(({ id, type, title, url }) => ({ id, type, title, ...(url ? { url } : {}) }));
