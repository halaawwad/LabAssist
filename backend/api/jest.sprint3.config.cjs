const { jest: base } = require("./package.json");
module.exports = {
  ...base,
  rootDir: __dirname,
  testMatch: undefined,
  testRegex:
    "test/(integration/weekly-reports|unit/(weekly-report-errors|report-workspaces|project-report-throttle|report-source|report-import|presentation-template))\\.spec\\.ts$",
  collectCoverage: true,
  collectCoverageFrom: ["src/reports/**/*.ts", "src/common/guards/project-report-throttle.guard.ts"],
  coverageDirectory: "coverage/sprint3",
  coverageReporters: ["text", "json-summary", "json", "lcov"],
  coverageThreshold: { global: { lines: 90, branches: 90, functions: 90, statements: 90 } },
};
