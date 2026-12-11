import { EXITS, type EngineeringModel } from './engineering-model';
import { verifyPinMapping, type PinMappingEvidence } from './pin-mapping-evidence';
import { assemblyIntegrityErrors } from './assembly-integrity';

/** Candidate-specific invariants that must hold before the production renderer runs. */
export function candidateValidationErrors(model: EngineeringModel): string[] {
  const errors: string[]=[];
  if(model.units !== 'mm') errors.push('Geometry must use millimetres');
  for(const key of ['width','height','depth'] as const) {
    const value=model.dimensions[key].valueMm;
    if(typeof value !== 'number' || !Number.isFinite(value) || value<=0 || value>1000) errors.push(`Invalid ${key}`);
  }
  const parts=[...model.bodies,...model.features], ids=new Set<string>();
  for(const part of parts) {
    if(!part.id || ids.has(part.id)) errors.push(`Missing or duplicate part ID: ${part.id}`); ids.add(part.id);
    if(!Object.values(part.positionMm).every(Number.isFinite) || !Object.values(part.rotationDeg).every(Number.isFinite) || !Object.values(part.sizeMm).every(value=>Number.isFinite(value) && value>0 && value<=1000)) errors.push(`Invalid geometry: ${part.id}`);
    if(!/^#[0-9a-f]{6}$/i.test(part.material.color) || !Number.isFinite(part.material.metalness) || part.material.metalness<0 || part.material.metalness>1 || !Number.isFinite(part.material.roughness) || part.material.roughness<0 || part.material.roughness>1) errors.push(`Invalid material: ${part.id}`);
  }
  const terminalIds=new Set<string>(), numbers=new Set<number>();
  for(const terminal of model.terminals) {
    if(!terminal.id || terminalIds.has(terminal.id)) errors.push(`Missing or duplicate terminal ID: ${terminal.id}`); terminalIds.add(terminal.id);
    if(terminal.number !== null) { if(!Number.isInteger(terminal.number) || terminal.number<=0 || numbers.has(terminal.number)) errors.push(`Invalid or duplicate physical terminal number: ${terminal.number}`); numbers.add(terminal.number); }
    if(!Object.values(terminal.positionMm).every(Number.isFinite) || !EXITS.includes(terminal.exit)) errors.push(`Invalid terminal position or direction: ${terminal.id}`);
    if(terminal.featureId && !ids.has(terminal.featureId)) errors.push(`Missing terminal feature: ${terminal.id}`);
    if(terminal.wireable && (terminal.geometryEvidence.status === 'UNKNOWN' || terminal.electricalEvidence.status !== 'DOCUMENTED' || !terminal.kind || !terminal.function)) errors.push(`Unsubstantiated terminal electrical function: ${terminal.id}`);
  }
  return errors;
}

/** Structural checks needed before rendering; electrical completeness is evaluated separately. */
export function structuralReadinessErrors(raw: unknown, model: EngineeringModel): string[] {
  const input=raw as any;
  if (!model.bodies.some(body=>body.role==='pcb')) return [];
  const errors:string[]=[];
  if (!Array.isArray(input?.parts) || !Array.isArray(input?.buildPlan)) return [...errors,'PCB assembly requires parts and a build plan'];
  for (const [i,op] of input.buildPlan.entries()) {
    const part=input.parts[op.part],parent=op.parent==null?null:input.buildPlan[op.parent], parentPart=parent && input.parts[parent.part];
    if(op.builder==='pcb' && (typeof part?.color!=='string' || !part.color.trim())) errors.push(`PCB operation ${i} needs an observed color`);
    if(op.template==='jst' && ['maleHeader','femaleHeader'].includes(op.builder)) errors.push(`Operation ${i}: JST template is not a pin header`);
    if(parent?.builder==='pcb' && !op.anchor && Array.isArray(op.position) && Array.isArray(part?.size) && Array.isArray(parentPart?.size) && ['jst','usb','dip','soic','sot','qfp','qfn','lga','sensor-can','smd-resistor','smd-capacitor','smd-diode','smd-led','electrolytic','button','switch'].includes(op.template) && !(op.rotation?.[0] || op.rotation?.[2])) {
      const centre=op.position[1], half=part.size[1]/2, boardHalf=parentPart.size[1]/2;
      if(Number.isFinite(centre) && Number.isFinite(half) && Number.isFinite(boardHalf) && centre-half < boardHalf-0.05 && centre+half > -boardHalf+0.05) errors.push(`Operation ${i}: mounted body intersects PCB; use an appropriate surface anchor or explicit non-intersecting position`);
    }
  }
  return errors;
}

/** Electrical incompleteness must not suppress visual review, but always blocks publication. */
export type MappingEvidenceContext = { identity:string; documentaryText:Record<number,string>; imageHashes?:Record<number,string>; mappingEvidence?:PinMappingEvidence };

/**
 * Fail closed unless the source independently contains a machine-readable,
 * revision-specific physical mapping. Provider-supplied citations alone are
 * claims, not proof. This intentionally supports only an unambiguous board
 * frame; prose and diagrams require independent extraction/review first.
 * Record: product=<exact identity>; revision=<revision>; orientation=top+x+z;
 * terminal=<name>; x=<mm>; z=<mm>. Each record must be on one source line.
 * Structured evidence from tables, diagrams and manufacturer images is accepted
 * through verifyPinMapping, which requires corroborated, non-contradicted readings.
 */
export function verifiedPhysicalMappingErrors(raw:unknown, model:EngineeringModel, context?:MappingEvidenceContext):string[] {
 const input=raw as any, errors:string[]=[], seen=new Set<string>();
 const norm=(value:unknown)=>typeof value==='string'?value.trim().replace(/\s+/g,' ').toLowerCase():'';
 const revision=norm(input?.revision), identity=norm(context?.identity);
 const board=model.bodies.find(b=>b.role==='pcb');
 const structured=context?.mappingEvidence ? verifyPinMapping(raw,model,context.mappingEvidence,context) : null;
 if(structured) errors.push(...structured.errors);
 for(const pin of Array.isArray(input?.pins)?input.pins:[]) {
  if(!Number.isInteger(pin?.source) || !model.sources[pin.source] || model.sources[pin.source]!.kind==='image') continue;
  const terminal=model.terminals.find(t=>t.id===pin.id);
  const source=Number.isInteger(pin.mappingSource)?model.sources[pin.mappingSource]:undefined;
  const text=Number.isInteger(pin.mappingSource)?context?.documentaryText[pin.mappingSource]:undefined;
  let matched=!!structured && (structured.verifiedPins.has(pin.id) || structured.verifiedPins.has(`name:${norm(pin.name)}`));
  if(!matched && identity && identity===norm(model.identity.canonicalName) && revision && board && board.positionMm.x===0 && board.positionMm.z===0 && board.rotationDeg.x===0 && board.rotationDeg.y===0 && board.rotationDeg.z===0 && source?.kind!=='image' && source?.tier==='manufacturer' && typeof text==='string' && pin.mappingOrientation==='part-local' && terminal && Array.isArray(pin.position)) {
   for(const line of text.split(/\r?\n/)) {
    const m=/^\s*product\s*=\s*([^;]+);\s*revision\s*=\s*([^;]+);\s*orientation\s*=\s*(top\+x\+z);\s*terminal\s*=\s*([^;]+);\s*x\s*=\s*(-?\d+(?:\.\d+)?);\s*z\s*=\s*(-?\d+(?:\.\d+)?)\s*;?\s*$/i.exec(line);
    if(!m || norm(m[1])!==identity || norm(m[2])!==revision || norm(m[4])!==norm(pin.name)) continue;
    const x=Number(m[5]),z=Number(m[6]);
    const padContact=terminal.terminalType==='pad' && board.cutouts.some(h=>h.kind==='hole' && h.shape==='cylinder' && h.sizeMm.height>=board.sizeMm.height*.98 && Math.abs(board.positionMm.x+h.positionMm.x-x)<0.01 && Math.abs(board.positionMm.z+h.positionMm.z-z)<0.01 && Math.abs(terminal.positionMm.y-(board.positionMm.y+board.sizeMm.height/2))<0.1);
    // Connector/package coordinates need a separately verified contact-frame
    // mapping; a model-provided index and citation do not establish one.
    if(padContact && Math.abs(pin.position[0]-x)<0.01 && Math.abs(pin.position[2]-z)<0.01) { matched=true; break; }
   }
  }
  const key=terminal && `${terminal.positionMm.x.toFixed(3)},${terminal.positionMm.y.toFixed(3)},${terminal.positionMm.z.toFixed(3)}`;
  if(key && seen.has(key)) errors.push(`Duplicate physical terminal assignment: ${pin.name}`);
  if(key) seen.add(key);
  if(!matched) errors.push(`Unverified physical mapping: ${pin.name || pin.id || 'unknown terminal'}`);
 }
 return errors;
}
export function electricalReadinessErrors(raw: unknown, model: EngineeringModel, context?:MappingEvidenceContext): string[] {
 if (!model.bodies.some(body=>body.role==='pcb')) return [];
 const input=raw as any, errors:string[]=[];
 if (!model.terminals.some(t=>t.geometryEvidence.status!=='UNKNOWN' && t.electricalEvidence.status==='DOCUMENTED' && t.kind && t.function)) errors.push('PCB assembly needs at least one physically positioned terminal with a documented electrical function');
 const documentedCount=Array.isArray(input?.pins) ? input.pins.filter((p:any)=>Number.isInteger(p?.source) && model.sources[p.source] && model.sources[p.source]!.kind!=='image').length : 0;
 const readyCount=model.terminals.filter(t=>t.electricalEvidence.status==='DOCUMENTED' && t.geometryEvidence.status!=='UNKNOWN' && t.wireable).length;
 if(documentedCount>readyCount) errors.push(`Documented terminal set is incomplete: ${readyCount} of ${documentedCount} mapped and wireable`);
 errors.push(...verifiedPhysicalMappingErrors(raw,model,context));
 return errors;
}
/** Physical integrity (blocked holes, misaligned contacts, intersections) blocks publication. */
export function publicationIntegrityErrors(raw:unknown, model:EngineeringModel):string[] {
 return model.bodies.some(body=>body.role==='pcb') ? assemblyIntegrityErrors(raw) : [];
}
export function assemblyReadinessErrors(raw:unknown, model:EngineeringModel, context?:MappingEvidenceContext):string[] {
 return [...structuralReadinessErrors(raw,model),...electricalReadinessErrors(raw,model,context),...publicationIntegrityErrors(raw,model)];
}
