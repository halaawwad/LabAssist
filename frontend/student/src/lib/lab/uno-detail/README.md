# Procedural component details

The user supplied `robotics-lab-app.vercel.app.har` on 2026-12-07 and requested reuse of its detailed visual style. `core/` retains the supplied builder, board, IC and connector sources, formatted locally. `uno.js` contains the supplied Uno construction with LabAssist header positions/names adapted from the existing catalog. `packages.js` reuses geometry templates inside existing LabAssist component layouts.

Source URLs: https://robotics-lab-app.vercel.app/js/core/{builder,board,parts-ic,parts-conn}.js and https://robotics-lab-app.vercel.app/js/boards/uno.js . No remote scripts, image requests or asset downloads are needed at runtime. Three.js remains supplied by the project's locked dependency.

Only visuals are taken from the reference. Pin IDs/order, electrical ratings, internal nets, simulation and saved-circuit schema remain in LabAssist's existing catalog. Uno uses the original application's 27 connection anchors, so this adaptation is not a mechanically interchangeable CAD model. `models.ts` exposes its taller socket heights separately for rendering wire endpoints.

Complete Nano, Mega, ESP32 and NodeMCU construction is adapted from the supplied HAR. `compat-board.js` replaces reference header geometry/labels with the existing catalog's anchors. The ESP32 remains **38-pin** (the reference was 30-pin), and the NodeMCU uses the LoLin V3 CH340 package rather than the reference v2 CP2102 package. The catalog's legacy `raspberry-pi-4` ID still represents **Pi 3 B+**; `pi3.js` constructs that variant with full-size HDMI and four USB-A ports. The Pi 4 reference port layout was not substituted.

Added generic solder-mask routes/vias are visual decoration, **not verified PCB netlists**. They neither determine electrical connectivity nor add component ratings. Existing simulation rules are unchanged. New rounded cases, formed chip leads, hollow connectors and small-component end caps are shared across catalog models.

`models.ts` may expose `pinHeights` or `pinPositions` on the visual group's `userData`. Web/preview/mobile render wire endpoints at these physical contacts; stored part IDs/pin indices and electrical definitions are unchanged. The S-60-12 uses `pinPositions` to put screw targets on the short front edge of its corrected enclosure proportions.

Opaque static meshes are merged by material in `batchStaticMeshes`. Transparent meshes, textures, instanced breadboard sockets and named `demo-*` subtrees remain separate so glass, displays, servo horns, switches and seven-segment animations continue working.
