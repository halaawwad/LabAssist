import "../src/config/environment";
import { Database } from "../src/database/database.service";
import { loadKnowledge, assertLibraryRelease } from "../src/circuit-advisory/knowledge-store";
import {
  CIRCUIT_LIBRARY,
  composeRecipe,
  type CircuitRecipe,
} from "../src/circuit-advisory/composition";
import { analyzeCircuit, stable, type Model } from "../src/circuit-advisory/engine";
import { validateConditions } from "../src/circuit-advisory/conditions";
import { normalizeCircuitInput } from "../src/project-work/circuit-input";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { knowledgeChecksum } from "../src/circuit-advisory/knowledge-store";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
(async () => {
  const u = new URL(process.env.TEST_DATABASE_URL ?? "");
  if (
    process.env.NODE_ENV === "production" ||
    !["127.0.0.1", "localhost"].includes(u.hostname) ||
    !u.pathname.endsWith("_test")
  )
    throw Error("Isolated local test connection required");
  u.pathname = "/labassist_wiring_knowledge_test";
  process.env.DATABASE_URL = u.toString();
  const db = new Database();
  await db.$connect();
  try {
    const knowledge = await loadKnowledge(db);
    await assertLibraryRelease(db, CIRCUIT_LIBRARY, CIRCUIT_LIBRARY);
    const models = await db.$queryRaw<
      Model[]
    >`SELECT m.id,m.version,m.definition,COALESCE((SELECT jsonb_agg(jsonb_build_object('index',p.pin_index,'name',p.name,'kind',p.kind,'direction',p.direction,'connector',p.connector,'voltage',p.voltage) ORDER BY p.pin_index) FROM labassist_student.catalog_pins p WHERE p.model_id=m.id AND p.model_version=m.version),'[]'::jsonb) pins FROM labassist_student.catalog_models m WHERE m.sealed`;
    // Reuse the sealed SQL catalog snapshot for pure normalization; no synthetic model metadata.
    const canonicalReader = { $queryRaw: async () => models } as never;
    const canonicalRecords: any[] = [];
    const results: any[] = [],
      fingerprints = new Set<string>(),
      duplicates: string[] = [],
      distribution: Record<string, number> = { basic: 0, intermediate: 0, advanced: 0, complex: 0 },
      componentCoverage: Record<string, { configurations: number; publishedReferences: number }> =
        {};
    for (const m of models)
      componentCoverage[m.id] = {
        configurations: 0,
        publishedReferences: knowledge.referenceCircuits!.filter((r) =>
          r.parts.some((p) => p.type === m.id),
        ).length,
      };
    for (const r of CIRCUIT_LIBRARY.configurations as CircuitRecipe[]) {
      try {
        const c = composeRecipe(r, models);
        const data = await normalizeCircuitInput(
          canonicalReader,
          c.data as unknown as Record<string, unknown>,
        );
        const conditions = validateConditions(c.conditions, data);
        const analysis = analyzeCircuit(data, models, "en", {}, "", true, knowledge, conditions);
        const fingerprint = createHash("sha256")
          .update(
            stable({
              parts: data.parts.map(({ id, x, z, rot, ...p }) => p),
              edges: c.namedConnections.map(([a, an, b, bn]) => [
                data.parts.findIndex((p) => p.id === a),
                an,
                data.parts.findIndex((p) => p.id === b),
                bn,
              ]),
              conditions,
            }),
          )
          .digest("hex");
        if (fingerprints.has(fingerprint)) duplicates.push(r.id);
        fingerprints.add(fingerprint);
        const level =
          data.parts.length <= 4
            ? "basic"
            : data.parts.length <= 10
              ? "intermediate"
              : data.parts.length <= 20
                ? "advanced"
                : "complex";
        distribution[level]++;
        for (const id of new Set(data.parts.map((p) => p.type)))
          componentCoverage[id].configurations++;
        canonicalRecords.push({
          id: r.id,
          classification: "rule_derived",
          data,
          analysisConditions: conditions,
          prerequisites: r.assumptions,
          evidenceIds: r.evidenceIds,
          staticStatus: analysis.status,
          simulationVerified: false,
          physicallyTested: false,
        });
        results.push({
          id: r.id,
          classification: r.classification,
          canonicalNormalized: true,
          componentCount: data.parts.length,
          connections: data.wires.length,
          complexity: level,
          fingerprint,
          status: analysis.status,
          errorCodes: [
            ...new Set(analysis.findings.filter((f) => f.severity === "error").map((f) => f.code)),
          ],
          missingInformationCodes: [
            ...new Set(analysis.findings.filter((f) => f.severity !== "error").map((f) => f.code)),
          ],
          physicalValidation: false,
          simulationValidation: false,
        });
      } catch (e) {
        results.push({ id: r.id, canonicalNormalized: false, error: (e as Error).message });
      }
    }
    const output = {
      version: knowledge.version,
      libraryVersion: CIRCUIT_LIBRARY.version,
      database: "labassist_wiring_knowledge_test",
      publishedReferenceCircuits: knowledge.referenceCircuits!.length,
      ruleDerivedConfigurations: results.length,
      patterns: CIRCUIT_LIBRARY.patterns.length,
      distribution,
      uniqueFingerprints: fingerprints.size,
      duplicates,
      normalizationFailures: results.filter((r) => !r.canonicalNormalized),
      diagnosticIssues: results.filter((r) => r.errorCodes?.length),
      componentCoverage,
      verificationPolicy:
        "Canonical normalization and static diagnostics only. Rule-derived records are not published references, simulator-verified circuits or physical tests. Unknown parameters are retained as prerequisites.",
      results,
    };
    if (
      !output.normalizationFailures.length &&
      !duplicates.length &&
      !output.diagnosticIssues.length
    ) {
      const payload = {
        schemaVersion: 1,
        version: knowledge.version + "-canonical-library",
        knowledgeVersion: knowledge.version,
        classification: "rule_derived_static_checked_not_simulation",
        circuits: canonicalRecords,
      };
      const digest = knowledgeChecksum(payload);
      const rows = await db.$queryRaw<
        { checksum: string }[]
      >`SELECT checksum FROM labassist_student.wiring_knowledge_releases WHERE version=${payload.version}`;
      if (rows[0] && rows[0].checksum !== digest)
        throw Error("Canonical library changed; create a new immutable version");
      if (!rows[0])
        await db.$executeRaw`INSERT INTO labassist_student.wiring_knowledge_releases(version,checksum,payload) VALUES(${payload.version},${digest},${JSON.stringify(payload)}::jsonb)`;
      writeFileSync(
        resolve(
          __dirname,
          "../src/circuit-advisory/data/wiring-circuit-library.canonical.v6.json.gz",
        ),
        gzipSync(Buffer.from(JSON.stringify(payload)), { level: 9 }),
      );
    }
    writeFileSync(
      resolve(__dirname, "../../../docs/acceptance/wiring-library-verification.json"),
      JSON.stringify(output, null, 2) + "\n",
    );
    console.log(
      JSON.stringify({
        ...output,
        results: undefined,
        componentCoverage: undefined,
        diagnosticIssues: output.diagnosticIssues.slice(0, 6),
      }),
    );
    if (output.normalizationFailures.length || duplicates.length) process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
