const { jest: base } = require("./package.json");
// Sprint 5 meetings, calendar, notes and reminders (5.8-5.10) plus cross-role messaging and multi-process typing.
module.exports = {
  ...base,
  rootDir: __dirname,
  testMatch: undefined,
  testRegex: "test/(integration/(meetings-lifecycle|communication-roles-http)|unit/meeting-time)\\.spec\\.ts$",
  collectCoverage: true,
  collectCoverageFrom: ["src/meetings/**/*.ts"],
  coverageDirectory: "coverage/sprint5",
  coverageReporters: ["text", "json-summary", "lcov"],
  coverageThreshold: { global: { statements: 90, branches: 75, functions: 90, lines: 90 } },
};
