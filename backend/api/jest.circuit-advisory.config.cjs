const { jest: base } = require("./package.json");
module.exports = {
  ...base,
  rootDir: __dirname,
  testMatch: undefined,
  testRegex: "test/(integration|unit)/circuit-advisory(?:-expanded)?\\.spec\\.ts$",
  collectCoverage: true,
  collectCoverageFrom: ["src/circuit-advisory/**/*.ts"],
  coverageDirectory: "coverage/circuit-advisory",
  coverageThreshold: { global: { statements: 90, branches: 85, functions: 90, lines: 90 } },
  coverageReporters: ["text", "json-summary", "lcov"],
};
