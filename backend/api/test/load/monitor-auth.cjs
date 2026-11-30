const fs = require("node:fs"),
  { execFileSync } = require("node:child_process");
const { Client } = require("pg");
(async () => {
  const url = process.env.TEST_DATABASE_URL,
    pid = Number(process.env.API_TEST_PID),
    seconds = Number(process.env.MONITOR_SECONDS || 330);
  if (
    !url ||
    !new URL(url).pathname.endsWith("_test") ||
    !["127.0.0.1", "localhost"].includes(new URL(url).hostname) ||
    !Number.isInteger(pid) ||
    pid < 1
  )
    throw Error("Local test database and API_TEST_PID required");
  const db = new Client({ connectionString: url });
  await db.connect();
  const samples = [],
    started = Date.now();
  try {
    while (Date.now() - started < seconds * 1000) {
      let memory;
      if (process.platform === "win32")
        memory = JSON.parse(
          execFileSync(
            "powershell.exe",
            [
              "-NoProfile",
              "-Command",
              `Get-Process -Id ${pid} | Select-Object WorkingSet64,PrivateMemorySize64,CPU,Handles | ConvertTo-Json -Compress`,
            ],
            { encoding: "utf8", windowsHide: true },
          ),
        );
      else
        memory = {
          rssKiB: Number(
            execFileSync("ps", ["-o", "rss=", "-p", String(pid)], { encoding: "utf8" }).trim(),
          ),
        };
      const activity = (
        await db.query(
          "SELECT count(*)::int AS connections,count(*) FILTER(WHERE state='active')::int AS active,count(*) FILTER(WHERE state='idle in transaction')::int AS idle_transactions FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()",
        )
      ).rows[0];
      samples.push({
        elapsedSeconds: Math.round((Date.now() - started) / 1000),
        ...memory,
        ...activity,
      });
      fs.writeFileSync(
        process.env.RESOURCE_REPORT || ".local/sprint1-soak-resources.json",
        JSON.stringify({ samples }, null, 2),
      );
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
    console.log(
      JSON.stringify({
        samples: samples.length,
        first: samples[0],
        last: samples.at(-1),
        maxConnections: Math.max(...samples.map((x) => x.connections)),
        maxIdleTransactions: Math.max(...samples.map((x) => x.idle_transactions)),
      }),
    );
  } finally {
    await db.end();
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
