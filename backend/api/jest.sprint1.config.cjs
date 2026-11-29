/** Sprint 1 ownership boundary; includes runtime security and database integration. */
const { jest: base } = require("./package.json");
module.exports = {
  ...base,
  rootDir: __dirname,
  testMatch: undefined,
  testRegex:
    "test/(integration/auth(?:-repositories|-throttle)?|contracts/auth-response|unit/(auth-failures|identity|account-routes|configuration|mailer|mail-queue|request-tracing))\\.spec\\.ts$",
  collectCoverage: true,
  collectCoverageFrom: [
    "src/auth/**/*.ts",
    "src/accounts/**/*.ts",
    "src/mail/**/*.ts",
    "src/common/**/*.ts",
    "src/config/**/*.ts",
    "src/database/**/*.ts",
    "src/configure-app.ts",
  ],
  coverageDirectory: "coverage/sprint1",
  coverageReporters: ["text", "lcov", "json-summary"],
  coverageThreshold: { global: { statements: 90, branches: 90, functions: 90, lines: 90 } },
};
