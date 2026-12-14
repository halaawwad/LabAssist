# Sprint 7 — Circuit lab and My Circuits

Implementation follow-up: 2026-12-08. This is Sprint 7 (Noor), not Workshop Sprint 4. Scope follows page 4 of the supplied sprint agreement.

## Data flow

Existing circuit SQL functions remain the authority for membership, ownership, frozen versions, revision conflicts, team sharing, publication access and independent forks. New session-protected endpoints:

- GET /v1/circuits/workspace: readable personal/team/archive circuits, saved versions, own projects, published library and relevant copy requests.
- GET /v1/circuits/catalog: sealed catalog models and their real pin metadata.
- POST /v1/circuits/commands: create, save, restore, rename, share, publish, publication-access, fork, request-copy, decide-copy, retire, unretire, duplicate.
- GET /v1/circuits/publications?search=&cursor=: keyset-paged title, student, project and component search.
- GET /v1/circuits/publications/:id: exact permitted immutable publication.

Only STUDENT sessions can use these endpoints. Actor identity comes from SessionGuard, never from a submitted owner id. Every mutation delegates to the existing database rules or locks the document and checks owner plus expected revision. Restoring creates a new immutable version. Archiving is reversible and keeps every version. No account invitation, email or messaging operation is invoked.

The additive migration 20261208140000_circuit_retirement adds retired_at; no applied migration was edited. It was applied to the same configured local PostgreSQL Docker database, and separately to the dedicated test database. Keep the current .env and Docker volume. Do not reset, reseed or drop the database to run this feature. The normal Docker db-update build includes this new migration.

## Clients and UI

The original web LabEngine, models, wiring tools, inspector, history and folder-card design remain in use. Real API mode now saves current circuits to the server instead of browser-only storage. Failed requests retain screen edits and do not substitute the Smart Greenhouse demo. Explicit demo/preview mode remains local. Browser drafts are preserved and can be imported explicitly as independent copies into the signed-in account.

My Circuits opens exact saved versions from the moving cards. Personal/team filtering and owner-only rename are provided. An expandable panel contains team project selection, publication controls, the searchable student library, copy requests and reversible folder archives. A saved publication is read only; editing requires an allowed independent fork. Publishing a different draft never mutates an already-published version.

Mobile uses the same workspace and command endpoints through the existing authenticated client. Existing workbench, saved circuits, wiring and fullscreen viewer remain. Saved instance IDs, rotations, wire IDs, gauges and control points survive serialization. The native offline viewer applies rotation to both geometry and wire endpoints. Generated viewer output was regenerated from mobile/tools/lab-viewer.ts, not hand-edited.

Pin order is not assumed portable. shared/circuits/contracts.ts maps renderer pin names to sealed catalog pin indexes; saved names map back for rendering. Unknown models or endpoints are rejected. The shared/circuits/validate.ts net checks are reused by web and mobile. Connection validation is not a complete electrical simulator, and unverified catalog/electrical data is not invented.

## Verification completed

- Backend: **53/53 tests passed** across four suites. Measured Sprint 7 controller/input coverage: statements 97.85%, branches 95.71%, functions 95.83%, lines 99%. `npm run test:sprint7` enforces 90% for all four metrics in that explicit scope.
- Real simultaneous saves yield exactly one successful save and one 409; retry receipts replay the same successful result without adding another version. Reusing a request key for a changed payload is rejected.
- Student: **155/155 tests passed** across 37 files, including conflict retention, rapid edit/undo ordering, exact canonical pins, HTTP error handling, immutable versions and folder cards.
- Mobile: **101/101 existing tests passed**, plus **5 native sharing interaction tests** (permission requests, independent forks, publication snapshots, remote paging/search, busy/restore controls). The inherited equipment regression suite also passed during development (36 additional tests).
- Web/mobile/API typechecks passed. Student production build and native iOS Expo export passed. Mobile and student lint have zero errors; pre-existing warnings remain. Regenerated the original offline 3D viewer from its source.
- Latest k6 rerun on the updated API: **33/33 checks**, 0 failed HTTP requests, exactly one save winner/one conflict, p95 **145.71 ms**. Short local verification, not production capacity certification.
- Manual UI check in Noor's existing account: original `Sprint 7 · حفظ تجريبي` retained its three versions and Arduino Uno after reload. `Duplicate saved circuit` created a separate private folder with the same component; both folders appear in My Circuits. These clearly labeled test folders remain for review.
- Applied additive retry-receipt migration `20261208180000_circuit_mutation_receipts` to the existing configured Docker database; no reset/reseed. Restarted port 3100 API on the tested build. Test-only port 3199 API was stopped after k6.

## Additional safeguards

The shared `CircuitIntents` operation key survives uncertain retries. Server receipts are actor-scoped, transactional and hash the command. Unsaved edits cannot be overwritten by changing sharing/history; callers can explicitly save an independent personal copy to recover a conflict. Metadata changes install the returned saved graph as well as its revision. Mobile retains voltage/resistance/enabled settings and exposes selected-wire color/delete controls. Unknown or contradictory canonical pin names are rejected rather than guessed.

Load reproduction uses tools/sprint7-load-fixture.ts, test/load/circuits.k6.js, a separate test API on port 3199, and TEST_DATABASE_URL ending in _test. Credentials are generated only for test accounts and saved to gitignored .local/sprint7-circuit-fixture.json. They must never be committed or used against the real project database. The test API was stopped after the run.

## Acceptance still required

The Arabic Sprint 7 PDF provides ready names, component/pin connections, version labels, the Noor/Hala conflict sequence and copy/permission checks. Physical-device acceptance, Sonar and clean remote CI/PR review are not claimed complete. No push, merge, real publication or message was performed in this follow-up. These remaining release gates must be distinguished from the completed local implementation and tests.

## Project-stage demonstration data (2026-12-08)

Shared update `20261208213000_sprint7_project_circuits.cjs` adds one CropBot first-week folder with two distinct nonempty snapshots and seven ShopMate folders with three distinct snapshots each. Original Noor/Hala and Eman/Toqa memberships are preserved; both members see the team folders. Older review folders are reversibly archived. Obstacle detection and Cart display and input are published with copy permission. These are development examples, not recovered original student hardware designs.

Run `npx tsx tools/prepare-sprint7-circuits.ts` from backend/api to validate all 23 snapshots against real SQL/catalog endpoints and shared wiring checks. `--apply` applies only this named update transactionally using the standard shared-data checksum record, without duplicating versions. No account credentials or messages are created. The battery/source is set to 9 V and connected to UNO VIN plus common ground. UNO A4/SDA and A5/SCL aliases are validated correctly, with crossed buses still rejected; the official Arduino pinout is cited in the shared validator.

Verified: Noor/Hala one active folder each, Eman/Toqa seven each, 23 distinct saved graphs, two published examples, no disabled database guards after commit. Manual Noor UI reload shows one folder and two version cards; V2 opens three components and three wires. Eight focused web regressions and mobile typecheck passed.

## My Circuits preview responsiveness

Folder captions now use a two-column grid with the project/term on a separate row, so long metadata cannot squeeze the circuit title to one character per line. Preview generation dynamically loads the renderer, observes only displayed version cards near the viewport, schedules one snapshot per idle interval, caches up to 96 content-addressed WebP images, and cancels work on departure. Unchanged component geometry is reused across versions. The thumbnail-only renderer uses DPR 1 and a smaller shadow map without a perpetual animation loop or environment prefilter; the interactive lab keeps its original geometry and rendering quality. Circuit opening/return now uses client routing while retaining the unsaved-edit guard.

Regression tests verify offscreen cards do not construct a renderer, identical snapshots are reused after reopening, changed graphs invalidate the preview, and leaving cancels pending rendering. Browser verification confirmed a long caption remains two lines on the narrow viewport and circuit navigation works without a fresh session screen. No device-independent millisecond or production capacity claim is made.

## Scope rollback requested by the user (2026-12-08)

All 17 identified non-Sprint-7 tracked files (attendance, department supervision, workshop map and formatting-only communication files) were restored byte-for-byte to HEAD 49f868e. Nine new out-of-scope helper/test/document/seed files were removed after a complete ignored backup at `.local/scope-rollback-20261208-2205`; its manifest and patch identify exact files. The non-Sprint-7 `shopmate_archive_screens` synthetic rows (4 issues, 6 meetings, 12 participant links, one equipment handover and its 3 items) were backed up and removed transactionally using exact deterministic IDs and source markers. No pre-existing task, report, attendance or circuit data was removed. All database guards were verified enabled.

Sprint 7 circuit functionality, new part visuals, model packages, lighting and the generated mobile viewer remain. Model files were compared to the pre-rollback backup byte-for-byte. Current active data remains 8 folders, 23 saved circuit versions and 2 publications. The operational API was rebuilt and restarted so the restored workshop service is actually running. Workshop original tests: 31 passed; department/workshop/mobile TypeScript passed.


## Grounded wiring assistant (2026-12-09)

Web HardwareLab and the native student hardware editor now expose the same session-protected `POST /v1/circuits/advisory`. This is a no-code wiring review: canonical pin metadata, union-find electrical nets, internal strip/ground connectivity, explicit supply values, switches and declared multifunction pin roles drive the diagnosis. Hardware-fixed directions cannot be overridden. Findings identify parts, wires and pin names and provide a reason, consequence, suggested action and source references in Arabic, English or mixed language.

The reviewed evidence corpus in `src/circuit-advisory/knowledge.ts` retrieves scoped Arduino UNO, classic ESP32, LM35, L298 and LED references plus explicit topology/catalog rules. It is a small curated retrieval layer, not a general datasheet crawler. Reviewed revision-1 profiles do not silently apply to new board revisions. Missing module current ratings, resistor power ratings or uncertain physical details remain missing information. No firmware, transient, thermal or complete physical safety simulation is claimed.

Optional provider enrichment only prioritizes existing findings and their retrieved evidence. The server rejects invented IDs, additional prose/actions and unsupported citations. It never accepts model-generated electrical values or pin corrections. All deterministic findings remain visible even when not selected by the model or when the provider fails. The implemented scope is evidence-guided review, not an unrestricted electrical chatbot. A correction is offered only after a cloned graph is rechecked with the original error removed and no new errors; applying it is explicit and affects the draft only.

Actor-scoped PostgreSQL cache entries use electrical graph, values, roles, model metadata, knowledge content/version, question and configured provider/model. Cosmetic movement/color and display language reuse a validated result. A 30-second database lease plus process single-flight prevents duplicate concurrent calls; cached selections expire after seven days. Corrupt output is discarded. The additive migration `20261208223000_circuit_advisory_cache` was applied without resetting the existing database.

Configuration uses `CIRCUIT_AI_PROVIDER=groq` or `gemini`, `CIRCUIT_AI_MODEL=<available model id>` and the existing corresponding server-only key. Both provider and model must be explicit. The client fetches only provider/availability and asks for provider-specific consent; a provider change requires new consent. No secret is exposed. Local Groq configuration was corrected after its old model returned `model_not_found`; the available `openai/gpt-oss-20b` was verified through the provider's model list. Other AI features' configuration was not changed.

Verification: 49 advisory unit/integration tests passed, measured statements 94.98%, branches 86.43%, functions 94.78%, lines 96.05%. `npm run test:sprint7:advisory` enforces 90/85/90/90 respectively and is included in existing API CI. The separate circuit API gate passed 53 tests. Student suites passed 161 tests; mobile existing suites passed 101, and seven native interaction tests passed. Web/API/mobile typechecks, student production build and iOS Expo export succeeded. A React ref lifecycle lint error found in the native assistant was fixed and the interaction tests rerun.

A real Groq test sent only a synthetic 9 V-to-UNO-5V example and public evidence: returned finding/citation IDs passed server validation, the locally rechecked correction targeted VIN, and repeating through a fresh service in Arabic returned `cached`. No real student circuit, project text, report, message or credential was transmitted. No student circuit was saved or changed by this test. After user login, browser verification opened Noor’s actual second saved version (three parts/three wires). It exposed and fixed a false GPIO-mode request for digital/io switch terminals; a regression test now reproduces that catalog metadata. Rechecking the unchanged saved graph in mixed language and Arabic reported no detected issue within supported checks. No save or version command was used. This does not constitute physical-device acceptance or a remote CI result. Sprint 8 teaching features and Hala's modules were not implemented or rewritten.


## Local reviewed knowledge seed (2026-12-09)

`src/circuit-advisory/data/wiring-knowledge.v1.json` is the portable schema-v1 dataset; its immutable release is `wiring-knowledge-2026-12-09-v2`. It contains 9 evidence records (7 linked manufacturer references across five documents and 2 explicitly internal rules), 8 sourced facts, 6 scoped component profiles, 6 rule descriptions and 12 synthetic circuit examples with canonical named endpoints and explicit expected outcomes. Quantitative coverage is deliberately limited to UNO R3, classic ESP32 GPIO domain/restrictions and LM35 supply. L298N is a chip-vs-module limitation profile, not a verified commercial module rating. Source and switch profiles are ideal topology models without invented physical current ratings.

`npm run knowledge:seed` transactionally inserts into the additive `wiring_knowledge_releases` PostgreSQL table. Repeat execution compares SHA-256 and inserts no duplicate. A changed payload cannot overwrite the same version, and a database trigger rejects UPDATE/DELETE. Both `db:prepare` and the isolated test runner seed this knowledge after migrations; Docker db-update copies the seed tool and JSON. Knowledge bootstrap does not depend on whether student catalog data has been imported yet. It writes no accounts, circuits, versions, project memberships or communications. The operational local database was seeded once and the second run returned `inserted:false`.

The review service loads the exact release from PostgreSQL and checks its payload checksum against the shipped reviewed seed. Missing or altered releases cause a 503 instead of substituting guessed knowledge. Voltage ranges and nominal domains now come from the seeded facts. Sparse retrieval also selects relevant local example patterns, constrained to the submitted models; these are context for prioritization only and cannot replace the graph verdict. The complete knowledge content enters the cache fingerprint. Web and mobile display the knowledge release and the count of model-scoped facts used.

`npm run knowledge:check` loads the operational catalog, resolves every example endpoint to an actual canonical index, runs the same server input normalization and analyzer, checks expected/forbidden codes and emits `docs/acceptance/sprint7-wiring-knowledge.html` plus the machine-readable results JSON. **12/12 examples passed** on the configured local database. The HTML lists every part, voltage, connection, declared role, expected/actual status, source link and known limitation for user review. These examples were not inserted as Noor/Hala student circuit folders. The audit was visually inspected in the browser.

Latest advisory verification: **66/66 tests passed**, statements 95.72%, branches 89.52%, functions 95.74%, lines 96.74%. Coverage includes all 12 examples, missing/tampered local knowledge rejection, immutable SQL boundary, relevant-case retrieval and knowledge-change cache invalidation. The 53-test existing circuit API gate, four web assistant interaction tests, seven native interaction tests, mobile/web types and targeted lint also passed. A synthetic live Groq review using the seeded facts/examples returned `completed`; a new service instance repeating it in Arabic returned `cached`. No real project text or student identity was in the provider context.

Current limits remain explicit: current-rating facts are stored references, not an implemented aggregate current solver; nominal 3.3 V screening is conservative and not an absolute damage threshold; no physical-device, firmware, thermal/transient or whole-catalog electrical certification is claimed. Remaining models need separately sourced exact module profiles, not extrapolated limits. No Sprint 8 or Hala feature was changed by this knowledge work.


## Expanded wiring knowledge audit — 2026-12-09 local candidate v5

This section supersedes the earlier v2 counts for the **local candidate**, not the running operational database. The original v2 payload remains available. The operational API was not restarted onto an unseeded candidate. No production database change, student circuit update, commit or GitHub push was performed for this expansion.

### Exact coverage

| Measure | Before v2 | Candidate v5 |
|---|---:|---:|
| Electrical fact groups | 8 | 45 |
| Installed models inventoried | 54 in catalog | 54 knowledge profiles |
| Partially source-documented models | 4 | 14 |
| Fully documented exact operating envelopes | 0 | 0 |
| Canonical pin inventory records | 0 in knowledge | 1,733 |
| Pins with source-checked capabilities | 0 | 118 |
| Source-checked documentary wiring references | 0 | 4 |
| Physical bench-verified circuits | 0 | 0 |
| Legacy synthetic regression networks | 12 | 12 audited |
| Generated graph validation scenarios | 0 | 609 |

Targets of 300 documented models, 6,000 facts, 1,500 references and 15,000 scenarios **are not attained**. There are 40 catalog-only models without a bound exact manufacturer source. Fourteen models have partial documentary coverage, not a verified physical part identity. Inventory records, individual pins in a capability group, 423,835 breadboard pair assertions and generated permutations are not counted as additional verified electrical facts or reference designs.

The candidate adds 22 evidence records describing 18 distinct external documents and two internal structural sources. Public source bodies remain in ignored local storage; the distributable source audit contains URLs, fetch status and SHA-256 where fetch succeeded. Source review status and download success are separate. No third-party renderer or hardware library code was copied.

### Validation behavior and limits

`graph.ts` constructs union-find electrical nets from canonical endpoints, explicit catalog breadboard strips/rails, documented board aliases and declared switch state. Normal resistors do not become wires. Conditional switch shorts are checked separately. Shared nets are inspected for source conflicts, polarity, grounding, selected GPIO/ADC/PWM/protocol capability, crossed I2C/SPI roles, UART contention and driver/protection obligations.

`analysisConditions` optionally supplies pin functions, I2C addresses, bus frequency/capacitance, bounded load-current declarations, source-current limits, resistor power ratings and high-impedance ADC declarations. Missing required inputs yield `needs_information`, never a safe verdict. Ideal resistor dissipation, ideal unloaded two-resistor ADC dividers, I2C RC rise-time estimates and declared source budgets are calculated only for supported topologies and sufficient inputs. Declared values are conditional inputs, not measured or manufacturer-verified ratings.

No transient/thermal simulator, motor startup model, active bidirectional level-shifter solver, firmware execution, complete bus transaction model or safety certificate is claimed. Module regulator/pull-up/protection details cannot be inferred from a bare IC datasheet. The Raspberry Pi canonical ID/display-name mismatch is preserved and reported rather than silently changing saved circuits. Physical breadboard splits/contact ratings and generic LED/motor/passive ratings remain explicit gaps.

Every offered correction is applied to a cloned graph and revalidated with the same conditions and exact knowledge checksum. A correction must remove its target error without adding another error. AI cannot manufacture a graph verdict, a source, a rating or a wiring correction outside those validated findings.

### Reproduction and data isolation

Run `npm run knowledge:verify` from `backend/api`. It requires local connections, creates/reuses only `labassist_wiring_knowledge_test`, applies migrations and the immutable knowledge seed there, copies catalog definitions using a read-only source transaction and copies **zero student/account records**. It refuses production mode and does not reset any database. Test fixtures are separate from student circuits. Nullable physical dimensions remain SQL NULL rather than JSON null.

Seeds use advisory locks, canonical SHA-256, duplicate checks and immutable version checks. An imported JSON draft can be structurally validated but cannot be applied unless it matches the shipped reviewed release. Source pages, revisions and fact classification must be checked during human review; syntactic validation never proves that a URL or electrical claim is true. Candidate v5 corrects exact NXP timing page references and removes an overlapping Nano A6/A7 fact instead of inflating counts.

Machine-readable deliverables and the readable evidence report are in `docs/acceptance/wiring-expanded-report.html`. The generated scenarios file is explicitly separate from `wiring-verified-reference-circuits.json`. That reference file contains Arduino external Blink, Arduino button pulldown, TI LM35 basic positive-temperature wiring and Arduino potentiometer AnalogInput. Their physical-validation flags are false and their unresolved power/rating assumptions remain visible.

### Local execution results

The expanded advisory suite passed **706/706**, the circuit persistence/permission suite passed **53/53**, and **21/21** import-integrity tests passed (duplicates, page/revision traceability, checksum, idempotency and production guard). The report independently normalizes all 609 generated graphs, 12 legacy cases and four documentary references against the actual sealed canonical catalog in the isolated database. Advisory coverage is recorded in `wiring-test-execution.json` (96% statements, 90.69% branches, 96.86% functions, 96.96% lines in the audited run). API build plus web/mobile TypeScript checks passed. No external AI provider was invoked during this expansion; provider paths use test doubles in automated tests.

A read-only comparison of ten original catalog/circuit/publication/fork/membership tables and hashes of 27 model/viewer files returned unchanged. This comparison covers the current expansion; unrelated existing working-tree changes were not reverted or staged.


## Practical wiring content continuation — v6 (local isolated release)

This continuation adds actual reusable circuit content, not more synthetic scenario permutations. Compared with v5, electrical fact groups increase from45 to68 and unique documentary reference topologies from4 to9. Smoothing is not counted as another potentiometer circuit; an Arduino Calibration text contradiction (analog2 versus analog0) is retained as an unresolved source instead of being promoted.

All54 existing models now have individually classified parameter contracts, canonical pin inventories and explicit missing-property lists. There are55 electrical selections: documented selected variants where evidence exists and configurable unverified contracts for generic parts.22 models have partial source documentation;32 remain catalog-only. No physical manufacturer/revision is inferred from appearance. Zero complete verified component envelopes are claimed. The Raspberry Pi legacy ID remains stable; Pi3B+ versus Pi4B is an explicit electrical selection with no default identity attestation.

The practical library contains3,342 distinct rule-derived configurations and24 connection patterns. Complexity distribution:306 basic(2–4 components),2,337 intermediate(5–10),696 advanced(11–20),3 complex(21+). Feature sets and actual controller capabilities distinguish recipes; arbitrary pin swaps or renaming are not used. Every recipe was composed, normalized against the real sealed catalog and statically checked. No normalization failures, duplicate canonical fingerprints or static error findings were found. Missing-information diagnostics remain. These records are **not**3,342 manufacturer reference designs, simulations or physical tests.

The ordinary knowledge release, compact recipe library and canonical graph library are three separate immutable PostgreSQL releases. The compressed canonical seed contains the actual LabAssist parts/wires/analysis conditions, not only recipe titles. `knowledge:verify` checks and seeds them only in an isolated local test database. The seed additionally checks `current_database()` ends in `_test` and refuses nonlocal hosts and production mode. It refuses an operational database before starting a write transaction. Operational startup/production seeding is intentionally not enabled by this candidate.

New source acquisition caches known candidate documents privately, records checksums/revisions/fetch failures, and never executes downloaded content. Human-reviewed factual records are separate from fetched-unreviewed candidates. The acquisition audit includes unavailable URLs rather than claiming they were verified. No original document body, firmware, diagram or third-party hardware library was redistributed; records use factual paraphrases and source links with explicit reuse limitations.

Student-only read APIs are GET `/v1/circuits/advisory/library?controller=arduino-uno&offset=0` and POST `/v1/circuits/advisory/compose`. A POST body may select a recipeId, or controller/features for a previously unseen supported combination. It returns `saved:false`, the canonical graph, explicit prerequisites, analysis conditions and fresh static diagnostics. It writes no circuit/version and calls no external AI. Existing authenticated review retrieval now separates rule-derived context from published references and synthetic examples; the external model still selects only existing finding/evidence IDs.

The four original published references now include explicit5V USB boundary assumptions where applicable, static GPIO roles where appropriate and actual resistor values with declared0.25W example ratings. USB is not miswired to VIN. The generic resistor warning is resolved only when resistance and rated power are supplied; other LED/load/model limitations remain. DHT direction changes are not falsely represented as a permanently driven GPIO. Servo and PIR composition patterns use independent declared low-voltage supplies and shared references rather than assuming unrestricted USB/regulator current. None of these assumptions is silently represented as a manufacturer rating.

Current verified execution:716 advisory tests,53 persistence/permission tests,22 import-integrity tests. The bulk composition verification is separate from those test counts. Exact fresh execution and coverage are in the acceptance JSON. The readable report `wiring-library-report.html` provides search over the recipes, classifications, component contracts and unresolved requirements.

Remaining scope is explicit: only9 published reference circuits; zero actual simulator/physical validations; generic motor, relay, wireless, converter and mains module electrical envelopes still require exact module documentation or user-supplied parameters. Some patterns (active translators, arbitrary motor/relay adapters) deliberately refuse automatic instantiation until a supported model is bound. The general2,000 useful configurations target is exceeded by rule-derived content; it is not presented as2,000 published or certified circuits. Earlier6000fact/300fully-documented-model/1500published-reference targets remain unmet.

Generic-module input is operational through optional `analysisConditions.componentParameters`: source description, supply min/max, logic nominal voltage, input/output current declarations, rated power and canonical power-input names. Values are bounded and canonical names checked. The validator flags a measured/declared rail outside the declared range only with a common return, and always labels such parameters user-declared rather than manufacturer-verified. Supplying a declaration never certifies the circuit or clears unresolved module evidence.

## V32 delivery freeze — 2026-12-13

V32 is the frozen delivery baseline. Remaining electrical limitations are unchanged in docs/acceptance/wiring-final-acceptance/V32-targeted-closure-status.md. No new electrical development is included after this freeze.

On the prepared local integration checkout, backend-only credentials are in the ignored root .env. Never commit or share that file. Existing isolated databases and indexed documents are retained; do not reset or reseed student data. The API is on3112 and frontend on8092.

From the repository root, start the API in one terminal:

```powershell
node backend/api/dist/main.js
```

Start the frontend in a second terminal:

```powershell
$env:VITE_API_URL = 'http://127.0.0.1:3112/v1'
npm run dev -- --port 8092
```

If rebuilding the API is needed, run `npm --prefix backend/api run build` first. Local Engine, the existing RAG index and circuit-aware Mentor are enabled. OpenAI is backend-configured with the existing grant; all124 authorized acquisition attempts have been used, so new paid calls remain budget-blocked. Do not reset that counter or create a new spending grant automatically. Cached evidence and local validation remain usable. These commands use the prepared local environment; another machine needs its own private .env, database/index setup and installed dependencies.
