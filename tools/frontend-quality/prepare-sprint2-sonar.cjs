const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const reports = [
  ["backend/api/coverage/sprint2", "backend/api"],
  ["tools/frontend-quality/coverage/sprint2-web", ""],
  ["tools/frontend-quality/coverage/sprint2-native", ""],
];
function within(root, entry) {
  const absolute = path.resolve(root, entry),
    relative = path.relative(root, absolute);
  if (
    !relative ||
    relative === ".." ||
    relative.startsWith(".." + path.sep) ||
    path.isAbsolute(relative)
  )
    throw Error("Path escapes repository");
  return absolute;
}
function normalizeLcov(data, root, sourceBase = "") {
  return data.replace(/^SF:([^\r\n]+)$/gm, (_line, source) => {
    const absolute = within(root, path.resolve(root, sourceBase, source.replaceAll("\\", "/")));
    return "SF:" + path.relative(root, absolute).replaceAll("\\", "/");
  });
}
function prepare(root = path.resolve(__dirname, "../..")) {
  for (const [folder, base] of reports) {
    const data = fs.readFileSync(path.join(root, folder, "lcov.info"), "utf8");
    fs.writeFileSync(path.join(root, folder, "lcov-sonar.info"), normalizeLcov(data, root, base));
    console.log("Prepared scoped Sonar report: " + folder);
  }
}
function prepareSnapshot(root, out) {
  root = path.resolve(root);
  out = within(root, out);
  if (!path.relative(root, out).startsWith(".local" + path.sep))
    throw Error("Snapshot must be under ignored .local");
  if (fs.existsSync(out))
    throw Error("Snapshot destination already exists; choose a fresh directory");
  const config = fs.readFileSync(
    path.join(root, "tools/frontend-quality/sonar.sprint2.properties"),
    "utf8",
  );
  const entries = ["sonar.sources", "sonar.tests"].flatMap((key) => {
    const line = config.split(/\r?\n/).find((s) => s.startsWith(key + "="));
    if (!line) throw Error("Explicit scope missing: " + key);
    return line.slice(key.length + 1).split(",");
  });
  const files = new Set();
  function collect(entry) {
    const absolute = within(root, entry),
      stat = fs.lstatSync(absolute);
    if (stat.isSymbolicLink()) throw Error("Symlink outside explicit snapshot unsupported");
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(absolute)) collect(path.join(entry, name));
    } else if (/\.(?:[cm]?js|jsx|ts|tsx)$/.test(entry)) files.add(entry.replaceAll("\\", "/"));
  }
  entries.forEach(collect);
  fs.mkdirSync(out, { recursive: true });
  const manifest = [];
  for (const file of [...files].sort()) {
    const data = fs.readFileSync(within(root, file));
    fs.mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
    fs.writeFileSync(path.join(out, file), data);
    manifest.push({ file, sha256: crypto.createHash("sha256").update(data).digest("hex") });
  }
  for (const [folder] of reports) {
    const file = path.join(folder, "lcov-sonar.info");
    fs.mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
    fs.copyFileSync(path.join(root, file), path.join(out, file));
  }
  fs.writeFileSync(
    path.join(out, "sonar-project.properties"),
    config + "\nsonar.typescript.tsconfigPaths=tsconfig.sonar.json\n",
  );
  fs.writeFileSync(
    path.join(out, "tsconfig.sonar.json"),
    JSON.stringify({
      compilerOptions: {
        target: "ES2022",
        jsx: "react-jsx",
        module: "ESNext",
        moduleResolution: "Bundler",
        skipLibCheck: true,
        noEmit: true,
      },
      include: manifest.filter((x) => /\.tsx?$/.test(x.file)).map((x) => x.file),
    }),
  );
  fs.writeFileSync(
    path.join(out, "sprint2-scope-manifest.json"),
    JSON.stringify({ scope: "Sprint 2 only", files: manifest }, null, 2),
  );
  console.log("Prepared explicit source-only Sprint 2 snapshot: " + out);
  return manifest;
}
module.exports = { normalizeLcov, prepare, prepareSnapshot };
if (require.main === module) {
  prepare();
  const index = process.argv.indexOf("--snapshot");
  if (index >= 0) {
    if (!process.argv[index + 1]) throw Error("Snapshot destination required");
    prepareSnapshot(path.resolve(__dirname, "../.."), process.argv[index + 1]);
  }
}
