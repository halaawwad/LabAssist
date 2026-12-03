// Portable development data only. No credentials, sessions or reset links.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  cp = require("node:child_process");
const { Client } = require("pg");
if (require.main === module) require("./env.cjs");
const root = path.resolve(__dirname, "../../.."),
  directory = path.resolve(__dirname, "../shared-data");
const snapshots = fs
  .readdirSync(directory)
  .filter((name) => /^\d{14}_project_workspace\.json$/.test(name))
  .sort();
const exporting = process.argv[2] === "export-docker";
const version =
  process.env.SHARED_DATA_VERSION ||
  new Date()
    .toISOString()
    .replace(/[-:TZ.]/g, "")
    .slice(0, 14);
if (!/^\d{14}$/.test(version)) throw Error("SHARED_DATA_VERSION must contain 14 timestamp digits.");
const datasetPath = process.env.SHARED_DATA_FILE
  ? path.resolve(process.env.SHARED_DATA_FILE)
  : path.join(
      directory,
      exporting
        ? version + "_project_workspace.json"
        : snapshots.at(-1) || "20261202000000_project_workspace.json",
    );
const tables = [
  "academic_terms",
  "term_workshop_capacity",
  "accounts",
  "student_enrollments",
  "projects",
  "project_supervisors",
  "project_students",
  "catalog_categories",
  "catalog_models",
  "catalog_pins",
  "catalog_parts",
  "catalog_part_variants",
  "market_sellers",
  "resale_sources",
  "market_offers",
  "market_offer_history",
  "market_price_observations",
  "shop_price_checks",
  "shop_price_feeds",
  "shop_price_mappings",
  "shop_price_outcomes",
  "conversations",
  "conversation_members",
  "project_budgets",
  "project_bom_items",
  "project_tasks",
  "project_issues",
  "project_work_events",
  "project_expenses",
  "project_expense_lines",
  "reporting_periods",
  "report_documents",
  "report_versions",
  "report_submissions",
  "report_feedback",
];
const accountFields = [
  "id",
  "seed_key",
  "role",
  "full_name",
  "university_number",
  "email",
  "account_supervisor_id",
  "status",
  "created_at",
  "updated_at",
  "created_by",
  "employee_number",
];
const quote = (s) => '"' + s.replaceAll('"', '""') + '"';
const stable = (v) =>
  Array.isArray(v)
    ? v.map(stable)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, stable(v[k])]),
        )
      : v;
const hash = (v) =>
  crypto
    .createHash("sha256")
    .update(JSON.stringify(stable(v)))
    .digest("hex");
function publicRow(table, row) {
  if (table === "accounts")
    return Object.fromEntries(
      accountFields
        .filter((k) => k in row)
        .map((k) => [
          k,
          k === "status" ? (row.status === "DISABLED" ? "DISABLED" : "PENDING_ACTIVATION") : row[k],
        ]),
    );
  const copy = { ...row };
  if (table === "project_expense_lines") delete copy.total;
  for (const key of ["cover_file_id", "receipt_file_id", "imported_file_id"]) if (key in copy) copy[key] = null;
  return copy;
}
function comparable(table, row) {
  const copy = publicRow(table, row);
  delete copy.updated_at;
  if (table === "accounts") delete copy.status;
  return copy;
}
function assertDataset(data) {
  if (
    data.formatVersion !== 1 ||
    !Array.isArray(data.tables) ||
    data.tables.some(
      (t) =>
        !tables.includes(t.name) || !Array.isArray(t.rows) || !Array.isArray(t.pk) || !t.pk.length,
    ) ||
    new Set(data.tables.map((t) => t.name)).size !== data.tables.length
  )
    throw Error("Invalid shared dataset structure.");
  for (const table of data.tables) {
    const seen = new Set();
    for (const row of table.rows) {
      if (table.pk.some((k) => row[k] === null || row[k] === undefined))
        throw Error("Missing primary key in " + table.name);
      const key = JSON.stringify(table.pk.map((k) => row[k]));
      if (seen.has(key)) throw Error("Duplicate shared identity in " + table.name);
      seen.add(key);
      if (hash(publicRow(table.name, row)) !== hash(row))
        throw Error("Private or unsupported account/file fields in shared dataset.");
    }
  }
  if (data.digest !== hash(data.tables)) throw Error("Shared dataset integrity check failed.");
}
async function exported(query) {
  const result = [];
  for (const table of tables) {
    const pk = (
      await query(
        `SELECT a.attname AS column FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=ANY(i.indkey) WHERE i.indrelid='labassist_student.${table}'::regclass AND i.indisprimary ORDER BY array_position(i.indkey,a.attnum)`,
      )
    ).rows.map((r) => r.column);
    const filter =
      table === "conversations"
        ? " WHERE kind='PROJECT'"
        : table === "conversation_members"
          ? " WHERE conversation_id IN(SELECT id FROM labassist_student.conversations WHERE kind='PROJECT')"
          : "";
    const rows = (
      await query(`SELECT to_jsonb(t) AS row FROM labassist_student.${quote(table)} t${filter}`)
    ).rows.map((r) => publicRow(table, r.row));
    if (table === "accounts")
      rows.sort(
        (a, b) =>
          ({ DEPARTMENT_HEAD: 0, SUPERVISOR: 1, WORKSHOP_MANAGER: 2, STUDENT: 3 })[a.role] -
            { DEPARTMENT_HEAD: 0, SUPERVISOR: 1, WORKSHOP_MANAGER: 2, STUDENT: 3 }[b.role] ||
          String(a.id).localeCompare(String(b.id)),
      );
    else
      rows.sort((a, b) =>
        JSON.stringify(pk.map((k) => a[k])).localeCompare(JSON.stringify(pk.map((k) => b[k]))),
      );
    result.push({ name: table, pk, rows });
  }
  const data = {
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    tables: result,
    digest: hash(result),
  };
  assertDataset(data);
  if (
    path.dirname(datasetPath) !== directory ||
    !/^\d{14}_project_workspace\.json$/.test(path.basename(datasetPath))
  )
    throw Error("Export must stay in the versioned shared-data directory.");
  if (fs.existsSync(datasetPath)) {
    const previous = JSON.parse(fs.readFileSync(datasetPath, "utf8"));
    if (previous.digest !== data.digest)
      throw Error("Existing snapshot is immutable. Export a new SHARED_DATA_VERSION.");
  } else {
    fs.writeFileSync(datasetPath, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
    const jsonName = path.basename(datasetPath);
    fs.writeFileSync(
      datasetPath.replace(/\.json$/, ".cjs"),
      `const {apply}=require('../tools/shared-data.cjs');\nconst data=require('./${jsonName}');\nexports.apply=async client=>{if(process.env.SHARED_PROJECT_DATA!=="true"||process.env.NODE_ENV==="production"){const error=Error("Enable SHARED_PROJECT_DATA only for development data.");error.code="SHARED_DATA_PENDING";throw error;}await apply(client,data,true,true);};\n`,
      { flag: "wx" },
    );
  }
  console.log(
    JSON.stringify({
      dataset: path.relative(root, datasetPath),
      digest: data.digest,
      counts: result.map((t) => ({ table: t.name, rows: t.rows.length })),
    }),
  );
}
async function apply(client, data, commit, managedTransaction = false) {
  assertDataset(data);
  if (!managedTransaction) await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock(202612021)");
    await client.query("CREATE SCHEMA IF NOT EXISTS labassist_shared");
    await client.query(
      "CREATE TABLE IF NOT EXISTS labassist_shared.records(table_name text NOT NULL,record_key jsonb NOT NULL,source_hash text NOT NULL,local_hash text NOT NULL,source_row jsonb,PRIMARY KEY(table_name,record_key))",
    );
    await client.query(
      "ALTER TABLE labassist_shared.records ADD COLUMN IF NOT EXISTS source_row jsonb",
    );
    const counts = { inserted: 0, updated: 0, unchanged: 0 };
    // Fixture restoration preserves original states/history. User triggers are
    // transactionally suspended on this explicit allowlist in local demo/test DBs;
    // internal FK/check constraints remain enforced and allocation is revalidated.
    const disabled = await client.query(
      "SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='labassist_student' AND NOT t.tgisinternal AND t.tgenabled<>'O' AND c.relname=ANY($1::text[])",
      [data.tables.map((t) => t.name)],
    );
    if (disabled.rowCount)
      throw Error("Review existing disabled application triggers before shared-data restoration.");
    for (const table of data.tables)
      await client.query(`ALTER TABLE labassist_student.${quote(table.name)} DISABLE TRIGGER USER`);
    for (const table of data.tables) {
      const actualPk = (
        await client.query(
          `SELECT a.attname AS column FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=ANY(i.indkey) WHERE i.indrelid='labassist_student.${table.name}'::regclass AND i.indisprimary ORDER BY array_position(i.indkey,a.attnum)`,
        )
      ).rows.map((r) => r.column);
      if (JSON.stringify(table.pk) !== JSON.stringify(actualPk))
        throw Error("Primary key mismatch; apply project migrations first: " + table.name);
      const columns = new Set(
        (
          await client.query(
            "SELECT column_name FROM information_schema.columns WHERE table_schema='labassist_student' AND table_name=$1",
            [table.name],
          )
        ).rows.map((r) => r.column_name),
      );
      for (const row of table.rows) {
        const keys = Object.keys(row);
        if (keys.some((k) => !columns.has(k)))
          throw Error("Apply missing migrations before importing " + table.name);
        const key = Object.fromEntries(table.pk.map((k) => [k, row[k]])),
          params = table.pk.map((k) => row[k]),
          where = table.pk.map((k, i) => `${quote(k)}=$${i + 1}`).join(" AND ");
        const current = (
          await client.query(
            `SELECT to_jsonb(t) AS row FROM labassist_student.${quote(table.name)} t WHERE ${where}`,
            params,
          )
        ).rows[0]?.row;
        const sourceHash = hash(row),
          localHash = current ? hash(comparable(table.name, current)) : null;
        const ledger = (
          await client.query(
            "SELECT source_hash,local_hash,source_row FROM labassist_shared.records WHERE table_name=$1 AND record_key=$2::jsonb",
            [table.name, JSON.stringify(key)],
          )
        ).rows[0];
        if (ledger?.source_hash === sourceHash) {
          counts.unchanged++;
          continue;
        }
        if (
          current &&
          !(ledger
            ? ledger.local_hash === localHash
            : hash(comparable(table.name, row)) ===
              hash(
                comparable(
                  table.name,
                  Object.fromEntries(Object.keys(row).map((k) => [k, current[k]])),
                ),
              ))
        )
          throw Error(
            `Shared data conflict in ${table.name} (${JSON.stringify(key)}). Existing work was preserved; reconcile before applying.`,
          );
        if (current && ledger?.source_row) {
          for (const key of Object.keys(row))
            if (
              !(key in ledger.source_row) &&
              current[key] !== null &&
              current[key] !== undefined &&
              hash(current[key]) !== hash(row[key])
            )
              throw Error(
                "New shared field conflicts with local data in " + table.name + "." + key,
              );
        }
        if (!current) {
          const names = keys.map(quote).join(",");
          await client.query(
            `INSERT INTO labassist_student.${quote(table.name)} (${names}) OVERRIDING SYSTEM VALUE SELECT ${names} FROM jsonb_populate_record(NULL::labassist_student.${quote(table.name)},$1::jsonb)`,
            [JSON.stringify(row)],
          );
          counts.inserted++;
        } else if (ledger) {
          const mutable = keys.filter(
            (k) => !table.pk.includes(k) && !(table.name === "accounts" && k === "status"),
          );
          const names = mutable.map(quote).join(",");
          await client.query(
            `UPDATE labassist_student.${quote(table.name)} t SET (${names})=(SELECT ${names} FROM jsonb_populate_record(NULL::labassist_student.${quote(table.name)},$1::jsonb)) FROM jsonb_populate_record(NULL::labassist_student.${quote(table.name)},$1::jsonb) incoming WHERE ${table.pk.map((k) => `t.${quote(k)}=incoming.${quote(k)}`).join(" AND ")}`,
            [JSON.stringify(row)],
          );
          counts.updated++;
        } else counts.unchanged++;
        const saved = (
          await client.query(
            `SELECT to_jsonb(t) AS row FROM labassist_student.${quote(table.name)} t WHERE ${where}`,
            params,
          )
        ).rows[0].row;
        await client.query(
          "INSERT INTO labassist_shared.records(table_name,record_key,source_hash,local_hash,source_row) VALUES($1,$2::jsonb,$3,$4,$5::jsonb) ON CONFLICT(table_name,record_key) DO UPDATE SET source_hash=excluded.source_hash,local_hash=excluded.local_hash,source_row=excluded.source_row",
          [
            table.name,
            JSON.stringify(key),
            sourceHash,
            hash(comparable(table.name, saved)),
            JSON.stringify(row),
          ],
        );
      }
    }
    for (const table of data.tables)
      await client.query(`ALTER TABLE labassist_student.${quote(table.name)} ENABLE TRIGGER USER`);
    await client.query(
      "UPDATE labassist_student.term_workshop_capacity SET team_capacity=team_capacity",
    );
    await client.query("SET CONSTRAINTS ALL IMMEDIATE");
    if (commit)
      for (const table of data.tables) {
        if (table.pk.length !== 1 || table.pk[0] !== "id") continue;
        const serial = (
          await client.query("SELECT pg_get_serial_sequence($1,'id') AS name", [
            "labassist_student." + table.name,
          ])
        ).rows[0].name;
        if (serial) {
          const last = (
            await client.query(
              `SELECT last_value::text AS value FROM ${serial.split(".").map(quote).join(".")}`,
            )
          ).rows[0].value;
          const maximum = (
            await client.query(
              `SELECT COALESCE(max(id),0)::text AS value FROM labassist_student.${quote(table.name)}`,
            )
          ).rows[0].value;
          await client.query("SELECT setval($1::regclass,GREATEST($2::bigint,$3::bigint,1),true)", [
            serial,
            last,
            maximum,
          ]);
        }
      }
    if (!managedTransaction) await client.query(commit ? "COMMIT" : "ROLLBACK");
    return { ...counts, applied: commit };
  } catch (error) {
    if (!managedTransaction) await client.query("ROLLBACK");
    throw error;
  }
}
async function main() {
  const mode = process.argv[2];
  if (mode === "export-docker") {
    const container =
        process.env.SHARED_SOURCE_CONTAINER ||
        `${process.env.COMPOSE_PROJECT_NAME || "labassist-auth-sprint1"}-postgres-1`,
      database =
        process.env.SHARED_SOURCE_DATABASE ||
        process.env.POSTGRES_DB ||
        "labassist_sprint1_preview_mwib0cng";
    if (!/^labassist[-_a-z0-9]+$/.test(container) || !/^labassist_[a-z0-9_]+$/.test(database))
      throw Error("Explicit LabAssist source required.");
    const docker =
      process.env.DOCKER_BIN ||
      (process.platform === "win32"
        ? "C:/Program Files/Docker/Docker/resources/bin/docker.exe"
        : "docker");
    await exported(async (sql) => ({
      rows: JSON.parse(
        cp.execFileSync(
          docker,
          [
            "exec",
            container,
            "psql",
            "-U",
            process.env.POSTGRES_USER || "labassist_owner",
            "-d",
            database,
            "-Atc",
            `SELECT COALESCE(jsonb_agg(q),'[]') FROM (${sql}) q`,
          ],
          { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
        ),
      ),
    }));
    return;
  }
  if (!["check", "apply"].includes(mode)) throw Error("Use export-docker, check or apply.");
  const url = new URL(process.env.DATABASE_URL || "");
  if (
    process.env.NODE_ENV === "production" ||
    !["127.0.0.1", "localhost", "postgres"].includes(url.hostname) ||
    !/^\/labassist_[a-z0-9_]*(?:_test|_demo|_share|_shared)$/.test(url.pathname)
  )
    throw Error(
      "Shared fixture import requires an explicit local LabAssist test/demo/share database; operational databases are excluded.",
    );
  const client = new Client({ connectionString: url.toString() });
  await client.connect();
  try {
    console.log(
      JSON.stringify(
        await apply(client, JSON.parse(fs.readFileSync(datasetPath, "utf8")), mode === "apply"),
      ),
    );
  } finally {
    await client.end();
  }
}
if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
module.exports = { apply, assertDataset, hash, publicRow, comparable };
