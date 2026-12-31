# Semester workshop allocation

The workshop map counts eligible project groups for every semester (projects other than COMPLETED/ARCHIVED), rather than assuming 25 students or tables. Table capacity is measured in groups.

The manager chooses a semester, the capacity of newly proposed rectangular tables (one or two groups), and zero to ten spare group places, then selects **Suggest semester distribution**. The preview shows the group count, retained assignments, proposed assignments, table additions/removals, total capacity, spare capacity, and proposed map. **Approve and apply distribution** is the only action that changes allocations.

Existing allocations, including other semesters, are preserved. Vacancies are filled first; new tables are placed with the existing map geometry and clearance rules. Only empty surplus tables are proposed for soft deletion; allocation history remains. The planner does not change the department's semester admission capacity. Unplaced groups block the entire application. An unavailable optional spare place is reported separately.

Space is map-relative: the usable artwork area excludes perimeter fixtures, and proposed tables must fit without overlap and with the existing relative clearance. This is not a measured room survey, certified egress calculation, or proof of physical suitability. The manager must verify the actual workshop before approving. Missing geometry or inconsistent occupancy is rejected, not guessed.

## Count-only trial

**Try a group count** opens an independent read-only sandbox. Enter 0–200 groups, one/two groups per new table, optional spare places, and choose existing furniture without bookings or a new arrangement. Groups are numbered automatically; no names or student records are needed. It uses the same server planning engine but never saves or applies a trial. Its synthetic non-UUID semester cannot be submitted to the live approval endpoint.

`POST /v1/workshop-tables/plan/sandbox` accepts `{ groupCount, capacity, spareGroups, layout: "CURRENT" | "NEW" }` for workshop managers only. The only database operation reads furniture geometry/capacity, without reading real group memberships. Real bookings are deliberately ignored in this separate hypothetical view.

Map furniture now draws chairs separately from the existing tabletop artwork. Chairs on blocked sides of joined tables are omitted; they return when the surrounding geometry has enough room. This changes only the drawing, not stored table positions, capacities or allocations. Chair placement remains illustrative and is not a physical seating-capacity certification.

## API and concurrency

- `POST /v1/workshop-tables/plan`: `{ termId, capacity, spareGroups }`; manager-only, read-only preview.
- `POST /v1/workshop-tables/plan/apply`: the same fields plus `snapshot` and `approved: true`.
- The server recomputes the plan, checks its SHA-256 snapshot against current geometry, occupancy, roster and options, and applies it in one serializable transaction. Client-supplied assignments or geometry are never accepted.
- Application uses the existing allocation lock and SQL functions, preserving role checks, revisions and history. A changed or already-applied non-empty proposal must be previewed again. A failed transaction applies nothing.
- No migration, seed, paid AI request, or student-data rewrite is required.

## Verification

Unit regressions: `workshop-semester-plan.spec.ts`, `workshop-tables-service.spec.ts`, `workshop-table-layout.spec.ts`.

PostgreSQL regression: `workshop-semester-plan-db.spec.ts`; requires an isolated database whose name ends in `_test`. Its fixture and application are rolled back. It checks read-only preview, role denial, stale/replayed approval rejection, persisted assignments and unchanged other-semester allocations.

Headless Edge runtime acceptance was performed against the real workshop portal and API on an isolated database: manager login, preview, explicit application, surplus-table reduction, three new reserve tables, reload, and no duplicate assignments. No endpoints were mocked. Original account/project/circuit/version/workshop data and report fingerprints were compared read-only and remained unchanged.
