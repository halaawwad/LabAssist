require("./env.cjs");
const { Client } = require("pg"),
  fs = require("node:fs"),
  path = require("node:path"),
  cp = require("node:child_process");
const { applySharedDataUpdates } = require("./shared-data-updates.cjs");
(async () => {
  const api = path.resolve(__dirname, ".."),
    connection = new URL(process.env.DATABASE_URL),
    name = decodeURIComponent(connection.pathname.slice(1)) + "_demo";
  if (!/^[a-z][a-z0-9_]{1,55}_demo$/.test(name) || process.env.NODE_ENV === "production")
    throw Error("Explicit local development demo database required");
  connection.pathname = "/postgres";
  const admin = new Client({ connectionString: connection.toString() });
  await admin.connect();
  try {
    if ((await admin.query("SELECT 1 FROM pg_database WHERE datname=$1", [name])).rowCount)
      throw Error("Demo database already exists. Existing data was preserved.");
    await admin.query('CREATE DATABASE "' + name + '"');
  } finally {
    await admin.end();
  }
  connection.pathname = "/" + name;
  const env = { ...process.env, DATABASE_URL: connection.toString() },
    run = (args) => cp.execFileSync(process.execPath, args, { cwd: api, env, stdio: "inherit" }),
    cli = path.join(api, "node_modules/prisma/build/index.js");
  run(["tools/baseline.cjs"]);
  run([cli, "migrate", "resolve", "--applied", "00000000000000_baseline"]);
  run([cli, "migrate", "deploy"]);
  const db = new Client({ connectionString: connection.toString() });
  await db.connect();
  try {
    process.env.SHARED_PROJECT_DATA = "true";
    await applySharedDataUpdates(db, path.join(api, "shared-data"));
  } finally {
    await db.end();
  }
  console.log(
    "Created " +
      name +
      " using the same versioned 25-current/15-previous development dataset. Existing databases were not changed.",
  );
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
