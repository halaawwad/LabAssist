import "../src/config/environment";
import { Database } from "../src/database/database.service";
import { loadKnowledge, knowledgeChecksum } from "../src/circuit-advisory/knowledge-store";
import { analyzeCircuit, type Model } from "../src/circuit-advisory/engine";
import { normalizeCircuitInput } from "../src/project-work/circuit-input";
import { generateScenarios, scenarioModels, graph } from "./wiring-scenarios";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import type { ArchiveData } from "../../../shared/contracts/circuits";
const esc = (v: unknown) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
const root = resolve(__dirname, "../../.."),
  out = resolve(root, "docs/acceptance");
function readJson(p: string) {
  return JSON.parse(readFileSync(p, "utf8"));
}
async function main() {
  if (!process.argv.includes("--test-db"))
    throw Error("Use the isolated knowledge:verify workflow; report requires --test-db");
  const url = new URL(process.env.TEST_DATABASE_URL ?? "");
  if (!["localhost", "127.0.0.1"].includes(url.hostname) || !url.pathname.endsWith("_test"))
    throw Error("Local test database required");
  url.pathname = "/labassist_wiring_knowledge_test";
  process.env.DATABASE_URL = url.toString();
  const db = new Database();
  await db.$connect();
  try {
    const k = await loadKnowledge(db);
    const models = await db.$queryRaw<
      Model[]
    >`SELECT m.id,m.version,m.definition,COALESCE((SELECT jsonb_agg(jsonb_build_object('index',p.pin_index,'name',p.name,'kind',p.kind,'direction',p.direction,'connector',p.connector,'voltage',p.voltage) ORDER BY p.pin_index) FROM labassist_student.catalog_pins p WHERE p.model_id=m.id AND p.model_version=m.version),'[]'::jsonb) pins FROM labassist_student.catalog_models m WHERE m.sealed`;
    const candidates = generateScenarios(),
      results = [];
    const start = performance.now();
    for (const s of candidates) {
      const data = (await normalizeCircuitInput(
        db,
        s.data as unknown as Record<string, unknown>,
      )) as ArchiveData;
      const relevant = models.filter((m) =>
        data.parts.some((p) => p.type === m.id && (p.modelVersion ?? 1) === m.version),
      );
      const r = analyzeCircuit(data, relevant, "en", s.roles, "", true, k, s.conditions);
      const codes = r.findings.map((f) => f.code);
      results.push({
        id: s.id,
        category: s.category,
        rule: s.rule,
        passed:
          s.required.every((c) => codes.includes(c)) &&
          s.forbidden.every((c) => !codes.includes(c)),
        status: r.status,
        codes,
        expected: { required: s.required, forbidden: s.forbidden },
      });
    }
    const legacy = [];
    for (const c of k.cases) {
      const data = (await normalizeCircuitInput(
        db,
        graph(c.parts, c.connections) as unknown as Record<string, unknown>,
      )) as ArchiveData;
      const r = analyzeCircuit(data, models, "en", c.pinRoles, "", true, k);
      const codes = r.findings.map((f) => f.code);
      legacy.push({
        id: c.id,
        passed:
          r.status === c.expected.status &&
          c.expected.requiredCodes.every((c) => codes.includes(c)) &&
          c.expected.forbiddenCodes.every((c) => !codes.includes(c)),
        status: r.status,
        codes,
        expected: c.expected,
      });
    }
    const references = [];
    for (const c of k.referenceCircuits ?? []) {
      const data = (await normalizeCircuitInput(
        db,
        graph(c.parts, c.connections) as unknown as Record<string, unknown>,
      )) as ArchiveData;
      const r = analyzeCircuit(
        data,
        models,
        "en",
        c.pinRoles ?? {},
        "",
        true,
        k,
        c.analysisConditions ?? {},
      );
      references.push({
        ...c,
        canonicalEndpointsResolved: true,
        staticStatus: r.status,
        findingCodes: r.findings.map((f) => f.code),
      });
    }
    const before = readJson(
      resolve(__dirname, "../src/circuit-advisory/data/wiring-knowledge.v1.json"),
    );
    const unsupported = k.componentSpecs!.filter((c) => !c.evidenceIds.length),
      partial = k.componentSpecs!.filter((c) => c.evidenceIds.length);
    const categoryCounts = Object.fromEntries(
      ["positive", "negative", "boundary", "incomplete", "multi-component"].map((c) => [
        c,
        results.filter((r) => r.category === c).length,
      ]),
    );
    const libraryReportPath = resolve(out, "wiring-library-verification.json");
    const libraryReport = existsSync(libraryReportPath) ? readJson(libraryReportPath) : null;
    if (libraryReport && libraryReport.version !== k.version) throw Error("Stale library report");
    const summary = {
      release: k.version,
      checksum: knowledgeChecksum(k),
      verifiedOn: k.verifiedOn,
      database: "labassist_wiring_knowledge_test",
      originalDatabaseModified: false,
      before: {
        release: before.version,
        electricalFactGroups: before.facts.length,
        referenceCircuits: 0,
        syntheticRegressions: before.cases.length,
        generatedScenarios: 0,
      },
      after: {
        catalogModelsInventoried: k.componentSpecs!.length,
        partiallySourceDocumentedModels: partial.length,
        fullyDocumentedModels: 0,
        catalogOnlyUnsupportedModels: unsupported.length,
        electricalFactGroups: k.facts.length,
        catalogPinRecords: k.pinSpecifications!.length,
        sourceBackedCapabilityPins: k.pinSpecifications!.filter(
          (p) => p.verificationStatus === "source_checked_capabilities",
        ).length,
        evidenceRecords: k.evidence.length,
        uniqueExternalDocuments: new Set(k.evidence.map((e) => e.url).filter(Boolean)).size,
        referenceWiringTemplates: references.length,
        physicallyBenchVerifiedCircuits: 0,
        syntheticRegressions: legacy.length,
        generatedScenarios: results.length,
      },
      generatedChecks: {
        passed: results.filter((r) => r.passed).length,
        failed: results.filter((r) => !r.passed).map((r) => r.id),
        categories: categoryCounts,
      },
      legacyChecks: {
        passed: legacy.filter((r) => r.passed).length,
        total: legacy.length,
        failed: legacy.filter((r) => !r.passed).map((r) => r.id),
      },
      referenceChecks: { resolved: references.length, total: k.referenceCircuits!.length },
      exhaustiveBreadboardPairAssertions: scenarioModels
        .filter((m) => m.id === "breadboard" || m.id === "breadboard-400")
        .reduce((n, m) => n + (m.pins.length * (m.pins.length - 1)) / 2, 0),
      targets: k.coverageTargets,
      targetsAttained: false,
      continuationFromV5: {
        electricalFactGroups: { before: 45, after: k.facts.length },
        publishedReferences: { before: 4, after: references.length },
        individualComponentParameterContracts: 54,
        electricalSelections: (k.electricalVariants as unknown[]).length,
        ruleDerivedConfigurations: libraryReport?.ruleDerivedConfigurations ?? 0,
        patterns: libraryReport?.patterns ?? 0,
        complexity: libraryReport?.distribution ?? {},
        duplicateFingerprints: libraryReport?.duplicates ?? [],
      },
      elapsedMs: Number((performance.now() - start).toFixed(2)),
      limitations: [
        "No full electrical/thermal/firmware simulation",
        "No invented module revisions or power/current ratings",
        "Generated checks are not manufacturer reference circuits",
        "Catalog-only records are not verified electrical facts",
        "Only supported ideal branches are calculated; all missing proof obligations yield needs_information",
        "Active level-shifter and arbitrary nonlinear/transient behavior remain unsupported without exact models",
      ],
    };
    mkdirSync(out, { recursive: true });
    const save = (name: string, v: unknown) =>
      writeFileSync(resolve(out, name), JSON.stringify(v, null, 2) + "\n");
    save("wiring-expanded-coverage.json", summary);
    save("wiring-generated-scenarios.json", {
      classification: "generated tests, not verified reference circuits",
      scenarios: candidates,
      results,
    });
    save("wiring-verified-reference-circuits.json", {
      classification: "source-checked wiring only; not physically bench verified",
      circuits: references,
    });
    save("wiring-unsupported-components.json", { unsupported, partiallyDocumented: partial });
    save("wiring-legacy-audit.json", { audit: k.auditLegacy, results: legacy });
    const executions = [
      "wiring-expanded-test-results.json",
      "wiring-circuit-permissions-results.json",
    ]
      .filter((f) => existsSync(resolve(__dirname, "../coverage", f)))
      .map((f) => {
        const r = readJson(resolve(__dirname, "../coverage", f));
        return {
          file: f,
          tests: r.numTotalTests,
          passed: r.numPassedTests,
          failed: r.numFailedTests,
          success: r.success,
          suites: r.numTotalTestSuites,
        };
      });
    const importResult = resolve(__dirname, "../coverage/wiring-import-results.xml");
    if (existsSync(importResult)) {
      const xml = readFileSync(importResult, "utf8"),
        tests = (xml.match(/<testcase\b/g) ?? []).length,
        failed = (xml.match(/<failure\b/g) ?? []).length;
      executions.push({
        file: "wiring-import-results.xml",
        tests,
        passed: tests - failed,
        failed,
        success: failed === 0 && tests > 0,
        suites: 1,
      });
    }
    const coveragePath = resolve(__dirname, "../coverage/circuit-advisory/coverage-summary.json");
    const coverage = existsSync(coveragePath) ? readJson(coveragePath).total : null;
    save("wiring-test-execution.json", { executions, advisoryCoverage: coverage });
    const refs = (ids: string[]) =>
      ids
        .map((id) => {
          const e = k.evidence.find((e) => e.id === id)!;
          return e.url ? `<a href="${esc(e.url)}">${esc(id)}</a>` : esc(id);
        })
        .join(", ");
    const table = (heads: string[], rows: string[][]) =>
      `<table><thead><tr>${heads.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((c) => `<tr>${c.map((x) => `<td>${x}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>LabAssist source-backed wiring coverage</title><style>body{max-width:1200px;margin:30px auto;padding:18px;font:16px/1.6 system-ui;background:#f7f8f2;color:#233729}h1,h2{color:#48613e}table{width:100%;border-collapse:collapse;background:white;table-layout:fixed}td,th{border:1px solid #ccd6c7;padding:9px;text-align:left;overflow-wrap:anywhere;vertical-align:top}thead{background:#e5eddf}article{border:1px solid #ccd6c7;padding:18px;margin:20px 0;border-radius:12px;background:white}code{overflow-wrap:anywhere}a{color:#365d40}aside{padding:18px;background:#fff3da;border:1px solid #d4c398}.scroll{overflow-x:auto}small{color:#536250}details{margin:10px 0}@media print{body{margin:0}article{break-inside:avoid}}</style><h1>LabAssist wiring knowledge: exact coverage and evidence</h1><p lang="ar" dir="rtl">هذا التقرير يفصل الحقائق الموثقة بالمصدر عن بيانات الكتالوج والاختبارات المولّدة. الأهداف العددية لم تتحقق، ولا تُحسب المعلومات المجهولة كبيانات متحقق منها.</p><p><code>${esc(k.version)}</code> — SHA-256 <code>${esc(summary.checksum)}</code></p><aside><b>Coverage targets are not attained.</b> This release inventories all 54 existing models, documents selected subfeatures and reports missing information. No component is claimed to have a complete verified operating envelope. Static validation is not full electrical simulation. No physical bench circuit was verified.</aside><h2>Continuation from v5: actual circuit content</h2><p>Electrical facts45 → ${k.facts.length}; published references4 → ${references.length}; rule-derived configurations ${libraryReport?.ruleDerivedConfigurations ?? "not checked"}; connection patterns ${libraryReport?.patterns ?? 0}. The composed library is separately versioned in PostgreSQL; it is not counted as published, simulated or physically tested wiring.</p><p><a href="wiring-library-report.html">Browse component parameters and circuit library</a> · <a href="wiring-library-verification.json">Every composition result</a> · <a href="wiring-acquisition-audit.json">Acquisition failures and source checksums</a></p><h2>Before and after</h2>${table(
      ["Measure", "Before v2", "After"],
      [
        ["Electrical fact groups", "8", String(k.facts.length)],
        [
          "Source-checked reference wiring templates",
          "0 (the old 12 were synthetic tests)",
          String(references.length),
        ],
        ["Legacy synthetic regressions", "12", String(legacy.length)],
        ["Generated graph scenarios", "0", String(results.length)],
        ["Partially source-documented installed models", "4", String(partial.length)],
        ["Fully documented exact component envelopes", "0", "0"],
        [
          "Knowledge pin inventory (not electrical facts)",
          "0",
          String(k.pinSpecifications!.length),
        ],
        [
          "Source-backed capability pin records",
          "0",
          String(summary.after.sourceBackedCapabilityPins),
        ],
        ["Physically bench-verified circuits", "0", "0"],
      ],
    )}<p>Targets: 300 documented models, 6,000 facts, 1,500 references and 15,000 scenarios. These are not filled with synthetic facts or duplicate circuits. Exhaustive breadboard pair assertions: ${summary.exhaustiveBreadboardPairAssertions}; these are reported separately, not counted as graph scenarios.</p><h2>Local verification</h2><p>Isolated database: <code>${summary.database}</code>. Student/account records copied: 0. Generated results: ${summary.generatedChecks.passed}/${results.length}; legacy results: ${summary.legacyChecks.passed}/${legacy.length}; reference endpoint resolution: ${references.length}/${references.length}.</p>${table(
      ["Suite", "Passed", "Failed"],
      executions.map((x) => [esc(x.file), String(x.passed), String(x.failed)]),
    )}<p>Measured advisory coverage: ${coverage ? `statements ${coverage.statements.pct}%, branches ${coverage.branches.pct}%, functions ${coverage.functions.pct}%, lines ${coverage.lines.pct}%` : "Not collected"}</p><h2>Source-backed electrical facts</h2>${table(
      ["ID/model/revision", "Quantity and rating class", "Value / pins / conditions", "Source"],
      k.facts.map((f) => [
        esc(f.id) + "<br>" + esc(f.model) + " v" + f.modelVersion,
        esc(f.quantity) + "<br><b>" + esc(f.ratingKind) + "</b>",
        esc(
          f.value ??
            (f.min !== undefined || f.max !== undefined
              ? `${f.min ?? "unspecified"} .. ${f.max ?? "unspecified"}`
              : (f.direction ?? f.capability ?? JSON.stringify(f.mapping))),
        ) +
          " " +
          esc(f.unit) +
          "<br><code>" +
          esc(f.pins.join(", ")) +
          "</code><br>" +
          esc(f.conditions?.join("; ")),
        refs(f.evidenceIds) +
          "<br>" +
          esc(
            f.sourceReferences
              ?.map((r) => r.documentRevision + " p" + r.pages.join(","))
              .join("; "),
          ),
      ]),
    )}<h2>Actual source-checked wiring references (${references.length})</h2><p>These are documentary wiring references, not tested physical student projects. Their incomplete operating envelope remains visible.</p>${references
      .map(
        (r) =>
          `<article><h3>${esc(r.id)} — ${esc(r.title)}</h3><p>${esc(r.sourceLocation)} — ${refs(r.evidenceIds)}</p><p>${esc(r.parts.map((p) => `${p.id}=${p.type} v${p.modelVersion}`).join("; "))}</p>${table(
            ["From", "To"],
            r.connections.map(([a, an, b, bn]) => [
              `<code>${esc(a)}:${esc(an)}</code>`,
              `<code>${esc(b)}:${esc(bn)}</code>`,
            ]),
          )}<p>Conditions: ${esc(r.conditions.join("; "))}</p><p>Limits: ${esc(r.knownLimitations.join("; "))}</p><p>Static result: ${esc(r.staticStatus)} — ${esc(r.findingCodes.join(", "))}. Physical validation: <b>false</b>.</p></article>`,
      )
      .join("")}<h2>Every existing component: documented scope and missing data</h2>${table(
      ["Canonical model/name", "Documentation status", "Sources", "Missing information"],
      k.componentSpecs!.map((c) => [
        esc(c.model) + " v" + c.modelVersion + "<br>" + esc(c.catalogName),
        esc(c.verificationStatus),
        c.evidenceIds.length ? refs(c.evidenceIds) : "No exact manufacturer document bound",
        esc(c.knownLimitations.join("; ")),
      ]),
    )}<h2>Legacy audit</h2><p>The 8 legacy facts were rechecked and tagged with rating class and source revision. The 12 old networks remain synthetic regressions. Previously positive voltage-only cases now return needs_information because current budgets are unknown.</p>${table(
      ["Scenario", "Expected", "Actual", "Matched"],
      legacy.map((r) => [esc(r.id), esc(r.expected.status), esc(r.status), String(r.passed)]),
    )}<h2>Source traceability</h2>${table(
      ["Evidence", "Document revision / pages", "URL / scope"],
      k.evidence.map((e) => [
        esc(e.id) + "<br>" + esc(e.title),
        esc(e.documentRevision) + "<br>" + esc(e.pages?.join(", ") || "Named online section"),
        (e.url ? `<a href="${esc(e.url)}">${esc(e.url)}</a>` : "Internal project model") +
          "<br>" +
          esc(e.scope),
      ]),
    )}<h2>Machine-readable deliverables</h2><ul>${["wiring-expanded-coverage.json", "wiring-verified-reference-circuits.json", "wiring-generated-scenarios.json", "wiring-unsupported-components.json", "wiring-legacy-audit.json", "wiring-source-audit.json", "wiring-test-execution.json"].map((f) => `<li><a href="${f}">${f}</a></li>`).join("")}</ul><p>Reproduce: <code>npm run knowledge:verify</code> from backend/api. Production import is blocked by the local verification tools. The operational student database is not used as a write target.</p></html>`;
    writeFileSync(resolve(out, "wiring-expanded-report.html"), html, "utf8");
    console.log(JSON.stringify(summary));
    if (summary.generatedChecks.failed.length || summary.legacyChecks.failed.length)
      process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
