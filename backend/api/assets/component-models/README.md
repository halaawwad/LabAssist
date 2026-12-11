# Package-level component models

These GLB files are **generic package models**, not manufacturer-exact models of any
specific part. LabAssist uses one when a generated component's documented package
(pin count, pitch, rows, row spacing and body size) matches it. Each one is listed in
`manifest.json` with its source, licence, conversion settings, measurements and
terminal mapping, and the API serves only files that are listed there and whose
checksum matches.

## Source and licence

| File (SHA-256 prefix) | Source model (kicad-packages3D @ `706ebf838bc436fbfd8ff19ad9da44e89574bc11`) |
| --- | --- |
| `4b6af8de…` | `Package_DIP.3dshapes/DIP-8_W7.62mm.step` |
| `a4020154…` | `Package_SO.3dshapes/SOIC-8_3.9x4.9mm_P1.27mm.step` |
| `db0db3cc…` | `Package_TO_SOT_THT.3dshapes/TO-92_Inline.step` |
| `b41c3208…` | `Connector_PinHeader_2.54mm.3dshapes/PinHeader_1x04_P2.54mm_Vertical.step` |

- Source: KiCad 3D model library, https://gitlab.com/kicad/libraries/kicad-packages3D
- Authors: the KiCad Libraries Team and contributors (see the repository's `CREDITS.md`).
- Licence: Creative Commons Attribution-ShareAlike 4.0 International
  (https://creativecommons.org/licenses/by-sa/4.0/legalcode), with the KiCad libraries
  exception. The full licence statement is in `LICENSE-kicad-packages3D.md`.

**Changes made:** each STEP model was tessellated with occt-import-js
(OpenCascade) and rotated to the LabAssist frame: +Y up, pin 1 at the front left. It
was then moved to rest on its lowest point, split into body and per-terminal nodes, and
written as GLB in metres. These converted models are distributed under the same
CC-BY-SA 4.0 licence.

## Regenerating

```
node tools/import-component-asset.cjs --provider kicad-packages3d \
  --path <Library>.3dshapes/<Model>.step --revision <commit> --package <designation> \
  --occt <directory where occt-import-js is installed>
```

The converter (occt-import-js, LGPL-2.1) is a backend dependency, run in an isolated worker
at runtime. Models imported automatically after Generate are stored under
`COMPONENT_ASSETS_ROOT` (default `.local/component-models`). The tool refuses
to write a model whose terminal mapping is not complete and consistent.
