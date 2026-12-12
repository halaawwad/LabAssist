# Sprint 8 checkpoint: Learning Hub and AI reviewer

Status: development checkpoint (2026-12-12). Branch `sprint8-learning-hub` (local only).
Batches 1–4 are commit `f05d7f2`. The main merge is commit `0c76158`. Batch 5 is this checkpoint's commit.

## Batches

| Batch | Scope |
|---|---|
| 1 | Learning Hub foundation: Department Head semester settings, project-scoped workspaces (create, adopt an analysis, invite, archive/restore, leave), `LEARNING_HUB` notifications. |
| 2 | Weekly plan: AI draft, discussion, manual edits, team approval, task progress, reschedule proposals, supervisor read-only plans and progress. |
| 3 | Optional task topics and shared on-demand lessons. |
| 4 | AI mentor (chat and troubleshooting with code, serial log and photos), private-by-default conversations and notes, sharing. |
| 5 | Reviewer-only AI review in the **existing** final report and presentation editors (web side panel, mobile collapsible panel), plus links from Learning Hub to those editors. |

## Architecture decisions

- **One AI gateway:** `LearningAiGateway` (`learning-ai.ts`) serves all Sprint 8 AI calls. It reserves budget before each call and settles actual usage afterwards; it fails closed when the provider, prices or budget are not configured. Paid calls are off unless `LEARNING_AI_PAID_REQUESTS_ENABLED=true`.
- **Database-first retrieval:** `learning-retrieval.ts` reads only shared project knowledge: analysis, BOM, catalog parts, datasheets, guides and the plan. The mentor also reads the asking member's own items and items shared with the team, never other members' private items.
- **Batch 5 reviewer-only policy is enforced by the server, not only by prompts:**
  - The request DTO has no free-text instruction field; unknown properties are rejected with 400.
  - Model findings are dropped and counted when they contain rewrites or replacement text, new quoted wording, generated slides or code, grading or scores, ABET content, defense preparation, or claims of visual inspection.
  - "Verified" is computed by the server: the quote must exist verbatim at the cited section or slide, and technical claims must cite project sources.
  - The review reads the **saved** draft only and never writes report documents, versions, submissions, feedback or checklists.
  - Stored reviews (`learning_document_reviews`) are separate from supervisor assessment and from Noor's university-rubric advisory review. Supervisors receive 403.
- **Project-scoped review budget and optional Learning Hub context (Batch 5):**
  - AI Review needs only project-student authorization. No Learning Hub workspace is required, and none is created automatically.
  - The review always uses the project's active analysis, the BOM and verified catalog evidence.
  - The plan and implementation notes are added only when the actor is a member of an active workspace for the project.
  - Usage rows record `project_id` (and `workspace_id` when one was used). The daily limit for reviews counts per project; the global monthly budget is unchanged.
- **Presentation visual checks are measured, not seen:** contrast (WCAG), font size, crowding, overflow (estimated), off-canvas elements, overlap, hierarchy and consistency are measured from the editor's own `slideScene` layout. The client-sent layout must match the saved deck text. Every review states that rendered pixels and picture contents were not inspected.

## Test results (mocked AI, disposable `_test` database)

| Suite | Result |
|---|---|
| Backend integration: learning-review / mentor / hub / plan / batch3 | 7 / 9 / 4 / 7 / 7 passed |
| Backend unit: review, mentor and plan rules | 45 passed |
| Editor tests, mobile (frontend-quality sprint3 native) | 114 passed |
| Editor tests, web (frontend-quality sprint3 web) | 92 passed; `weekly-editor.test.tsx` fails to load (see limitations) |
| Student web vitest | 241 passed |
| Mobile node tests | 100 passed |
| Type checks (backend, student web, mobile) and lint of changed files | clean |
| Browser smoke (student with and without a workspace, final and presentation, narrow viewport) | passed, no page errors |

## Remaining limitations (must be resolved before final integration)

1. **Migration ordering and data-preserving upgrade.**
   - Sprint 8 migrations `20261210000x00_learning_*` patch notification constraints in place. Main's `20261208000800_generation_notifications` rebuilds them with a fixed list.
   - `20261212000100_learning_hub_notification_reconcile` restores `LEARNING_HUB` idempotently. However, a database that applied Sprint 8 **before** main's 1208 migration and already holds `LEARNING_HUB` events fails at 1208 (reproduced on the old disposable `labassist_sprint8_test` DB).
   - The upgrade path for such databases must preserve their data; never edit applied migrations.
   - Batch 5 adds `20261212000200_learning_document_reviews`, which makes `learning_ai_usage.workspace_id` nullable and adds `project_id`.
2. **Prisma schema reconciliation.** `schema.prisma` already differs from `prisma db pull` of a migrated database. The difference is pre-existing and includes hand-added Sprint 8 relations; Batch 5 tables and columns are not modeled. CI (`market-integrity-checks.yml`) compares the two exactly. Regenerate from a disposable migrated database at final integration.
3. **Weekly-editor test harness.** `tools/frontend-quality/sprint3-editor-web-tests/weekly-editor.test.tsx` fails to load: `@tanstack/react-router` is not resolvable from the frontend-quality harness. This failure is pre-existing and unrelated to Sprint 8 code.
4. **Actual slide visual inspection is missing.** Rendered pixels, picture, diagram and table contents are not reviewed. A possible path is rasterizing through the existing PDF export (web) or the deck engine (mobile) and sending the images to a vision model, within the existing budget.
5. **Shared 3D and wiring integration with Noor.** `WIRING_KNOWLEDGE` in `learning-retrieval.ts` is a seam bound to `null`. Noor's circuit-advisory evidence and cases (branch `noor`) still need binding, together with shared 3D lab context.
6. **Supervisor Progress regression checks.** Batch 2 changed the supervisor Progress, Assigned Projects and project-details screens on web and mobile. These need a regression pass against Noor's supervisor flows; they were not re-run in Batch 5.
7. **Final live AI acceptance.** All Sprint 8 AI paths were tested with mocked providers only. A bounded live acceptance run (explicit budget, prices and paid-request flag) is still required for plan, lesson, mentor and review quality.
8. **Mobile deep link.** The Learning Hub buttons open the existing reports screen on the right kind through `?kind=final|presentation`; the editor itself is then opened from that screen.
