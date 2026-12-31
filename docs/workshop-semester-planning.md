# Semester workshop allocation

The workshop map counts eligible project groups for every semester (projects other than COMPLETED/ARCHIVED), rather than assuming 25 students or tables. Table capacity is measured in groups.

The manager chooses a semester, the capacity of newly proposed rectangular tables (one or two groups), and zero to ten spare group places, then selects **Suggest semester distribution**. The preview shows the group count, retained assignments, proposed assignments, table additions/removals, total capacity, spare capacity, and proposed map. **Approve and apply distribution** is the only action that changes allocations.

Existing allocations, including other semesters, are preserved. Vacancies are filled first; new tables are placed with the existing map geometry and clearance rules. Only empty surplus tables are proposed for soft deletion; allocation history remains. The planner does not change the department's semester admission capacity. Unplaced groups block the entire application. An unavailable optional spare place is reported separately.

Space is map-relative: the usable artwork area excludes perimeter fixtures, and proposed tables must fit without overlap and with the existing relative clearance. This is not a measured room survey, certified egress calculation, or proof of physical suitability. The manager must verify the actual workshop before approving. Missing geometry or inconsistent occupancy is rejected, not guessed.

## Count-only trial

The current default is **Original workshop layout**. It reads existing table geometry and capacities without changing them, preserves touching centre blocks and the original drawing proportions, and labels groups as G01…G30 on their assigned tables. R/C labels identify furniture, not groups. Every requested group appears exactly once in either an assignment or an explicit unplaced list with a reason.

Each group has an independent tabletop/floor/unknown profile and dimensions. Mixed initial values are clearly marked synthetic trial examples; user changes affect only that group. Unknown sizes remain provisional and cannot justify newly sized furniture. Tabletop sharing is checked against both footprints, including circular tabletop containment. Floor projects reserve separate non-overlapping space outside furniture and declared circulation. New small benches and round replacements are proposed only in checked free drawing space; fixed rectangles never move or resize in this default mode.

The adopted 25 × 15 m room is an upper bound, not a reason to stretch the picture. The original drawing is conservatively calibrated at 140 units per adopted 2m bench; unshown area is not used to increase capacity. This remains an illustrative, limited geometric check, not a measured room survey or globally optimal physical allocation. Six real headless-browser acceptance flows checked all 30 mixed-size group labels, identical rectangular positions, independent G30 rejection, floor projects, provisional unknown sizes and unchanged database fingerprints.

The prior uniform-project metre-based engine below remains available for compatibility and historical regression, but it is not the default workshop trial.

The prior uniform-project trial used **Floor area and project size**. The adopted planning dimensions are 25 × 15 m (375 m²), supplied by the project owner; these are not a measured survey. Active rectangular inventory is preserved in full as fixed 2 × 1 m benches with stable IDs; locations/orientations may change, dimensions/count do not. Active round inventory may be replaced or omitted in the proposed room arrangement. This is preview-only: none of these proposed changes are written to the database.

`POST /v1/workshop-tables/plan/metric-sandbox` accepts the count, uniform project footprint, room dimensions and explicit circulation/work-clearance/service-strip assumptions. Fixed dimensions other than 2 × 1 m are rejected. Oversized projects receive separate floor space next to their bench. Sharing is allowed only if two project footprints fit the table and the manager permits two groups. Optional smaller new benches are derived from project dimensions and configurable lower bounds; each proposal includes quantity and exact dimensions. Smaller benches never resize an existing bench.

The centimetre-based bounded row search preserves fixed furniture, reserves a continuous side aisle and cross aisles, and evaluates rotated stations and mixed-width residual-row fills. It reports capacity for the evaluated row layouts, placed/unplaced groups, insufficient fixed-furniture space, proposed replacements and additional furniture. It does **not** prove globally optimal arbitrary packing or certify access/egress. Real obstacles, doors, unusual project shapes and differing project sizes require a measured, reviewed plan. Every project in one trial uses the same entered footprint. Clearance defaults are editable planning assumptions, not regulatory requirements.

Automated geometry checks cover area arithmetic, no-overlap and bounds, unchanged fixed dimensions/IDs, leftover-space improvement, oversized floor projects, empty groups and room exhaustion. Headless Edge acceptance against the real isolated API verified 40 full-table projects → 27 placed/13 unplaced with 25 fixed benches retained; 0.4 × 0.4 m projects with smaller proposals → 56 places versus 54 without smaller proposals; and proposals of three 0.8 × 0.6 m benches. Original-data read-only validation returned the same full-table result. Trial requests did not mutate workshop tables, assignments, history or projects.

The **Legacy drawing** tab preserves the earlier pixel-based trial below; it is not a substitute for the metre-based calculation.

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
