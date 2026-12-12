# Sprint 3A: connected weekly reports

Current closure status (2026-12-06): see [the Sprint 3 closure audit](SPRINT-3-CLOSURE.md) for verified concurrency results and the remaining delivery checks. The early 3A/3B checkpoints below are historical; later follow-ups supersede their implementation and migration notes.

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

## Sprint 3B integration update — 2026-12-03

Original final-report and presentation editors and supervisor review screens are retained. The existing API now provides project-scoped drafts, revision checks, immutable submissions, review feedback, manual ABET checklists, editing windows, version history and restore. Account changes and ambiguous retries are guarded. The supervisor sees submitted content only.

Private large media and the original PowerPoint package use the existing authenticated report-file service in bounded chunks; they are rehydrated for editing/export. Public workspace export refuses private media manifests rather than publishing broken file references. Private files require a separate authorized storage backup/transfer and are never committed to Git.

Verification evidence (disposable PostgreSQL 17 clone, not operational data):

- Reports API: 74 tests passed across four suites on the previous API verification run.
- Shared report clients: 46 tests passed; 98.82% statements, 93.92% branches, 100% functions, 99.61% lines. These figures cover the shared report runtime, not every legacy editor UI line.
- Student and mobile type checks and supervisor production build passed.
- Desktop end-to-end: student web save/reload, teammate Expo Web reading the same draft, mobile save visible on web, original PDF export, confirmed submission, write lock, supervisor revision request, returned student feedback and supervisor reopen passed with zero browser exceptions.
- Presentation browser acceptance: original draft save/reload, eight-slide editable PowerPoint export, PDF export, confirmed submission and write lock passed with zero browser exceptions. Exported PDFs have valid signatures; the PowerPoint ZIP and every slide XML were validated.
- The review timestamp regression found during browser acceptance is covered by a new test. Existing calendar UI receives calendar dates; server timestamps remain intact.
- Earlier report k6 run: 36 simultaneous actors (30 students, five supervisors, one workshop manager), 2,277 checks passed, zero HTTP failures, read p95 82.05 ms. Authenticated report quotas are per verified user; public authentication quotas remain IP-based.

Reproduce shared coverage: `npm run test:sprint3:shared --prefix tools/frontend-quality`. CI runs this same 90% gate. Browser acceptance is `node tools/reports-browser.cjs` from the repository root. It requires explicit `DISPOSABLE_TEST=yes`, a localhost `TEST_DATABASE_URL` ending in `_test`, localhost `API_URL`, `REPORT_PROJECT_ID`, `REPORT_STUDENT_ID`, `REPORT_TEAMMATE_ID`, `REPORT_SUPERVISOR_ID` and `REPORT_TEST_PASSWORD`. Optional `STUDENT_WEB_URL`, `SUPERVISOR_WEB_URL`, `MOBILE_WEB_URL`, `CHROME_PATH` select the running test previews/browser. Credentials are environment-only; artifacts stay in ignored `.local/`. This test writes and submits a draft in the isolated fixture and reopens it afterward; never point it at operational data.

Still open before sprint closure: complete original PowerPoint import/large-media acceptance, remaining native/web UI coverage and full regression/standalone CI verification, static analysis, and backup plus safe deployment of the two new migrations to the operational database. Physical iPhone acceptance remains a separate follow-up. No claim of final sprint closure or GitHub publication is made by these local results.

## CropBot PDF reference layout — 2026-12-04

The supplied CropBot PDF controls cover proportions and report typography; the supplied university Word form remains the requirements authority. Cover title/subtitle/body sizes follow the measured reference (approximately 24.8/17.2/12 PDF points), with a small project mark in the existing gap above author details. Latin text uses the bundled licensed Tinos face, retaining Amiri for Arabic paragraphs. Cover preview scales the complete A4 composition; student IDs remain alongside names. Main report margins, centered chapter headings and 18-point measured paragraph baselines follow the reference style. The Word-required degree statement is retained when specialization is filled.

The shared PDF generator leaves the cover unnumbered, uses Roman front-matter labels, resets at Introduction and computes contents/figure/table destinations through converged physical-page positions. A generated test with 65 subsections exercised multipage contents and continuation folios; actual PDF text extraction verified every page label and figure/table destination. Web/mobile type checks, supervisor build and 48 shared tests passed. The mobile offline report engine was rebuilt with embedded fonts and the same generator. Physical iPhone rendering remains unverified. Original report documents and historical submission contents were not rewritten.

Run `node tools/report-layout.browser.cjs` against a running student Vite preview (optional STUDENT_WEB_URL and CHROME_PATH) to reproduce the PDF layout artifact without login, database writes or AI requests. Output is ignored .local/reports-layout-check.pdf plus its physical-position map.

## Completed ShopMate archive verification — 2026-12-04

The original published final PDF (50 pages) and original PowerPoint (15 slides) are now preserved in PostgreSQL project_source_documents, including exact bytes, fixed source URL, SHA-256, page count and extracted PDF review text. They are fetched from fixed public university URLs by the repeatable development updater; original binary files are not committed to Git. Existing Docker volume/backups contain the originals. Student and supervisor web original-PDF downloads were byte-identical to the university source; archived student PowerPoint loading/export was verified against the original hash. Student/supervisor read-only scopes remain enforced. The original editor screens remain for current projects.

The chosen two-student archived group has 16 synthetic weekly reports across October–January and 87 explicit synthetic weekday attendance records per student. Weekly progress and review notes are demo data, not the authors’ real historical log. Earlier records/submissions were preserved. Historical student attendance now includes enrolled past semesters and displays recorded days without inventing historical absences. Web and mobile-laptop original-PDF and saved advisory-review views passed with zero page exceptions; physical iPhone remains a separate check.

A real, explicitly approved Groq review of selected public ShopMate report extracts completed successfully against the supplied university Word rubric: 17 criteria, suggestions only, no report edits or official mark. Result and provenance are stored in report_check_runs inside Docker. The review uses selected extracts, not complete verification of all 50 pages. Uploaded draft review is now available through explicit in-screen consent; no uploaded private draft was sent during automated verification. Advisory results are excluded from publishable shared-data files and remain in the local database/backup. Other developers can replay originals/history using the updater; external AI review requires separate user consent. No email was sent.

## Weekly tasks and uploaded originals — 2026-12-04

Student Team and Project task lists now select Monday–Sunday weeks, default to the current week and offer next week plus every stored task week. Undated legacy tasks retain their own bucket; a new undated task uses its creation week. Future deadlines place tasks in the corresponding future week. Semester membership, historical tasks and overall project progress remain intact. Ashraf 7013 was checked in the operational database and actual web semester picker: CropBot and Parking System in the current term, ShopMate in the previous term, read-only. No supervisor assignment was changed.

The additive report_imports migration stores immutable PDF/PPTX originals, SHA-256, extracted text and section/slide mappings in PostgreSQL. Uploads use optimistic document revisions and existing report save/submit/history rules. Editor fields and referenced assets are retained. Students can read their draft source; supervisors can only fetch the source referenced by a submitted version. Archived source replacement is forbidden. Reports expose detected university-rubric sections for manual confirmation, and imported presentations retain actual slides. Image-only PDF content requires manual review; no text or experiments are invented. Optional Groq reviews use separate final-report and presentation rubrics, require a user choice in the interface, and never edit source files or award official grades. Private imports and their references must not be exported as public seed data; include PostgreSQL in private database backups.

Isolated PostgreSQL acceptance verified actual PDF and PPTX parsing, byte-identical download, hidden unsubmitted sources, supervisor access after submission and archive write rejection. Operational migration was applied after a private backup and preserved all 40 projects. No operational account password was changed and no mail was sent. Physical iPhone remains deferred.

Final verification for this increment: 91 scoped report API tests passed (98.21% lines, 91.83% branches); 64 shared report/frontend tests passed (99.52% lines, 92.69% branches); 17 project-work integration tests passed. Shared coverage does not represent every native or legacy UI line. Student and mobile type checks, supervisor production build, Prisma validation/generation and API build passed. Desktop browser acceptance verified web PDF upload/reload, weekly task selection and the native laptop upload/original/section controls with zero browser exceptions. Operational Ashraf archive selection and original-source downloads were rechecked after API restart. No private uploaded report was sent to Groq by these tests.


## Uploaded PDF editing and evidence-based review — 2026-12-04

The uploaded PDF can be edited from the original final-report screen while the project is writable, its submission window is open, and the report is not submitted. Students select searchable text or place a new text box, apply changes, then save a new PDF draft through the existing authenticated import service with its captured report revision. Changed pages become static images with replacement text and a rebuilt searchable layer; the replaced text is omitted. Unchanged pages are copied. Page reflow, retaining interactive fields/links on changed pages, and arbitrary source-font preservation are not supported. Original uploads and prior report versions remain stored. Import events refresh the workspace revision and source panel before subsequent submission.

The advisory sidebar reports the percentage of applicable criteria with verified evidence, alongside separate counts for improvements, missing items, manual checks and non-applicable criteria. It is not an academic grade. Model quotes are verified against normalized source extracts and linked to source pages. Unverifiable positive findings and unsupported absence claims become manual checks. Summaries derive from validated statuses rather than repeating unsupported model claims. Old cached results can be updated; private extracts require explicit consent. Editing the PDF creates a new report version and does not reuse the earlier version's review.


## Original-editor import and restore follow-up — 2026-12-04

Uploaded final PDFs now offer a local conversion preview into the original report editor. The upload flow opens that preview automatically; the student must explicitly confirm before the current draft is replaced. Text, detectable embedded figures and tabular rows become editable original-editor blocks. The university cover and automatic indexes replace source cover/index pages. Source-page provenance and conversion warnings remain stored, and the original PDF remains available through prior report versions. Conversion is heuristic: reading order, formulas, vector drawings, table cells and scanned pages require review. CropBot's 69-page reference produced 29 image blocks and four detected tables; seven index pages were intentionally replaced by generated indexes. The complete structured result passed the database's draft and submission content validators in a read-only transaction.

Restore now refreshes the source preview as well as the editable workspace, clears the obsolete generated-PDF preview, and displays a prominent confirmation naming the selected version. Backend immutable-history behavior remains unchanged.

Final-report AI review is opened separately from the original editing screen. Its findings use a reading list rather than a card matrix; detected-source accordions are not displayed above the editor. Native report reviews use the saved editor text rather than stale original PDF extracts. Original-editor saves retain conversion metadata. Presentation AI panels have been removed from student web/native editors; existing stored review records and server endpoints remain compatible.

New uploaded PowerPoints load into the original slide canvas without depending on archived-source metadata. Saved imported objects take precedence over reparsing the untouched original, so edits survive reload. Concurrent web editor/upload-panel initialization now shares one scoped presentation store, preventing a second unloaded store from making an editable presentation appear locked. Actual 15-slide ShopMate input was edited, saved and reloaded through isolated browser transport; operational presentation data was unchanged by this verification. Unsupported PowerPoint preview features remain covered by the importer compatibility warning; the original package is retained for PowerPoint export.


### Completed presentation design library and upload status
- The existing web/mobile design libraries discover completed-project presentation designs from PostgreSQL source documents and approved imported submissions. ShopMate is available without a local seed copy.
- The API generates a new blank OOXML package from geometry, colours and typography. It excludes source text, pictures, notes, metadata, links and embedded files. It does not expose the original source file through the library.
- Applying a design keeps current project writing/photos and uses the normal draft/history/export workflow. Complex graphics and image-based design elements are not copied.
- Legacy .ppt is rejected before upload with Save As .pptx guidance. Existing file labels say Previously saved file, so failed or oversized uploads cannot masquerade as a new successful save.
- Replacement PowerPoint uploads invalidate the prior imported canvas package, preserving earlier versions while loading the new file.


### Upload capacity, author consent and completed-project data
- Forward migration 20261204235000 raises imported PDF/PPTX size to 100,000,000 bytes and adds per-project design-sharing consent. Existing immutable uploads remain untouched. Current demo completed teams have explicit seeded consent; all other projects default to no sharing, with student-controlled revocation.
- Shared student templates appear as preview cards within the existing design grid. The catalogue requires completion, an eligible source and author consent. Only generated design geometry/typography is exposed.
- Attachment traffic has a separate authenticated account quota (360/minute), draft workspaces 180/minute, source reads a distinct bucket, imports 10/minute; auth/IP abuse limits remain unchanged. Automatic PDF conversion skips already-converted content and does not fetch AI reviews while importing.
- Existing student dashboard components now read the current account's project, members, task progress, issues and dates. ShopMate shows Completed/100%, not the static CropBot demo.
- Shared development update 20261204235500 adds 96 explicitly synthetic DONE tasks across 16 historical weeks, preserving the three existing tasks (99 total). Archived selectors list historical task weeks only. Trigger guards are restored within the updater transaction.
- Actual local CroBot_final.pptx (50,362,179 bytes, 17 slides) passed server inspection and browser upload/import with transport writes intercepted. CropBot PDF conversion passed without 429 with file/draft writes intercepted; the operational draft was not overwritten by the test.


### Stationery margins and original presentation templates
- PDF body flow reserves 175pt at the top and 84pt at the bottom on every A4 page, including automatic paragraph continuations. A 23-page rendered fixture passed text-boundary checks and visual review; the university header/footer artwork and cover composition are preserved.
- Shared presentation templates now retain source slide/master/layout/theme OOXML instead of reconstructing a subset of geometry. Text and photos are removed; notes, personal metadata, hyperlinks, charts and embedded files are excluded. Grouping, transforms, styles, fonts and solid/vector design elements stay in their original parts. Some advanced PowerPoint features still have simplified browser previews; downloaded PowerPoint retains the cleaned original design parts.
- All template layouts are available; the web picker adds any original layout, and New slide in this style clones the current layout with blank writing/photo content. Mobile adds a matching blank slide through the same shared helper. Existing writing is retained when applying the template.
- Student Bun and supervisor npm lockfiles include shared PDF dependencies so a fresh collaborator/CI checkout can build independently.


### Saved ideas and template switching (5 December 2026)

- Final report and presentation editors now expose **Saved drafts** independently of edit history. Explicit Save Draft stores an immutable named snapshot tied to the team project; ordinary version history is unchanged.
- **Save & start new** first saves the current idea, then creates an empty working document. Project cover details remain. Opening a saved idea first preserves the current work and uses the existing revision-checked restore path. Failed/conflicting saves never clear the screen.
- Forward migration `20261205010000_named_report_drafts` adds bookmark records referencing immutable report versions; original imported files and attached assets remain in existing version storage. The migration was applied to the persistent Docker development database and the isolated test database.
- Explore templates remains available for editable imported decks. Changing to a built-in design preserves current text, photos and notes; completed-project designs retain the original template layout source.
- API integration exercises both report kinds, team sharing, private access, invalid names, stale revisions, reset and full restoration. Browser regression: `DRAFT_TEST_EMAIL=... DRAFT_TEST_PASSWORD=... node tools/saved-drafts.browser.cjs` (writes intercepted).
- Fixed student formatting/type lint, mobile external-state synchronization lint, authenticated report quota coverage, purchase AI 45-second timeout regression, and Prisma schema introspection drift. No coverage threshold was reduced.

- CI follow-up: refreshed legacy team-task fixtures to real ISO dates and added the missing native week-picker mock. Added archived/empty-week regressions and disabled completed-project task edits in both task summaries. Sprint 2 scoped branches: web 91.48%, native 93.57%; thresholds remain 90%.


### Review facts and imported slide extension — 5 December 2026

- Current editor facts override saved advisory claims in the displayed findings and score: incomplete cover/disclaimer cannot pass, and a measured multi-page Abstract is marked for improvement. Before pagination the Abstract page limit remains unverified. Cover evidence is rendered as readable fields; unsupported manual findings do not instruct students to invent measurements or add unrelated standards.
- Adding an imported slide now reuses the original slide source/layout, shapes, fonts, colours and text positions, with fresh title/body placeholders and no copied project photos or writing. The canvas clips off-slide PowerPoint decoration. The internal 960-wide coordinate system is used rather than the source file's EMU dimensions. Web and native use the same helper.
- Explicit design-sharing consent now makes the current uploaded presentation design eligible immediately, before project completion or supervisor approval. Revocation and membership checks remain unchanged; only server-sanitised blank OOXML is returned. The current upload is preferred over older approved sources. The gallery refreshes when opened and after mobile consent changes.
- Live browser verification found CropBot (23 layouts) alongside ShopMate after existing student consent; adding/saving the new styled slide was tested with writes intercepted. No operational report was overwritten. Shared Sprint 3 suite: 143 tests passed, scoped branch coverage 90.73% on the verification run.


### Open-window revisions and supervisor slide positioning — 5 December 2026

- While the final/presentation submission window is open, current students can edit/save/import another draft after submission. Saving atomically creates a new draft revision; it does not change the immutable submitted snapshot or its feedback. Only explicit resubmission replaces the current submitted version. Closed/expired windows, archive restrictions, current memberships and optimistic conflicts remain enforced.
- Forward migrations `20261205210000_edit_open_report_submissions` and `20261205210500_preserve_supervisor_reopen_notifications` update draft guards/functions and keep supervisor-only reopen notifications separate from student edits. Applied to Docker after a private backup; no existing report or account was reset.
- The supervisor presentation canvas is aligned below its toolbar instead of vertically centred alongside the full thumbnail rail. Read-only browser checks exercise thumbnail navigation and assert that the selected frame starts within 20px of its stage top.
- API Sprint 3 integration passes 113 tests, including open-window edits/resubmission, preserved prior snapshot, closed-window denial and stale-write rejection. Shared report coverage remains above 90%. Physical iPhone remains a separate follow-up.

- Supervisor slide rendering prefers the immutable submitted editor deck when available, instead of reparsing the older uploaded original over it. A browser fixture injects a marker in a submitted slide and verifies it survives original-file availability and thumbnail navigation.


## Mobile report parity follow-up — 2026-12-05

- Supervisor weekly/final/presentation reports have a semester picker, retained when switching report tabs. Current and archived projects remain separate; weekly submissions are grouped under their project instead of a long repeated project-card list.
- Archived reports keep read-only controls; supervisor restore/reopen/review actions are not offered for archived work. Students retain restore access while their submission window is open.
- History opens as a compact, scrollable sheet with an explanation when restore is unavailable, rather than an almost-empty full-screen modal.
- Weekly report keeps the accepted width-fitted paper layout, with no zoom toolbar or inner scrolling. Supervisor feedback appears below the sheet at readable phone text size.
- Native AI review uses readable criterion/status labels, collapsible evidence and suggestions, shared review reconciliation, and current cover/abstract checks. Legacy review schemas are identified and are not shown as a misleading numeric score. No AI request was sent during this follow-up.
- Original university files and the distinction between original files and demo activity remain preserved. Archive notices are available in a disclosure. Presentation has no report-AI panel.
- Fixed the stray text child in presentation import/export and hid student saved-draft actions from supervisors. Loaded submission feedback is retained in the report workspace.

Validation: mobile unit tests 96/96; mobile TypeScript; scoped ESLint (no errors); desktop browser at 390×844 checked current CropBot versus archived ShopMate, retained semester across tabs, grouped report list, readable saved AI review, compact history, archive read-only controls, student restore enabled with open window, and import/export without unexpected text-node errors. Browser checks did not save/restore documents, submit feedback, send emails, or run AI. Physical iPhone validation remains separate. This is a Sprint 3 report-flow check, not a claim that every unrelated application feature was retested.

### Mobile PDF font fix — 2026-12-06
The offline report engine now embeds every TTF registered by the original web renderer, including Tinos regular/bold as well as Amiri. The build validates font signatures, and a regression test checks that the generated bundle contains the actual font bytes with no unresolved report-fonts URLs. Verified offline PDF generation, rendered A4 cover and Arabic/English text pages, and actual student Preview PDF at 390x844 without browser errors. Mobile tests: 97/97. Previous follow-up CI at 84f09a0 completed successfully, including frontend coverage and Mobile checks.


### Supervisor mobile submission controls — 2026-12-06
All assigned groups in the selected semester are selectable independently of whether they have submitted a report. Final-report and presentation tabs retain the chosen group and expose that group's open/close submission window via the existing revision-checked API. Empty groups have an explicit no-submission message. Archived controls remain read-only. A student's newer private draft no longer hides the prior submitted snapshot from the supervisor. Added tools/mobile-submission-controls.browser.cjs (requires REPORT_SUPERVISOR_ID and REPORT_TEST_PASSWORD; intercepts all window writes). Verified no-submission opening/closing with correct revisions, two current-semester group choices, selection retained across tabs, archived PDF/report access, and submitted-snapshot visibility while document state is DRAFT. Mobile 97/97, TypeScript passed, scoped lint has no errors. No real submission-window settings were changed by these browser tests.


### Supervisor submitted PDF data parity — 2026-12-06
Verified the actual API: Ashraf has CropBot and Multi-Floor Automated Parking System in the current semester, plus archived ShopMate. CropBot's final report has a submitted, approved version 26 while its newer team workspace is DRAFT revision 42. Native loads and decodes the selected submitted snapshot (including report-file asset references) before mounting its viewer; Refresh reports reloads metadata and content without presenting an empty editor buffer. Added tools/supervisor-mobile-submitted-pdf.browser.cjs using credentials from environment variables. Actual phone-size test: both current projects selectable; after Refresh reports, CropBot Preview PDF generated from 14 sections, 444 blocks and 29 images, with zero unresolved asset references and no browser errors. Submission-control browser checks and mobile 97/97 passed. No project data, submissions or permissions changed.



## Concurrent team editing — 2026-12-06
Implemented three-way final-report merging for separate edits and explicit conflict review on web/native for the same values. Two real PostgreSQL connections prove CAS exclusion, and live web/mobile tests prove both disjoint edits survive and either interface can review a competing field without losing its local buffer. API 115/115; shared 160/160 (90.98% branches); mobile 97/97. All write checks used the dedicated test database and API3193. Full evidence and remaining closure work: [SPRINT-3-CLOSURE.md](SPRINT-3-CLOSURE.md).


## Release-candidate follow-up — 2026-12-06

Implemented explicit-only saved ideas, start-new without saving, duplicate snapshot prevention, visible confirmed draft deletion, and stable design sharing. Added slide drag ordering to web and native with identity-preserving moves and native edge scrolling. Removed student academic-year presentation and defaulted new report covers to Computer Engineering. Rechecked archived report write controls.

Validated API 122/122; shared report runtime 182/182 (91.10% branches); mobile 98/98. Real web/native gesture checks moved slide 10 to 4 without operational writes. Intercepted browser checks exercised start-new and reopening in both report kinds without adding named snapshots. Read k6: 36 actors, 2412/2412 checks, 0% HTTP failures, p95 reads 13.54 ms and login 2.01 s. Write k6: 2 colliding actors, 150/150 checks, 30 accepted saves and 60 expected stale conflicts, p95 writes 71.12 ms. Tests used only isolated localhost databases/APIs. See `test:load:reports:write` and the guarded load script; private actor files/tokens remain ignored.

New complete editor coverage configurations are being verified. Their 90% gates remain unchanged; passing shared/API coverage does not replace the editor coverage requirement. Sprint 3 is not yet declared closed until those gates and combined release acceptance are complete.

## Editor coverage release verification — 2026-12-06

The defined student report-editor UI suites now pass all four 90% global gates. Web: statements 93.81%, branches 90.56%, functions 95.27%, lines 95.45%. Native: statements 93.23%, branches 90.36%, functions 91.11%, lines 95.26%. These gates cover the editor files listed explicitly in the two new Vitest configs; they do not claim 90% across every supervisor or legacy project screen. The GitHub frontend coverage workflow now runs both commands after installing native dependencies.

The tests cover explicit saved ideas versus working saves/history, start-new confirmation and failure, hidden-content preservation, template text retention/idempotence, layout reset, safe restore validation, disjoint/stale edit handling, optional/archived weeks, native file sharing failures, import validation and slide reorder/cancellation. The restore invalid-content regression failed before the fix and passed afterwards. TypeScript passed for student/native; targeted student lint has no errors and one existing hook warning. Browser start-new/reopen checks passed for FINAL/PRESENTATION with all workspace mutations intercepted. No operational report contents were replaced. Final combined acceptance and remote CI remain required before delivery.

## Combined laptop acceptance — 2026-12-06

`tools/reports-browser.cjs` passed web save/reload, the same team draft on Expo Web, mobile edits back on web, real PDF export, immutable final submission, supervisor revision feedback returned to the student, supervisor reopen, presentation save/reload, real PowerPoint/PDF exports and presentation submission. Zero browser exceptions. The script proxies every browser API call to the isolated API3193 and selects the explicit fixture project; no operational report writes occurred. It prepares required test slide headings through the original editor controls rather than bypassing submission readiness.

Latest scoped counts: web editors 121/121; native editors 110/110; shared runtime 182/182; report API 122/122; existing native tests 98/98. Final remote CI evidence remains pending. Existing individual archive/import/large-file validation checks remain documented separately; this round-trip alone is not a claim that every manual or physical-device scenario was rerun.

## Final acceptance completed — 2026-12-06

The remaining import/large-file/archive/advisory checks passed. Found and fixed source selection when re-reviewing an archived original alongside demonstration editor content. Full report API now 123/123, 92.85% branches. Fresh ShopMate Groq review is schema 2 with 17 findings and 13 cited findings; source bytes and workspace unchanged. Credential-free advisory evidence is packaged in the guarded Docker shared update and verified for transactional replay. See SPRINT-3-CLOSURE.md for the final matrix.


## Grounded review and delivery follow-up — 2026-12-07

The final AI/source and file-storage follow-up is recorded in [SPRINT-3-CLOSURE.md](SPRINT-3-CLOSURE.md#grounded-review-and-storage-follow-up--2026-12-07). It adds criterion-bound evidence, stable local content detection, separately cached project relevance, explicit source-backed advice and a launch-directory-independent report-file root. Report text, editor designs, saved ideas, submission snapshots and existing Docker data are preserved. Latest API verification: 179 tests; shared runtime: 190 tests; both full editor coverage gates pass. Physical iPhone remains a separate follow-up. Delivery targets `noor` and PR #76, with remote checks tracked on the PR.
