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

1. Finish a defined Sprint 3 editor UI coverage scope for both web and native and enforce the agreed 90% thresholds; current shared-runtime/API coverage must not be represented as full-editor coverage.
2. Re-run the final combined acceptance matrix on the release candidate: optional weekly flow and feedback, final/PPTX imports and large files, PDF/PPTX exports, named drafts/history/restore, submission open/close, current/archive groups, and report AI provenance. Individual checks exist in the progress log but the complete final matrix has not been re-certified after all follow-ups.
3. Refresh the k6 release-candidate result including simultaneous-save contention/retries, not only report reads. The earlier 36-actor read run is historical evidence, not this new write-contention result.
4. Collect final CI/static-analysis evidence and prepare the handoff/merge to main. No main merge is authorized by this concurrency check alone.

Physical iPhone acceptance remains a separate follow-up by the user's earlier decision; laptop web and Expo Web are the current acceptance environment. No new operational migrations or credentials are required by this change. Sprint 4 already contains Hala's workshop work: review/integrate that work after Sprint 3 closes rather than replacing its existing screens.

## Reproduce

API: set an isolated localhost TEST_DATABASE_URL ending in _test, then run npm run test:sprint3:api in backend/api. This resets only that test database's fixture accounts. Shared coverage: npm run test:sprint3:shared --prefix tools/frontend-quality.

The UI concurrency test is tools/report-concurrency.browser.cjs. It requires DISPOSABLE_TEST=yes, TEST_DATABASE_URL containing _test and REPORT_TEST_PASSWORD. It uses the API integration fixture (students 20265001/20265002 and supervisor 3020), verifies the Weekly project fixture name and a separate test API on port 3193. Web/mobile previews remain on 8080/8140; browser requests to 3100 are intercepted and proxied to 3193. Never run this write test with operational data.
