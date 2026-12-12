# Sprint 3 acceptance — 2026-12-06

Status: implementation and final laptop acceptance complete. Delivery uses the normal GitHub review/merge checks. Physical iPhone acceptance remains a separate follow-up, as agreed; web and Expo Web are the accepted environment.

## Accepted behavior

- Weekly reports are optional, scoped to the project/semester and visible weeks. Feedback remains separate from report writing. Previous semesters remain read only.
- Final reports and presentations retain the original editors. Imports preserve original bytes and import editable content. PDF layout/indexes and PDF/PowerPoint exports are verified.
- Save Draft alone creates a named saved idea. Opening an idea does not create another. Start new confirms replacement without bookmarking the current editor. Existing saved ideas and immutable history remain available; deletion removes the saved bookmark only.
- Shared final-report edits compare base/local/latest versions. Separate edits merge; competing edits require explicit resolution. PostgreSQL revision checks reject stale saves/imports. Working saves never silently replace the submitted snapshot.
- Open windows permit a fresh editable draft after submission; closed windows and archived projects reject edits. Both current supervisor groups remain selectable independently of submission state.
- Student membership and supervisor assignments remain department-managed. Student covers use canonical project members. Student profiles use Bachelor degree / Computer Engineering without academic study year.
- Presentation reordering supports web drag, native touch/edge scrolling and accessible actions. Design changes preserve current text/images, avoid duplicate or hidden content, and keep approved template sharing independent of new drafts.
- AI review is advisory, source-linked and evidence-checked. Archived university originals take priority over demonstration editor summaries. Unverified absence remains a manual check; AI never changes report text, official marks or supervisor approval.

## Release evidence

| Check | Result |
| --- | --- |
| Report API / real PostgreSQL | 123/123; statements 97.37%, branches 92.85%, functions 98.23%, lines 98.14% |
| Web editor scope | 121/121; statements 93.81%, branches 90.56%, functions 95.27%, lines 95.45% |
| Native editor scope | 110/110; statements 93.23%, branches 90.36%, functions 91.11%, lines 95.26% |
| Shared report runtime | 182/182; branches 91.10% |
| Existing native suite after integrating main | 99/99 |
| Shared development-data checks | 20 passed; two optional database-environment cases skipped; new advisory replay additionally verified on real PostgreSQL |
| Types/build/lint | Student/native TypeScript and API build passed; scoped lint has no errors |
| Combined browser acceptance | Web save/reload, teammate mobile save, reverse visibility, actual PDF export, final submission, supervisor feedback/reopen, presentation save/reload/PPTX/PDF/submission; zero browser exceptions |
| Import API | Actual 959,016-byte / 50-page PDF and 50,362,179-byte / 17-slide PPTX; exact SHA-256 preservation, private draft visibility, stale rejection, submitted supervisor access, closed-window rejection |
| Large presentation UI | Actual 50.36 MB Choose PowerPoint upload produced 17 editable slides and replaced the old filename; mutations intercepted |
| Report PDF import | CropBot: 69 pages, 61 text pages, 29 images, four tables; seven source index pages skipped in favour of generated indexes |
| Current/archive UI | Ashraf: two current groups and archived ShopMate; mobile selection retained across tabs, archived work read only, window-write checks intercepted |
| Actual AI provenance | ShopMate review schema 2, 17 findings, 13 with page citations; source hash matches unchanged original, workspace unchanged, advisory only |
| k6 reads | 36 actors; 2,412/2,412 checks; 0% HTTP failures; p95 reads 13.54 ms |
| k6 colliding writes | Two actors; 150/150 checks; 30 accepted saves, 60 expected stale conflicts/retries; p95 writes 71.12 ms |

Coverage gates remain 90% for all four metrics in the explicit API/shared/editor scopes. These are not a claim of 90% for every legacy screen, and local k6 results are not a production capacity guarantee.

The source-selection regression has a targeted unit assertion comparing the exact report extracts and source hash. The first broad acceptance run also exposed test-harness assumptions (operational API routing, default selected group and a one-slide load fixture); the portable browser test now routes every request to the isolated API, selects its explicit project and completes required slide headings through the original controls.

## Persistence and handoff

No operational report, original file, submitted snapshot, membership or password was replaced by acceptance tests. Writes used the dedicated test API3193 and a localhost database ending in _test, or were intercepted. No email was sent. The authorised ShopMate AI refresh appended advisory evidence only; its original report and editor content were compared before/after.

The new credential-free 20261206230000_shopmate_source_advisory update carries that verified result through the existing Docker development-data runner. It requires the exact source hash and archived version, preserves newer local reviews, replays idempotently and uses the normal PENDING-to-SUCCEEDED database guards. It never disables triggers or changes accounts, report content, submissions or approvals. Prior migrations and published shared updates remain unchanged. Hala uses the existing SHARED_PROJECT_DATA=true and docker compose up -d --build db-update workflow, keeping the existing volume.

## Reproduction

- API: TEST_DATABASE_URL pointing to an isolated localhost _test database, then npm run test:sprint3:api in backend/api. Integration fixture accounts are reset only there.
- Editor gates: npm run test:sprint3:editors:web and npm run test:sprint3:editors:native in tools/frontend-quality. The GitHub coverage workflow runs both.
- Shared runtime: npm run test:sprint3:shared in tools/frontend-quality.
- Actual import acceptance: tools/report-release-acceptance.cjs requires DISPOSABLE_TEST=yes, API3193, the _test database, fixture password and explicit PDF/PPTX paths. Report originals are supplied locally; no user documents or credentials are committed.
- Advisory provenance: tools/report-source-provenance.cjs requires explicit local credentials and project name. RUN_ADVISORY_REVIEW=yes is an intentional provider request; otherwise it checks an existing result. It asserts source hash, citations and unchanged workspace.
- Browser round trip: tools/reports-browser.cjs; concurrent UI: tools/report-concurrency.browser.cjs; saved ideas: tools/saved-drafts.browser.cjs. Use their guarded fixture/interception modes.

Sprint 4 is Hala's existing workshop work. Preserve it and its designs when continuing; do not recreate those screens.

## Integration with current main

The current main includes Hala's equipment/communication/meetings work. It was merged without rewriting published history. Conflicts were limited to the API lockfile, Prisma schema and supervisor layout. The merged schema retains every model/field from both branches and passes Prisma validation. Semester routing is retained alongside unread-message and meeting badges. Report API 123/123, shared runtime 182/182, both editor gates, native types/99 tests, supervisor types/lint and the Sprint 4.5 / Sprint 5 API suites (12/12 each) passed on the combined source. Existing lint warnings remain; no layout redesign was introduced to resolve the conflict.


## Grounded-review and storage follow-up — 2026-12-07

The final follow-up keeps the accepted editors, saved ideas, submissions, semester scope and permissions. It adds source-linked content review on web/native without rewriting report content or treating detected content as an academic grade.

- `report-evidence-grounded-v8` selects criterion-scoped passages. Introduction evidence cannot come from Abstract. Heading-only text is not substantive evidence. Local content detection is independent of model confidence, so a model response of manual versus present does not change the observation for the same text.
- Each model evidence ID resolves to its original server-selected passage. Unsupported labels/quotes and claims of absent content cannot become confirmed defects. Positive messages describe observed content and explicitly separate that from complete compliance, page layout or index correspondence.
- Verified advice covers source placeholders such as Figure X, narrow unquantified-performance statements, explicit incomplete-draft declarations and report-stated limitations. It never fabricates measurements, removes a report section or invents an engineering standard.
- Project relevance compares the stored project description and report purpose. A validated match is cached separately by project, kind, exact source SHA-256, project-brief hash and match-engine version. Different files or changed project descriptions require a new decision. A content-review refresh cannot randomly discard an established identity decision for the same inputs.
- Live opt-in regressions used the saved PlanBot and CropBot sources with at most 18,000 selected characters per request. PlanBot was unrelated to CropBot; CropBot matched its project. Checked source locations included PlanBot Figure X (PDF page 17), its qualitative accuracy wording (page 40), and CropBot's own statement about further quantitative evaluation (page 59). These are two reviewed examples, not a measured population accuracy rate.
- Local review persistence was checked against the document revision and content fingerprint before/after; the operational report and saved ideas were unchanged. Only advisory check-run metadata was appended.
- The default report/message file directory now resolves beneath the API directory, independent of the launch working directory. This fixes 404 asset reads after starting the API from the repository root. Explicit `REPORT_FILES_ROOT` configuration remains supported. Actual CropBot final/presentation workspaces, two saved ideas in each, and submitted snapshots decoded successfully through 120 authenticated file reads without mutations.

### Final verification

API Sprint 3: 179 tests passed, with all configured 90% coverage gates retained. Shared report runtime: 190 tests passed. Web/native editor coverage gates both passed (all four metrics above 90%). Native source-review rendering: 4 tests passed. API build, student/native TypeScript and native lint passed; existing hook warnings remain. The PDF extraction regression verifies rotated-page coordinates and text retention. `pdf-lib` is explicitly pinned as an API dev dependency so this test also runs in the isolated API CI install.

The native design-sharing regression checks the most recent permission PATCH and resulting button state; a subsequent template-list GET is expected and must not make a successful revocation fail the test.

### Delivery and data boundaries

Delivery is on `noor` through [PR #76](https://github.com/halaawwad/LabAssist/pull/76), with normal GitHub checks. Main is not merged by this follow-up. Physical iPhone acceptance remains the separately agreed task; web and Expo Web are the accepted laptop environment.

No existing migration, shared-data checksum, account, membership, password or Docker volume is reset. The existing Docker shared-seed/update workflow is unchanged. Database records remain in the existing PostgreSQL volume. Private uploaded file bytes remain under the configured API file root; this change fixes lookup, it does not publish those files or pretend a database-only snapshot contains them. Private `.env`, keys, user PDF/PPTX files and local diagnostic logs are excluded from Git. Another workstation uses its own integration keys and the existing shared development-data workflow.

Reproduction: `npm run test:sprint3:api` in backend/api; `npm run test:sprint3:shared`, `npm run test:sprint3:editors:web`, and `npm run test:sprint3:editors:native` in tools/frontend-quality. Live tools require explicit `--live` for synthetic inputs or `--stored-reports` for the approved local CropBot/PlanBot sources; get approval for the provider payload before sending private report extracts. Local retrieval benchmarks do not call an external service.
