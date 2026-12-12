import { readFileSync } from 'fs';
import { resolve } from 'path';
import { normalizeCompactComponent } from '../../src/generated-catalog/compact-component';
import type { SourceEntry } from '../../src/generated-catalog/engineering-model';
const sources: SourceEntry[] = [{index:0,url:'https://example.com/data.pdf',title:'Datasheet',kind:'pdf',tier:'manufacturer'}];
const normalize = (value: unknown) => normalizeCompactComponent(value, 'Example', sources).value!;
describe('compact visual component', () => {
  it('replays the saved Gemini response and preserves its relative geometry and unconfirmed contacts', () => {
    const raw = JSON.parse(readFileSync(resolve(__dirname, '../fixtures/compact-1n4007.json'), 'utf8'));
    const result = normalize(raw), model = result.engineering;
    expect(model.bodies[0]).toMatchObject({axis:'x',sizeMm:{width:2.72,height:5.21,depth:2.72},positionMm:{x:0,y:1.36,z:0},material:{color:'#000000'}});
    expect(model.features[0]).toMatchObject({kind:'other',shape:'cylinder',rotationDeg:{z:-90},material:{kind:'metal',color:'#c0c0c0'}});
    expect(model.features[2]).toMatchObject({shape:'ring',rotationDeg:{z:-90}});
    expect(model.features[2]!.innerDiameterMm).toBeGreaterThan(0);
    expect(model.terminals[0]).toMatchObject({positionMm:{x:-27.65,z:0},featureId:'feature-0',terminalType:'wire-lead',kind:null,wireable:false});
    expect(model.terminals[1]!.positionMm.x - model.terminals[0]!.positionMm.x).toBeCloseTo(55.3);
  });
  it('normalizes incomplete geometry and builds standard package pins without inventing electrical data', () => {
    const result = normalize({size:['10',4,8],package:'DIP-8',parts:[{type:'body',size:[10,4,8]},{type:'capacitor',size:[2,3,2],position:[1,5,0]}],pins:[{number:1,name:'OUT',function:'Output',kind:'digital',source:0},{number:2,name:'VCC',kind:'power'}]});
    expect(result.engineering.bodies).toHaveLength(1);
    expect(result.engineering.terminals).toHaveLength(8);
    expect(result.engineering.terminals[0]?.wireable).toBe(true);
    expect(result.engineering.terminals[1]?.kind).toBeNull();
  });
  it('keeps centered coordinates and supports unknown primitives, named colors and axis overrides', () => {
    const model = normalize({size:[30,8,20],parts:[{type:'body',size:[30,2,20],position:[0,1,0],color:'blue'},{type:'mystery',shape:'cylinder',axis:'z',size:[2,2,8],position:[-5,4,0],color:'gold'}]}).engineering;
    expect(model.bodies[0]!.positionMm.x).toBe(0);
    expect(model.bodies[0]!.material.color).toBe('#0000ff');
    expect(model.features[0]).toMatchObject({kind:'other',shape:'cylinder',rotationDeg:{x:90},positionMm:{x:-5},material:{color:'#ffd700'}});
  });
  it('does not treat missing or image-only source references as documented', () => {
    const result = normalizeCompactComponent({package:'DIP-8',parts:[{type:'body',size:[10,3,6]},{type:'terminal',size:[1,2,1]}],pins:[{number:1,name:'VCC',kind:'power',function:'Supply'},{number:2,name:'GND',kind:'ground',function:'Ground',source:1}]}, 'Example', [...sources,{index:1,url:'https://example.com/image.png',title:'Photo',kind:'image',tier:'other'}]).value!;
    expect(result.engineering.terminals.slice(0,2).every(pin => !pin.wireable && !pin.kind)).toBe(true);
  });
});
