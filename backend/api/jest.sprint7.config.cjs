const { jest: base } = require("./package.json");
module.exports = {
  ...base,
  rootDir: __dirname,
  testMatch: undefined,
  testRegex:
    "test/(integration/(circuits-permissions|circuits-sprint7|archived-circuits)|unit/circuit-input)\\.spec\\.ts$",
  collectCoverage: true,
  collectCoverageFrom: [
    "src/project-work/circuits.controller.ts",
    "src/project-work/circuit-input.ts",
  ],
  coverageDirectory: "coverage/sprint7",
  coverageReporters: ["text", "json-summary", "lcov"],
  coverageThreshold: { global: { statements: 90, branches: 90, functions: 90, lines: 90 } },
};
