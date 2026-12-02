const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

// Text checkout line endings differ on Windows and Linux. Only normalize CRLF;
// content edits still fail, including edits to adjacent JSON evidence.
function updateChecksums(parts) {
  const normalized = parts.map((part) => part.toString("utf8").replace(/\r\n/g, "\n"));
  const digest = (values) => crypto.createHash("sha256").update(values.join("")).digest("hex");
  let combinations = [[]];
  for (const part of normalized)
    combinations = combinations.flatMap((previous) => [
      [...previous, part],
      [...previous, part.replace(/\n/g, "\r\n")],
    ]);
  return {
    checksum: digest(normalized),
    accepted: new Set([digest(parts), ...combinations.map(digest)]),
  };
}

// Updates and their immutable checksums are recorded separately from application data.
async function applySharedDataUpdates(client, directory) {
  await client.query(`CREATE TABLE IF NOT EXISTS public.labassist_shared_updates (
    version TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  const files = fs
    .readdirSync(directory)
    .filter((name) => /^\d{14}_[a-z0-9_]+\.cjs$/.test(name))
    .sort(
      (a, b) =>
        Number(b.endsWith("_project_workspace.cjs") || b.endsWith("_repository_cohorts.cjs")) -
          Number(a.endsWith("_project_workspace.cjs") || a.endsWith("_repository_cohorts.cjs")) ||
        a.localeCompare(b),
    );
  for (const file of files) {
    const fullPath = path.join(directory, file);
    const evidencePath = fullPath.replace(/\.cjs$/, ".json");
    const parts = [fs.readFileSync(fullPath)];
    if (fs.existsSync(evidencePath)) parts.push(fs.readFileSync(evidencePath));
    const { checksum, accepted } = updateChecksums(parts);
    const prior = await client.query(
      "SELECT checksum FROM public.labassist_shared_updates WHERE version=$1",
      [file],
    );
    if (prior.rowCount) {
      if (!accepted.has(prior.rows[0].checksum))
        throw new Error(`Previously applied shared update changed: ${file}`);
      continue;
    }
    const update = require(fullPath);
    if (typeof update.apply !== "function")
      throw new Error(`Shared update has no apply function: ${file}`);
    await client.query("BEGIN");
    try {
      if (
        file === "20261126134500_sprint6_prices.cjs" &&
        fs.existsSync(path.join(directory, "20261127100000_automatic_shop_prices.cjs"))
      ) {
        await client.query("ROLLBACK");
        console.log("Historical reviewer-gated import superseded by automatic shop ingestion");
        continue;
      }
      await update.apply(client);
      await client.query(
        "INSERT INTO public.labassist_shared_updates(version, checksum) VALUES($1,$2)",
        [file, checksum],
      );
      await client.query("COMMIT");
      console.log(`Applied shared data update ${file}`);
    } catch (error) {
      await client.query("ROLLBACK");
      if (error && error.code === "SHARED_DATA_PENDING") {
        console.log(`Shared data update pending: ${file}: ${error.message}`);
        return;
      }
      throw error;
    }
  }
}
module.exports = { applySharedDataUpdates, updateChecksums };
