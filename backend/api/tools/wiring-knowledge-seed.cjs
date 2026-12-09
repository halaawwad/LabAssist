// Authoritative knowledge only. No accounts, circuits, messages or credentials are seeded.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const seed = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, "../src/circuit-advisory/data/wiring-knowledge.v6.json"),
    "utf8",
  ),
);
const libraryPath = path.join(
  __dirname,
  "../src/circuit-advisory/data/wiring-circuit-library.v6.json",
);
const libraryBody = Buffer.from(fs.readFileSync(libraryPath, "utf8").replace(/\r\n/g, "\n"));
const library = JSON.parse(libraryBody);
function validateLibrary(data = library) {
  if (
    data.schemaVersion !== 1 ||
    data.version !== seed.libraryManifest.version ||
    data.knowledgeVersion !== seed.version ||
    !Array.isArray(data.patterns) ||
    !Array.isArray(data.configurations) ||
    data.simulationVerifiedCircuits.length ||
    data.physicallyTestedCircuits.length
  )
    throw Error("Unsupported or falsely attested circuit library");
  if (
    crypto.createHash("sha256").update(libraryBody).digest("hex") !==
    seed.libraryManifest.contentSha256
  )
    throw Error("Library file checksum mismatch");
  const ids = new Set(),
    semantic = new Set(),
    patterns = new Set(data.patterns.map((p) => p.id)),
    evidence = new Set(seed.evidence.map((e) => e.id));
  for (const r of data.configurations) {
    const key = JSON.stringify([r.controller, [...r.features].sort(), r.secondHub ?? null]);
    if (
      ids.has(r.id) ||
      semantic.has(key) ||
      r.classification !== "rule_derived" ||
      r.simulationVerified ||
      r.physicallyTested ||
      !r.assumptions.length ||
      r.features.some((f) => !patterns.has(f)) ||
      r.evidenceIds.some((e) => !evidence.has(e))
    )
      throw Error("Duplicate or unsupported circuit composition");
    ids.add(r.id);
    semantic.add(key);
  }
  return { configurations: ids.size, patterns: patterns.size, semanticDuplicates: 0 };
}
const canonical = JSON.parse(
  require("node:zlib").gunzipSync(
    fs.readFileSync(
      path.join(
        __dirname,
        "../src/circuit-advisory/data/wiring-circuit-library.canonical.v6.json.gz",
      ),
    ),
    { maxOutputLength: 50 * 1024 * 1024 },
  ),
);
const ordered = (v) =>
  Array.isArray(v)
    ? v.map(ordered)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.entries(v)
            .sort(([a], [b]) => a.localeCompare(b, "en"))
            .map(([k, x]) => [k, ordered(x)]),
        )
      : v;
const checksum = (v) =>
  crypto
    .createHash("sha256")
    .update(JSON.stringify(ordered(v)))
    .digest("hex");
function validate(data) {
  if (
    !data ||
    typeof data !== "object" ||
    data.schemaVersion !== 2 ||
    typeof data.version !== "string" ||
    !/^wiring-knowledge-[a-zA-Z0-9.-]+$/.test(data.version)
  )
    throw Error("Unsupported knowledge schema/release");
  for (const field of [
    "evidence",
    "facts",
    "profiles",
    "rules",
    "cases",
    "componentSpecs",
    "pinSpecifications",
    "referenceCircuits",
  ])
    if (!Array.isArray(data[field]) || !data[field].length)
      throw Error("Empty knowledge collection: " + field);
  const unique = (rows, key, label) => {
    const seen = new Set();
    for (const r of rows) {
      const k = key(r);
      if (!k || seen.has(k)) throw Error("Duplicate or missing " + label + ": " + k);
      seen.add(k);
    }
    return seen;
  };
  const ids = unique(data.evidence, (e) => e.id, "source ID");
  unique(data.facts, (f) => f.id, "fact ID");
  unique(data.cases, (c) => c.id, "scenario ID");
  unique(data.referenceCircuits, (c) => c.id, "reference ID");
  const refs = (row) => {
    if (!row.evidenceIds?.length || row.evidenceIds.some((id) => !ids.has(id)))
      throw Error("Missing source: " + row.id);
  };
  for (const e of data.evidence) {
    if (!e.documentRevision || !e.verificationStatus)
      throw Error("Unversioned verification: " + e.id);
    if (e.authority === "manufacturer") {
      const u = new URL(e.url);
      if (u.protocol !== "https:" || ["localhost", "127.0.0.1"].includes(u.hostname))
        throw Error("Invalid manufacturer URL");
      if (
        /\.pdf(?:$|[?#])/i.test(u.pathname) &&
        (!e.pages?.length || !e.pages.every((p) => Number.isInteger(p) && p > 0))
      )
        throw Error("Missing PDF pages: " + e.id);
    }
  }
  const factSignatures = new Set();
  for (const f of data.facts) {
    refs(f);
    if (
      f.verificationStatus !== "source_checked" ||
      !["nominal", "recommended", "absolute_maximum", "pinout_limit", "capability"].includes(
        f.ratingKind,
      ) ||
      !f.conditions?.length ||
      !f.sourceReferences?.length
    )
      throw Error("Unverified or unconditioned fact: " + f.id);
    for (const key of ["min", "max", "value"])
      if (f[key] !== undefined && (typeof f[key] !== "number" || !Number.isFinite(f[key])))
        throw Error("Nonfinite fact: " + f.id);
    if (f.min !== undefined && f.max !== undefined && f.min > f.max)
      throw Error("Inverted fact range");
    for (const r of f.sourceReferences) {
      const e = data.evidence.find((e) => e.id === r.evidenceId);
      if (!e || !f.evidenceIds.includes(e.id) || r.documentRevision !== e.documentRevision)
        throw Error("Fact revision mismatch: " + f.id);
      if (
        !Array.isArray(r.pages) ||
        r.pages.some((page) => !Number.isInteger(page) || page < 1 || !e.pages.includes(page)) ||
        (/\.pdf(?:$|[?#])/i.test(e.url || "") && !r.pages.length)
      )
        throw Error("Missing or inconsistent fact page reference: " + f.id);
    }
    const signature = checksum({
      model: f.model,
      version: f.modelVersion,
      quantity: f.quantity,
      kind: f.ratingKind,
      pins: [...f.pins].sort(),
      capability: f.capability,
      mapping: f.mapping,
      conditions: f.conditions,
    });
    if (factSignatures.has(signature)) throw Error("Duplicate fact semantics: " + f.id);
    factSignatures.add(signature);
  }
  for (const r of data.rules) refs(r);
  for (const c of [...data.cases, ...data.referenceCircuits]) {
    refs(c);
    const parts = new Set(c.parts.map((p) => p.id));
    if (parts.size !== c.parts.length) throw Error("Duplicate circuit part");
    for (const edge of c.connections)
      if (edge.length !== 4 || !parts.has(edge[0]) || !parts.has(edge[2]))
        throw Error("Unknown case endpoint");
  }
  for (const c of data.referenceCircuits)
    if (
      c.verificationStatus !== "source_checked_wiring_only" ||
      c.physicalValidation !== false ||
      !c.sourceLocation ||
      !c.conditions?.length
    )
      throw Error("Unattested reference classification");
  unique(data.componentSpecs, (c) => c.model + ":" + c.modelVersion, "component revision");
  unique(
    data.pinSpecifications,
    (p) => p.model + ":" + p.modelVersion + ":" + p.pinIndex,
    "canonical pin",
  );
  for (const pin of data.pinSpecifications)
    if (
      pin.verificationStatus === "source_checked_capabilities" &&
      (!pin.capabilities.length ||
        !pin.evidenceIds.length ||
        pin.evidenceIds.some((id) => !ids.has(id)))
    )
      throw Error("Unbacked pin capability");
  return {
    sources: data.evidence.length,
    facts: data.facts.length,
    components: data.componentSpecs.length,
    pins: data.pinSpecifications.length,
    references: data.referenceCircuits.length,
    syntheticRegressions: data.cases.length,
  };
}

async function apply(client, data = seed) {
  validate(data);
  if (process.env.NODE_ENV === "production")
    throw Error("Production knowledge import is disabled in this local-verification tool");
  if (checksum(data) !== checksum(seed))
    throw Error("Imported draft is not the shipped reviewed release; review and version it first");
  const database = (await client.query("SELECT current_database() AS db")).rows[0]?.db;
  const host = client.connectionParameters?.host;
  if (
    typeof database !== "string" ||
    !database.endsWith("_test") ||
    (host && !["localhost", "127.0.0.1", "postgres"].includes(host))
  )
    throw Error("Isolated local test database required for wiring knowledge writes");
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('labassist-wiring-knowledge-seed'))");
    // Catalogs can be empty during initial bootstrap. knowledge:check validates every endpoint against the installed catalog after import.
    const digest = checksum(data),
      row = (
        await client.query(
          "SELECT checksum FROM labassist_student.wiring_knowledge_releases WHERE version=$1",
          [data.version],
        )
      ).rows[0];
    if (row && row.checksum !== digest)
      throw Error("Existing knowledge version differs; publish a new reviewed version");
    if (!row)
      await client.query(
        "INSERT INTO labassist_student.wiring_knowledge_releases(version,checksum,payload) VALUES($1,$2,$3::jsonb)",
        [data.version, digest, JSON.stringify(data)],
      );
    validateLibrary();
    const libraryDigest = checksum(library);
    const existingLibrary = (
      await client.query(
        "SELECT checksum FROM labassist_student.wiring_knowledge_releases WHERE version=$1",
        [library.version],
      )
    ).rows[0];
    if (existingLibrary && existingLibrary.checksum !== libraryDigest)
      throw Error("Existing library differs; publish a new reviewed version");
    if (!existingLibrary)
      await client.query(
        "INSERT INTO labassist_student.wiring_knowledge_releases(version,checksum,payload) VALUES($1,$2,$3::jsonb)",
        [library.version, libraryDigest, JSON.stringify(library)],
      );
    if (
      canonical.version !== seed.version + "-canonical-library" ||
      canonical.knowledgeVersion !== seed.version ||
      canonical.circuits.length !== library.configurations.length ||
      canonical.circuits.some(
        (c) => c.classification !== "rule_derived" || c.physicallyTested || c.simulationVerified,
      )
    )
      throw Error("Invalid canonical circuit library");
    const canonicalDigest = checksum(canonical);
    const canonicalRow = (
      await client.query(
        "SELECT checksum FROM labassist_student.wiring_knowledge_releases WHERE version=$1",
        [canonical.version],
      )
    ).rows[0];
    if (canonicalRow && canonicalRow.checksum !== canonicalDigest)
      throw Error("Canonical library differs; immutable version cannot be changed");
    if (!canonicalRow)
      await client.query(
        "INSERT INTO labassist_student.wiring_knowledge_releases(version,checksum,payload) VALUES($1,$2,$3::jsonb)",
        [canonical.version, canonicalDigest, JSON.stringify(canonical)],
      );
    await client.query("COMMIT");
    return {
      version: data.version,
      checksum: digest,
      inserted: !row,
      facts: seed.facts.length,
      cases: seed.cases.length,
      libraryVersion: library.version,
      libraryInserted: !existingLibrary,
      configurations: library.configurations.length,
      canonicalVersion: canonical.version,
      canonicalInserted: !canonicalRow,
    };
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  }
}
if (require.main === module) {
  require("./env.cjs");
  const { Client } = require("pg");
  (async () => {
    const url = new URL(process.env.TEST_DATABASE_URL || "");
    url.pathname = "/labassist_wiring_knowledge_test";
    if (
      process.env.NODE_ENV === "production" ||
      !["localhost", "127.0.0.1", "postgres"].includes(url.hostname)
    )
      throw Error("Explicit local database required");
    const c = new Client({ connectionString: url.toString() });
    await c.connect();
    try {
      console.log(JSON.stringify(await apply(c)));
    } finally {
      await c.end();
    }
  })().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
module.exports = { apply, validate, seed, checksum, library, validateLibrary };
