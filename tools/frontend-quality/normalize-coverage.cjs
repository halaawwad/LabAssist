const fs = require("node:fs"),
  path = require("node:path");
const root = path.resolve(__dirname, "../..");
const reports = [
  ["frontend/student/coverage", "frontend/student"],
  ["frontend/supervisor/coverage", "frontend/supervisor"],
  ["frontend/workshop/coverage", "frontend/workshop"],
  ["tools/frontend-quality/coverage", ""],
  ["tools/frontend-quality/coverage/sprint1", ""],
  ["tools/frontend-quality/coverage/sprint2-web", ""],
  ["tools/frontend-quality/coverage/sprint2-native", ""],
  ["tools/frontend-quality/coverage/task44-web", ""],
  ["tools/frontend-quality/coverage/task44-native", ""],
];
for (const [folder, sourceBase] of reports) {
  const file = path.join(root, folder, "lcov.info");
  let data = fs.readFileSync(file, "utf8");
  data = data.replace(/^SF:([^\r\n]+)$/gm, (_line, source) => {
    const absolute = path.resolve(root, sourceBase, source.replaceAll("\\", "/"));
    const relative = path.relative(root, absolute).replaceAll("\\", "/");
    if (relative.startsWith("../") || path.isAbsolute(relative))
      throw Error("Coverage source escapes repository");
    return "SF:" + relative;
  });
  fs.writeFileSync(path.join(root, folder, "lcov-sonar.info"), data);
  console.log("Normalized coverage: " + folder);
}
