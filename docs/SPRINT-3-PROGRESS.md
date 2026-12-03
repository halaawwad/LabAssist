# Sprint 3A: connected weekly reports

Status: the original student and supervisor weekly screens are connected on web and Expo. Sprint 3A remains open for its remaining frontend coverage, load and final acceptance checks. Final report and presentation integration belongs to Sprint 3B.

The existing modular monolith uses report controllers, DTOs, services and repositories with the original PostgreSQL report functions. Original page layouts, paper previews, sections, dialogs and attachment controls are retained.

Implemented:

- Actual project/team identities, academic reporting periods and shared team drafts.
- Optimistic revision checks, team-private draft content and immutable submitted snapshots.
- Private editable copies: saving changes does not replace a published submission; confirmation atomically creates the replacement and preserves history.
- Stable submission and review request keys for safe retries after ambiguous responses.
- Current supervisor scope, first-view tracking, review binding, withdrawal and late/closed-window policies.
- Authenticated private report attachments up to 5 MB, content-signature validation, protected storage and submitted-version access rules.
- Original web and mobile weekly forms, paper previews, supervisor review and feedback connected to shared API hooks.

Verification:

- Reports API: 31 integration/failure-boundary tests passed; scoped coverage was 98.65% statements, 94.79% branches, 100% functions and 98.89% lines.
- Browser verification on a separate PostgreSQL 17 database: original student form, attachment, save, reload, submission, supervisor review, returned feedback and locked student snapshot.
- Expo Web at 390x844 displayed the same persisted report, team identities, evidence and feedback. This is laptop acceptance, not a physical iPhone test.
- Shared hooks test initial loading, account changes, captured revisions, ambiguous submission retries and explicit supervisor opening.
- File failure tests cover invalid signatures, missing files, disk errors, conflicting retry bytes and database-insert cleanup.
- Tests use a dedicated local `TEST_DATABASE_URL`; operational credentials and data are preserved.

Remaining:

- Sprint 3 frontend-specific coverage gates and report load checks.
- Scope-specific static analysis and final CI acceptance evidence.
- Physical iPhone follow-up, tracked separately from accepted laptop checks.
- Sprint 3B final report/presentation persistence, exports and acceptance.
