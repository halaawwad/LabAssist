# Automatic component generation: working checklist

> Historical working checklist, not sprint acceptance. Later electrical mapping
> verification changes block several formerly passing fixture scenarios. See
> `SPRINT-6-CHECKPOINT-STATUS.md` for the current checkpoint status.

- [x] Connect extraction schema and prompt to supported template and anchor fields.
- [x] Render a procedural fixture in seven views using the student model factory and a headless browser.
- [x] Add a separately structured visual review request with labelled reference and candidate images.
- [x] Apply a limited set of declarative corrections, rebuild, rerender and review again; reject repeated or contradictory feedback.
- [x] Replace the temporary blocker with candidate-specific LabEngine acceptance before publication.
- [x] Exercise a fixture through two actual rendering cycles with a controlled mock reviewer.
- [x] Exercise an existing planned model in the real lab browser harness, including wire movement and local save/restore.
- [x] Render a checksum-verified curated GLB fixture and produce close-ups of procedural features using the production factory.
- [ ] Exercise imported GLB selection through the complete Generate workflow and verify its persistence and restoration.
- [ ] Validate full mounting footprints, physical intersections, markings and all required engineering gates.
- [ ] Validate each candidate's physical terminals and wiring in the production lab and persist/reopen it through the actual backend.
- [x] Add persistent background jobs, student progress and notifications, concurrent job deduplication and expired-lease recovery.
- [ ] Complete template coverage and connector details. Corrections now support add/remove, part fields and build-plan template/placement fields; remaining operations still need coverage.
- [ ] Enforce reference identity and evidence sufficiency independently of the verifier; preserve all failed candidates.
- [x] Integrate the full pipeline with the student Generate action and replace the temporary fail-closed interactive gate.
- [x] Update and pass all eleven generation diagnostic regression tests for the new acceptance contract.
- [x] Preserve exact-identity evidence snapshots and reuse intact evidence; bound and persist provider request counts.
- [ ] Exercise failed-job and worker-restart recovery at every checkpoint. PostgreSQL tests cover interruption during visual-review backoff after a correction, saved retry timing, correction count, extraction reuse, and transferring a failed-job checkpoint.
- [x] Exercise the production student catalog button with controlled providers, real rendering, correction, candidate validation, persistence, notification, second-student reuse, wiring, movement, rotation, local save and reopen.
- [ ] Run web, mobile and backend regression suites and production-browser end-to-end acceptance with controlled provider responses.
- [x] Reconcile legacy hybrid/grounded unit tests with the current verified-candidate contract; all 450 backend unit tests passed.
- [x] Prove the complete Prisma migration chain in an authorized clean isolated environment: `npm run db:prepare` applied the baseline and all 49 subsequent migrations, and `prisma migrate status` reported up to date. The older test database retains its separate, unfinished public ledger and was not repaired or reset.
- [x] Prepare request limits, a cost estimate, an isolated test account and restart instructions; live provider use remains subject to explicit authorization.
