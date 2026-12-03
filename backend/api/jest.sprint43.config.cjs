const { jest: base } = require("./package.json");
module.exports = {
  ...base,
  rootDir: __dirname,
  testMatch: undefined,
  testRegex: "test/(integration/workshop-announcements|unit/workshop-announcements)\\.spec\\.ts$",
  collectCoverage: true,
  collectCoverageFrom: ["src/notifications/workshop-announcements.ts"],
  coverageDirectory: "coverage/sprint43",
  coverageReporters: ["text", "json-summary", "lcov"],
  coverageThreshold: { global: { statements: 90, branches: 90, functions: 90, lines: 90 } },
};
