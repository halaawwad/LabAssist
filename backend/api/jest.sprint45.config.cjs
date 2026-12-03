const { jest: base } = require("./package.json");
module.exports = {
  ...base,
  rootDir: __dirname,
  testMatch: undefined,
  testRegex: "test/(integration/(workshop-equipment|equipment-messages)|unit/equipment-messaging)\\.spec\\.ts$",
  collectCoverage: true,
  collectCoverageFrom: ["src/workshop-equipment/**/*.ts", "src/messages/**/*.ts"],
  coverageDirectory: "coverage/sprint45",
  coverageReporters: ["text", "json-summary", "lcov"],
  coverageThreshold: { global: { statements: 90, branches: 90, functions: 90, lines: 90 } },
};
