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
