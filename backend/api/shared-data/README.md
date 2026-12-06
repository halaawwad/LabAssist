# Shared database updates

Versioned CJS updates are applied transactionally with recorded checksums. Published update files remain immutable. Replaying an applied version validates its checksum and does not duplicate records.

20261127100000_automatic_shop_prices.cjs supersedes the unexecuted reviewer-gated Sprint 6 import. It runs without a manager account or private reviewer key. Automated sources and mappings retain source evidence and have no human reviewer. Existing human audit records are preserved.

Docker Compose runs migrations before shared-data updates. These updates do not send email or reset accounts. Conflicting catalog identities fail rather than overwrite records.


## Shared project workspace

`*_project_workspace.json` snapshots contain credential-free development accounts,
project/team identities, the catalog used by the BOM, tasks, work history and finances.
The first snapshot contains 44 accounts, one project and six expenses from the
existing development database. Password hashes, sessions, invitations, reset links,
mail outboxes and uploaded files are excluded. New imported accounts await activation;
existing local credentials and activation states are preserved.

Set `SHARED_PROJECT_DATA=true` once in the root development `.env`, then use the
existing `docker compose up -d --build db-update` workflow. Keep the PostgreSQL volume.
Each version is checksummed and applied once by the same runner as price updates.
Never edit an applied snapshot: export a new version with
`npm --prefix backend/api run data:shared:export` (Docker source defaults to the root Compose project and `POSTGRES_DB`; `SHARED_SOURCE_DATABASE` selects another explicit LabAssist database).
Review and commit both the new JSON and its adjacent CJS update.

For a separate local database named `labassist_*_test`, `*_demo` or `*_share`, set
`DATABASE_URL` privately and run `data:shared:check` before `data:shared:apply` in
`backend/api`. Check mode rolls back. Apply adds records, updates previously imported
unchanged records, preserves extra local records and aborts the complete transaction
on conflicting local edits. It never deletes records or replaces account credentials.
Project restore temporarily suspends application triggers only on the declared tables,
inside the restore transaction; foreign keys/checks remain enabled and team allocations
are revalidated before commit. Sequence counters are advanced without rewinding them.

To initialize the imported head locally, set the existing `BOOTSTRAP_HEAD_*` variables
privately plus `BOOTSTRAP_ADOPT_SHARED_HEAD=true`, then run `db:bootstrap`. Adoption is
limited to a tracked pending shared head with no password. Existing passwords cannot
be replaced by bootstrap. Other imported accounts use the existing activation workflow.

The latest workspace snapshot includes 815 business records across 32 tables,
including all 287 catalog pins, 50 price offers and 17 weekly reporting periods.
It is a versioned development dataset, not a live synchronization service between
computers. Each developer keeps their own Docker volume. After pulling a new version,
run the same updater; local edits are preserved and conflicts require reconciliation.

Verification: `npm --prefix backend/api run test:shared-data` checks snapshot integrity
and private-field exclusions. Set `SHARED_TEST_DATABASE_URL` to a prepared, isolated
local `labassist_*_test` database with the shared snapshots already applied to also
verify idempotent replay, conflict rollback and trigger restoration.

## Completed-project preview: ShopMate

`20261204001000_shopmate_completed_demo` enriches the existing two-person archived group, supervised by Ashraf 7013. Original project/authorship/source links are preserved. Added workflow records, approvals, quantities and prices are explicitly synthetic. It adds new immutable report versions, supersedes prior active submissions without deleting them, and supplies eight BOM items and eight purchases (ILS 1,299 against an ILS 1,900 budget). Existing completed tasks remain intact.

Apply through the existing development db-update runner with SHARED_PROJECT_DATA=true. Account activation is separate: set DEMO_ACCOUNT_PASSWORD privately and run `node backend/api/tools/completed-demo-logins.cjs` from the root. This activates only the two pending ShopMate students, preserves existing active passwords and invokes no mail transport. Passwords are never part of the shared snapshot. Student IDs 99000076 and 99000077 are the existing synthetic demo identifiers, not verified university IDs.

Archived students can reopen their own most recent project read-only when they have no current project. Current-term projects remain preferred. The supervisor selects the archive semester to view ShopMate.

## Optional weekly reporting

The project may have an explicit weekly_reports_start_on date. Visible reporting periods begin in that project week and exclude unopened/future periods; existing report periods remain visible regardless of the start date. Skipping a week creates no report and is not treated as a missing submission. The shared CropBot development update sets its first reporting week to 2026-11-30, without changing the semester, creation timestamp, other projects or existing reports. Both web and mobile use the same API period list.


## Historical tasks and template consent
`20261204235500_shopmate_tasks_and_template_consent.cjs` adds a 16-week synthetic completed task history to the existing ShopMate group (99 DONE tasks including the three preserved seeds). Dates are September 2025–January 2026. It also records the user-authorised consent for existing completed demo teams with published presentations. New projects default to no consent. The consent table and larger upload check are deployed by migration `20261204235000_report_upload_capacity_and_template_consent`. Run the standard Compose db-update workflow; no local-only template assets or passwords are required.

## Source-backed ShopMate advisory review

20261206230000_shopmate_source_advisory carries the authorised real Groq advisory result for the unchanged university report (schema 2, 17 criteria). It is not a grade or supervisor approval. The updater checks the original SHA-256 and archived report version, preserves newer local reviews, and uses normal pending/finished guards without disabling triggers. Only advisory records are added; original documents, accounts, credentials, memberships and submitted reports remain unchanged. Apply with the existing development db-update command and keep the PostgreSQL volume.
