/* Isolated STEP tessellation worker (Sprint 6 Part 2).
 * Usage: node --max-old-space-size=512 tools/occt-tessellate.cjs <file.step>
 * Runs occt-import-js (OpenCascade, LGPL-2.1, unmodified) in its own process so that a
 * malformed or hostile STEP file cannot exhaust the API process: the parent enforces a
 * timeout, an output limit and a memory limit. Writes JSON to stdout; nothing else. */
const fs = require('node:fs');
(async () => {
  const step = fs.readFileSync(process.argv[2]);
  if (step.length > 8_000_000 || !step.subarray(0, 64).toString('latin1').startsWith('ISO-10303-21;')) throw new Error('not a STEP file');
  const occt = await require('occt-import-js')();
  const result = occt.ReadStepFile(new Uint8Array(step), { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.5 });
  if (!result.success) throw new Error('conversion failed');
  const meshes = result.meshes.slice(0, 64).map((mesh) => ({
    positions: Array.from(mesh.attributes.position.array),
    normals: mesh.attributes.normal ? Array.from(mesh.attributes.normal.array) : null,
    indices: Array.from(mesh.index.array),
    color: mesh.color ?? null,
    faces: (mesh.brep_faces ?? []).map((face) => ({ first: face.first, last: face.last, color: face.color ?? null })),
  }));
  process.stdout.write(JSON.stringify({ version: require('occt-import-js/package.json').version, meshes, total: result.meshes.length }));
})().catch((error) => { process.stderr.write(String(error?.message ?? error).slice(0, 200)); process.exitCode = 1; });
