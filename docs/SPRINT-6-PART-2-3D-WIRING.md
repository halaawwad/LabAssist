# Sprint 6 Part 2: high-fidelity 3D and interactive wiring

> Historical snapshot: the status and test counts below describe an earlier
> working state. See `SPRINT-6-CHECKPOINT-STATUS.md` for the current paused
> checkpoint and outstanding verification.

Status (2026-12-06): implemented on `hala` and verified with fixtures and the real renderer. Not committed. Part 3 (jobs, notifications, pricing) has not started.

## What changed

| Area | Before | Now |
| --- | --- | --- |
| Renderer | Generated parts were drawn from `spec.physical`: a category-aware box, cylinder or PCB with a few elements. | `frontend/student/src/lib/lab/engineeredModel.ts` draws the whole contract: bodies (box, rounded box, cylinder, extrusion, through-holes, recesses), 30 feature kinds, printed markings, and terminals. Materials are shared per model and repeated contacts are instanced. The old builder remains the visual fallback for definitions without a valid contract. |
| Pins | Generated pins sat 0.11 units above a separately drawn post. Pins without a stored position were placed at arbitrary points around the part. | The terminal geometry and the clickable target both come from `terminal.positionMm`. Pins with no position (older definitions) sit on the body and are marked `approximate`. |
| Wiring | `connectorFor` used hard-coded ID lists, so every generated pin was `unknown` and could not be wired. | Connectors come from each part's own definition (`terminalType`). Generated parts can be wired with no per-model registration, on web and mobile. |
| Validation | Generated parts showed a generic warning; electrical checks treated them like any other part. | Terminals whose function is undocumented are `unverified`: they can be wired physically, but every such wire is reported as **unconfirmed** (`unconfirmedWires`) and never counted as correct. Wires whose pin no longer exists are reported as errors instead of failing. |
| Identity | Wires referenced pins by index only. | New wires also record the stable terminal `pinId`. The lab re-points saved wires by `pinId` when it loads, so a globally replaced model keeps its connections on the same terminals. |
| Mobile | The viewer used the web models but its own `pinLocal`, and wire ends were offset 0.05 units from the model. | Definitions are normalised in `HardwarePanels` and in the viewer. Wire ends use the model's own offset. The bundle has been rebuilt and passes the freshness check. |

The shared, framework-free logic is in `shared/lab/generatedComponent.ts`: contract types, unit conversion, DIP layout, pin normalisation, connector resolution, stable pin IDs and status text. It is used by the web lab, the mobile pickers and the mobile WebView viewer.

## Coordinates and units

- **Contract:** millimetres. The origin is the centre of the footprint on the mounting plane. +X is width (left to right, seen from the front), +Y is up, +Z faces front. Rotations are in degrees, applied X, then Y, then Z.
- **Scene:** the same origin and axes, scaled to **1 unit = 20 mm** (`MM_PER_SCENE_UNIT`). This is the scale of the existing lab:
  - the breadboard pitch of 2.54 mm is 0.125 units;
  - the built-in HC-SR04 (45 × 20 mm) is 2.25 × 1.0 units;
  - the built-in Nano is 2.25 × 0.9 units.

  Generated parts are therefore the same size as the built-in parts they are wired to. Definitions stored before the contract still use the backend's mm/10 sizes and keep the approximate model.
- **Terminals:** a terminal's `positionMm` is its wire attachment point, and `exit` is the direction the wire leaves. Header pins run from the attachment point down to the seating plane. DIP leads run down from shoulder height.
- **DIP packages:** when a package is `PDIP-N` and all N terminals are numbered, positions are computed from the standard layout instead of the extracted coordinates:
  - pitch 2.54 mm;
  - rows 7.62 mm apart (15.24 mm for packages wider than 10 mm);
  - pin 1 at the front-left, with the notch toward −X, numbered counter-clockwise.

## Tests

| Check | Command | Result |
| --- | --- | --- |
| Geometry (23.3) | `npx vitest run src/test/generated-engineered.test.ts` (student) | 17 passed |
| Pins and wiring (23.4) | `npx vitest run src/test/generated-wiring.test.ts` | 10 passed |
| Full student suite | `npx vitest run` | 36 files, 192 tests passed (baseline 34 / 165) |
| Real renderer (LabEngine in Chromium) | `node tests/browser/generated-lab.browser.cjs --out <dir>` | Passed (details below) |
| Mobile | `check:viewer`, `typecheck`, `lint`, `npm test`, `tests/lab-viewer.cjs`, `tests/generated-lab-viewer.cjs` | All passed; lint has 0 errors (9 pre-existing warnings) |
| Student lint, typecheck, build | `npx eslint .`, `npx tsc --noEmit`, `npx vite build` | 0 errors (35 pre-existing warnings); production build passes |

The real-renderer check covers:

- five connections made by real pointer drags: existing → generated, generated → existing, generated → generated, and an undocumented terminal;
- one wrong cable refused, with the correct cable suggested;
- wire ends on the drawn terminals after three move and rotate steps;
- colour change, deletion, validation, and save, reload and restore.

The fixtures are in `frontend/student/src/test/fixtures/generatedComponents.ts`. They use real identities and are shaped like a validated Part 1 extraction:

- Arduino Nano A000005;
- HC-SR04;
- Texas Instruments NE555P (PDIP-8);
- Tower Pro SG90;
- Phoenix Contact 1935161;
- DS18B20 waterproof probe, with undocumented leads;
- a definition stored before the contract (water pump).

## Visual acceptance

The screenshots in `docs/sprint6-part2-screenshots/` come from the actual LabEngine renderer. The mobile screenshot comes from the rebuilt WebView bundle.

| Screenshot | Observation |
| --- | --- |
| `compare-hc-sr04.png` | Footprint, transducer spacing (26 mm), mesh texture, header and mounting holes all match the built-in model. |
| `compare-nano.png` | The footprint matches the built-in Nano. The two 15-pin rows are 15.24 mm apart at 2.54 mm pitch. USB, MCU, reset button, LEDs and markings are present. |
| `ne555p-generated.png` | The DIP-8 has a semicircular notch, a pin-1 dimple, an "NE555P" marking, and leads with shoulders and wide and narrow sections. |
| `compare-sg90.png` | The case is in proportion, the tabs have mounting holes, and the gear cap, shaft and coloured leads are present. |
| `ds18b20-probe-incomplete.png` | Approximate geometry; the leads are drawn but marked as undocumented. |
| `legacy-approximate-fallback.png` | Older definition: approximate model, with its pins on the body. |
| `wired-lab*.png`, `restored-lab.png` | Mixed built-in and generated circuit, before and after moving, rotating and restoring. |

Known visual gaps:

- no silkscreen pin labels on generated boards;
- connector openings face away from the default camera on some parts;
- no bevelled package edges.

## Ready-made package models (hybrid pipeline)

After Generate, the documented package (for example `PDIP-8`) is parsed into a package standard: pin count, pitch, rows, row spacing, numbering and body ranges. A stored package model is used when its geometry matches, and when the documented body dimensions agree with it. Otherwise the KiCad model for that standard is downloaded at a pinned revision, converted (STEP to GLB with occt-import-js, in a separate worker process with time and memory limits), and terminal-mapped.

Terminal mapping:
- Leads are found from the mesh itself: metallic material groups are split into connected pieces.
- Pin 1 comes from KiCad's footprint convention and must agree with the body's pin-1 notch when one is present.
- Leads are numbered by the package standard.
- Every wire attachment point lies on its own lead mesh.
- Anything not fully consistent leaves the part on the procedural model.

| Item | Where |
| --- | --- |
| Package standards, mesh analysis, mapping, GLB, catalog, importer | `backend/api/src/component-assets/` |
| Curated models (4), licence, attribution | `backend/api/assets/component-models/` |
| Runtime-imported models | `COMPONENT_ASSETS_ROOT` (default `.local/component-models`; same convention as report files) |
| Serving | `GET /v1/catalog/assets/<sha256>.glb` (session required; only listed, checksum-verified files) |
| Client reader and loader | `shared/lab/componentAsset.ts` (web lab route and mobile WebView) |
| Offline curation tool | `backend/api/tools/import-component-asset.cjs` |

Licensing:
- KiCad models are CC-BY-SA 4.0 with the KiCad libraries exception. Converted models keep that licence, with attribution and a change notice in the asset README.
- SnapMagic, Ultra Librarian, SamacSys, TraceParts and GrabCAD are not used (see `asset-sources.ts`).

Each definition records the asset, its source, licence and mapping in `engineering.asset`. It keeps separate statuses: `quality.visual` (`PACKAGE_ASSET` or `PROCEDURAL`) and `quality.wiringReady`.

## Gemini `bad-request`

The live provider message was: "The specified schema produces a constraint that has too many states for serving".

The extraction schema is now compacted for the request: no page numbers, string enums with `unknown` instead of nullable enums, and no unused legacy fields. It went from 225 to 191 properties and from 217 to 198 enum values. Provider errors are kept, redacted, in the logs and acceptance diagnostics.

When pins are missing, a focused pin-table request sends only the rendered pinout page. A physical pin number stated by the documented pin table is kept.

## Limitations

- Visual quality was verified with fixture contracts, not with live Gemini output. Live acceptance (see the Part 1 document) is still required to judge real extractions.
- The 1:20 scale applies to contract-based definitions on the client. The backend still stores `w`, `d` and `h` in mm/10 for every generated definition; the normaliser replaces them in the lab.
- Mobile wiring is picker-based and has no circuit validator, as before. It uses the same dynamic connector fit and shows the unconfirmed notice.
- Saved mobile circuits do not record `pinId`.
