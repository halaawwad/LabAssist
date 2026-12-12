const test = require('node:test');
const assert = require('node:assert/strict');
const esbuild = require('esbuild');
const vm = require('node:vm');
const result = esbuild.buildSync({entryPoints:['../shared/meetings/time.ts'], bundle:true, write:false, platform:'node', format:'cjs'});
const moduleObject = {exports:{}};
vm.runInNewContext(result.outputFiles[0].text, {module:moduleObject, exports:moduleObject.exports, Intl, Date, Number, Object, String});
const {palestineToIso, workshopAccessNotice} = moduleObject.exports;
test('workshop entrance notice follows Palestine time and changes with the draft', () => {
 for (const date of ['2026-01-15','2026-07-15']) {
  const notice = (type,time) => workshopAccessNotice(type,palestineToIso(date,time));
  assert.equal(notice('WORKSHOP','15:29'),false);
  assert.equal(notice('WORKSHOP','15:30'),false);
  assert.equal(notice('WORKSHOP','15:31'),true);
  assert.equal(notice('WORKSHOP','16:00'),true);
  assert.equal(notice('ONLINE','16:00'),false);
  assert.equal(notice('SUPERVISOR_OFFICE','16:00'),false);
  assert.equal(notice('WORKSHOP','15:29'),false);
 }
});
