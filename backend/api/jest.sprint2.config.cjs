const { jest: base } = require("./package.json");
module.exports = {
  ...base,
  rootDir: __dirname,
  testMatch: undefined,
  testRegex:
    "test/(integration/(project-work|project-finance)|unit/(term-roster|department-import-plan|group-errors|project-bom|purchase-ai|purchase-evidence|purchase-transcription|purchase-provider-errors))\\.spec\\.ts$",
  collectCoverage: true,
  collectCoverageFrom: ["src/project-work/**/*.ts", "src/project-finance/**/*.ts"],
  coverageDirectory: "coverage/sprint2",
  coverageReporters: ["text", "json-summary", "json", "lcov"],
  coverageThreshold: { global: { lines: 90, branches: 90, functions: 90, statements: 90 } },
};
