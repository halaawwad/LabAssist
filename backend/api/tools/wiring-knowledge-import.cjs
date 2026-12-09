// Imports are validation-only by default; arbitrary imported drafts are never auto-promoted.
const fs = require("node:fs"),
  path = require("node:path");
const { validate, apply } = require("./wiring-knowledge-seed.cjs");
(async () => {
  const file = process.argv[2];
  if (!file) throw Error("Use knowledge:import -- <json-file> [--apply-test]");
  const p = path.resolve(file);
  if (fs.statSync(p).size > 50 * 1024 * 1024) throw Error("Knowledge import exceeds 50 MB");
  const candidate = JSON.parse(fs.readFileSync(p, "utf8"));
  console.log(
    JSON.stringify({ mode: "validated-draft-not-independently-verified", ...validate(candidate) }),
  );
  if (!process.argv.includes("--apply-test")) return;
  require("./env.cjs");
  const u = new URL(process.env.TEST_DATABASE_URL || "");
  if (
    process.env.NODE_ENV === "production" ||
    !u.pathname.endsWith("_test") ||
    !["localhost", "127.0.0.1"].includes(u.hostname)
  )
    throw Error("Dedicated local test database required");
  const { Client } = require("pg");
  const db = new Client({ connectionString: u.toString() });
  await db.connect();
  try {
    console.log(JSON.stringify(await apply(db, candidate)));
  } finally {
    await db.end();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
