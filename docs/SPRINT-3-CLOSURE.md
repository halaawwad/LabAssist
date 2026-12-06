# Sprint 3 closure audit — 2026-12-06

Status: concurrency work implemented and verified; sprint closure is not yet declared.

## Concurrent final-report edits

The API continues to require the captured revision and serializes project writes. The shared final-report client now compares the originally loaded document, the editor's local copy, and the latest team draft after a revision conflict. Separate edits are combined and retried once with the latest revision. Competing values, deletion/edit races and structural reorder/insertion conflicts require explicit review in the original web/native editor. Unchosen local changes remain on screen until the user explicitly chooses a replacement. No automatic submission occurs. Every successful save remains an immutable history revision. A newer third edit during resolution triggers another review instead of force-overwriting it. Network failures preserve the conflict for retry; crossed-account operations remain denied. Presentation/reset operations retain the existing conflict guard rather than applying final-report merging.

## Evidence from this follow-up

| Check | Verified result |
| --- | --- |
| API report suites on isolated PostgreSQL at port 5458 | 115/115; branches 92.34%, statements 97.47%, functions 98.16%, lines 98.41% |
| Real overlapping PostgreSQL edits | Two independent blocked connections observed; exactly one 200 and one 409, one added history entry, winning content unchanged by stale retries; FINAL and PRESENTATION |
| Shared report client suites | 160/160; branches 90.98%, statements 97.27%, functions 96.63%, lines 98.55% |
| Mobile existing tests | 97/97 |
| Student web and mobile TypeScript | Passed |
| Scoped editor lint | No errors; existing warnings remain |
| Real UI, separate test API at 3193 | Noor web + Hala Expo Web: separate metadata edits retain both; same-field edit keeps local buffer and presents both copies; explicit mobile resolution persists; reversed race resolves from web |
| Operational CropBot data | Not modified by these tests; no emails, AI calls or submission-window changes to operational projects |

Coverage figures above measure the report API and shared report runtime. They do not establish 90% coverage for every original web/native editor UI line.

## Remaining before declaring Sprint 3 delivered

1. Completed: defined web/native student-editor coverage configurations now enforce 90% lines, branches, functions and statements in CI. Scope and results are listed below.
2. Re-run the final combined acceptance matrix on the release candidate: optional weekly flow and feedback, final/PPTX imports and large files, PDF/PPTX exports, named drafts/history/restore, submission open/close, current/archive groups, and report AI provenance. Individual checks exist in the progress log but the complete final matrix has not been re-certified after all follow-ups.
3. Completed: fresh isolated k6 read and write runs. Read: 36 actors, 2,412/2,412 checks, 0% HTTP failures, p95 reads 13.54 ms. Write contention: 150/150 checks, 30 accepted saves, 60 expected stale-revision conflicts followed by safe retries, p95 writes 71.12 ms. These are local isolated-load results, not production capacity guarantees.
4. Collect final CI/static-analysis evidence and prepare the handoff/merge to main. No main merge is authorized by this concurrency check alone.

Physical iPhone acceptance remains a separate follow-up by the user's earlier decision; laptop web and Expo Web are the current acceptance environment. No new operational migrations or credentials are required by this change. Sprint 4 already contains Hala's workshop work: review/integrate that work after Sprint 3 closes rather than replacing its existing screens.

## Reproduce

API: set an isolated localhost TEST_DATABASE_URL ending in _test, then run npm run test:sprint3:api in backend/api. This resets only that test database's fixture accounts. Shared coverage: npm run test:sprint3:shared --prefix tools/frontend-quality.

The UI concurrency test is tools/report-concurrency.browser.cjs. It requires DISPOSABLE_TEST=yes, TEST_DATABASE_URL containing _test and REPORT_TEST_PASSWORD. It uses the API integration fixture (students 20265001/20265002 and supervisor 3020), verifies the Weekly project fixture name and a separate test API on port 3193. Web/mobile previews remain on 8080/8140; browser requests to 3100 are intercepted and proxied to 3193. Never run this write test with operational data.

## Latest editor verification

Explicit Save Draft creates named ideas; opening an idea and Start new do not silently create bookmarks. Start new has a replacement confirmation and preserves existing saved ideas/history. Duplicate unchanged explicit saves do not add another named idea. PostgreSQL integration: 122/122 passed. Shared runtime: 182/182 passed with 91.10% branches. Native TypeScript passed. UI editor coverage gates remain set to 90% for all four metrics and remain pending; passing cases alone do not close those gates.

Deep editor tests also found and fixed lost custom text when changing presentation templates, duplicate text on repeated template changes, resurrection of hidden content, and web element-layout reset retaining the old positions. These regressions now have targeted assertions.

## Editor coverage release verification — 2026-12-06

The defined student report-editor UI suites now pass all four 90% global gates. Web: statements 93.81%, branches 90.56%, functions 95.27%, lines 95.45%. Native: statements 93.23%, branches 90.36%, functions 91.11%, lines 95.26%. These gates cover the editor files listed explicitly in the two new Vitest configs; they do not claim 90% across every supervisor or legacy project screen. The GitHub frontend coverage workflow now runs both commands after installing native dependencies.

The tests cover explicit saved ideas versus working saves/history, start-new confirmation and failure, hidden-content preservation, template text retention/idempotence, layout reset, safe restore validation, disjoint/stale edit handling, optional/archived weeks, native file sharing failures, import validation and slide reorder/cancellation. The restore invalid-content regression failed before the fix and passed afterwards. TypeScript passed for student/native; targeted student lint has no errors and one existing hook warning. Browser start-new/reopen checks passed for FINAL/PRESENTATION with all workspace mutations intercepted. No operational report contents were replaced. Final combined acceptance and remote CI remain required before delivery.

## Combined laptop acceptance — 2026-12-06

`tools/reports-browser.cjs` passed web save/reload, the same team draft on Expo Web, mobile edits back on web, real PDF export, immutable final submission, supervisor revision feedback returned to the student, supervisor reopen, presentation save/reload, real PowerPoint/PDF exports and presentation submission. Zero browser exceptions. The script proxies every browser API call to the isolated API3193 and selects the explicit fixture project; no operational report writes occurred. It prepares required test slide headings through the original editor controls rather than bypassing submission readiness.

Latest scoped counts: web editors 121/121; native editors 110/110; shared runtime 182/182; report API 122/122; existing native tests 98/98. Final remote CI evidence remains pending. Existing individual archive/import/large-file validation checks remain documented separately; this round-trip alone is not a claim that every manual or physical-device scenario was rerun.
