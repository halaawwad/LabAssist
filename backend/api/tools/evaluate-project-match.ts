import { buildReviewPassages, renderReviewPassages } from "../src/reports/services/grounded-review";
import { checkedGroundedReview } from "../src/reports/services/report-source.service";
import { Client } from "pg";
import { FINAL_RUBRIC } from "../src/reports/rubrics/university-2025";
import "dotenv/config";
import {
  REPORT_REVIEW_INSTRUCTIONS,
  reportResponseFormat,
} from "../src/reports/services/report-review-prompt";
import {
  checkedProjectMatch,
  projectMatchPassages,
  renderMatchPassages,
  resolveProjectMatch,
} from "../src/reports/services/project-report-match";
const brief = {
  name: "CropBot",
  subtitle: "Agricultural robotics",
  abstract:
    "CropBot is a smart agricultural robotics project that automates agricultural processes using robotics and intelligent technologies, including plant detection and targeted spraying.",
};
const cases: {
  id: string;
  expected: string;
  text: string;
  brief?: typeof brief;
  full?: boolean;
}[] = [
  {
    id: "unrelated-drawing-report",
    expected: "mismatch",
    text: "PlanBot: Upload, Convert, and Draw! An Intelligent Robotic System for Converting Images into Physical Drawings Using Automated Motion Control. The system converts images into G-code commands and executes physical drawings with stepper motors and a pen.",
  },
  {
    id: "same-hardware-different-purpose",
    expected: "mismatch",
    text: "CropBot. This report describes an automated parking system. Its objective is to allocate parking spaces and move vehicles between floors using Arduino, motors and sensors.",
  },
  {
    id: "renamed-agricultural-project",
    expected: "aligned",
    text: "AgriPilot is an agricultural robot for detecting plants and targeted spraying. The implementation uses a different camera and a microcontroller to navigate crop rows and apply treatment selectively.",
  },
  {
    id: "insufficient-project-brief",
    expected: "uncertain",
    brief: { name: "CropBot", subtitle: "", abstract: "" },
    text: "A mobile robot uses Arduino and sensors for an engineering project. Its operation was tested.",
  },
];
async function providerFetch(url: string, init: RequestInit) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(45000) });
    if (response.status !== 429 || attempt >= 3) return response;
    const error: any = await response
      .clone()
      .json()
      .catch(() => ({}));
    const match = String(error.error?.message ?? "").match(/try again in ([0-9.]+)(ms|s)/i);
    const delay =
      Number(response.headers.get("retry-after")) * 1000 ||
      (match ? Number(match[1]) * (match[2] === "ms" ? 1 : 1000) + 500 : 15000);
    console.log(
      JSON.stringify({
        waitingForProviderQuota: true,
        delayMs: Math.min(45000, Math.max(1000, delay)),
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, Math.min(45000, Math.max(1000, delay))));
  }
}
async function main() {
  if (!process.argv.some((a) => ["--live", "--stored-planbot", "--stored-reports"].includes(a)))
    throw Error("Explicit --live or --stored-reports opt-in required");
  if (!process.env.GROQ_API_KEY) throw Error("GROQ_API_KEY is not configured");
  if (process.argv.includes("--stored-planbot") || process.argv.includes("--stored-reports")) {
    const db = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    try {
      const p = (
        await db.query(
          "SELECT id,name,subtitle,abstract FROM labassist_student.projects WHERE name='CropBot' LIMIT 1",
        )
      ).rows[0];
      if (!p) throw Error("CropBot not found");
      const source = (
        await db.query(
          "SELECT text_content FROM labassist_student.report_imports WHERE project_id=$1 AND original_name ILIKE '%PlanBot%' ORDER BY created_at DESC LIMIT 1",
          [p.id],
        )
      ).rows[0];
      if (!source) throw Error("Stored PlanBot source not found");
      cases.splice(0, cases.length, {
        id: "stored-full-planbot-vs-cropbot",
        expected: "mismatch",
        text: source.text_content,
        brief: { name: p.name, subtitle: p.subtitle, abstract: p.abstract },
        full: true,
      });
      if (process.argv.includes("--stored-reports")) {
        const crop = (
          await db.query(
            "SELECT text_content FROM labassist_student.report_imports WHERE project_id=$1 AND original_name ILIKE '%cropbot%' ORDER BY created_at DESC LIMIT 1",
            [p.id],
          )
        ).rows[0];
        if (!crop) throw Error("Stored CropBot source not found");
        cases.push({
          id: "stored-full-cropbot",
          expected: "aligned",
          text: crop.text_content,
          brief: { name: p.name, subtitle: p.subtitle, abstract: p.abstract },
          full: true,
        });
      }
    } finally {
      await db.end();
    }
  }
  let passed = 0;
  for (const c of cases) {
    const projectBrief = c.brief ?? brief;
    if ([projectBrief.subtitle, projectBrief.abstract].join(" ").trim().length < 40) {
      const result = checkedProjectMatch(null, projectBrief, c.text);
      const ok = result.status === c.expected;
      if (ok) passed++;
      console.log(
        JSON.stringify({
          id: c.id,
          expected: c.expected,
          actual: result.status,
          passed: ok,
          method: "local-insufficient-brief-guard",
        }),
      );
      continue;
    }
    const passages = projectMatchPassages(`[Page 1] ${c.text}`);
    const rubric = c.full ? FINAL_RUBRIC : ([["abstract", "Identify the report purpose"]] as const);
    const prefix = renderMatchPassages(passages);
    const reviewPassages = buildReviewPassages(c.text, rubric, 18000 - prefix.length - 1);
    const extracts = prefix + "\n" + renderReviewPassages(reviewPassages);
    const model = process.env.GROQ_REPORT_MODEL || "openai/gpt-oss-20b";
    const response = await providerFetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({
        model,
        temperature: 0,
        reasoning_effort: "low",
        max_completion_tokens: c.full ? 6500 : 1600,
        response_format: reportResponseFormat(
          rubric,
          model,
          passages.map((p) => p.id),
          reviewPassages.map((p) => p.id),
        ),
        messages: [
          { role: "system", content: REPORT_REVIEW_INSTRUCTIONS },
          {
            role: "user",
            content: JSON.stringify({ projectBrief, rubric, reportExtracts: extracts }),
          },
        ],
      }),
    });
    if (!response.ok) {
      const error: any = await response.json().catch(() => ({}));
      throw Error(
        `Provider status ${response.status}: ${error.error?.code ?? "unknown"} ${error.error?.code === "json_validate_failed" ? String(error.error?.message ?? "").slice(0, 400) : ""}`,
      );
    }
    const body: any = await response.json();
    const raw = JSON.parse(body.choices[0].message.content);
    const result = resolveProjectMatch(raw.projectMatch, projectBrief, passages, c.text);
    const review = checkedGroundedReview(raw, c.text, reviewPassages, rubric);
    const badIds = raw.findings
      .filter(
        (f: any) =>
          f.evidenceId &&
          !reviewPassages.some((p) => p.id === f.evidenceId && p.criterionId === f.criterionId),
      )
      .map((f: any) => f.criterionId);
    const stats = {
      present: review.findings.filter((f) => f.status === "present").length,
      partial: review.findings.filter((f) => f.status === "partial").length,
      manual: review.findings.filter((f) => f.status === "needs_manual_check").length,
    };
    if (c.full)
      console.log(
        JSON.stringify({
          reviewId: c.id,
          stats,
          badEvidenceIds: badIds,
          findings: review.findings.map((f) => ({
            criterion: f.criterionId,
            status: f.status,
            pages: f.pages,
            suggestion: f.suggestion,
            evidence: f.evidence.slice(0, 130),
          })),
        }),
      );
    const ok = result.status === c.expected;
    if (ok) passed++;
    console.log(
      JSON.stringify({
        id: c.id,
        expected: c.expected,
        actual: result.status,
        passed: ok,
        explanation: result.explanation,
        reportPage: result.reportPage,
        sourceCharacters: c.text.length,
        reviewedCharacters: extracts.length,
      }),
    );
  }
  console.log(
    JSON.stringify({
      passed,
      total: cases.length,
      note: "Small regression set, not an accuracy estimate",
    }),
  );
  if (passed !== cases.length) process.exitCode = 1;
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
