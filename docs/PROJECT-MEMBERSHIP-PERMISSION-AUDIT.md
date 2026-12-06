# Project roster and saved drafts audit — 2026-12-06

## Findings shown to Noor

| Area | Finding | Result |
| --- | --- | --- |
| Student final-report cover, web and mobile | Add/remove author and editable author/supervisor fields changed report metadata, not actual membership. They nevertheless exposed the wrong authority to students. | Removed add/remove controls; roster fields are read only and derived from active project membership. Backend rejects supplied author/supervisor metadata that differs from department-managed assignments. |
| Supervisor My Projects, demo | A local demo New Project action remained enabled although real mode already disables group creation. | Disabled the demo creation action with an explanation that the Department Head creates groups. |
| Department account routes | Account create/update/delete and invitation operations use session and Department Head guards. | Retained. Integration tests reject student and supervisor attempts. No invitation or email was sent during this work. |
| Department project-group routes | Group create/update and semester-person add/remove use session and Department Head guards. | Retained. Integration tests reject student and supervisor attempts. |
| Mobile project creation | Domain reducer already rejects creation by roles other than Department Head. | Retained. |
| Project team/task UI | Displays linked students/supervisors and assigns tasks; task assignees do not alter membership. | Retained. |
| Chat participants / workshop supervisor notes | These are conversation participants and notes, not project roster mutation. | Retained. |
| Archived submitted reports | Historical author identities and original files must remain intact. | Read-only archived documents retain their stored identities; existing versions were not rewritten. |

This records the inspected membership/account/report paths, not a claim that every unrelated feature underwent a complete security audit.

## Source locations

- `backend/api/src/accounts/controllers/accounts.controller.ts`
- `backend/api/src/project-work/department-project.controller.ts`
- `backend/api/src/reports/repositories/report-workspaces.repository.ts`
- `backend/api/src/reports/services/report-import.service.ts`
- `frontend/student/src/components/FinalReportEditor.tsx`
- `frontend/student/src/lib/reports.tsx`
- `frontend/supervisor/src/pages/supervisor/MyProjects.tsx`
- `mobile/src/native/reports/FinalReportEditor.tsx`
- `mobile/src/domain/workspace.ts`

## Saved drafts and shared templates

- DELETE `/v1/projects/:projectId/report-workspaces/:kind/drafts/:versionId` removes the saved-idea bookmark using `deleted_at`/`deleted_by`. It does not delete immutable versions, uploaded files or the current working document. Repeating removal is safe. Foreign projects, staff roles and read-only archives cannot remove another team’s saved ideas.
- Both editors require confirmation and allow cancellation. A failed request leaves the row visible.
- Sharing consent pins `shared_import_id` to the uploaded PowerPoint. Save & start new and saved-idea removal do not revoke consent or remove the pinned source. Explicit Stop sharing removes it from the library and denies design retrieval.
- Migration backfills only already-allowed permissions using their historical version at the consent time. It never enables sharing for a previously disallowed project.
- New forward migration: `20261206120000_saved_draft_removal_and_pinned_templates`. Applied to the operational Docker database after a private backup, and to the disposable test database. No migration history was rewritten. The migration and schema travel with Git; private backups and secrets do not.

## Native rendering

Removed raw whitespace children in the student-details Disclosure and table controls. Added an AST regression test covering native container children across `mobile/src`.

## Validation

- Sprint 3 API: 120/120 passing; scoped branches 92.79%.
- Sprint 3 shared report tests: 164/164 passing; branches 90.98%. This is the configured shared/report scope, not every legacy editor UI line.
- Mobile: 98/98 passing.
- API build, student/mobile/supervisor TypeScript checks passed. Scoped student/mobile lint has no errors; existing student Fast Refresh/effect dependency warnings remain.
- Real laptop browser checks with Hala: web and Expo Web at 390×844 show canonical read-only roster and no add/remove controls; no Unexpected text node error. Saved-draft confirmation, cancel and removal tested in both UIs with intercepted requests, so no operational saved idea was deleted.
- API tests exercise actual PostgreSQL removal, preserved history, role/project boundaries, sharing persistence after reset and saved-idea deletion, and explicit revocation on a disposable database.
- Physical iPhone remains the separately agreed follow-up. This change does not close all Sprint 3 release acceptance work.


## Follow-up: explicit saved ideas and slide reordering

- Opening a saved idea requires confirmation before replacing unsaved screen edits. It never creates a named snapshot. Start new is a separate confirmed action and does not save/bookmark the current editor first. Explicit Save Draft remains the way to add a saved idea.
- The backend deduplicates active saved bookmarks by meaningful JSON content, ignoring only top-level savedAt/submittedAt/status bookkeeping. Existing immutable history remains intact. Deleting an idea does not revoke template sharing.
- Navigation/export/submission preparation in native editors saves the working document without adding an item to Saved drafts. Failed actions retain editor content.
- Web thumbnails support mouse drag and keyboard Alt+arrows. Native has a drag handle with edge scrolling and screen-reader move actions. Moving a slide preserves its identity, objects and original layout; it stays unsaved until explicit save.
- Archived weekly drafts render read-only on web. Native weekly creation and final/presentation editing also enforce archive state even if an old open flag remains true.
- Student profile omits academic study year; the default program is Bachelor degree in Computer Engineering. Staff notebooks do not receive a student degree label. Historical report originals are preserved.
- Actual laptop verification: both original PDF/presentation draft flows pass the intercepted-write browser test; both web mouse drag and Expo Web native gesture move slide 10 to 4 without operational writes. API report suite: 122/122.
