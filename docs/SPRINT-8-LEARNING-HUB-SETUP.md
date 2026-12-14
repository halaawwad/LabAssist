# Sprint 8 Learning Hub: local setup and visibility

These instructions inspect an existing development environment. Preserve the existing database, accounts, sessions and project data. Do not reset, reseed or replace a database to make the Hub appear.

## 1. Confirm code and dependencies

Run from the repository root in PowerShell:

```powershell
git status --short
git merge-base --is-ancestor 32bd7dc2041e181333c11dc9208e3b18e31b4d43 HEAD
if ($LASTEXITCODE -eq 0) { 'Sprint 8 implementation is present' } else { 'Sprint 8 implementation is absent from this checkout' }
```

The locally recorded `origin/main` merge for PR #78 is `fb85a426d7ac1621a077c2c343a881d391496673`; `32bd7dc` is its Sprint 8 implementation parent. Compare with your own `origin/main` reference and preserve local changes before any Git operation.

Install the dependencies represented by the existing lockfiles, then generate the API client:

```powershell
npm ci
npm --prefix backend/api ci
npm --prefix frontend/supervisor ci
npm --prefix backend/api run prisma:generate
```

## 2. Check the database and environment

The API loads the repository-root `.env`. Confirm `DATABASE_URL` points to the intended existing database and `PORT=3100`; do not paste the URL or credentials into a report. The configured database determines which saved workspaces, plans and reviews are visible. A correct schema does not copy those records from another database.

Check migration status without changing the database:

```powershell
Set-Location backend/api
node -r ./tools/env.cjs ./node_modules/prisma/build/index.js migrate status
Set-Location ../..
```

This checkout has 71 migrations, including `20261210000100_learning_hub_foundation`, `20261210000200_learning_plans`, `20261210000300_learning_lessons`, `20261210000400_learning_mentor`, `20261212000100_learning_hub_notification_reconcile` and `20261212000200_learning_document_reviews`. If any are pending, confirm the database identity and migration history, back it up and verify the backup, and rehearse deployment on an isolated restore before applying migrations to an existing shared database. The earlier `20261208000800_generation_notifications` migration needs special review if Sprint 8 notifications were already inserted before it was applied; see `docs/SPRINT-8-CHECKPOINT.md`. Do not use `migrate reset`, seed scripts or a different database as a shortcut.

Set `CORS_ORIGINS` to include the exact browser origins in use. The examples below use `http://127.0.0.1:5302` and `http://127.0.0.1:5174`; `localhost` and `127.0.0.1` are different browser origins, including for saved login sessions.

Learning Hub AI features default to disabled. Viewing saved workspaces, approved plans, lessons, notes and reviews does not require enabling paid AI. Generating plans or lessons, sending new AI Mentor requests and creating new AI reviews requires a configured provider and key, `LEARNING_AI_PAID_REQUESTS_ENABLED=true`, positive `LEARNING_AI_MONTHLY_BUDGET_USD`, and positive `LEARNING_AI_INPUT_USD_PER_MTOK` and `LEARNING_AI_OUTPUT_USD_PER_MTOK`; `LEARNING_AI_MODEL` is optional. Use approved provider/model, prices and spending limits only, and restart the API after changing its environment. Do not enable or exercise paid requests merely to check visibility.

## 3. Start the local services

With the database already running, use separate PowerShell terminals from the repository root. Do not start a duplicate if the port is already occupied; verify the existing process and its API/database configuration instead.

```powershell
Set-Location backend/api
node -r ./tools/env.cjs -r ts-node/register/transpile-only src/main.ts
```

```powershell
$env:VITE_API_URL='http://127.0.0.1:3100/v1'
$env:VITE_LABASSIST_API_URL='http://127.0.0.1:3100/v1'
npm --prefix frontend/student run dev -- --host 127.0.0.1 --port 5302 --strictPort
```

```powershell
$env:VITE_API_URL='http://127.0.0.1:3100/v1'
$env:VITE_LABASSIST_API_URL='http://127.0.0.1:3100/v1'
npm --prefix frontend/supervisor run dev -- --host 127.0.0.1 --port 5174 --strictPort
```

Check `http://127.0.0.1:3100/v1/health`, then open the student Hub at `http://127.0.0.1:5302/learning-hub` and the supervisor portal at `http://127.0.0.1:5174/supervisor/progress`.

## 4. Check roles and saved content

- Sign in as an active student assigned to the intended graduation project. A student without a project group cannot create a workspace. Open the existing workspace, or use an existing invitation. The department head must configure semester dates before semester-dependent planning can work.
- Open **Weekly Plan**, **AI Mentor**, **Notes** and **Team** in the workspace. Open **Saved lessons** from the weekly plan. Saved material is scoped to the workspace and access permissions; mentor conversations and notes are private unless shared.
- AI Review is in the existing Final Report and Presentation editors, and requires project-student authorization. Supervisors cannot view these reviews.
- Sign in as the supervisor assigned to the same project. On **Progress**, select the matching semester and project. Supervisors see the approved plan and progress; drafts, mentor conversations, notes and lessons are not part of the supervisor view. A different project may be selected by default.
- If content is missing, record the selected role, project, workspace, semester, API URL, database identity, migration status, page message and failed network request without sharing secrets. Check that the data exists in that database before concluding that an interface or migration is missing.

Local verification on 2026-12-14 found all 71 migrations in both the shared and acceptance databases. The shared database had no Learning Hub records; the separate acceptance database contained a workspace, approved plan, conversations and saved reviews. These observations do not establish which database Noor uses.
