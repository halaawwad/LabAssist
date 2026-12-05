# Mobile Virtual Lab viewer

The original editable viewer entry is `mobile/tools/lab-viewer.ts`. It builds the existing offline HTML/Three.js scene consumed by `mobile/src/components/LabView.tsx` (WebView) and `LabView.web.tsx` (iframe). Do not edit the generated `mobile/src/lib/labViewer.generated.ts` by hand.

## Sources and dependencies

- `frontend/student/src/lib/lab/models.ts`: existing procedural Three.js model factory; shared with the web lab through the build alias `labassist-models`.
- `frontend/student/src/lib/lab/catalog.ts`, `types.ts`: model factory definitions and pin coordinates.
- `mobile/src/lib/hardware/catalog.ts`, `types.ts`: mobile component definitions, `CATALOG_MAP` and `pinLocal` used by the viewer entry.
- `mobile/assets/data/hardware.json`: component list used by the offline viewer smoke test.
- Three.js **0.187.0**, including bundled `OrbitControls` from `three/addons/controls/OrbitControls.js`.
- esbuild **0.28.2** for bundling; browser platform, IIFE, minification, embedded legal comments. The builder resolves model-factory and entry Three.js imports to one Three.js module.
- `react-native-webview` **14.0.1** for the native host. Expo/React Native and type definitions remain governed by `mobile/package-lock.json`.

The built-in parts are procedural geometry/materials/textures defined in source. This viewer has no required GLB/GLTF model download or CDN dependency. Three.js retains its bundled MIT license notice. The unrelated workshop avatar GLB is not a dependency of this viewer.

## Build from a checkout

Run from the repository root:

```sh
npm ci --prefix mobile
npm --prefix mobile run check:viewer
npm --prefix mobile run build:viewer
npm --prefix mobile run test:viewer
```

`check:viewer` rebuilds in memory and checks the existing generated file without writing it. The restored original entry and builder reproduce the existing bundle exactly with the locked Three.js/esbuild versions. `build:viewer` writes the generated file. The smoke test runs Chromium/WebGL, renders every built-in model and a wire, and checks bridge events. It uses Chrome on Windows by default; set `CHROME_PATH` for another Chromium installation. Its screenshot is local under `mobile/.expo/screenshots/`.

The original optional model-factory override is retained:

```sh
node mobile/tools/build-viewer.cjs /absolute/path/to/models.ts
```

## Existing host/viewer contract

Host sends a JSON string through WebView `postMessage` (or the iframe message adapter):

```json
{"type":"scene","nodes":[{"model":"arduino-uno","x":0,"z":0},{"model":"led-red","x":5,"z":0}],"wires":[{"from":0,"fromPin":0,"to":1,"toPin":0,"color":"#e5484d"}]}
```

`from` and `to` are indices into `nodes`; pin indices address the selected component definition's `pins`. The viewer emits JSON messages `ready`, `rendered` (node/wire counts) and `error`. The React Native and web adapters already bridge those messages. Existing camera, orbit controls, lights, grid, materials, model factory and rendering layout are preserved.

## AI-generated part integration boundary

The current entry resolves node IDs using the static mobile `CATALOG_MAP`, then calls the existing procedural `buildModel`. Unknown IDs are skipped. It does **not** currently fetch catalog entries from an API or load generated GLB URLs. Restore/reuse this entry and extend its model/definition resolver when wiring the new AI parts; update pin definitions and `pinLocal` consistently for wire endpoints. Keep the existing scene/bridge and host UI. No AI catalog integration or lab redesign is included in this source restoration.
