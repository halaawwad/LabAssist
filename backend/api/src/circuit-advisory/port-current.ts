import limits from './data/wiring-port-current.v26.json';
/** Conditional branch demands, not achieved GPIO currents or inferred firmware states. */
export type PortLoad={id:string;boardId:string;model:string;pin:string;direction:'source'|'sink';amps:number;wireIds:string[];partIds:string[]};
export function portCurrentGroups(loads:PortLoad[]){
 const unique=new Map<string,PortLoad>();for(const l of loads){if(!limits.models.includes(l.model)||!Number.isFinite(l.amps)||l.amps<0)continue;const groups=l.direction==='source'?limits.sourceGroups:limits.sinkGroups;if(!groups.some(g=>g.includes(l.pin)))continue;const key=l.boardId+':'+l.direction+':'+l.id;if(unique.has(key))throw Error('Duplicate current branch projection');unique.set(key,l);}
 const results:{boardId:string;direction:'source'|'sink';group:number;amps:number;limitA:number;exceeds:boolean;pins:string[];wireIds:string[];partIds:string[];evidenceId:string}[]=[];
 for(const boardId of new Set([...unique.values()].map(l=>l.boardId)))for(const direction of ['source','sink']as const){const groups=direction==='source'?limits.sourceGroups:limits.sinkGroups;for(const [i,pins]of groups.entries()){const xs=[...unique.values()].filter(l=>l.boardId===boardId&&l.direction===direction&&pins.includes(l.pin));if(!xs.length)continue;const amps=xs.reduce((a,l)=>a+l.amps,0);results.push({boardId,direction,group:i+1,amps,limitA:limits.groupLimitA,exceeds:amps>limits.groupLimitA+1e-12,pins:[...new Set(xs.map(l=>boardId+':'+l.pin))],wireIds:[...new Set(xs.flatMap(l=>l.wireIds))],partIds:[...new Set(xs.flatMap(l=>l.partIds))],evidenceId:limits.evidence[0]!.id});}}
 return results;
}
