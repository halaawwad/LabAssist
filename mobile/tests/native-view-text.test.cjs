const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  ts = require("typescript");
test("native layout wrappers contain no direct text nodes, including explicit JSX spaces", () => {
  const problems = [];
  const wrappers = new Set([
    "View",
    "ScrollView",
    "SafeAreaView",
    "KeyboardAvoidingView",
    "Pressable",
    "TouchTarget",
    "Disclosure",
    "Panel",
  ]);
  function scan(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) scan(file);
      else if (file.endsWith(".tsx")) {
        const ast = ts.createSourceFile(
          file,
          fs.readFileSync(file, "utf8"),
          ts.ScriptTarget.Latest,
          true,
          ts.ScriptKind.TSX,
        );
        function visit(node) {
          if (ts.isJsxElement(node) && wrappers.has(node.openingElement.tagName.getText(ast))) {
            for (const child of node.children) {
              if (
                (ts.isJsxText(child) && child.text.trim()) ||
                (ts.isJsxExpression(child) &&
                  child.expression &&
                  ts.isStringLiteral(child.expression))
              ) {
                problems.push(
                  file + ":" + (ast.getLineAndCharacterOfPosition(child.getStart()).line + 1),
                );
              }
            }
          }
          ts.forEachChild(node, visit);
        }
        visit(ast);
      }
    }
  }
  scan(path.resolve(__dirname, "../src"));
  assert.deepEqual(
    problems,
    [],
    "Wrap native text in AppText; a literal JSX space is still a text node",
  );
});
