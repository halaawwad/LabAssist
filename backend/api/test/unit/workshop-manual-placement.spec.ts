import { validateManualPlacement } from '../../src/workshop-tables/manual-placement';
import { WorkshopTablesService } from '../../src/workshop-tables/workshop-tables.module';
import { Role } from '../../src/common/security/identity';
const existing={id:'R1',geometry:{cx:300,cy:200,w:140,h:70}};
describe('manual workshop preview approval',()=>{
  it('lets the owner approve narrow aisle spacing but never an overlapping tabletop',()=>{
    const a={id:'a',shape:'RECT',geometry:{cx:400,cy:400,w:140,h:70}},b={id:'b',shape:'RECT',geometry:{cx:600,cy:400,w:140,h:70}};
    expect(()=>validateManualPlacement([a,b],b.geometry,'b',[],undefined,true)).not.toThrow();
    expect(()=>validateManualPlacement([a,b],{...b.geometry,cx:450},'b',[],undefined,true)).toThrow();
  });
  it('uses the facing chair sides instead of imposing two metres in every direction',()=>{
    const a={id:'R25',shape:'RECT',geometry:{cx:500,cy:300,w:70,h:140}};
    const b={id:'new',shape:'RECT',geometry:{cx:500,cy:531,w:140,h:70}};
    expect(()=>validateManualPlacement([a,b],a.geometry,a.id)).not.toThrow(); // 1.8m vertical gap; required 1.5m.
    const round={id:'C3',shape:'ROUND',geometry:{cx:400,cy:600,w:122,h:122}};
    const end={id:'new',shape:'RECT',geometry:{cx:596.1,cy:600,w:140,h:70}};
    try{validateManualPlacement([round,end],end.geometry,end.id);throw Error('Expected rejection')}catch(e){expect(e).toMatchObject({code:'CLEARANCE',otherId:'C3',requiredGap:105});expect((e as {gap:number}).gap).toBeCloseTo(65.1)}
    expect(()=>validateManualPlacement([round,end],{...end.geometry,cx:637},end.id)).not.toThrow();
  });
  it('identifies the overlapping table ahead of a lesser clearance issue',()=>{
    const tables=[existing,{id:'near',geometry:{cx:500,cy:200,w:140,h:70}},{id:'overlap',geometry:{cx:300,cy:200,w:140,h:70}}];
    try{validateManualPlacement(tables,existing.geometry,'R1');throw Error('Expected rejection')}catch(e){expect(e).toMatchObject({code:'OVERLAP',otherId:'overlap'})}
  });
  it('allows shrinking a joined baseline table without inventing a new aisle or worsening existing clearance',()=>{
    const baseline=[existing,{id:'R2',geometry:{cx:440,cy:200,w:140,h:70}}];
    expect(()=>validateManualPlacement(baseline,{cx:300,cy:200,w:126,h:63},'R1',baseline)).not.toThrow();
    expect(()=>validateManualPlacement(baseline,{cx:310,cy:200,w:140,h:70},'R1',baseline)).toThrow();
    expect(()=>validateManualPlacement(baseline,{cx:300,cy:200,w:154,h:77},'R1',baseline)).toThrow();
  });
  it('allows a separated position without mutating input',()=>{
    const before=JSON.stringify(existing);expect(()=>validateManualPlacement([existing],{cx:700,cy:500,w:140,h:70})).not.toThrow();expect(JSON.stringify(existing)).toBe(before);
  });
  it.each([{cx:300,cy:200,w:140,h:70},{cx:0,cy:200,w:140,h:70},{cx:1600,cy:450,w:140,h:70},{cx:300,cy:1000,w:140,h:70},{cx:500,cy:200,w:140,h:70},{cx:NaN,cy:200,w:140,h:70}])('rejects collisions, aisle intrusion, walls and invalid values',g=>expect(()=>validateManualPlacement([existing],g)).toThrow());
  it('ignores only the table being moved',()=>expect(()=>validateManualPlacement([existing],existing.geometry,'R1')).not.toThrow());
  it('requires manager role before opening a transaction',async()=>{
    const db={$transaction:jest.fn()},service=new WorkshopTablesService(db as never);
    await expect(service.manualPosition({role:Role.STUDENT} as never,{approved:true} as never)).rejects.toMatchObject({status:403});expect(db.$transaction).not.toHaveBeenCalled();
  });
  it('requires explicit approval',async()=>{
    const db={$transaction:jest.fn()},service=new WorkshopTablesService(db as never);
    await expect(service.manualPosition({role:Role.WORKSHOP_MANAGER} as never,{approved:false} as never)).rejects.toMatchObject({status:400});expect(db.$transaction).not.toHaveBeenCalled();
  });
  it('blocks stale previews without writing geometry',async()=>{
    const tx={$queryRaw:jest.fn().mockResolvedValue([existing]),$executeRaw:jest.fn()},db={$transaction:async(fn:(t:typeof tx)=>unknown)=>fn(tx)},service=new WorkshopTablesService(db as never);
    await expect(service.manualPosition({role:Role.WORKSHOP_MANAGER} as never,{approved:true,expectedGeometry:'old',cx:700,cy:500,rotated:false} as never,'R1')).rejects.toMatchObject({status:409});expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
  });
  it('preserves table size and writes only its position after approval',async()=>{
    const tx={$queryRaw:jest.fn().mockResolvedValue([existing]),$executeRaw:jest.fn()},db={$transaction:async(fn:(t:typeof tx)=>unknown)=>fn(tx)},service=new WorkshopTablesService(db as never);
    const result=await service.manualPosition({role:Role.WORKSHOP_MANAGER} as never,{approved:true,expectedGeometry:JSON.stringify(existing.geometry),cx:700,cy:500,rotated:true} as never,'R1');
    expect(result.geometry).toEqual({cx:700,cy:500,w:70,h:140,metricRoom:true});expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    expect(tx.$executeRaw.mock.calls[1][0].join('')).not.toMatch(/assignment|project|account/);
  });
});
