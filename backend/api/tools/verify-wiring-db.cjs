// Reproducible local verification. Original catalog is read in a READ ONLY transaction.
require("./env.cjs");
const { Client } = require("pg"),
  cp = require("node:child_process"),
  fs = require("node:fs"),
  path = require("node:path");
(async () => {
  if (!process.argv.includes("--apply-test"))
    throw Error("Use --apply-test to create/update the isolated verification database");
  if (process.env.NODE_ENV === "production") throw Error("Production is not allowed");
  const sourceUrl = new URL(process.env.DATABASE_URL || ""),
    adminUrl = new URL(process.env.TEST_DATABASE_URL || "");
  if (
    !["localhost", "127.0.0.1"].includes(sourceUrl.hostname) ||
    !["localhost", "127.0.0.1"].includes(adminUrl.hostname) ||
    !adminUrl.pathname.endsWith("_test")
  )
    throw Error("Explicit local source and dedicated test connection required");
  const name = "labassist_wiring_knowledge_test";
  const targetUrl = new URL(adminUrl);
  targetUrl.pathname = "/" + name;
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    if (!(await admin.query("SELECT 1 FROM pg_database WHERE datname=$1", [name])).rowCount)
      await admin.query('CREATE DATABASE "labassist_wiring_knowledge_test"');
  } finally {
    await admin.end();
  }
  const env = {
    ...process.env,
    NODE_ENV: "test",
    DATABASE_URL: targetUrl.toString(),
    TEST_DATABASE_URL: targetUrl.toString(),
  };
  cp.execFileSync(process.execPath, [path.join(__dirname, "prepare.cjs")], {
    cwd: path.resolve(__dirname, ".."),
    env,
    stdio: "inherit",
  });
  const src = new Client({ connectionString: sourceUrl.toString() }),
    dest = new Client({ connectionString: targetUrl.toString() });
  await src.connect();
  await dest.connect();
  try {
    await src.query("BEGIN READ ONLY");
    const models = (
        await src.query(
          "SELECT id,version,name,definition,render_units,physical_dimensions_mm FROM labassist_student.catalog_models WHERE sealed ORDER BY id,version",
        )
      ).rows,
      pins = (
        await src.query(
          "SELECT * FROM labassist_student.catalog_pins ORDER BY model_id,model_version,pin_index",
        )
      ).rows;
    await src.query("ROLLBACK");
    await dest.query("BEGIN");
    for (const m of models) {
      const found = (
        await dest.query(
          "SELECT id,definition FROM labassist_student.catalog_models WHERE id=$1 AND version=$2",
          [m.id, m.version],
        )
      ).rows[0];
      if (found) {
        if (JSON.stringify(found.definition) !== JSON.stringify(m.definition))
          throw Error("Isolated catalog revision mismatch; no reset was performed");
        continue;
      }
      await dest.query(
        "INSERT INTO labassist_student.catalog_models(id,version,name,definition,render_units,physical_dimensions_mm,sealed) VALUES($1,$2,$3,$4::jsonb,$5,$6::jsonb,false)",
        [
          m.id,
          m.version,
          m.name,
          JSON.stringify(m.definition),
          m.render_units,
          m.physical_dimensions_mm == null ? null : JSON.stringify(m.physical_dimensions_mm),
        ],
      );
      for (const p of pins.filter((p) => p.model_id === m.id && p.model_version === m.version))
        await dest.query(
          "INSERT INTO labassist_student.catalog_pins(model_id,model_version,pin_index,name,kind,direction,connector,voltage,physical_number,functions) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
          [
            p.model_id,
            p.model_version,
            p.pin_index,
            p.name,
            p.kind,
            p.direction,
            p.connector,
            p.voltage,
            p.physical_number,
            p.functions,
          ],
        );
      await dest.query(
        "UPDATE labassist_student.catalog_models SET sealed=true WHERE id=$1 AND version=$2",
        [m.id, m.version],
      );
    }
    await dest.query("COMMIT");
    console.log(
      JSON.stringify({
        isolatedDatabase: name,
        copiedCatalogModels: models.length,
        copiedPins: pins.length,
        studentRecordsCopied: 0,
      }),
    );
  } catch (e) {
    await dest.query("ROLLBACK");
    throw e;
  } finally {
    await src.end();
    await dest.end();
  }
  const run = (args) =>
    cp.execFileSync(process.execPath, args, {
      cwd: path.resolve(__dirname, ".."),
      env,
      stdio: "inherit",
    });
  run([
    path.join(__dirname, "test.cjs"),
    "--config",
    "jest.circuit-advisory.config.cjs",
    "--json",
    "--outputFile=coverage/wiring-expanded-test-results.json",
  ]);
  run([
    path.join(__dirname, "test.cjs"),
    "--config",
    "jest.sprint7.config.cjs",
    "--json",
    "--outputFile=coverage/wiring-circuit-permissions-results.json",
  ]);
  run([
    "--test",
    "--test-reporter=junit",
    "--test-reporter-destination=coverage/wiring-import-results.xml",
    "test/tools/wiring-knowledge.test.cjs",
  ]);
  run(["node_modules/tsx/dist/cli.mjs", path.join(__dirname, "verify-wiring-library.ts")]);
  run([
    "node_modules/tsx/dist/cli.mjs",
    path.join(__dirname, "wiring-knowledge-report.ts"),
    "--test-db",
  ]);
  console.log(
    "Isolated wiring verification completed. Original student tables were never written.",
  );
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
