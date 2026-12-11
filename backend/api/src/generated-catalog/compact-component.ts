import { compileAssemblyDescription } from './assembly-compiler';
import { connectorContactPositions, headerContactPositions, packageContactPositions, rotationXYZ } from './assembly-transforms';
import { checked } from '../suggest/aiEngine';
import { parsePackage } from '../component-assets/package-spec';
import { dipPinPositionMm } from './pin-table';
import { engineeringQuality, FEATURE_KINDS, PIN_KINDS, type EngineeringModel, type Feature, type SourceEntry, type Terminal } from './engineering-model';
import type { CustomPartSpec } from './aipm-parts';
import { ANCHORS, BUILDERS, TEMPLATES, repairBuildPlan, validateBuildPlan } from './build-plan';
import { buildPlanRenderErrors } from './render-constraints';
import { transformPlanTerminals } from './plan-terminals';
import { pcbOutlineError } from './pcb-outline';

// This is the entire AI contract. Coordinates and dimensions are millimetres, XYZ
// with Y up and the origin at the bottom centre. Everything else is generated locally.
const vec = { type: 'array', items: { type: 'number' } };
const points = { type: 'array', items: vec };
const cutout = { type: 'object', properties: { kind: {type:'string'}, shape: {type:'string'}, size: vec, position: vec, diameter:{type:'number'}, depth:{type:'number'} } };
const markingSchema = { type: 'object', properties: { text:{type:'string'}, surface:{type:'string'}, position:vec, height:{type:'number'}, color:{type:'string'} } };
export const compactComponentSchema = { type: 'object', required:['size','parts','pins','visualInventory'], properties: {
  size: vec, package: { type: 'string' }, revision: {type:'string'}, operatingVoltage: {type:'object',properties:{min:{type:'number'},max:{type:'number'},source:{type:'number'},quote:{type:'string'}}},
  visualInventory: {type:'array',items:{type:'object',required:['category','state','description','evidenceSources'],properties:{category:{type:'string',enum:['board-outline','plated-through-hole','installed-male-header','female-socket','connector-housing','optional-accessory','internal-package-contact','external-user-terminal','ic-package','resistor','capacitor','marking','other']},state:{type:'string',enum:['present','optional','uncertain']},description:{type:'string'},evidenceSources:{type:'array',items:{type:'number'}},part:{type:'number'}}}},
  parts: { type: 'array', items: { type: 'object', properties: {
    type:{type:'string'}, size:vec, position:vec, rotation:vec, shape:{type:'string'}, axis:{type:'string'}, builderHint:{type:'string',enum:[...BUILDERS]}, templateHint:{type:'string',enum:[...TEMPLATES]}, parentPart:{type:'number'}, anchor:{type:'string',enum:[...ANCHORS]}, templateParameters:{type:'object',properties:{pinCount:{type:'number'},pitchMm:{type:'number'},rows:{type:'number'},columns:{type:'number'},openingMm:{type:'number'}}},
    color:{type:'string'}, material:{type:'string'}, metalness:{type:'number'}, roughness:{type:'number'}, label:{type:'string'}, radius:{type:'number'},
    outline:points, cutouts:{type:'array',items:cutout}, path:points,
    count:{type:'number'}, pitch:{type:'number'}, rows:{type:'number'}, columns:{type:'number'}, step:vec,
    innerDiameter:{type:'number'}, topDiameter:{type:'number'}
  } } },
  buildPlan: {type:'array',items:{type:'object',properties:{builder:{type:'string',enum:[...BUILDERS]},part:{type:'number'},parent:{type:'number'},position:vec,rotation:vec,count:{type:'number'},step:vec,anchor:{type:'string',enum:[...ANCHORS]},template:{type:'string',enum:[...TEMPLATES]},parameters:{type:'object',properties:{pinCount:{type:'number'},pitchMm:{type:'number'},rows:{type:'number'},columns:{type:'number'},openingMm:{type:'number'}}}}}},
  markings:{type:'array',items:markingSchema},
  pins: { type: 'array', items: { type: 'object', properties: {
    id:{type:'string'}, number:{type:'number'}, numberSource:{type:'number'}, name:{type:'string'}, function:{type:'string'}, kind:{type:'string'}, direction:{type:'string',enum:['in','out','io']},
    position:vec, size:vec, shape:{type:'string'}, color:{type:'string'}, terminalType:{type:'string'}, exit:{type:'string'}, source:{type:'number'}, part:{type:'number'}, contactIndex:{type:'number'}, contactRow:{type:'number'}, contactColumn:{type:'number'}, mappingSource:{type:'number'}, mappingOrientation:{type:'string',enum:['part-local']}
  } } },
} };
const clean = (v: unknown, fallback = '') => typeof v === 'string' ? v.replace(/[\x00-\x1f<>]/g, '').trim().slice(0, 120) || fallback : fallback;
const n = (v: unknown, fallback: number, min = -1000, max = 1000) => { const x = typeof v === 'string' ? Number(v) : v; return typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max ? x : fallback; };
const vector = (v: any, fallback: [number, number, number], positive = false): [number, number, number] => {
  const a = Array.isArray(v) ? v : v && typeof v === 'object' ? [v.x ?? v.width, v.y ?? v.height, v.z ?? v.depth] : [];
  return fallback.map((f, i) => n(a[i], f, positive ? 0.01 : -1000)) as [number, number, number];
};
const point = (v: [number, number, number]) => ({ x: v[0], y: v[1], z: v[2] });
const size = (v: [number, number, number]) => ({ width: v[0], height: v[1], depth: v[2] });
const approx = { status: 'APPROXIMATE' as const, sourceIndex: null };
const namedColors: Record<string, string> = {black:'#000000', silver:'#c0c0c0', gold:'#ffd700', red:'#ff0000', blue:'#0000ff', white:'#ffffff', green:'#008000', yellow:'#ffff00', orange:'#ffa500', gray:'#808080', grey:'#808080', brown:'#a52a2a', copper:'#b87333', transparent:'#d6e5e5'};
const colors: Record<string, string> = { pcb:'#247b55', metal:'#aab0b4', plastic:'#25282b', ceramic:'#d9d5c9', glass:'#a7d5df' };
const material = (type: string, color: unknown, supplied?: unknown, metalness?: unknown, roughness?: unknown) => {
  const requested = clean(supplied).toLowerCase();
  const metal = /metal|connector|shaft|shield|lead|terminal|pin|band/.test(type) || /^(silver|gold|copper)$/i.test(clean(color)), pcb = /pcb|board/.test(type);
  const kind = (['pcb','plastic','metal','ceramic','rubber','glass','silicone','other'].includes(requested) ? requested : pcb ? 'pcb' : metal ? 'metal' : 'plastic') as EngineeringModel['bodies'][number]['material']['kind'];
  const c = clean(color).toLowerCase(); const hex = /^#[0-9a-f]{3}$/i.test(c) ? '#' + [...c.slice(1)].map(x => x + x).join('') : c; return { kind, color: /^#[0-9a-f]{6}$/i.test(hex) ? hex : namedColors[c] ?? colors[kind] ?? '#64748b', metalness: n(metalness,kind === 'metal' ? 0.75 : 0.05,0,1), roughness: n(roughness,kind === 'metal' ? 0.3 : 0.7,0,1) };
};
type Axis = 'x' | 'y' | 'z';
// Input sizes are world-axis extents; cylinder builders use local Y as length.
const axisOf = (p: any, s: [number, number, number], ring = false): Axis => {
  const explicit = clean(p?.axis).toLowerCase();
  if (explicit === 'x' || explicit === 'y' || explicit === 'z') return explicit;
  const sorted = [0, 1, 2].sort((a,b) => s[a]! - s[b]!);
  // The two most similar dimensions describe the cross section, whether the
  // cylinder is a long rod or a thin disk.
  if (s[sorted[2]!]! < s[sorted[0]!]! * 1.15) return 'y';
  const pairs = [[0,1,2],[0,2,1],[1,2,0]].sort((a,b) => Math.abs(Math.log(s[a[0]!]! / s[a[1]!]!)) - Math.abs(Math.log(s[b[0]!]! / s[b[1]!]!)));
  const index = ring ? sorted[0]! : pairs[0]![2]!;
  return (['x','y','z'] as const)[index]!;
};
const axialSize = (s: [number, number, number], axis: Axis): [number, number, number] => {
  const i = {x:0,y:1,z:2}[axis], cross = s.filter((_,j) => j !== i);
  const diameter = (cross[0]! + cross[1]!) / 2;
  return [diameter, s[i]!, diameter];
};
const axialRotation = (axis: Axis): [number, number, number] => axis === 'x' ? [0,0,-90] : axis === 'z' ? [90,0,0] : [0,0,0];
// Detect corner-origin descriptions only when the visible bounds cover most of the
// stated footprint. Centered, sparse layouts retain their original coordinates.
const originOffset = (parts: any[], dims: [number,number,number]): [number,number,number] => {
  const bounds = parts.filter(p => p && p.position && p.size).map(p => ({p:vector(p.position,[0,0,0]),s:vector(p.size,[1,1,1],true)}));
  if (!bounds.length) return [0,0,0];
  return [0,1,2].map(i => {
    const lo = Math.min(...bounds.map(b => b.p[i]! - b.s[i]!/2));
    const hi = Math.max(...bounds.map(b => b.p[i]! + b.s[i]!/2));
    if (i === 1) return Math.abs(lo) < dims[i]! * 0.12 ? 0 : Math.abs((lo+hi)/2) < dims[i]! * 0.12 ? -lo : 0;
    const span = hi-lo, centre = (hi+lo)/2, d = dims[i]!;
    return span >= d * 0.6 && Math.abs(lo) < d * 0.15 && Math.abs(centre-d/2) < d * 0.2 ? -centre : 0;
  }) as [number,number,number];
};
/**
 * Normalizes a compact description. Without options this is the final strict validation.
 * With options.deferred (initial validation), geometric fit/containment problems that an
 * evidence-backed or reviewed correction can still fix are recorded there instead of rejecting.
 */
/**
 * A part label is printed on the model only when it reads as physical marking text (part codes,
 * designators, values: capitals, digits and symbols). Descriptive labels such as "Mounting-hole rim"
 * are names, not printing; printed text with positions comes from the explicit markings list.
 */
export const printedLabel = (value: unknown): string | null => { const text = clean(value); return text && text.length <= 16 && /^[A-Z0-9][A-Z0-9 .,+\-/#%Ωµ°]*$/.test(text) ? text : null; };
export function normalizeCompactComponent(raw: unknown, name: string, sources: SourceEntry[], options: { deferred?: string[] } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return checked(null, ['Invalid component description']);
  const deferred = options.deferred;
  const compiled = compileAssemblyDescription(raw, { deferFit: !!deferred });
  if (deferred && compiled.deferred) deferred.push(...compiled.deferred);
  if (compiled.errors.length) return checked(null, compiled.errors, compiled.diagnostics);
  const r = compiled.description as any, packageType = clean(r.package) || null;
  if (r.buildPlan !== undefined && Array.isArray(r.parts) && r.parts.length > 80) return checked(null, ['Too many planned parts']);
  // Shape is an explicit consequence of the selected builder. Preserve all
  // other supplied parameters, even when the free-text part type is ambiguous.
  const builderShapes: Record<string,string> = {box:'box',cylinder:'cylinder',chip:'box',maleHeader:'box',femaleHeader:'box',terminal:'box',smd:'box',ring:'ring',cone:'cone'};
  const candidates = Array.isArray(r.parts) ? r.parts.slice(0, 80).map((part:any,index:number) => {
    const op = Array.isArray(r.buildPlan) ? r.buildPlan.find((item:any) => item?.part === index) : undefined;
    const shape = builderShapes[op?.builder];
    return part && typeof part === 'object' && op ? {...part,...(shape ? {shape} : {}),__builder:op.builder} : part;
  }) : [];
  // Do not manufacture a default body from missing geometry. A single bare box
  // carries no recognizable structure; multiple visible pieces or a non-box
  // body carry actual visual information, even if dimensions are approximate.
  const validSize = (v: any) => Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every((x: unknown) => typeof x === 'number' && Number.isFinite(x) && x > 0 && x <= 1000);
  const measuredParts = candidates.filter((p:any)=>validSize(p?.size));
  const estimatedDims = measuredParts.length ? [0,1,2].map(i => {
    const ranges = measuredParts.map((p:any)=>{const size=vector(p.size,[1,1,1],true), pos=vector(p.position,[0,size[1]/2,0]); return [pos[i]!-size[i]!/2,pos[i]!+size[i]!/2];});
    return Math.max(0.01,Math.max(...ranges.map((v:number[])=>v[1]!))-Math.min(...ranges.map((v:number[])=>v[0]!)));
  }) as [number,number,number] : [20,8,15] as [number,number,number];
  const dims = vector(r.size ?? r.dimensions, estimatedDims, true);
  const hasOverall = validSize(r.size ?? r.dimensions);
  const visible = candidates.filter((p: any) => p && clean(p.type) && (validSize(p.size) || hasOverall || measuredParts.length > 0 || (Array.isArray(p.path) && p.path.length >= 2)));
  if (!visible.length || (!hasOverall && !visible.some((p:any) => validSize(p.size))) || (visible.length === 1 && !/^(cylinder|ring|cone)$/i.test(clean(visible[0]?.shape)) && !(visible[0]?.cutouts?.length || visible[0]?.outline?.length || visible[0]?.path?.length || (Array.isArray(r.pins) && r.pins.some((pin:any)=>validSize(pin?.size) && Array.isArray(pin.position))))))
    return checked(null, ['No recognizable geometry: visible parts with dimensions are required']);
  const parts = visible;
  if (r.buildPlan !== undefined && parts.length !== candidates.length) return checked(null, ['Every planned part must have usable geometry']);
  if (r.buildPlan !== undefined && parts.some((p:any)=>['metalness','roughness'].some(key=>p[key] != null && (typeof p[key] !== 'number' || !Number.isFinite(p[key]) || p[key]<0 || p[key]>1)))) return checked(null, ['Material metalness and roughness must be numbers between 0 and 1']);
  if (r.buildPlan !== undefined && parts.some((p:any)=>p.__builder==='pcb' && /^(extrude|extrusion|polygon)$/i.test(clean(p.shape)) && !Array.isArray(p.outline))) return checked(null,['Polygon PCB requires an explicit local [x,z] outline']);
  if (r.buildPlan !== undefined && parts.some((p:any)=>p.__builder==='pcb' && p.outline != null && (!Array.isArray(p.outline) || p.outline.length<3 || p.outline.length>64 || p.outline.some((v:any)=>!Array.isArray(v) || v.length!==2 || v.some((x:any)=>typeof x!=='number' || !Number.isFinite(x) || Math.abs(x)>1000))))) return checked(null,['PCB outline must contain 3–64 local [x,z] points']);
  // Planned coordinates are authoritative; do not infer a different origin.
  const offset = r.buildPlan !== undefined ? [0,0,0] as [number,number,number] : originOffset(parts, dims);
  const shifted = (v: [number,number,number]) => point(v.map((x,i) => x + offset[i]!) as [number,number,number]);
  const bodyParts = parts.filter((p: any) => /^(body|housing|pcb|board|base)$/i.test(clean(p?.type)));
  if (!bodyParts.length) bodyParts.push(parts[0]);
  const bodies: EngineeringModel['bodies'] = bodyParts.map((p: any, i: number) => {
    const s = vector(p.size, dims, true), type = clean(p.type, 'body').toLowerCase(), shape = clean(p.shape).toLowerCase();
    const axis = shape === 'cylinder' ? axisOf(p,s) : 'y';
    const outline = Array.isArray(p.outline) ? p.outline.slice(0,64).filter((v:any)=>Array.isArray(v) && v.length >= 2 && v.every((x:any)=>typeof x === 'number' && Number.isFinite(x) && Math.abs(x)<=1000)).map((v:any)=>({x:v[0],z:v.length >= 3 ? v[2] : v[1]})) : [];
    if (outline.length>3 && outline[0].x===outline[outline.length-1].x && outline[0].z===outline[outline.length-1].z) outline.pop();
    // A rectangular bounding outline plus an explicit corner radius describes a
    // rounded rectangle, not a sharp polygon. Preserve genuinely irregular outlines.
    if (/pcb|board/.test(type) && typeof p.radius === 'number' && p.radius > 0 && outline.length === 4 &&
        outline.every((v:any) => Math.abs(Math.abs(v.x)-s[0]/2)<1e-6 && Math.abs(Math.abs(v.z)-s[2]/2)<1e-6) &&
        new Set(outline.map((v:any)=>`${v.x},${v.z}`)).size === 4) outline.length = 0;
    const cutouts: EngineeringModel['bodies'][number]['cutouts'] = (Array.isArray(p.cutouts) ? p.cutouts.slice(0,64) : []).filter((c:any)=>c && (validSize(c.size) || n(c.diameter,0,0,1000)>0)).map((c:any)=>({kind: (['hole','recess','slot','opening','cavity'].includes(clean(c.kind).toLowerCase()) ? clean(c.kind).toLowerCase() : 'hole') as any,shape: clean(c.shape).toLowerCase() === 'box' ? 'box' as const : 'cylinder' as const,positionMm:point(vector(c.position,[0,0,0])),sizeMm:size(vector(c.size,[n(c.diameter,1,0.01,1000),n(c.depth,Math.max(0.01,s[1]*0.1),0.01,1000),n(c.diameter,1,0.01,1000)],true))}));
    return { id:`body-${i}`, role: /pcb|board/.test(type) ? 'pcb' : 'main-body', shape: outline.length >= 3 ? 'extrusion' : shape === 'cylinder' ? 'cylinder' : (shape === 'box' || shape === 'rectangular') && !(typeof p.radius === 'number' && p.radius > 0 && /pcb|board/.test(type)) ? 'box' : 'rounded-box', axis, sizeMm:size(shape === 'cylinder' ? axialSize(s,axis) : s), cornerRadiusMm:n(p.radius, Math.min(...s)*0.08, 0), outlineMm:outline, positionMm:p.position ? shifted(vector(p.position,[0,s[1]/2,0])) : point([0,s[1]/2,0]), rotationDeg:point(vector(p.rotation,[0,0,0])), material:material(type,p.color,p.material,p.metalness,p.roughness), cutouts, evidence:approx };
  });
  const features: Feature[] = parts.filter((p: any) => !bodyParts.includes(p)).map((p: any, i: number) => {
    const type = clean(p?.type, 'other').toLowerCase().replace(/[ _]+/g,'-');
    const aliases: Record<string,string> = {chip:'ic', header:'male-header', maleheader:'male-header', femaleheader:'female-header', connector:'socket', board:'pcb', hole:'mounting-hole', usb:'usb-connector', wire:'cable', lead:'cable', 'wire-lead':'cable'};
    const kind = aliases[type] ?? type;
    const defaultPitch = n(p?.pitch,2.54,0.1,100), defaultRows = Math.floor(n(p?.rows,1,1,100)), defaultColumns = Math.floor(n(p?.columns,n(p?.count,1,1,100),1,100));
    const contactBuilder = ['maleHeader','femaleHeader','terminal'].includes(p?.__builder);
    const defaultSize: [number,number,number] = /header|socket|terminal/.test(kind) || contactBuilder ? [defaultColumns*defaultPitch, Math.min(dims[1],2), defaultRows*defaultPitch] : [Math.min(dims[0],4),Math.min(dims[1],2),Math.min(dims[2],4)];
    const s = vector(p?.size,defaultSize,true), shape = clean(p?.shape).toLowerCase();
    const resolvedShape = ['box','rounded-box','cylinder','ring','cone'].includes(shape) ? shape : /capacitor|led|button|shaft|hole/.test(kind) ? 'cylinder' : 'box';
    const cylindrical = ['cylinder','ring','cone'].includes(resolvedShape);
    const axis = cylindrical ? axisOf(p,s,resolvedShape === 'ring') : 'y';
    const localSize = cylindrical ? axialSize(s,axis) : s;
    // A band resting on a body needs a tiny offset to avoid coincident surfaces.
    if (resolvedShape === 'ring' && /band|stripe/i.test(type)) { localSize[0] *= 1.01; localSize[2] *= 1.01; }
    const rows = Math.floor(n(p?.rows,1,1,100)), columns = Math.floor(n(p?.columns,n(p?.count,1,1,100),1,100));
    const isContacts = /header|socket|terminal/.test(kind) || contactBuilder, repeated = Math.floor(n(p?.count,1,1,100));
    const path = Array.isArray(p?.path) ? p.path.slice(0,64).filter((v:any)=>Array.isArray(v) && v.length>=3 && v.slice(0,3).every((x:any)=>typeof x==='number' && Number.isFinite(x) && Math.abs(x)<=1000)).map((v:any)=>point(vector(v,[0,0,0]))) : [];
    return { id:`feature-${i}`, kind: (FEATURE_KINDS as readonly string[]).includes(kind) ? kind as Feature['kind'] : 'other', shape: resolvedShape as Feature['shape'], sizeMm:size(localSize), positionMm:p?.position ? shifted(vector(p.position,[0,dims[1]+s[1]/2,0])) : point([0,dims[1]+s[1]/2,0]), rotationDeg:point(vector(p?.rotation,path.length >= 2 ? [0,0,0] : axialRotation(axis))), material:material(type,p?.color,p?.material,p?.metalness,p?.roughness), label:printedLabel(p?.label), array: isContacts && rows*columns >= 2 ? {rows,columns,pitchMm:n(p.pitch,2.54,0.1,100)} : null, ...(path.length>=2 ? {pathMm:path} : {}), ...(repeated >= 2 && !isContacts ? {repeat:{count:repeated,stepMm:point(vector(p?.step,[n(p.pitch,s[0],0.1,100),0,0]))}} : {}), ...(resolvedShape === 'cone' ? {topDiameterMm:n(p?.topDiameter,0,0,localSize[0])} : {}), ...(resolvedShape === 'ring' ? {innerDiameterMm:Math.min(localSize[0]*0.98, n(p?.innerDiameter,localSize[0]*0.85,0.001,localSize[0]))} : {}), evidence:approx };
  });
  // A terminal needs an identity (a name or a physical number). Unnamed, unnumbered contacts
  // (e.g. inside a connector housing) stay part of that housing's geometry.
  const informative = (p: any) => p && typeof p === 'object' && [p.name, p.number].some(v => v != null && String(v).trim() !== '');
  const pkg = parsePackage(packageType), supplied = Array.isArray(r.pins) ? r.pins.filter(informative).slice(0,128) : [];
  const count = pkg?.pins ?? supplied.length;
  const terminals: Terminal[] = Array.from({length:count}, (_,i) => {
    const number = i+1, p = supplied.find((item:any) => Number(item?.number) === number) ?? (!pkg ? supplied[i] : undefined) ?? {};
    const source = n(p.source,-1,0,sources.length-1), documented = Number.isInteger(source) && source >= 0 && !!sources[source] && sources[source]!.kind !== 'image';
    const kind = clean(p.kind).toLowerCase(), normalizedKind = kind === 'supply' ? 'power' : kind;
    const knownKind = documented && (PIN_KINDS as readonly string[]).includes(normalizedKind) ? normalizedKind as Terminal['kind'] : null;
    const signalDirection: Terminal['direction'] = documented ? ({input:'in',output:'out',io:'io',in:'in',out:'out'} as Record<string,Terminal['direction']>)[clean(p.direction || p.kind).toLowerCase()] ?? null : null;
    // A contact association is placed only when the description cites a source for that
    // explicit part/index mapping (a table, diagram or manufacturer image). Placement is
    // geometry only: publication still requires verified, corroborated mapping evidence.
    const mappedPart=p.mappingOrientation==='part-local' && Number.isInteger(p.part) && Number.isInteger(p.mappingSource) && sources[p.mappingSource] ? parts[p.part] : null;
    const mappedFeatureIndex=mappedPart ? parts.filter((part:any)=>!bodyParts.includes(part)).indexOf(mappedPart) : -1;
    const row=mappedPart?.rows===1 && Number.isInteger(p.contactIndex) ? 0 : p.contactRow;
    const col=mappedPart?.rows===1 && Number.isInteger(p.contactIndex) ? p.contactIndex : p.contactColumn;
    const headerLayout=mappedFeatureIndex>=0 && ['maleHeader','femaleHeader','terminal'].includes(mappedPart.__builder) && Number.isInteger(mappedPart.rows) && Number.isInteger(mappedPart.columns) && Number.isInteger(row) && Number.isInteger(col) && row>=0 && row<mappedPart.rows && col>=0 && col<mappedPart.columns && typeof mappedPart.pitch==='number' && validSize(mappedPart.size) && Array.isArray(mappedPart.position);
    const mappedOperation=mappedPart && Array.isArray(r.buildPlan) ? r.buildPlan.find((op:any)=>op.part===p.part) : null;
    const connectorLayout=mappedFeatureIndex>=0 && ['jst','usb'].includes(mappedOperation?.template) && Number.isInteger(mappedOperation?.parameters?.pinCount) && typeof mappedOperation?.parameters?.pitchMm==='number' && Number.isInteger(p.contactIndex) && p.contactIndex>=0 && p.contactIndex<mappedOperation.parameters.pinCount && validSize(mappedPart.size) && Array.isArray(mappedPart.position);
    const packageLayout=mappedFeatureIndex>=0 && ['dip','soic','sot','qfp','qfn','lga'].includes(mappedOperation?.template) && Number.isInteger(mappedOperation?.parameters?.pinCount) && typeof mappedOperation?.parameters?.pitchMm==='number' && Number.isInteger(p.contactIndex) && p.contactIndex>=0 && p.contactIndex<mappedOperation.parameters.pinCount && validSize(mappedPart.size) && Array.isArray(mappedPart.position);
    const mappedLayout=headerLayout || connectorLayout || packageLayout;
    if (!p.position && mappedLayout) {
      const rot=rotationXYZ(vector(mappedPart.rotation,[0,0,0]));
      const local=headerLayout ? headerContactPositions(mappedPart.rows,mappedPart.columns,mappedPart.pitch,mappedPart.size[1])[row*mappedPart.columns+col]! : connectorLayout ? connectorContactPositions(mappedOperation.parameters.pinCount,mappedPart.size[0],mappedPart.size[1],mappedPart.size[2],mappedOperation.parameters.pitchMm)[p.contactIndex]! : packageContactPositions(mappedOperation.template,mappedOperation.parameters.pinCount,mappedOperation.parameters.pitchMm,mappedPart.size[0],mappedPart.size[1],mappedPart.size[2])[p.contactIndex]!;
      p.position=rot.map((row:number[],axis:number)=>mappedPart.position[axis]+row.reduce((sum:number,v:number,j:number)=>sum+v*local[j]!,0));
    }
    const explicit = Array.isArray(p.position) || (p.position && typeof p.position === 'object');
    const pos = explicit ? shifted(vector(p.position,[0,0,0])) : pkg?.family === 'DIP' ? dipPinPositionMm(number,pkg.pins,pkg.rowSpacingMm?.nominal) : pkg ? point([((pkg.rows === 2 && number > pkg.pins/2 ? pkg.pins-number : number-1)-(Math.ceil(pkg.pins/pkg.rows)-1)/2)*pkg.pitchMm,0,pkg.rows === 2 ? (number <= pkg.pins/2 ? -1 : 1)*(pkg.rowSpacingMm?.nominal ?? 0)/2 : 0]) : point([0,0,0]);
    const fn = documented ? clean(p.function) || null : null;
    // Link a contact to an explicitly drawn lead, so it remains interactive without a second mesh.
    let leadIndex = explicit ? parts.filter((part: any) => !bodyParts.includes(part)).findIndex((part: any) => {
      if (!/lead|terminal|pin|wire/i.test(clean(part?.type)) || !part.position || !part.size) return false;
      const c = shifted(vector(part.position,[0,0,0])), s = vector(part.size,[1,1,1],true);
      return Math.abs(pos.x-c.x) <= s[0]/2+0.1 && Math.abs(pos.y-c.y) <= s[1]/2+0.1 && Math.abs(pos.z-c.z) <= s[2]/2+0.1;
    }) : -1;
    const lead = leadIndex >= 0 ? parts.filter((part: any) => !bodyParts.includes(part))[leadIndex] : null;
    let featureId = leadIndex >= 0 ? `feature-${leadIndex}` : mappedLayout && explicit ? `feature-${mappedFeatureIndex}` : null;
    if (explicit && !featureId && validSize(p.size)) {
      featureId = `pin-geometry-${i}`;
      const pinSize = vector(p.size,[1,1,1],true);
      features.push({id:featureId,kind:'other',shape:clean(p.shape).toLowerCase()==='cylinder'?'cylinder':'box',sizeMm:size(pinSize),positionMm:pos,rotationDeg:point([0,0,0]),material:material('pin',p.color),label:null,array:null,evidence:approx});
    }
    const delta = lead ? (() => { const c = shifted(vector(lead.position,[0,0,0])); return [pos.x-c.x,pos.y-c.y,pos.z-c.z]; })() : [0,-1,0];
    const direction = delta.reduce((best, value, i) => Math.abs(value) > Math.abs(delta[best]!) ? i : best, 0);
    const exit = `${delta[direction]! >= 0 ? '+' : '-'}${(['x','y','z'] as const)[direction]}` as Terminal['exit'];
    return { id:clean(p.id,`pin-${number}`), name: documented ? clean(p.name, String(number)) : String(number), number: pkg ? number : documented && Number.isInteger(Number(p.number)) && Number.isInteger(p.numberSource) && !!sources[p.numberSource] && sources[p.numberSource]!.kind !== 'image' ? Number(p.number) : null, kind: knownKind, ...(documented && kind && !knownKind ? {reportedKind:kind} : {}), direction:signalDirection, function:fn, voltage:null, terminalType: (['dip-lead','smd-lead','header-pin','header-socket','screw-terminal','wire-lead','pad','connector-contact','spring-contact','other'].includes(clean(p.terminalType)) ? clean(p.terminalType) : pkg?.mounting === 'smd' ? 'smd-lead' : pkg ? 'dip-lead' : featureId ? 'wire-lead' : 'other') as Terminal['terminalType'], positionMm:pos, exit: (['+x','-x','+y','-y','+z','-z'].includes(clean(p.exit)) ? clean(p.exit) : exit) as Terminal['exit'], pitchMm:pkg?.pitchMm ?? null, featureId, ...(validSize(p.size) ? {sizeMm:size(vector(p.size,[1,1,1],true))} : {}), geometryEvidence: explicit || pkg ? approx : {status:'UNKNOWN',sourceIndex:null}, electricalEvidence:documented ? {status:'DOCUMENTED',sourceIndex:source} : {status:'UNKNOWN',sourceIndex:null}, wireable:!!knownKind && !!fn && (!!pkg || explicit) };
  });
  const markings: EngineeringModel['markings'] = bodyParts.flatMap((p: any) => { const text = printedLabel(p.label) ?? ''; if (!text) return []; const s = vector(p.size, dims, true), pos = vector(p.position, [0,s[1]/2,0]); return [{text,surface:'top' as const,positionMm:p.position ? shifted([pos[0],pos[1]+s[1]/2,pos[2]]) : point([pos[0],pos[1]+s[1]/2,pos[2]]),heightMm:Math.max(0.4,Math.min(s[0],s[2])*0.12),color:'#e9ece8',evidence:approx}]; });
  for (const m of Array.isArray(r.markings) ? r.markings.slice(0,64) : []) {
    const text = clean(m?.text); if (!text) continue;
    const surface = ['top','bottom','front','back','left','right'].includes(clean(m.surface).toLowerCase()) ? clean(m.surface).toLowerCase() as EngineeringModel['markings'][number]['surface'] : 'top';
    markings.push({text,surface,positionMm:m.position ? shifted(vector(m.position,[0,dims[1],0])) : point([0,dims[1],0]),heightMm:n(m.height,1,0.1,100),color:material('plastic',m.color).color,evidence:approx});
  }
  const measured = (v:number) => ({valueMm:v,evidence:approx});
  const model: EngineeringModel = {contract:'labassist.component-geometry/1',units:'mm',coordinateSystem:'origin-bottom-centre;x-width-right;y-up;z-front',identity:{canonicalName:name,manufacturer:null,modelNumber:name,packageType,revision:null,aliases:[]},dimensions:{width:measured(dims[0]),height:measured(dims[1]),depth:measured(dims[2]),pcbThickness:null,toleranceMm:null},bodies,features,markings,terminals,electrical:{operatingVoltage:null,ratings:[],interfaces:[]},sources,quality:{geometry:'APPROXIMATE',electrical:'UNKNOWN',visual:'PROCEDURAL',wiringReady:false,missingInformation:[],improvements:[]}};
  if (r.buildPlan !== undefined) {
    const ids = parts.map((p: any) => bodyParts.includes(p) ? `body-${bodyParts.indexOf(p)}` : `feature-${parts.filter((part: any) => !bodyParts.includes(part)).indexOf(p)}`);
    const result = validateBuildPlan(r.buildPlan, ids);
    if (!result.plan) return checked(null, [result.error ?? 'Invalid build plan']);
    for (const op of result.plan) {
      const body = op.partId.startsWith('body-');
      if (body !== ['pcb','body'].includes(op.builder)) return checked(null, [`Builder ${op.builder} is incompatible with ${op.partId}`]);
      const b = bodies.find(item => item.id === op.partId), f = features.find(item => item.id === op.partId);
      if (op.template && !f) return checked(null, [`Template ${op.template} requires a feature, not a body`]);
      if (op.builder === 'pcb' && b) {
        if (!['box','rounded-box','extrusion'].includes(b.shape)) return checked(null, ['pcb requires a flat board or a local X/Z polygon']);
        const error=pcbOutlineError(b); if(error) return checked(null,[error]);
        if (b.cutouts.some(c => !['hole','opening'].includes(c.kind) || c.shape !== 'cylinder' || c.sizeMm.height < b.sizeMm.height * 0.98)) return checked(null, ['pcb supports through cylindrical holes; use body for other cutouts']);
      }
      if (op.builder === 'lead' && (!f?.pathMm || f.pathMm.length < 2)) return checked(null, ['lead needs at least two path points']);
    }
    model.buildPlan = result.plan;
    // Shared with the production renderer: anything it could not build is rejected, never deferred.
    const renderErrors = buildPlanRenderErrors(model as any);
    if (renderErrors.length) return checked(null, renderErrors);
    const resolved: {p:[number,number,number];r:[[number,number,number],[number,number,number],[number,number,number]]}[] = [];
    const transformError = transformPlanTerminals(model, resolved, deferred);
    if (transformError) return checked(null, [transformError]);
    // Resolve rotated extents and repetitions rather than treating board size as assembly size.
    const minimum=[Infinity,Infinity,Infinity], maximum=[-Infinity,-Infinity,-Infinity];
    result.plan.forEach((op,i)=>{
      const part=[...bodies,...features].find(item=>item.id===op.partId)!, frame=resolved[i]!;
      const half=[part.sizeMm.width/2,part.sizeMm.height/2,part.sizeMm.depth/2];
      const extent=frame.r.map(row=>row.reduce((sum,v,j)=>sum+Math.abs(v)*half[j]!,0));
      for(let copy=0;copy<(op.count??1);copy++) {
        const step=op.step??[0,0,0], parent=op.parent==null?null:resolved[op.parent];
        for(let axis=0;axis<3;axis++) {
          const shift=parent ? parent.r[axis]!.reduce((sum,v,j)=>sum+v*step[j]!*copy,0) : step[axis]!*copy;
          minimum[axis]=Math.min(minimum[axis]!,frame.p[axis]!+shift-extent[axis]!);
          maximum[axis]=Math.max(maximum[axis]!,frame.p[axis]!+shift+extent[axis]!);
        }
      }
    });
    const actual=maximum.map((v,i)=>v-minimum[i]!);
    model.dimensions.width=measured(actual[0]!); model.dimensions.height=measured(actual[1]!); model.dimensions.depth=measured(actual[2]!);
    const board=bodies.find(b=>b.role==='pcb'); if(board) model.dimensions.pcbThickness=measured(board.sizeMm.height);
  }
  model.quality = engineeringQuality(model, []);
  const spec: CustomPartSpec = {category:'Passive & Input',boardSizeMm:bodies.find(b=>b.role==='pcb') ? {width:bodies.find(b=>b.role==='pcb')!.sizeMm.width,depth:bodies.find(b=>b.role==='pcb')!.sizeMm.depth} : {width:model.dimensions.width.valueMm!,depth:model.dimensions.depth.valueMm!},operatingVoltage:null,physical:{modelType:'generic',shape:'box',dimensionsMm:{width:model.dimensions.width.valueMm!,height:model.dimensions.height.valueMm!,depth:model.dimensions.depth.valueMm!},color:bodies[0]!.material.color,material:'unknown',connectors:[],features:[]},pins:[]};
  return checked({engineering:model,partSpec:spec,exactIdentity:{manufacturer:'Unverified',model:name,variant:'Unknown'},whatItIs:`Approximate visual model of ${name}.`,typicalPins:[],voltage:'Unknown',typicalUse:'Visual component model.',projectFit:'Visual component model.',safetyNotes:['Electrical information must be verified against documentation.'],technicalDetails:[],visualEvidence:[],acceptedImageIndices:[]}, [], compiled.diagnostics);
}

/** Recover common wrappers while leaving JSON parsing deterministic. */
export function parseCompactResponse(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let parsed: unknown;
  try { parsed = JSON.parse(trimmed); } catch {
    const start = trimmed.indexOf('{'), end = trimmed.lastIndexOf('}');
    if (start < 0 || end <= start) throw new Error('No JSON object');
    parsed = JSON.parse(trimmed.slice(start, end + 1).replace(/,\s*([}\]])/g, '$1'));
  }
  // Generic, deterministic plan repair (duplicates, invalid references); recorded, never hidden.
  const { raw, repairs } = repairBuildPlan(parsed);
  if (repairs.length) Object.defineProperty(raw, 'buildPlanRepairs', { value: repairs, enumerable: false });
  return raw;
}
