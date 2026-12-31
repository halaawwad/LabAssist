# Construction-time electrical review

Reviewed the historical 13 automatic-inference failures and 30 remaining gap cases individually. See `cases.csv` and `case-review.json` for the original IDs, retained findings, exact missing inputs and runtime observations.

## Implementation

- Firmware/timing/peripheral configuration guidance is informational, rather than a wiring warning. It does not establish that firmware is running. Genuine electrical uncertainty remains unresolved.
- Twelve reviewed cases had an unnecessary servo-timing or flexible-bus warning converted to an operating note. Two cases now contain guidance only; the other 41 still have independent unresolved electrical conditions.
- Connection cards separate operating guidance from unresolved electrical analysis. Actual electrical errors retain red status, and student-selected wire colors are preserved.
- Current-budget calculations now include returned two-terminal loads. A known returned subset exceeding source capacity is still an overload when other loads lack current data. Unconnected return paths are not counted as operating loads.
- Firmware-only notes do not trigger electrical knowledge acquisition. No firmware state or manufacturer current rating was invented.
- Historical expectations, knowledge releases, catalog IDs, models and saved-data schemas remain unchanged. Test output now goes to ignored `.local` files rather than overwriting historical acceptance reports.

## Runtime verification

The ordinary student application was exercised in headless Edge against an isolated development database. No mocked validation responses were used.

- 43/43 case views: actual worker results, connection-card selection and visible operating notes; no page errors.
- 5/5 interactive wiring flows: Servo D2 note; GPIO-powered servo; static servo signal; source short; 9V into a 5V rail. Each electrical fault appeared automatically and cleared after correction through the UI.
- Final combined runtime repeat: 6/6 passed, including the five wiring flows and sending the current wiring snapshot from the Lab to the existing Learning Mentor. The real API returned a local-engine reply with the current engine version and circuit snapshot; no paid provider was used.
- These flows inserted components, clicked terminals, selected cards, deleted incorrect wires and changed source voltage. No circuit Save action was used in the correction flows.
- Original accounts, projects, circuits and saved versions passed the read-only before/after JSON fingerprint comparison.
- No paid OpenAI calls or external retrieval were required. This is static analysis, not simulation or physical testing.

Local execution evidence is retained in `.local/wiring-construction-browser/results.json` and `.local/wiring-construction-live/results.json`, with screenshots in the same directories. These private execution artifacts are not committed.
The final repeat and Mentor receipt are in `.local/wiring-final-integration/`.

The isolated fixture database initially lacked 32 shipped cumulative runtime records while strict checksum checking was enabled. Only that test database received the existing immutable releases; no release content was changed. The usual database passed its existing V32 strict runtime checks without any knowledge or student-data writes.

## Automated verification

- Backend electrical/unit regression: 844 passed across nine suites.
- Final pre-push backend selection: 854 passed across nine suites; final frontend atlas/guidance selection: 101 passed across seven files. Both application builds and the student typecheck passed.
- Mentor wiring integration: 15 passed against the isolated test database.
- Current-envelope/missing-input selection: 28 passed.
- Frontend electrical regression: 142 passed; subsequent focused checks: 87 passed.
- Final historical atlas/matrix replay: 14 passed across three files.
- Backend build passed.
- Student typecheck passed. Focused lint has no errors; one existing `onPreview` effect dependency warning remains.
- The first full CI run passed 168/169 backend suites and exposed two existing assertions requiring per-instance, local-only firmware input descriptions. The implementation now preserves those descriptions while keeping their retrievable quantity lists empty. Both original assertions remain unchanged; the original missing-input suite and the expanded local/RAG/OpenAI guidance suite pass (10 tests). No firmware state is guessed and no retrieval is triggered solely by these notes.

These selections overlap and must not be summed. The original 256-case oracle accounting remains automatic 205 PASS / 13 FAIL / 38 BLOCKED and explicit 218 PASS / 0 FAIL / 38 BLOCKED. This change does not rewrite old firmware-dependent expectations to inflate those totals.

## Remaining limitations

The 30 historical gaps were not all eliminated. Exact motor/pump operating and stall currents, source capacity, physical module variants, jumper states and dynamic behavior cannot be inferred from wires alone. Their case-specific missing quantities remain explicit in the accompanying JSON/CSV. Missing firmware is guidance; missing electrically material evidence remains unresolved. No unknown condition is presented as guaranteed safe.
