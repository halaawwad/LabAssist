require("./env.cjs");
const { Client } = require("pg"),
  fs = require("fs"),
  cp = require("child_process");
(async () => {
  if (!process.env.TEST_DATABASE_URL?.includes("_test"))
    throw Error("Dedicated TEST_DATABASE_URL required");
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.NODE_ENV = "test";
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  const found = await c.query("SELECT to_regnamespace('labassist_student') n");
  if (!found.rows[0].n) {
    await c.query(
      fs.readFileSync("prisma/migrations/00000000000000_baseline/migration.sql", "utf8"),
    );
    await c.end();
    cp.execFileSync(
      process.execPath,
      [
        "node_modules/prisma/build/index.js",
        "migrate",
        "resolve",
        "--applied",
        "00000000000000_baseline",
      ],
      { stdio: "inherit" },
    );
  } else await c.end();
  cp.execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
    stdio: "inherit",
  });
  const knowledgeClient = new Client({ connectionString: process.env.DATABASE_URL });
  await knowledgeClient.connect();
  try {
    await require("./wiring-knowledge-seed.cjs").apply(knowledgeClient);
  } finally {
    await knowledgeClient.end();
  }
  cp.execFileSync(
    process.execPath,
    ["node_modules/jest/bin/jest.js", "--runInBand", ...process.argv.slice(2)],
    { stdio: "inherit" },
  );
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
