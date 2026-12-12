import type { MentorAnalysis, MentorFinding, MentorFindingCategory, MentorMode } from "../../../../shared/contracts/learning-hub";
import { guardFacts } from "./plan-rules";

export const FINDING_CATEGORIES: MentorFindingCategory[] = ["WIRING", "POLARITY", "VOLTAGE", "CURRENT", "COMPONENT", "FIRMWARE", "OTHER"];
const CONFIDENCE = ["LOW", "MEDIUM", "HIGH"] as const;
const str = { type: "string" };
export const MENTOR_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reply", "outOfScope", "needsClarification", "questions", "findings", "sourceRefs"],
  properties: {
    reply: str,
    outOfScope: { type: "boolean" },
    needsClarification: { type: "boolean" },
    questions: { type: "array", items: str },
    findings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["category", "issue", "evidence", "correction", "confidence", "sourceRefs"],
        properties: {
          category: { type: "string", enum: FINDING_CATEGORIES },
          issue: str,
          evidence: str,
          correction: str,
          confidence: { type: "string", enum: CONFIDENCE },
          sourceRefs: { type: "array", items: str },
        },
      },
    },
    sourceRefs: { type: "array", items: str },
  },
};

export const MENTOR_SYSTEM = `You are the LabAssist AI mentor for university graduation projects. You help ONLY with hardware engineering and embedded programming for this team's project (circuits, components, wiring, power, sensors, actuators, microcontrollers, firmware, debugging, testing).
If the request is outside that scope, set outOfScope=true and politely redirect in reply.
Rules:
- Ground technical statements in SOURCES and cite their ids in sourceRefs. Never invent electrical values, pin numbers or specifications; if a value is not in a source, say to check the datasheet.
- Never guarantee that a circuit is electrically safe. Recommend disconnecting power before changing wiring.
- Teach and explain; do not just hand over full solutions without explanation.
- Write the reply in the language of the member's message.`;
export const TROUBLESHOOT_SYSTEM = `${MENTOR_SYSTEM}
TROUBLESHOOTING MODE: analyze the member's description, wiring photos, code and serial log.
- Report each potential problem as a finding (wiring, polarity, voltage, current, component or firmware) with the evidence you observed, the correction, and an honest confidence. Do not claim issues the evidence does not show.
- If the evidence is insufficient to diagnose, set needsClarification=true and ask specific questions (what is connected where, which board, exact error output, a clearer photo).`;

const clean = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, max) : "");

export type MentorAnswer = { reply: string; analysis: MentorAnalysis; sourceRefs: string[] };

/** Accepts a model answer; unknown citations are dropped, unsourced values masked, unsupported confidence lowered. */
export function validateMentor(raw: unknown, context: { sourceIds: Set<string>; sourceText: string; mode: MentorMode }): MentorAnswer | null {
  if (!raw || typeof raw !== "object") return null;
  const input = raw as Record<string, unknown>;
  const fact = (value: string) => guardFacts(value, context.sourceText).cleaned;
  const refs = (value: unknown) => [...new Set((Array.isArray(value) ? value : []).filter((r): r is string => typeof r === "string" && context.sourceIds.has(r)))].slice(0, 12);
  const reply = fact(clean(input.reply, 8000));
  if (!reply) return null;
  const findings: MentorFinding[] = (Array.isArray(input.findings) ? (input.findings as Record<string, unknown>[]) : [])
    .slice(0, 10)
    .map((f) => {
      const evidence = fact(clean(f?.evidence, 1000));
      const confidence = CONFIDENCE.includes(f?.confidence as (typeof CONFIDENCE)[number]) ? (f.confidence as MentorFinding["confidence"]) : "LOW";
      return {
        category: FINDING_CATEGORIES.includes(f?.category as MentorFindingCategory) ? (f.category as MentorFindingCategory) : "OTHER",
        issue: fact(clean(f?.issue, 500)),
        evidence,
        correction: fact(clean(f?.correction, 1500)),
        // A finding without observed evidence cannot be more than a possibility.
        confidence: evidence ? confidence : "LOW",
        sourceRefs: refs(f?.sourceRefs),
      };
    })
    .filter((f) => f.issue);
  const questions = (Array.isArray(input.questions) ? input.questions : []).map((q) => clean(q, 300)).filter(Boolean).slice(0, 6);
  return {
    reply,
    sourceRefs: refs(input.sourceRefs),
    analysis: {
      outOfScope: input.outOfScope === true,
      needsClarification: input.needsClarification === true || (context.mode === "TROUBLESHOOT" && !findings.length && questions.length > 0),
      questions,
      findings: context.mode === "TROUBLESHOOT" ? findings : [],
    },
  };
}

/** Troubleshooting needs something to analyze; a bare short complaint gets clarifying questions without an AI call. */
export function insufficientEvidence(input: { mode: MentorMode; body: string; code: string; serialLog: string; images: number }) {
  return input.mode === "TROUBLESHOOT" && !input.code.trim() && !input.serialLog.trim() && !input.images && input.body.trim().length < 60;
}
export function clarificationAnswer(arabic: boolean): MentorAnswer {
  const questions = arabic
    ? ["ما الذي تتوقعه وما الذي يحدث فعلًا؟", "ما اللوحة والمكونات المستخدمة، وكيف وُصّلت (أو أرفق صورة للتوصيل)؟", "أرفق الكود ذا الصلة.", "أرفق مخرجات الشاشة التسلسلية أو رسالة الخطأ كما هي."]
    : ["What do you expect to happen, and what happens instead?", "Which board and components are used, and how are they connected (or attach a wiring photo)?", "Paste the relevant code.", "Paste the serial monitor output or the exact error message."];
  return {
    reply: arabic
      ? "لا تكفي المعلومات الحالية لتشخيص المشكلة بدقة. أجب عن الأسئلة التالية لأتمكن من المساعدة:"
      : "There is not enough information to diagnose this reliably yet. Please answer the questions below so I can help:",
    sourceRefs: [],
    analysis: { outOfScope: false, needsClarification: true, questions, findings: [] },
  };
}

/** Only the tail of a serial log and the head of code are sent: the relevant part, not whole files. */
export const clipCode = (code: string) => (code.length > 6000 ? code.slice(0, 6000) + "\n/* … truncated … */" : code);
export const clipLog = (log: string) => (log.length > 4000 ? "… truncated …\n" + log.slice(-4000) : log);
