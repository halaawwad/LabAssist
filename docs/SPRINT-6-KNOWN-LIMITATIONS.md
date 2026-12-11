# Sprint 6 known limitations

Sprint 6 is committed as a checkpoint, not as an accepted sprint. Read this with
`SPRINT-6-CHECKPOINT-STATUS.md`. Nothing here should be fixed by relaxing an
evidence or publication gate.

## Generation

- Component generation is not accepted end to end. No real-provider run has
  passed every gate and been published as wiring-ready.
- The publication gate fails closed when it cannot confirm the physical
  mapping of every terminal. Some components therefore stop at the gate
  instead of being published.
- The OpenAI provider is opt-in. Paid requests stay disabled
  (`COMPONENT_OPENAI_PAID_REQUESTS_ENABLED=0`) until a specific evaluation and
  budget are approved. The extra pin-mapping readings run only with
  `COMPONENT_OPENAI_PIN_MAPPING_READINGS=2`.
- The budget ledger reserves an estimate of counted input plus hosted-search
  tokens. It is not a billing guarantee.
- The Gemini fallback model is empty by default and must be approved before
  use.

## External asset and evidence retrieval

- Source discovery depends on Tavily. When no key is set, generation uses only
  stored and reviewed sources. Searches and images are capped by the
  `COMPONENT_IMAGE_*` settings.
- Retrieved datasheets, images and mirrored PDFs vary in quality and licensing.
  A mirrored PDF counts as manufacturer evidence only if its text cites a
  manufacturer-tier host.
- Retrieved evidence is stored locally (`backend/api/data/component-*`) and is
  not committed. It has not been reviewed for redistribution rights.
- Imported 3D models are limited to the reviewed KiCad assets in
  `backend/api/assets/component-models/`. Other external model retrieval is
  not supported.
- PDF.js cannot run inside the Jest VM, so tests run PDF extraction in a child
  Node process.

## Terminal mapping and dimensions

- Pin mappings and drawing dimensions need two independent readings that
  agree. Mappings also need at least one diagram or image and two distinct
  evidence items. Pin kind and operating voltage are accepted only from
  verbatim quotes.
- Evidence about a different board revision is excluded as diagnostic, not
  used.
- BME280 (Adafruit 2652): the saved evidence mixes the original board (the
  dimensioned drawing and the `*_original.png` illustrations) with the
  STEMMA QT revision (photos without dimensions). The acceptance models only
  the original revision. `wiringReady` stays false because the pad pitch is
  not printed.
- Generated 3D geometry is approximate where the evidence has no full
  dimensions.

## Integration

- This branch does not yet include 14 migrations from Noor's branch: 10 report
  migrations, which are also on `main` (2026-12-03 to 2026-12-06), and 4
  circuit/wiring migrations (2026-12-08 to 2026-12-09). The tables do not
  overlap.
- The Sprint 6 migration dates (20261208000600 to 20261211000100) fall between
  Noor's. A database that already has Noor's migrations will apply these out
  of date order. Check `migrate deploy` and `migrate dev` behaviour when the
  branches are merged.
- `20261208000800_generation_notifications` redefines the allowed
  `notification_events` kinds. Any notification kind that Noor adds later must
  be merged into that list by hand.
- Pricing and final integration with `main` are still open.

## Testing

- Five backend unit assertions in four files fail. Their fixtures lack the
  independent physical mapping that the gate now requires.
- Four database integration tests fail because of stale extraction fixtures, a
  missing verified terminal mapping, or an incomplete resumed-extraction flow.
- Browser acceptance specs must run one per Jest process
  (`tools/test.cjs`) against a disposable `_test` database.
- The root `.env` may select OpenAI. Gemini-mocked specs need
  `COMPONENT_AI_PROVIDER=gemini`, `COMPONENT_DISCOVERY_PROVIDER=tavily` and
  empty provider keys.
- jsdom does not implement canvas, and the iOS preview export is not a device
  test. Real-provider and physical-device acceptance have not been done.
- Most screenshot and diagnostic evidence folders under `docs/sprint6-*` are
  local only and not committed. Only the two LM393 images in
  `docs/sprint6-offline-evidence/` are committed, because tests read them.
