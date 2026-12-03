# Compose database updates

Run docker compose up -d --build. PostgreSQL starts with a persistent volume and health check. The one-shot db-update service applies pending Prisma migrations, then transactional shared-data updates. Inspect docker compose logs db-update to confirm completion.

Automatic shop ingestion requires no Workshop Manager account, reviewer key or approval. The 20261127100000 successor imports the source-backed catalog and price snapshot and records automated provenance. The old published update stays immutable; an unexecuted reviewer-gated version is superseded, while an already-applied version retains its original checksum and audit data.

Updates preserve account passwords, IDs, source evidence, existing newer prices and conflicting records. They do not reset volumes or send email. Unknown stock remains unknown. Conflicts roll back the transaction instead of overwriting identity.

public.labassist_shared_updates stores version, checksum and application time. Each version and same-named evidence JSON are checksummed. Add a new version for later changes.

Use disposable PostgreSQL for tests. The migration and ingestion regressions cover no-manager startup, exact matching, ambiguous identities, price/stock history, idempotency, source ownership and transactional rollback.

## Shared development workspace

The versioned updates include 25 current projects (including CropBot), 15 archived projects, their original groups and supervisors, 60 report records and their versions/submissions, the 54-model lab catalog, and the latest shared tasks, BOM, budgets and expense history. The final workspace snapshot runs after the catalog and identity corrections. It preserves local conflict detection; conflicting edits roll back instead of being overwritten.

On another workstation:

1. Copy `.env.example` to `.env` only if no `.env` exists. Configure the private `DATABASE_PASSWORD`, matching `DATABASE_URL`, `MAIL_ENCRYPTION_KEY`, and set `SHARED_PROJECT_DATA=true`. Do not copy another developer's private `.env`.
2. From the repository root, run `docker compose up -d --build`. Then inspect `docker compose logs db-update`; it must finish successfully.
3. Run `npm ci`, `npm --prefix backend/api ci`, `npm --prefix frontend/supervisor ci`, `npm --prefix frontend/workshop ci`, and `npm --prefix backend/api run prisma:generate` for host development. Start the existing API and the web/mobile clients with their existing commands and the same API URL.
4. Optional demo logins: choose a private `DEMO_ACCOUNT_PASSWORD` (12+ characters) in `.env`, then run `npm --prefix backend/api run db:demo:logins`. It activates pending staff plus the selected student teams, including CropBot. It preserves every already-active account and password and never queues or sends mail. Most other students remain pending.

The default `SMTP_RECIPIENT_ALLOWLIST=` blocks delivery to every external address. Keep it empty for demonstrations. Gmail credentials, AI keys, sessions, password hashes, private messages, database dumps and private uploaded files are not part of shared fixtures. Configure private integration keys locally if those integrations are needed.

For another shared update, use a new `SHARED_DATA_VERSION` and `npm --prefix backend/api run data:workspace:export`; review the generated JSON and test replay on a disposable database before publishing. Previously applied updates and snapshots stay immutable. Existing data and Docker volumes must never be reset to apply updates. The data-only shared snapshot is portable across Docker installations; raw Docker volumes are machine-specific and are not committed.
