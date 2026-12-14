import {validateConditions} from '../circuit-advisory/conditions';
import {CircuitAdvisoryService} from '../circuit-advisory/advisory.controller';
import {normalizeCircuitInput} from '../project-work/circuit-input';
import {circuitMentorAnswer} from './mentor-circuit';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Actor, Role } from "../common/security/identity";
import { Database } from "../database/database.service";
import type {
  LearningNote,
  MentorConversation,
  MentorConversationSummary,
  MentorMessage,
  MentorMessageInput,
  MentorMode,
} from "../../../../shared/contracts/learning-hub";
import { LearningAiGateway } from "./learning-ai";
import { LearningHubService } from "./learning-hub.service";
import { LearningRetrievalService, renderContext, sourceList } from "./learning-retrieval";
import { MENTOR_SCHEMA, MENTOR_SYSTEM, MentorAnswer, TROUBLESHOOT_SYSTEM, clarificationAnswer, clipCode, clipLog, insufficientEvidence, validateMentor } from "./mentor-rules";

type Tx = Prisma.TransactionClient;
type ConversationRow = { id: string; workspace_id: string; owner_id: string; task_id: string | null; task_label: string; title: string; visibility: "PRIVATE" | "SHARED" };
type MessageRow = { id: string; role: "MEMBER" | "ASSISTANT"; mode: MentorMode; body: string; code: string; serial_log: string; author_name: string | null };

const MAX_IMAGES = 3;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
/** Recent turns of the current conversation sent with each question (clipped), never the full history. */
const WINDOW = 6;
const conflict = (code: string, message: string) => new ConflictException({ statusCode: 409, code, message });
const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => "\\" + c)}%`;

function imageMime(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP") return "image/webp";
  return null;
}

/**
 * AI mentor conversations (chat and troubleshooting share one searchable history) and immutable notes.
 * Access: active workspace members only; private items are visible to their owner alone, shared items to the team.
 */
@Injectable()
export class LearningMentorService {
  constructor(
    private readonly db: Database,
    private readonly hub: LearningHubService,
    private readonly retrieval: LearningRetrievalService,
    private readonly ai: LearningAiGateway,
    private readonly wiring: CircuitAdvisoryService,
  ) {}

  private student(actor: Actor) {
    if (actor.role !== Role.STUDENT) throw new ForbiddenException("The Learning Hub is available to students only.");
  }
  private root() {
    return resolve(process.env.REPORT_FILES_ROOT || ".local/report-files");
  }

  /** A conversation the actor may read; others' private conversations are indistinguishable from missing ones. */
  private async conversation(tx: Tx, actor: Actor, workspaceId: string, id: string) {
    const [row] = await tx.$queryRaw<ConversationRow[]>`
      SELECT id,workspace_id,owner_id,task_id,task_label,title,visibility FROM labassist_student.learning_mentor_conversations
      WHERE id=${id}::uuid AND workspace_id=${workspaceId}::uuid AND (owner_id=${actor.id}::uuid OR visibility='SHARED')`;
    if (!row) throw new NotFoundException("Conversation not found.");
    return row;
  }

  async list(actor: Actor, workspaceId: string, query: { q?: string; taskId?: string }): Promise<MentorConversationSummary[]> {
    this.student(actor);
    const q = query.q?.trim() ? like(query.q.trim()) : null;
    return this.db.$transaction(async (tx) => {
      await this.hub.workspace(tx, actor, workspaceId);
      const rows = await tx.$queryRaw<any[]>`
        SELECT c.id,c.title,c.visibility,c.owner_id,o.full_name AS owner_name,c.task_id,c.task_label,c.updated_at,
          (SELECT count(*)::int FROM labassist_student.learning_mentor_messages m WHERE m.conversation_id=c.id) AS count,
          (SELECT m.body FROM labassist_student.learning_mentor_messages m WHERE m.conversation_id=c.id ORDER BY m.created_at DESC LIMIT 1) AS last
        FROM labassist_student.learning_mentor_conversations c JOIN labassist_student.accounts o ON o.id=c.owner_id
        WHERE c.workspace_id=${workspaceId}::uuid AND (c.owner_id=${actor.id}::uuid OR c.visibility='SHARED')
          AND (${query.taskId ?? null}::uuid IS NULL OR c.task_id=${query.taskId ?? null}::uuid)
          AND (${q}::text IS NULL OR c.title ILIKE ${q} OR c.task_label ILIKE ${q} OR EXISTS(SELECT 1 FROM labassist_student.learning_mentor_messages m
            WHERE m.conversation_id=c.id AND (m.body ILIKE ${q} OR m.code ILIKE ${q} OR m.serial_log ILIKE ${q})))
        ORDER BY c.updated_at DESC,c.id LIMIT 100`;
      return rows.map((r) => this.summary(r));
    });
  }

  private summary(r: any): MentorConversationSummary {
    return {
      id: r.id,
      title: r.title,
      visibility: r.visibility,
      owner: { id: r.owner_id, fullName: r.owner_name },
      task: r.task_id || r.task_label ? { id: r.task_id, label: r.task_label } : null,
      messageCount: r.count,
      lastMessage: (r.last ?? "").slice(0, 160),
      updatedAt: r.updated_at.toISOString(),
    };
  }

  /** New private conversation, general or about a task of the approved plan. */
  async create(actor: Actor, workspaceId: string, input: { title?: string; taskId?: string }) {
    this.student(actor);
    const id = await this.db.$transaction(async (tx) => {
      const w = await this.hub.workspace(tx, actor, workspaceId);
      if (w.status !== "ACTIVE") throw conflict("archived", "Restore the workspace before starting a conversation.");
      let label = "";
      if (input.taskId) {
        const [task] = await tx.$queryRaw<{ label: string }[]>`SELECT t.task_key||' · '||t.title AS label FROM labassist_student.learning_plan_tasks t
          JOIN labassist_student.learning_plans p ON p.id=t.plan_id AND p.status='APPROVED' WHERE t.id=${input.taskId}::uuid AND p.workspace_id=${workspaceId}::uuid`;
        if (!task) throw new NotFoundException("Task not found.");
        label = task.label.slice(0, 220);
      }
      const title = (input.title?.trim() || label || "Mentor conversation").slice(0, 160);
      const [row] = await tx.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.learning_mentor_conversations(workspace_id,owner_id,task_id,task_label,title)
        VALUES(${workspaceId}::uuid,${actor.id}::uuid,${input.taskId ?? null}::uuid,${label},${title}) RETURNING id`;
      return row.id;
    });
    return this.detail(actor, workspaceId, id);
  }

  async detail(actor: Actor, workspaceId: string, id: string): Promise<MentorConversation> {
    this.student(actor);
    return this.db.$transaction(async (tx) => {
      const w = await this.hub.workspace(tx, actor, workspaceId);
      await this.conversation(tx, actor, workspaceId, id);
      const [summary] = await tx.$queryRaw<any[]>`
        SELECT c.id,c.title,c.visibility,c.owner_id,o.full_name AS owner_name,c.task_id,c.task_label,c.updated_at,
          (SELECT count(*)::int FROM labassist_student.learning_mentor_messages m WHERE m.conversation_id=c.id) AS count,
          (SELECT m.body FROM labassist_student.learning_mentor_messages m WHERE m.conversation_id=c.id ORDER BY m.created_at DESC LIMIT 1) AS last
        FROM labassist_student.learning_mentor_conversations c JOIN labassist_student.accounts o ON o.id=c.owner_id WHERE c.id=${id}::uuid`;
      const rows = await tx.$queryRaw<any[]>`
        SELECT m.*,(SELECT c.snapshot FROM labassist_student.learning_mentor_circuit_contexts c WHERE c.message_id=COALESCE(m.reply_to,m.id)) AS circuit_context,a.full_name AS author_name,COALESCE((SELECT jsonb_agg(jsonb_build_object('id',f.id,'name',f.original_name,'mime',f.mime_type) ORDER BY f.created_at)
          FROM labassist_student.learning_mentor_attachments x JOIN labassist_student.files f ON f.id=x.file_id WHERE x.message_id=m.id),'[]'::jsonb) AS images
        FROM labassist_student.learning_mentor_messages m LEFT JOIN labassist_student.accounts a ON a.id=m.author_id
        WHERE m.conversation_id=${id}::uuid ORDER BY m.created_at,m.id`;
      const messages: MentorMessage[] = rows.map((m) => ({
        id: m.id,
        role: m.role,
        author: m.author_id ? { id: m.author_id, fullName: m.author_name } : null,
        replyTo: m.reply_to,
        mode: m.mode,
        body: m.body,
        code: m.code,
        serialLog: m.serial_log,
        analysis: m.analysis,
        ...(m.circuit_context?{circuitContext:m.circuit_context}:{}),
        sources: m.sources,
        images: m.images,
        createdAt: m.created_at.toISOString(),
      }));
      const answered = new Set(messages.map((m) => m.replyTo).filter(Boolean));
      return {
        ...this.summary(summary),
        messages,
        canPost: w.status === "ACTIVE",
        canShare: summary.visibility === "PRIVATE" && summary.owner_id === actor.id,
        unanswered: messages.filter((m) => m.role === "MEMBER" && !answered.has(m.id)).map((m) => m.id),
      };
    });
  }

  /** Stores the member message (idempotent per client key), then answers it. Photos go to the shared file store. */
  async post(actor: Actor, workspaceId: string, id: string, input: MentorMessageInput) {
    this.student(actor);
    let circuit: {conditions:any;data:any;revisionKey:string;checksum:string;review:any;snapshot:any}|undefined;
    if(input.circuit){
      if(!input.circuit||typeof input.circuit.revisionKey!=='string'||!/^[a-f0-9]{64}$/.test(input.circuit.revisionKey))throw new BadRequestException('Invalid circuit revision key');
      await this.db.$transaction(async tx=>{const w=await this.hub.workspace(tx,actor,workspaceId);if(w.status!=='ACTIVE')throw conflict('archived','Restore the workspace first.');await this.conversation(tx,actor,workspaceId,id);});
      const data=await normalizeCircuitInput(this.db,input.circuit.data);
      const conditions={...validateConditions(input.circuit.analysisConditions,data as any),virtualProfiles:true};
      const review=await this.wiring.review(actor,{data:data as any,language:/\p{Script=Arabic}/u.test(input.body)?'ar':'en',allowAi:false,analysisConditions:conditions});
      const revisionKey=input.circuit.revisionKey,checksum=createHash('sha256').update(JSON.stringify({data,conditions})).digest('hex');
      circuit={data,conditions,revisionKey,checksum,review,snapshot:circuitMentorAnswer(review,revisionKey,false).snapshot};
    }
    const images = (input.images ?? []).map((image) => {
      if (!image || typeof image.dataBase64 !== "string" || typeof image.name !== "string") throw new BadRequestException("Invalid photo.");
      const bytes = Buffer.from(image.dataBase64, "base64");
      const mime = imageMime(bytes);
      if (!mime || bytes.length < 1 || bytes.length > MAX_IMAGE_BYTES) throw new BadRequestException("Photos must be PNG, JPEG or WebP up to 4 MB.");
      return { name: image.name.replace(/[^\p{L}\p{N} ._-]/gu, "_").slice(0, 120) || "photo", bytes, mime };
    });
    if (images.length > MAX_IMAGES) throw new BadRequestException(`Attach at most ${MAX_IMAGES} photos.`);
    const written: string[] = [];
    let messageId: string | null = null;
    try {
      messageId = await this.db.$transaction(async (tx) => {
        const w = await this.hub.workspace(tx, actor, workspaceId);
        if (w.status !== "ACTIVE") throw conflict("archived", "Restore the workspace before asking the mentor.");
        await this.conversation(tx, actor, workspaceId, id);
        if(circuit){const [prior]=await tx.$queryRaw<{input_checksum:string;revision_key:string}[]>`SELECT c.input_checksum,c.revision_key FROM labassist_student.learning_mentor_messages m LEFT JOIN labassist_student.learning_mentor_circuit_contexts c ON c.message_id=m.id WHERE m.conversation_id=${id}::uuid AND m.client_key=${input.clientKey}`;if(prior&&(prior.input_checksum!==circuit.checksum||prior.revision_key!==circuit.revisionKey))throw conflict('circuit-message-changed','Use a new message key after changing the circuit.');}
        const [row] = await tx.$queryRaw<{ id: string }[]>`INSERT INTO labassist_student.learning_mentor_messages(conversation_id,role,author_id,mode,body,code,serial_log,client_key)
          VALUES(${id}::uuid,'MEMBER',${actor.id}::uuid,${input.mode},${input.body.trim()},${input.code ?? ""},${input.serialLog ?? ""},${input.clientKey})
          ON CONFLICT(conversation_id,client_key) DO NOTHING RETURNING id`;
        if (!row) return null; // Already received (retry or double submit).
        if(circuit)await tx.$executeRaw`INSERT INTO labassist_student.learning_mentor_circuit_contexts(message_id,revision_key,input_data,input_conditions,input_checksum,review,snapshot) VALUES(${row.id}::uuid,${circuit.revisionKey},${JSON.stringify(circuit.data)}::jsonb,${JSON.stringify(circuit.conditions)}::jsonb,${circuit.checksum},${JSON.stringify(circuit.review)}::jsonb,${JSON.stringify(circuit.snapshot)}::jsonb)`;
        for (const image of images) {
          const fileId = randomUUID();
          const key = `learning/${workspaceId}/${fileId}`;
          const target = join(this.root(), key);
          await mkdir(resolve(target, ".."), { recursive: true });
          await writeFile(target, image.bytes, { flag: "wx" });
          written.push(target);
          await tx.$executeRaw`INSERT INTO labassist_student.files(id,uploaded_by,storage_key,original_name,mime_type,byte_size,sha256,status)
            VALUES(${fileId}::uuid,${actor.id}::uuid,${key},${image.name},${image.mime},${image.bytes.length},${createHash("sha256").update(image.bytes).digest("hex")},'READY')`;
          await tx.$executeRaw`INSERT INTO labassist_student.learning_mentor_attachments(message_id,file_id) VALUES(${row.id}::uuid,${fileId}::uuid)`;
        }
        await tx.$executeRaw`UPDATE labassist_student.learning_mentor_conversations SET updated_at=now() WHERE id=${id}::uuid`;
        return row.id;
      });
    } catch (error) {
      await Promise.all(written.map((file) => unlink(file).catch(() => undefined)));
      throw error;
    }
    if (messageId) await this.answer(actor, workspaceId, id, messageId);
    return this.detail(actor, workspaceId, id);
  }

  /** Answers a stored member message that has no reply yet (e.g. after the AI was unavailable). */
  async retry(actor: Actor, workspaceId: string, id: string, messageId: string) {
    this.student(actor);
    await this.answer(actor, workspaceId, id, messageId);
    return this.detail(actor, workspaceId, id);
  }

  private async answer(actor: Actor, workspaceId: string, id: string, messageId: string) {
    const ctx = await this.db.$transaction(async (tx) => {
      const w = await this.hub.workspace(tx, actor, workspaceId);
      if (w.status !== "ACTIVE") throw conflict("archived", "Restore the workspace before asking the mentor.");
      const conversation = await this.conversation(tx, actor, workspaceId, id);
      const [message] = await tx.$queryRaw<(MessageRow & { answered: boolean; created_at: Date })[]>`
        SELECT m.id,m.role,m.mode,m.body,m.code,m.serial_log,m.created_at,EXISTS(SELECT 1 FROM labassist_student.learning_mentor_messages r WHERE r.reply_to=m.id) AS answered
        FROM labassist_student.learning_mentor_messages m WHERE m.id=${messageId}::uuid AND m.conversation_id=${id}::uuid AND m.role='MEMBER'`;
      if (!message) throw new NotFoundException("Message not found.");
      if (message.answered) return null;
      const recent = await tx.$queryRaw<MessageRow[]>`
        SELECT m.id,m.role,m.mode,m.body,m.code,m.serial_log,a.full_name AS author_name FROM labassist_student.learning_mentor_messages m
        LEFT JOIN labassist_student.accounts a ON a.id=m.author_id WHERE m.conversation_id=${id}::uuid AND m.created_at<${message.created_at} ORDER BY m.created_at DESC LIMIT ${WINDOW}`;
      const files = await tx.$queryRaw<{ storage_key: string; mime_type: string }[]>`SELECT f.storage_key,f.mime_type FROM labassist_student.learning_mentor_attachments x
        JOIN labassist_student.files f ON f.id=x.file_id WHERE x.message_id=${messageId}::uuid ORDER BY f.created_at`;
      const [task] = conversation.task_id
        ? await tx.$queryRaw<{ title: string; description: string; category: string; status: string; week_number: number; learning_focus: string }[]>`
            SELECT title,description,category,status,week_number,learning_focus FROM labassist_student.learning_plan_tasks WHERE id=${conversation.task_id}::uuid`
        : [];
      const [plan] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM labassist_student.learning_plans WHERE workspace_id=${workspaceId}::uuid AND status='APPROVED'`;
      return { conversation, message, recent: recent.reverse(), files, task, planId: plan?.id ?? null };
    });
    if (!ctx) return;
    const { conversation, message, files, task } = ctx;
    const arabic = /\p{Script=Arabic}/u.test(message.body);
    let answer: MentorAnswer;
    let sources: ReturnType<typeof sourceList> = [];
    const [attached]=await this.db.$queryRaw<{input_data:unknown;input_conditions:any;revision_key:string}[]>`SELECT input_data,input_conditions,revision_key FROM labassist_student.learning_mentor_circuit_contexts WHERE message_id=${messageId}::uuid`;
    if(attached){
      // Circuit questions share the existing electrical RAG budget; never charge the independent Sprint8 gateway.
      let review:import('../../../../shared/contracts/circuit-advisory').WiringReview;let missingInputs:string[]=[];
      try{const hybrid=await this.wiring.hybrid(actor,{data:attached.input_data as any,language:arabic?'ar':'en',mode:'auto',allowAi:true,analysisConditions:attached.input_conditions,question:'Electrical troubleshooting of the attached virtual circuit'});review=hybrid.review;missingInputs=hybrid.knowledgeGaps.flatMap(g=>g.cannotRetrieve);}
      catch{review=await this.wiring.review(actor,{data:attached.input_data as any,language:arabic?'ar':'en',allowAi:false,analysisConditions:attached.input_conditions});}
      const result=circuitMentorAnswer(review,attached.revision_key,arabic,attached.input_data as any,missingInputs,message.body);answer=result.answer;sources=result.sources;
    } else if (insufficientEvidence({ mode: message.mode, body: message.body, code: message.code, serialLog: message.serial_log, images: files.length })) {
      answer = clarificationAnswer(arabic);
    } else {
      const question = [message.body, conversation.task_label, task?.learning_focus ?? ""].join(" ");
      const retrieved = await this.retrieval.retrieve(workspaceId, question, { planId: ctx.planId, actorId: actor.id, excludeConversationId: id });
      const sourceText = [retrieved.chunks.map((c) => `${c.title} ${c.text}`).join(" "), message.body, message.code, message.serial_log].join(" ");
      const images = await Promise.all(files.map(async (f) => ({ mimeType: f.mime_type, data: (await readFile(join(this.root(), f.storage_key))).toString("base64") })));
      answer = await this.ai.run<MentorAnswer>(
        { workspaceId, accountId: actor.id, purpose: message.mode === "TROUBLESHOOT" ? "MENTOR_TROUBLESHOOT" : "MENTOR_CHAT" },
        {
          system: message.mode === "TROUBLESHOOT" ? TROUBLESHOOT_SYSTEM : MENTOR_SYSTEM,
          input: [
            task ? `TASK (week ${task.week_number}, ${task.category}, ${task.status}): ${task.title}${task.description ? ` — ${task.description}` : ""}` : "",
            ctx.recent.length
              ? `RECENT CONVERSATION:\n${ctx.recent.map((m) => `${m.role === "MEMBER" ? (m.author_name ?? "Member") : "Mentor"}: ${m.body.slice(0, 600)}`).join("\n")}`
              : "",
            `SOURCES:\n${renderContext(retrieved.chunks)}`,
            `MEMBER MESSAGE: ${message.body}`,
            message.code ? `CODE:\n${clipCode(message.code)}` : "",
            message.serial_log ? `SERIAL LOG:\n${clipLog(message.serial_log)}` : "",
            images.length ? `PHOTOS: ${images.length} wiring photo(s) attached.` : "",
          ].filter(Boolean).join("\n\n"),
          schemaName: "mentor_reply",
          schema: MENTOR_SCHEMA,
          images,
          validate: (raw) =>
            validateMentor(raw, {
              sourceIds: new Set(retrieved.chunks.map((c) => c.id)),
              sourceText,
              mode: message.mode,
              verifiedText: new Map(retrieved.chunks.filter((c) => c.type === "guide" || c.type === "wiring").map((c) => [c.id, `${c.title} ${c.text}`])),
              urls: new Set(retrieved.chunks.flatMap((c) => (c.url ? [c.url] : []))),
            }),
        },
      );
      const cited = new Set([...answer.sourceRefs, ...answer.analysis.findings.flatMap((f) => f.sourceRefs), ...(answer.analysis.diagrams ?? []).flatMap((d) => d.sourceRefs)]);
      sources = sourceList(retrieved.chunks.filter((c) => cited.has(c.id)));
    }
    await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`INSERT INTO labassist_student.learning_mentor_messages(conversation_id,role,reply_to,mode,body,analysis,sources)
        VALUES(${id}::uuid,'ASSISTANT',${messageId}::uuid,${message.mode},${answer.reply},${JSON.stringify(answer.analysis)}::jsonb,${JSON.stringify(sources)}::jsonb)
        ON CONFLICT(reply_to) DO NOTHING`;
      await tx.$executeRaw`UPDATE labassist_student.learning_mentor_conversations SET updated_at=now() WHERE id=${id}::uuid`;
    });
  }

  /**
   * Private → shared, owner only. The client must confirm that the whole history becomes visible and state the
   * message count it showed, so nothing posted meanwhile is shared unseen. Shared conversations never become private.
   */
  async share(actor: Actor, workspaceId: string, id: string, input: { confirmHistoryVisible: boolean; expectedMessageCount: number }) {
    this.student(actor);
    if (input.confirmHistoryVisible !== true) throw new BadRequestException("Confirm that the entire history becomes visible to the team.");
    await this.db.$transaction(async (tx) => {
      await this.hub.workspace(tx, actor, workspaceId);
      const [row] = await tx.$queryRaw<{ owner_id: string; visibility: string; count: number }[]>`
        SELECT c.owner_id,c.visibility,(SELECT count(*)::int FROM labassist_student.learning_mentor_messages m WHERE m.conversation_id=c.id) AS count
        FROM labassist_student.learning_mentor_conversations c WHERE c.id=${id}::uuid AND c.workspace_id=${workspaceId}::uuid AND (c.owner_id=${actor.id}::uuid OR c.visibility='SHARED') FOR UPDATE OF c`;
      if (!row) throw new NotFoundException("Conversation not found.");
      if (row.owner_id !== actor.id) throw new ForbiddenException("Only the owner can share this conversation.");
      if (row.visibility === "SHARED") return;
      if (row.count !== input.expectedMessageCount) throw conflict("stale-conversation", "The conversation changed. Review it again before sharing.");
      await tx.$executeRaw`UPDATE labassist_student.learning_mentor_conversations SET visibility='SHARED',shared_at=now(),updated_at=now() WHERE id=${id}::uuid`;
    });
    return this.detail(actor, workspaceId, id);
  }

  /** A photo attached to a conversation the actor may read. */
  async image(actor: Actor, workspaceId: string, fileId: string) {
    this.student(actor);
    const row = await this.db.$transaction(async (tx) => {
      await this.hub.workspace(tx, actor, workspaceId);
      const [file] = await tx.$queryRaw<{ storage_key: string; mime_type: string; original_name: string }[]>`
        SELECT f.storage_key,f.mime_type,f.original_name FROM labassist_student.learning_mentor_attachments x JOIN labassist_student.files f ON f.id=x.file_id
        JOIN labassist_student.learning_mentor_messages m ON m.id=x.message_id JOIN labassist_student.learning_mentor_conversations c ON c.id=m.conversation_id
        WHERE x.file_id=${fileId}::uuid AND c.workspace_id=${workspaceId}::uuid AND (c.owner_id=${actor.id}::uuid OR c.visibility='SHARED')`;
      if (!file) throw new NotFoundException("Photo not found.");
      return file;
    });
    try {
      return { ...row, bytes: await readFile(join(this.root(), row.storage_key)) };
    } catch {
      throw new NotFoundException("Photo not found.");
    }
  }

  // ----- Notes -----
  async notes(actor: Actor, workspaceId: string, q?: string): Promise<LearningNote[]> {
    this.student(actor);
    const pattern = q?.trim() ? like(q.trim()) : null;
    return this.db.$transaction(async (tx) => {
      await this.hub.workspace(tx, actor, workspaceId);
      const rows = await tx.$queryRaw<any[]>`
        SELECT n.id,n.excerpt,n.sources,n.visibility,n.owner_id,o.full_name AS owner_name,n.created_at,n.shared_at,
          CASE WHEN c.owner_id=${actor.id}::uuid OR c.visibility='SHARED' THEN c.id END AS conversation_id,
          CASE WHEN c.owner_id=${actor.id}::uuid OR c.visibility='SHARED' THEN c.title END AS conversation_title
        FROM labassist_student.learning_notes n JOIN labassist_student.accounts o ON o.id=n.owner_id
        JOIN labassist_student.learning_mentor_messages m ON m.id=n.source_message_id JOIN labassist_student.learning_mentor_conversations c ON c.id=m.conversation_id
        WHERE n.workspace_id=${workspaceId}::uuid AND (n.owner_id=${actor.id}::uuid OR n.visibility='SHARED') AND (${pattern}::text IS NULL OR n.excerpt ILIKE ${pattern})
        ORDER BY n.created_at DESC,n.id LIMIT 200`;
      return rows.map((n) => ({
        id: n.id,
        excerpt: n.excerpt,
        sources: n.sources,
        visibility: n.visibility,
        owner: { id: n.owner_id, fullName: n.owner_name },
        conversation: n.conversation_id ? { id: n.conversation_id, title: n.conversation_title } : null,
        createdAt: n.created_at.toISOString(),
        sharedAt: n.shared_at ? n.shared_at.toISOString() : null,
      }));
    });
  }

  /** Saves an AI response, or an exact excerpt of it, with the response's original sources. */
  async createNote(actor: Actor, workspaceId: string, input: { messageId: string; excerpt: string; shared?: boolean }) {
    this.student(actor);
    const excerpt = input.excerpt.trim();
    await this.db.$transaction(async (tx) => {
      await this.hub.workspace(tx, actor, workspaceId);
      const [m] = await tx.$queryRaw<{ body: string; analysis: any; sources: unknown }[]>`
        SELECT m.body,m.analysis,m.sources FROM labassist_student.learning_mentor_messages m JOIN labassist_student.learning_mentor_conversations c ON c.id=m.conversation_id
        WHERE m.id=${input.messageId}::uuid AND m.role='ASSISTANT' AND c.workspace_id=${workspaceId}::uuid AND (c.owner_id=${actor.id}::uuid OR c.visibility='SHARED')`;
      if (!m) throw new NotFoundException("Response not found.");
      const text = [m.body, ...((m.analysis?.findings ?? []) as { issue: string; correction: string }[]).flatMap((f) => [f.issue, f.correction]), ...(m.analysis?.questions ?? [])].join("\n");
      if (!excerpt || !text.includes(excerpt)) throw new BadRequestException("A note must be the response or an exact excerpt of it.");
      await tx.$executeRaw`INSERT INTO labassist_student.learning_notes(workspace_id,owner_id,source_message_id,excerpt,sources,visibility,shared_at)
        VALUES(${workspaceId}::uuid,${actor.id}::uuid,${input.messageId}::uuid,${excerpt},${JSON.stringify(m.sources)}::jsonb,${input.shared ? "SHARED" : "PRIVATE"},${input.shared ? new Date() : null})`;
    });
    return this.notes(actor, workspaceId);
  }

  async shareNote(actor: Actor, workspaceId: string, noteId: string) {
    this.student(actor);
    await this.db.$transaction(async (tx) => {
      await this.hub.workspace(tx, actor, workspaceId);
      const [n] = await tx.$queryRaw<{ owner_id: string; visibility: string }[]>`SELECT owner_id,visibility FROM labassist_student.learning_notes
        WHERE id=${noteId}::uuid AND workspace_id=${workspaceId}::uuid AND (owner_id=${actor.id}::uuid OR visibility='SHARED') FOR UPDATE`;
      if (!n) throw new NotFoundException("Note not found.");
      if (n.owner_id !== actor.id) throw new ForbiddenException("Only the owner can share this note.");
      if (n.visibility === "PRIVATE") await tx.$executeRaw`UPDATE labassist_student.learning_notes SET visibility='SHARED',shared_at=now() WHERE id=${noteId}::uuid`;
    });
    return this.notes(actor, workspaceId);
  }
}
