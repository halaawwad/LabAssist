/* Offline curation of a package-level 3D asset (Sprint 6 Part 2).
 *
 * Usage:
 *   node tools/import-component-asset.cjs --provider kicad-packages3d \
 *     --path Package_DIP.3dshapes/DIP-8_W7.62mm.step --revision <40-hex commit> \
 *     --package PDIP-8 --occt <directory that contains node_modules/occt-import-js> \
 *     [--file <already downloaded .step>] [--out <asset directory>] [--diagnostics <dir>]
 *
 * - Downloads only from a provider whose licence permits automated retrieval, by pinned
 *   revision, through the same secure downloader as technical evidence (HTTPS, public
 *   addresses only, revalidated redirects, size and time limits).
 * - Converts STEP with occt-import-js (OpenCascade, LGPL-2.1, a backend dependency;
 *   --occt selects another installation). The API uses the same pipeline at runtime.
 * - Maps terminals from the mesh and refuses to write an asset whose mapping is not MAPPED.
 */
require('ts-node/register/transpile-only');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : fallback; };
const { publicResource } = require('../src/generated-catalog/technical-sources');
const { providerById } = require('../src/component-assets/asset-sources');
const { parsePackage } = require('../src/component-assets/package-spec');
const { mapPackageTerminals, Z_UP_TO_Y_UP } = require('../src/component-assets/terminal-mapping');
const { transformPositions, transformDirections, subGroup, looksMetallic } = require('../src/component-assets/mesh');
const { writeGlb, readGlb } = require('../src/component-assets/glb');
const { ASSET_DIRECTORY } = require('../src/component-assets/asset-catalog');

const KICAD = {
  project: 'kicad%2Flibraries%2Fkicad-packages3D',
  name: 'KiCad 3D model library',
  license: {
    spdx: 'CC-BY-SA-4.0',
    exception: 'KiCad libraries exception (designs using the library are not Adapted Material)',
    attribution: 'KiCad Libraries Team and contributors, kicad-packages3D',
    url: 'https://gitlab.com/kicad/libraries/kicad-packages3D/-/blob/master/LICENSE.md',
    file: 'LICENSE-kicad-packages3D.md',
  },
};

(async () => {
  const provider = providerById(arg('provider', ''));
  if (!provider || !provider.automatedRetrieval || provider.id !== 'kicad-packages3d') throw new Error('Only kicad-packages3d is enabled for automated retrieval.');
  const repoPath = arg('path', '');
  const revision = arg('revision', '');
  if (!/^[A-Za-z0-9_.+-]+\.3dshapes\/[A-Za-z0-9_.,+-]+\.step$/.test(repoPath)) throw new Error('--path must be <Library>.3dshapes/<Model>.step');
  if (!/^[0-9a-f]{40}$/.test(revision)) throw new Error('--revision must be a full commit id');
  const spec = parsePackage(arg('package', ''));
  if (!spec) throw new Error('--package must be a supported standard package');
  const out = path.resolve(arg('out', ASSET_DIRECTORY));
  const diagnostics = arg('diagnostics') ? path.resolve(arg('diagnostics')) : null;
  const sourceUrl = `https://gitlab.com/kicad/libraries/kicad-packages3D/-/blob/${revision}/${repoPath}`;
  let step;
  if (arg('file')) step = fs.readFileSync(path.resolve(arg('file')));
  else {
    const url = `https://gitlab.com/api/v4/projects/${KICAD.project}/repository/files/${encodeURIComponent(repoPath)}/raw?ref=${revision}`;
    step = (await publicResource(url, 8_000_000, 2, 30000)).body;
  }
  if (step.length > 8_000_000 || !step.subarray(0, 64).toString('latin1').startsWith('ISO-10303-21;')) throw new Error('Not a STEP file within the size limit');
  // STEP files may reference external documents; converted output never carries them.
  const originalSha256 = crypto.createHash('sha256').update(step).digest('hex');

  const occtDir = arg('occt') ?? path.resolve(__dirname, '..');
  // occt-import-js is a backend dependency; --occt may point to another installation.
  const occt = await require(require.resolve('occt-import-js', { paths: [path.resolve(occtDir)] }))();
  const occtVersion = require(require.resolve('occt-import-js/package.json', { paths: [path.resolve(occtDir)] })).version;
  const options = { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.5 };
  const result = occt.ReadStepFile(new Uint8Array(step), options);
  if (!result.success || !result.meshes.length || result.meshes.length > 64) throw new Error('STEP conversion failed');

  // One group per face colour, so materials (moulded body, metal leads) stay separate.
  const byColour = new Map();
  for (const mesh of result.meshes) {
    const positions = Float32Array.from(mesh.attributes.position.array);
    const normals = mesh.attributes.normal ? Float32Array.from(mesh.attributes.normal.array) : null;
    const indices = Uint32Array.from(mesh.index.array);
    const source = { name: 'source', color: [0.5, 0.5, 0.5], metalness: 0, roughness: 1, positions, normals, indices };
    const faces = mesh.brep_faces?.length ? mesh.brep_faces : [{ first: 0, last: indices.length / 3 - 1, color: mesh.color }];
    for (const face of faces) {
      const colour = (face.color ?? mesh.color ?? [0.5, 0.5, 0.5]).map((c) => Math.round(c * 1000) / 1000);
      const key = colour.join(',');
      if (!byColour.has(key)) byColour.set(key, { colour, parts: [] });
      const triangles = [];
      for (let t = face.first; t <= face.last; t++) triangles.push(t);
      byColour.get(key).parts.push(subGroup(source, triangles, key));
    }
  }
  const groups = [...byColour.values()].map(({ colour, parts }, i) => {
    const merged = require('../src/component-assets/mesh').mergeGroups(parts, `group:${i}`);
    const metal = looksMetallic(colour);
    return {
      ...merged,
      color: colour,
      metalness: metal ? 0.85 : 0,
      roughness: metal ? 0.32 : 0.55,
      positions: transformPositions(merged.positions, Z_UP_TO_Y_UP),
      normals: merged.normals ? transformDirections(merged.normals, Z_UP_TO_Y_UP) : null,
    };
  });
  const pinOne = spec.mounting === 'tht'
    ? { rule: 'cad-origin', footprintXZ: [0, 0], reference: 'KiCad library convention: through-hole footprints are anchored at pin 1' }
    : { rule: 'top-left', reference: 'KiCad library convention: pin 1 at the top-left in the default orientation' };
  const mapping = mapPackageTerminals({ groups, spec, pinOne, boardPlaneY: 0 });
  const report = { status: mapping.status, checks: mapping.checks, issues: mapping.issues, methods: mapping.methods, measurements: mapping.measurements, pinOneMarker: mapping.pinOneMarker, terminals: mapping.terminals };
  if (diagnostics) { fs.mkdirSync(diagnostics, { recursive: true }); fs.writeFileSync(path.join(diagnostics, `${path.basename(repoPath, '.step')}-mapping.json`), JSON.stringify(report, null, 2)); }
  if (mapping.status !== 'MAPPED') { console.error(JSON.stringify(report, null, 2)); throw new Error(`Terminal mapping is ${mapping.status}; asset not written.`); }

  const glb = writeGlb(mapping.groups, { license: KICAD.license.spdx, source: sourceUrl, units: 'metres' });
  readGlb(glb); // The served subset must read back.
  const sha256 = crypto.createHash('sha256').update(glb).digest('hex');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, `${sha256}.glb`), glb);
  const all = mapping.groups.flatMap((g) => [...g.positions]);
  const bounds = { min: [0, 1, 2].map((a) => Math.min(...all.filter((_, i) => i % 3 === a))), max: [0, 1, 2].map((a) => Math.max(...all.filter((_, i) => i % 3 === a))) };
  const round = (v) => Math.round(v * 1000) / 1000;
  const entry = {
    id: `kicad-packages3d:${repoPath.replace(/\.step$/, '')}`,
    sha256,
    bytes: glb.length,
    format: 'glb',
    fidelity: 'package-level',
    package: spec.designation,
    source: { provider: provider.id, name: KICAD.name, url: sourceUrl, revision, path: repoPath, originalFormat: 'step', originalSha256, originalBytes: step.length },
    license: { ...KICAD.license, notice: 'Converted from the original STEP model: tessellated, reoriented to the LabAssist frame (+Y up, pin 1 front-left), moved to rest on its lowest point, split into body and per-terminal nodes, and stored as GLB in metres. Licensed under CC-BY-SA 4.0.' },
    conversion: { tool: `occt-import-js@${occtVersion}`, options, axes: 'source Z-up -> +Y up, source +Y -> -Z', yawQuarterTurns: mapping.transform.yawQuarterTurns, translationMm: mapping.transform.translationMm, units: 'mm -> m (glTF)', groundPlane: 'lowest point at y = 0', triangles: mapping.measurements.triangles, convertedAt: new Date().toISOString() },
    measurements: mapping.measurements,
    boundsMm: { min: bounds.min.map(round), max: bounds.max.map(round) },
    terminals: mapping.terminals.map(({ number, node, positionMm, exit }) => ({ number, node, positionMm, exit })),
    mapping: { status: mapping.status, methods: mapping.methods, checks: mapping.checks, pinOneMarker: mapping.pinOneMarker, issues: mapping.issues },
  };
  const manifestPath = path.join(out, 'manifest.json');
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : { contract: 'labassist.component-asset-manifest/1', assets: [] };
  for (const old of manifest.assets.filter((asset) => asset.id === entry.id && asset.sha256 !== sha256)) {
    const stale = path.join(out, `${old.sha256}.glb`);
    if (fs.existsSync(stale) && !manifest.assets.some((asset) => asset !== old && asset.sha256 === old.sha256)) fs.unlinkSync(stale);
  }
  manifest.assets = [...manifest.assets.filter((asset) => asset.id !== entry.id), entry].sort((a, b) => a.id.localeCompare(b.id));
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(JSON.stringify({ id: entry.id, sha256, bytes: glb.length, terminals: entry.terminals.length, measurements: entry.measurements, checks: mapping.checks, pinOneMarker: mapping.pinOneMarker }, null, 2));
})().catch((error) => { console.error('Import failed:', error.message); process.exitCode = 1; });
