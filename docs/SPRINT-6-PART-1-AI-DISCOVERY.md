# Sprint 6 Part 1: AI and technical discovery

Status (2026-12-06): implemented on `hala`, verified with mocks and fixtures only. Not committed. Parts 2 and 3 are not started.

## What changed

| Area | Before | Now |
| --- | --- | --- |
| Project Analysis | The prompt and validator required generic names ("no voltages, no model numbers"). | Exact, commercially identifiable models, or fully specified standard passives. Deterministic check in `suggest/exact-identity.ts`, then one bounded correction request; anything still generic is listed in `unresolved`. |
| Catalog reuse | Exact name match only. | Same name ignoring punctuation, or the same stored model number when every other requested word (package, form) matches (`generated-catalog/catalog-identity.ts`). Used by both Analysis and Generate. |
| Generation trigger | Explicit buttons (web, mobile, catalog search). | Unchanged. Analysis performs no search, download or generation (covered by tests). |
| Discovery | DuckDuckGo HTML scraping, plus paid Gemini `googleSearch` on a hard-coded `gemini-2.5-flash-lite`. | Tavily Search (`TAVILY_API_KEY`), at most two basic queries. Stored and reviewed sources are used first. |
| Retrieval | Required a same-site PDF and image, otherwise failed. | Downloads PDFs, page text and up to two images through `publicResource` (HTTPS only, public IPv4, DNS pinning, revalidated redirects, size, type, idle and total time limits, concurrency of 3). |
| Extraction | Legacy `partSpec` plus `technicalDetails`. | The same fields, plus `engineering` (geometry/pin contract v1) from multimodal Gemini on the configured `GEMINI_MODEL`. One reduced-evidence fallback attempt. |

## API compatibility

- `POST /v1/project-analysis[/projects/:id]`: the `parts[]` and `missing[]` item shapes are unchanged. `POST /projects/:id/bom/suggestions` rejects unknown fields, so new metadata is added only as top-level fields: `recommendations[]` (manufacturer, modelNumber, kind, specifications, compatibility, `catalog.status`, `generation`), `unresolved[]` and `corrected`. `missing[].identity` is now always present.
- `POST /v1/catalog/resolve` still returns `{ key, generated }`, plus `status` and `missingInformation` on generation.
- Generated definitions keep every existing field (`pins`, `spec`, `sources.image`, `technicalDetails[].sourceUrl`). New fields: `engineering`, `generation` and `sources.images`.
- No database schema change: everything new is stored in `catalog_models.definition` (JSONB).

## Geometry and pin contract for Part 2

Defined in `backend/api/src/generated-catalog/engineering-model.ts`. Version: `labassist.component-geometry/1`.

- Units are millimetres. The origin is the centre of the footprint on the mounting plane. +X is width, +Y is up, +Z faces front. Rotations are in degrees, applied X, then Y, then Z.
- `bodies[]` describe the physical construction:
  - shapes: box, rounded-box, cylinder (with an axis), or extrusion (an outline polygon);
  - each body has a material (colour, metalness, roughness) and `cutouts[]` (holes, recesses, slots, openings, cavities).
- `features[]`: ICs, passives, LEDs, buttons, connectors, headers (arrays with a pitch), displays, antennas, shafts, fans, tubes, mounting holes and similar.
- `markings[]`: printed text that is actually visible on the part.
- `terminals[]`:
  - each terminal has a connection point (`positionMm`), an `exit` direction, a `terminalType`, `pitchMm` and a `featureId`;
  - kind, number, function and voltage are present only when a document states them (`electricalEvidence: DOCUMENTED`);
  - `wireable` is true only for those terminals. The lab must not offer wiring for any other terminal.
- Every claim carries evidence: DOCUMENTED, DERIVED, IMAGE_ESTIMATED, APPROXIMATE or UNKNOWN, with a `sourceIndex` into `sources[]`. The validator downgrades claims whose cited source doesn't exist or is the wrong kind.
- `quality` (geometry and electrical), `missingInformation` and `improvements` are computed by the backend, not trusted from Gemini.
- The legacy `spec.pins` are derived only from wireable terminals, so the current lab keeps working unchanged.

## Live acceptance plan (not executed)

Required settings: `GEMINI_API_KEY` and `TAVILY_API_KEY` (free tier), and optionally `GEMINI_MODEL`.

1. Confirm `GEMINI_MODEL` is an available model (one models-list call). Also confirm that Tavily accepts `include_image_descriptions`; the public docs checked during implementation did not show this parameter.
2. Run one analysis of a sample project: 1 Gemini call, or 2 if a correction is needed.
3. Generate three identities, for example `Texas Instruments NE555P`, `HC-SR04` and `Toshiba TB6612FNG`. Each uses at most 2 Tavily credits, up to about 10 downloads and 1–2 Gemini calls with up to about 12 MB of inline evidence.
4. Repeat one Generate request. Expected: reused from the catalog, with no Tavily or Gemini call.

Expected total: at most 6 Tavily credits and about 8 Gemini requests.

## Known limitations

- Generation still runs inside one database transaction (up to 150 s), as before. Persistent jobs are Part 3.
- The identity rules cannot prove a model exists before Generate is pressed. Analysis marks each identity `AI_RECOMMENDED_UNVERIFIED`; Generate then requires documents that name the exact model.
- PDF text is not parsed locally. A PDF that a Tavily result mentions is identity-checked by its URL and title, and then by the extracted `exactIdentity`.
- Migration `20261207000100_meeting_management` sets a session `search_path`. Test databases must use `?schema=labassist_student`, as CI does.
