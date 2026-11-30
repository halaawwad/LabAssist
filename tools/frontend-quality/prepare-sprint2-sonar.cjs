const fs = require("node:fs"),
  path = require("node:path");
function normalizeLcov(data, root, sourceBase = "") {
  return data.replace(/^SF:([^\r\n]+)$/gm, (_line, source) => {
    const absolute = path.resolve(root, sourceBase, source.replaceAll("\\", "/"));
    const relative = path.relative(root, absolute).replaceAll("\\", "/");
    if (relative.startsWith("../") || path.isAbsolute(relative))
      throw Error("Coverage source escapes repository");
    return "SF:" + relative;
  });
}
function prepare(root = path.resolve(__dirname, "../..")) {
  for (const [folder, sourceBase] of [
    ["backend/api/coverage/sprint2", "backend/api"],
    ["tools/frontend-quality/coverage/sprint2-web", ""],
    ["tools/frontend-quality/coverage/sprint2-native", ""],
  ]) {
    const data = fs.readFileSync(path.join(root, folder, "lcov.info"), "utf8");
    fs.writeFileSync(
      path.join(root, folder, "lcov-sonar.info"),
      normalizeLcov(data, root, sourceBase),
    );
    console.log("Prepared scoped Sonar report: " + folder);
  }
}
module.exports = { normalizeLcov, prepare };
if (require.main === module) prepare();
