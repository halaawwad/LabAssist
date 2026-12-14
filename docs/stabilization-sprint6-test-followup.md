# Sprint 6 generated-catalog test follow-up

During the stabilization coverage run against an isolated migrated database with external AI calls blocked, three tests failed. These are recorded for Sprint 6; no generation pipeline changes were made as part of stabilization. The observations below describe that run and do not establish a single shared root cause.

1. `backend/api/test/integration/generated-catalog.spec.ts` — `reuses exact matches and serializes generation for all students`: insertion failed with PostgreSQL `23503` on `catalog_parts_category_id_fkey`; the `parts` fallback category was absent in the suite database. Investigate fixture setup and interactions among integration suites.
2. `backend/api/test/integration/generation-student.browser.spec.ts` — `generates from the student catalog and opens the approved model in the lab`: the Generate button was unavailable in the local Windows Chromium run. Investigate browser/test setup and generation prerequisites; the cause has not been established.
3. `backend/api/test/integration/catalog-resolution-db.spec.ts` — `registers the built-ins idempotently, answers them with no AI call, reconciles duplicates and deduplicates concurrent requests`: the ambiguity assertion for `ESP8266` expected rejection, but resolution returned the existing `esp8266_module` identity. Investigate catalog fixtures and matching behavior.

Do not assume that provider calls are necessary to reproduce these failures; retain the external-network block and use fake credentials when investigating. An older coverage log in the local temporary directory records a separate passing run, so results should be reproduced from a clean isolated test database before changing behavior.

## Follow-up results (2026-12-14)

- The original three tests pass in the full backend coverage run against an isolated database: 132 suites and 1,214 tests passed; one suite and four tests were already skipped by the existing configuration. Line coverage was 95.44% and branch coverage 79.41%.
- The missing fallback category was a test fixture interaction: other integration suites removed categories, and the generated-catalog fixture restored `sensors` but not `parts`.
- The ESP8266 registry treated a shared alias as proof that distinct physical variants were duplicates. Identity resolution now distinguishes physical variants and requests clarification for insufficiently specific names. Legacy checkpoint compatibility is retained for an exact requested name.
- The catalog request button could appear for stale search results while the current debounced search was still loading. The browser flow now waits for the current search to be confirmed before allowing a request.

### Historical offline replay limitations

- `generation-degraded-replay.browser.spec.ts`, which is outside the default Jest suite, expects publication of a featureless provisional placeholder when the provider is unavailable. The current publication gate rejects that model for lack of evidence. The test failed; neither its assertion nor the evidence gate was weakened.
- `generation-attempt5-replay.browser.spec.ts`, also outside the default suite, resumed its legacy checkpoint and saved a visually verified component, but its browser did not complete the subsequent UI action in the recorded run. Its exact UI failure remains unresolved. A later diagnostic rerun was inconclusive because the isolated frontend copy was missing local dependencies and workspace files; it was stopped rather than reported as a product failure or a pass.
- The built-in catalog, BME280, attempt 6 and recorded OpenAI browser replays passed offline. The recorded OpenAI replay used mocked responses and no paid requests.
