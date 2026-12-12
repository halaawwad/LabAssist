import { templateContactLayout, DUAL_ROW_PACKAGES, PACKAGE_TEMPLATES } from './render-constraints';
import { anchoredOffset, rotationXYZ, identityMatrix, multiplyMatrix, transposeMatrix, applyMatrix, eulerXYZ, type Matrix3Tuple, type Vector3Tuple } from './assembly-transforms';
import { BUILDERS, TEMPLATES } from './build-plan';
﻿/** Deterministic, evidence-preserving preparation of the compact description.
 * Coordinates are mm, XYZ degrees, Y up; explicit part positions are assembly-centred.
 * This stage does not infer electrical identity or invoke an external provider. */
export const ASSEMBLY_COMPILER_VERSION = 'assembly-compiler/2';
export type Compilation = { description?: any; diagnostics: string[]; errors: string[]; deferred?: string[] };
/** deferFit: record header/housing fit problems for the final strict validation instead of rejecting now.
 * Problems that make a candidate unrenderable (template layouts) are never deferred.
 * cosmeticTemplateFallback (extracted candidates only): a template whose contacts carry no electrical
 * mapping and that cannot be built is drawn by its plain builder instead; nothing is invented. */
export type CompileOptions = { deferFit?: boolean; cosmeticTemplateFallback?: boolean };
const vec = (v:unknown):v is [number,number,number] => Array.isArray(v) && v.length===3 && v.every(x=>typeof x==='number' && Number.isFinite(x));
const same = (a:number,b:number)=>Math.abs(a-b)<1e-6;

export function compileAssemblyDescription(input:unknown, options:CompileOptions={}):Compilation {
 const diagnostics:string[]=[], errors:string[]=[], deferred:string[]=[];
 const fit=(message:string)=>(options.deferFit ? deferred : errors).push(message);
 if (!input || typeof input!=='object' || Array.isArray(input)) return {diagnostics,errors:['Invalid assembly description']};
 const d=JSON.parse(JSON.stringify(input));
 if (!Array.isArray(d.parts)) return {description:d,diagnostics,errors};
 if (!Array.isArray(d.buildPlan)) {
  const obvious:Record<string,string>={pcb:'pcb',board:'pcb',body:'body',housing:'body',chip:'chip',ic:'chip',maleheader:'maleHeader','male-header':'maleHeader',femaleheader:'femaleHeader','female-header':'femaleHeader',wire:'lead',lead:'lead',box:'box',cylinder:'cylinder',ring:'ring',cone:'cone',smd:'smd'};
  for(const part of d.parts) {
   if(!part || part.builderHint!=null) continue;
   const semantic=typeof part.type==='string'?part.type.toLowerCase().replace(/[ _]+/g,'-'):'';
   const builder=obvious[semantic];
   if(builder) {part.builderHint=builder;diagnostics.push(`Selected ${builder} builder for ${semantic}`);}
  }
 }
 if (!Array.isArray(d.buildPlan) && d.parts.every((p:any)=>p && BUILDERS.includes(p.builderHint))) {
  if(d.parts.some((p:any)=>p.templateHint!=null && !TEMPLATES.includes(p.templateHint))) return {diagnostics,errors:['Unsupported template hint']};
  if(d.parts.some((p:any)=>p.parentPart!=null && !Number.isInteger(p.parentPart))) return {diagnostics,errors:['Invalid parent part hint']};
  d.buildPlan=d.parts.map((p:any,i:number)=>({builder:p.builderHint,part:i,...(Number.isInteger(p.parentPart)?{parent:p.parentPart}:{}),...(p.anchor?{anchor:p.anchor}:{}),...(p.templateHint?{template:p.templateHint}:{}),...(p.templateParameters?{parameters:p.templateParameters}:{})}));
  diagnostics.push('Build plan compiled from explicit part builder hints');
 }
 if (!Array.isArray(d.buildPlan)) return {description:d,diagnostics,errors};
 const frames:({p:Vector3Tuple;r:Matrix3Tuple}|undefined)[]=[];
 for (const [i,op] of d.buildPlan.entries()) {
  const part=d.parts[op?.part]; if (!part || !op || typeof op!=='object') continue;
  if (op.parameters && !op.template && ['maleHeader','femaleHeader'].includes(op.builder)) {
   const p=op.parameters;
   if (!p || typeof p!=='object' || Array.isArray(p) || Object.keys(p).some(k=>!['pinCount','pitchMm','rows','columns'].includes(k))) { errors.push(`Operation ${i}: unsupported header parameters`); continue; }
   if (p.pinCount != null && (!Number.isInteger(p.pinCount) || p.pinCount<1 || p.pinCount>128)) errors.push(`Operation ${i}: invalid contact count`);
   if (p.pitchMm != null && (typeof p.pitchMm!=='number' || !Number.isFinite(p.pitchMm) || p.pitchMm<0.1 || p.pitchMm>20)) errors.push(`Operation ${i}: invalid pitch`);
   for(const [key,max] of [['rows',16],['columns',64]] as const) if(p[key]!=null && (!Number.isInteger(p[key]) || p[key]<1 || p[key]>max)) errors.push(`Operation ${i}: invalid ${key}`);
   for(const [key,value] of [['rows',p.rows],['columns',p.columns],['pitch',p.pitchMm]] as const) if(value!=null && part[key]!=null && !same(part[key],value as number)) errors.push(`Operation ${i}: conflicting ${key}`);
   const rows=part.rows??p.rows, cols=part.columns??p.columns;
   if(p.pinCount!=null && (!Number.isInteger(rows)||!Number.isInteger(cols))) errors.push(`Operation ${i}: contact layout is ambiguous`);
   else if(p.pinCount!=null && rows*cols!==p.pinCount) errors.push(`Operation ${i}: contact count conflicts with rows and columns`);
   if (p.pitchMm!=null && vec(part.step) && !same(Math.abs(part.step[0]),p.pitchMm) && rows===1) errors.push(`Operation ${i}: pitch conflicts with step`);
   if(errors.length) continue;
   if(p.rows!=null) part.rows=p.rows; if(p.columns!=null) part.columns=p.columns; if(p.pitchMm!=null) part.pitch=p.pitchMm;
   delete op.parameters; diagnostics.push(`Operation ${i}: header parameters mapped to physical layout`);
  }
  if (['maleHeader','femaleHeader'].includes(op.builder) && !op.template && part.pitch!=null) {
   const rows=part.rows,columns=part.columns,pitch=part.pitch;
   if(typeof pitch!=='number' || !Number.isFinite(pitch) || pitch<0.1 || pitch>20) errors.push(`Operation ${i}: invalid header pitch`);
   else if(vec(part.size) && Number.isInteger(rows) && Number.isInteger(columns) && ((columns-1)*pitch>part.size[0]+1e-6 || (rows-1)*pitch>part.size[2]+1e-6)) fit(`Operation ${i}: header pitch exceeds housing dimensions`);
  }
  // A body the description itself declares cylindrical is drawn round: the rectangular can template and the
  // plain box builder would contradict the declared shape (the reason transducers became boxes).
  if (typeof part.shape==='string' && /^cylind/i.test(part.shape.trim())) {
   if (op.template==='sensor-can') { op.template='round-can'; diagnostics.push(`Operation ${i}: declared cylinder drawn with the round-can template`); }
   else if (op.builder==='box' && !op.template) { op.builder='cylinder'; diagnostics.push(`Operation ${i}: declared cylinder drawn with the cylinder builder`); }
  }
  // Dual-row packages carry their lead rows along the longer side. The template draws rows along
  // local z, so a body described long-side-on-x is turned a quarter about y: the same physical box.
  // A package with electrically mapped contacts keeps its described orientation and contact order.
  if ((DUAL_ROW_PACKAGES as readonly string[]).includes(op.template) && vec(part.size) && part.size[0]>part.size[2]+1e-9 && !(Array.isArray(d.pins) && d.pins.some((pin:any)=>pin?.part===op.part)) && !d.buildPlan.some((other:any)=>other?.parent===i) && !(op.count>1)) {
   const turn=rotationXYZ([0,90,0]);
   part.size=[part.size[2],part.size[1],part.size[0]];
   part.rotation=eulerXYZ(multiplyMatrix(rotationXYZ(vec(part.rotation)?part.rotation:[0,0,0]),turn));
   if(vec(op.rotation)) op.rotation=eulerXYZ(multiplyMatrix(rotationXYZ(op.rotation),turn));
   diagnostics.push(`Operation ${i}: ${op.template} lead rows aligned with the longer package side`);
  }
  // The renderer's own contract: a layout it cannot build is an error, never deferred.
  if (((PACKAGE_TEMPLATES as readonly string[]).includes(op.template) || ['jst','usb'].includes(op.template)) && vec(part.size)) {
   try {templateContactLayout(op.template,{width:part.size[0],height:part.size[1],depth:part.size[2]},op.parameters && typeof op.parameters==='object' ? op.parameters : {});}
   catch(error) {
    const message=`Operation ${i}: ${error instanceof Error ? error.message : 'invalid template layout'}`;
    if(options.cosmeticTemplateFallback && !(Array.isArray(d.pins) && d.pins.some((pin:any)=>pin?.part===op.part))) { diagnostics.push(`${message}; drawn with the plain ${op.builder} builder`); delete op.template; delete op.parameters; }
    else errors.push(message);
   }
  }
  // Drilled-hole synonyms (mounting, plated-through, PTH, via) are through holes of a board.
  if(op.builder==='pcb' && Array.isArray(part.cutouts)) for(const hole of part.cutouts) if(hole && typeof hole.kind==='string' && /^(mounting(-hole)?|plated(-through)?(-hole)?|through(-hole)?|n?pth|via|drill(ed)?(-hole)?)$/i.test(hole.kind.trim())) { diagnostics.push(`Operation ${i}: ${hole.kind} cutout normalised to a hole`); hole.kind='hole'; }
  if(op.builder==='pcb' && Array.isArray(part.cutouts) && vec(part.size)) for(const hole of part.cutouts) {
   if(hole?.kind==='hole' && hole.shape==='cylinder' && typeof hole.diameter==='number' && hole.diameter>0 && hole.depth==null && hole.size==null) {
    hole.depth=part.size[1]; diagnostics.push(`Operation ${i}: explicit cylindrical PCB hole depth derived from board thickness`);
   }
  }
  if(op.anchor && op.parent!=null && op.position==null && vec(part.position)) {
   const parentOp=d.buildPlan[op.parent], parent=parentOp && d.parts[parentOp.part];
   if(!parent || !vec(parent.position) || !vec(parent.size) || !vec(part.size)) {errors.push(`Operation ${i}: ambiguous anchor coordinate frame`);continue;}
   const parentFrame=frames[op.parent];
   if(!parentFrame) {errors.push(`Operation ${i}: ambiguous parent coordinate frame`);continue;}
   const inverse=transposeMatrix(parentFrame.r), worldRotation=rotationXYZ(vec(part.rotation)?part.rotation:[0,0,0]);
   const localRotation:Vector3Tuple=vec(op.rotation)?op.rotation:eulerXYZ(multiplyMatrix(inverse,worldRotation));
   const delta=part.position.map((v:number,j:number)=>v-parentFrame.p[j]!) as Vector3Tuple;
   const local=applyMatrix(inverse,delta);
   const base=anchoredOffset(op.anchor,{width:parent.size[0],height:parent.size[1],depth:parent.size[2]},{width:part.size[0],height:part.size[1],depth:part.size[2]},localRotation);
   op.position=local.map((v:number,j:number)=>v-base[j]!);
   if(!op.rotation) op.rotation=localRotation;
   diagnostics.push(`Operation ${i}: anchor offset derived from explicit part position`);
  }
  // Resolve the exact frame that the renderer and terminal transformer will use.
  const parentFrame=op.parent==null ? {p:[0,0,0] as Vector3Tuple,r:identityMatrix()} : frames[op.parent];
  if (!parentFrame || (!vec(part.position) && !vec(op.position) && !op.anchor)) {frames[i]=undefined;continue;}
  let local:Vector3Tuple|undefined=vec(op.position)?op.position:undefined;
  if(op.anchor && op.parent!=null) {
   const po=d.buildPlan[op.parent], pp=po && d.parts[po.part];
   if(!pp || !vec(pp.size) || !vec(part.size)) {frames[i]=undefined;continue;}
   local=anchoredOffset(op.anchor,{width:pp.size[0],height:pp.size[1],depth:pp.size[2]},{width:part.size[0],height:part.size[1],depth:part.size[2]},vec(op.rotation)?op.rotation:vec(part.rotation)?part.rotation:[0,0,0],local??[0,0,0]);
  }
  const p=local ? applyMatrix(parentFrame.r,local).map((v,j)=>v+parentFrame.p[j]!) as Vector3Tuple : part.position;
  const r=op.anchor || op.rotation ? multiplyMatrix(parentFrame.r,rotationXYZ(vec(op.rotation)?op.rotation:vec(part.rotation)?part.rotation:[0,0,0])) : rotationXYZ(vec(part.rotation)?part.rotation:[0,0,0]);
  frames[i]={p,r};
 }
 return {description:errors.length?undefined:d,diagnostics,errors,...(deferred.length?{deferred}:{})};
}
