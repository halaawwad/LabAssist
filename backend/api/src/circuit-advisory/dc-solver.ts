/** Bounded linear DC MNA. No transient, thermal or nonlinear simulation is claimed. */
export type ResistorBranch={id:string;a:string;b:string;ohms:number};
export type VoltageBoundary={id:string;a:string;b:string;volts:number};
export function solveDc(resistors:ResistorBranch[],sources:VoltageBoundary[],ground:string,injections:{node:string;amps:number}[]=[]){
 const nodes=[...new Set([...resistors.flatMap(r=>[r.a,r.b]),...sources.flatMap(s=>[s.a,s.b]),...injections.map(x=>x.node)])].filter(n=>n!==ground);
 const N=nodes.length+sources.length;if(N>160)throw Error('DC model exceeds supported solver size');
 const index=new Map(nodes.map((n,i)=>[n,i]));
 const matrix=Array.from({length:N},()=>Array(N+1).fill(0) as number[]);
 const stamp=(row:number|undefined,col:number|undefined,value:number)=>{if(row!==undefined&&col!==undefined)matrix[row]![col]!+=value;};
 for(const r of resistors){if(!Number.isFinite(r.ohms)||r.ohms<=0)throw Error('Positive finite resistance required');const a=index.get(r.a),b=index.get(r.b),g=1/r.ohms;stamp(a,a,g);stamp(b,b,g);stamp(a,b,-g);stamp(b,a,-g);}
 for(const [i,s] of sources.entries()){if(!Number.isFinite(s.volts))throw Error('Finite source required');const row=nodes.length+i,a=index.get(s.a),b=index.get(s.b);stamp(a,row,1);stamp(b,row,-1);stamp(row,a,1);stamp(row,b,-1);matrix[row]![N]=s.volts;}
 for(const x of injections){const i=index.get(x.node);if(i!==undefined)matrix[i]![N]!+=x.amps;}
 for(let col=0;col<N;col++){
  let pivot=col;for(let row=col+1;row<N;row++)if(Math.abs(matrix[row]![col]!)>Math.abs(matrix[pivot]![col]!))pivot=row;
  if(Math.abs(matrix[pivot]![col]!)<1e-12)throw Error('Floating, conflicting or unsupported DC topology');
  [matrix[col],matrix[pivot]]=[matrix[pivot]!,matrix[col]!];
  const div=matrix[col]![col]!;for(let j=col;j<=N;j++)matrix[col]![j]!/=div;
  for(let row=0;row<N;row++)if(row!==col){const f=matrix[row]![col]!;for(let j=col;j<=N;j++)matrix[row]![j]!-=f*matrix[col]![j]!;}
 }
 const voltages=new Map<string,number>([[ground,0],...nodes.map((n,i)=>[n,matrix[i]![N]!] as [string,number])]);
 const sourceCurrents=new Map(sources.map((s,i)=>[s.id,matrix[nodes.length+i]![N]!]));
 return {voltages,sourceCurrents};
}
export function thevenin(resistors:ResistorBranch[],sources:VoltageBoundary[],a:string,b:string){
 const adjacent=new Map<string,Set<string>>();for(const x of [...resistors,...sources]){(adjacent.get(x.a)??adjacent.set(x.a,new Set()).get(x.a)!).add(x.b);(adjacent.get(x.b)??adjacent.set(x.b,new Set()).get(x.b)!).add(x.a);}
 const region=new Set([a]);const queue=[a];for(let i=0;i<queue.length;i++)for(const n of adjacent.get(queue[i]!)??[])if(!region.has(n)){region.add(n);queue.push(n);}
 if(!region.has(b))throw Error('Incomplete current return path');
 const rs=resistors.filter(r=>region.has(r.a)&&region.has(r.b)),vs=sources.filter(s=>region.has(s.a)&&region.has(s.b));if(!vs.length)throw Error('No supported supply boundary');
 const ground=vs[0]!.b,open=solveDc(rs,vs,ground);const volts=open.voltages.get(a)!-open.voltages.get(b)!;
 const parent=new Map<string,string>();const root=(n:string):string=>{while(parent.has(n))n=parent.get(n)!;return n;};for(const s of vs){const x=root(s.a),y=root(s.b);if(x!==y)parent.set(x,y);}
 const ra=root(a),rb=root(b);if(ra===rb)return{volts,ohms:0,resistors:rs,sources:vs,ground};
 const off=rs.map(r=>({...r,a:root(r.a),b:root(r.b)})).filter(r=>r.a!==r.b);
 const resistance=solveDc(off,[],rb,[{node:ra,amps:1},{node:rb,amps:-1}]).voltages.get(ra)!;
 return{volts,ohms:resistance,resistors:rs,sources:vs,ground};
}

/** Fixed-drop forward-conduction model only. A non-forward result is unsupported,
 * never silently interpreted as a valid nonlinear operating point. */
export function solveForwardLeds(resistors:ResistorBranch[],sources:VoltageBoundary[],leds:{id:string;a:string;b:string;forwardV:number}[]){
 if(!leds.length||leds.length>12)throw Error('Supported fixed-drop load count exceeded');
 const branches=[...resistors,...sources,...leds];const seen=new Set<string>();
 const results:{ledCurrents:Map<string,number>;resistorPower:Map<string,number>;sourceCurrents:Map<string,number>;voltages:Map<string,number>}={ledCurrents:new Map(),resistorPower:new Map(),sourceCurrents:new Map(),voltages:new Map()};
 for(const led of leds){
  if(seen.has(led.a))continue;
  const region=new Set([led.a]);let changed=true;while(changed){changed=false;for(const branch of branches)if(region.has(branch.a)||region.has(branch.b)){for(const n of [branch.a,branch.b])if(!region.has(n)){region.add(n);changed=true;}}}
  for(const n of region)seen.add(n);
  const rs=resistors.filter(r=>region.has(r.a));const vs=sources.filter(v=>region.has(v.a));const loads=leds.filter(l=>region.has(l.a));
  if(!vs.length)throw Error('No documented or declared supply boundary');
  const boundaries=loads.map(l=>({id:'led:'+l.id,a:l.a,b:l.b,volts:l.forwardV}));
  const solution=solveDc(rs,[...vs,...boundaries],vs[0]!.b);
  for(const [id,amps] of solution.sourceCurrents)if(!id.startsWith("led:"))results.sourceCurrents.set(id,amps);
  for(const [n,v] of solution.voltages)results.voltages.set(n,v);
  for(const load of loads){const current=solution.sourceCurrents.get('led:'+load.id);if(current===undefined||!Number.isFinite(current)||current< -1e-9)throw Error('Non-forward or unresolved fixed-drop load');results.ledCurrents.set(load.id,Math.max(0,current));}
  for(const r of rs){const a=solution.voltages.get(r.a),b=solution.voltages.get(r.b);if(a===undefined||b===undefined)throw Error('Unresolved resistor');results.resistorPower.set(r.id,(a-b)**2/r.ohms);}
 }
 return results;
}
