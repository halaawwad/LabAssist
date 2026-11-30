# Sprint 3A: weekly reports backend progress

Status: backend increment implemented; Sprint 3A is not closed. The existing weekly report screens have not yet been connected to this API.

The reports module follows the existing modular monolith, with controllers, validated DTOs, services and repositories under `backend/api/src/reports`. It uses the existing report tables and PostgreSQL report functions. No schema rewrite or live database initialization is required.

Implemented under `/v1/projects/:projectId/weekly-reports`:

- List reporting periods and visible report metadata.
- Create one shared team draft per reporting period; repeated creation does not overwrite its content.
- Read/save drafts with optimistic revisions. Draft content remains student-team private.
- Submit with a stable request key, immutable versions, deadlines and late flags.
- Open a particular submitted snapshot and record the supervisor's first view.
- Withdraw unseen submissions or revise unreviewed weekly submissions while preserving history, using the existing SQL policy.
- Review the current submission with idempotency. Weekly decisions are `REVIEWED` or `NEEDS_CHANGES`; final approval belongs to Sprint 3B. Superseded snapshots remain readable but cannot receive a new review under the existing database rules.

Testing:

- Red/green evidence: HTTP integration tests first returned 404 for unimplemented draft and submission endpoints; both scenarios passed after implementation.
- 23 API/integration and failure-boundary tests passed on a disposable PostgreSQL 17 database.
- Current reports backend coverage: 100% lines, statements and functions; 96.29% branches. This is the backend increment's scope, not a web/mobile Sprint 3 coverage claim.
- The complete API regression suite also passed: 254 tests across 28 suites. TypeScript compilation passed.
- Tests cover team isolation, draft privacy, role restrictions, stale edits, invalid input, unchanged snapshots, review/version binding, late/closed windows, withdrawal after viewing, and concurrent team submissions.
- `npm --prefix backend/api run test:sprint3:api` enforces at least 90% for all four metrics. The account API workflow runs it alongside existing Sprint 1 and Sprint 2 gates.
- Tests require a dedicated local `TEST_DATABASE_URL` ending in `_test`; the test harness clears only its selected disposable database. Real account data and passwords are not test fixtures.

Remaining for 3A:

- Shared web/mobile API contracts, report client/hooks and connection of existing student/supervisor weekly screens.
- Secure attachments and storage integration, retaining version-file history.
- Complete permission/deadline edge cases and multi-connection race coverage at the API boundary.
- Web and native component coverage gates, real cross-client UI flows and load checks.
- Scope-specific analysis and final CI/device acceptance evidence before closing the sprint.

Sprint 3B (final report and presentation editors, exports and checks) follows this weekly-report increment. Issue #38 remains open for report integration.
