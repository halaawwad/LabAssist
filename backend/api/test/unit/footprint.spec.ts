import { footprintFitsBoard } from '../../src/generated-catalog/footprint';
import { normalizeCompactComponent } from '../../src/generated-catalog/compact-component';
const rotation=[[1,0,0],[0,1,0],[0,0,1]];
const board={shape:'box',sizeMm:{width:20,depth:10},outlineMm:[]};
const part={sizeMm:{width:4,height:2,depth:4}};
describe('PCB footprint validation',()=>{
  it('rejects an overhanging footprint even when its centre is on the board',()=>{
    expect(footprintFitsBoard(board,part,rotation,[8,0,0])).toBe(true);
    expect(footprintFitsBoard(board,part,rotation,[9,0,0])).toBe(false);
  });
  it('rejects a footprint crossing a concave notch',()=>{
    const notched={shape:'extrusion',sizeMm:{width:10,depth:10},outlineMm:[{x:-5,z:-5},{x:5,z:-5},{x:5,z:5},{x:1,z:5},{x:1,z:1},{x:-1,z:1},{x:-1,z:5},{x:-5,z:5}]};
    expect(footprintFitsBoard(notched,{sizeMm:{width:6,height:1,depth:2}},rotation,[0,0,2])).toBe(false);
    expect(footprintFitsBoard(notched,{sizeMm:{width:2,height:1,depth:2}},rotation,[0,0,-2])).toBe(true);
  });
  it('rejects an anchored overhang through the actual assembly normalizer',()=>{
    const raw={size:[20,4,10],parts:[{type:'pcb',size:[20,1,10],position:[0,0.5,0]},{type:'resistor',size:[4,1,4],position:[9,1.5,0]}],buildPlan:[{builder:'pcb',part:0},{builder:'smd',part:1,parent:0,anchor:'top',position:[9,0,0]}]};
    const result=normalizeCompactComponent(raw,'Fixture',[]);
    expect(result.value).toBeNull(); expect(result.rejected.join(' ')).toContain('footprint extends outside PCB');
  });
  it('checks every repeated anchored part',()=>{
    const raw={size:[20,4,10],parts:[{type:'pcb',size:[20,1,10],position:[0,0.5,0]},{type:'resistor',size:[4,1,4],position:[0,1.5,0]}],buildPlan:[{builder:'pcb',part:0},{builder:'smd',part:1,parent:0,anchor:'top',position:[0,0,0],count:3,step:[5,0,0]}]};
    const result=normalizeCompactComponent(raw,'Fixture',[]);
    expect(result.value).toBeNull(); expect(result.rejected.join(' ')).toContain('footprint extends outside PCB');
  });
});

it('treats a part exactly flush with the board edge as inside despite floating-point noise, and still rejects real overhang', () => {
  const { footprintFitsBoard } = require('../../src/generated-catalog/footprint');
  const I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], board = { shape: 'rounded-box', sizeMm: { width: 25.4, depth: 17.78 }, outlineMm: [] }, part = { sizeMm: { width: 1.8, height: 0.025, depth: 1.8 } };
  expect(footprintFitsBoard(board, part, I, [-11.8, 0, 4.25])).toBe(true);
  expect(footprintFitsBoard(board, part, I, [-11.81, 0, 4.25])).toBe(false);
  expect(footprintFitsBoard(board, part, I, [-11.8001, 0, 4.25])).toBe(false);
});
