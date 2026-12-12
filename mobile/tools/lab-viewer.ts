import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
// Resolved to the existing web model factory by build-viewer.cjs.
import {buildModel} from 'labassist-models';
import {CATALOG_MAP,pinLocal,type PartDef} from '../src/lib/hardware/catalog';
import {normalizeGeneratedDefinition} from '../../shared/lab/generatedComponent';
import {base64ToBytes,registerComponentAsset} from '../../shared/lab/componentAsset';
// The model and its wire endpoints share one vertical offset, so wires end on the drawn terminals.
const MODEL_Y=.05;
type Node={model:string;x:number;z:number;rot?:number};
type Wire={from:number;fromPin:number;to:number;toPin:number;color:string};
const bridge=(message:unknown)=>(window as unknown as {ReactNativeWebView?:{postMessage:(s:string)=>void}}).ReactNativeWebView?.postMessage(JSON.stringify(message));
const scene=new THREE.Scene();scene.background=new THREE.Color('#eef1e9');
const camera=new THREE.PerspectiveCamera(42,innerWidth/innerHeight,.1,150);camera.position.set(13,17,18);
let renderer:THREE.WebGLRenderer;
try{renderer=new THREE.WebGLRenderer({antialias:true,alpha:false});renderer.setSize(innerWidth,innerHeight);renderer.setPixelRatio(Math.min(devicePixelRatio,2));document.body.appendChild(renderer.domElement);}catch{bridge({type:'error',message:'WebGL is unavailable on this device.'});throw new Error('WebGL unavailable');}
renderer.outputColorSpace=THREE.SRGBColorSpace;
const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.maxPolarAngle=Math.PI*.49;controls.minDistance=3;controls.maxDistance=55;
scene.add(new THREE.HemisphereLight('#ffffff','#a2a899',3));const light=new THREE.DirectionalLight('#ffffff',4);light.position.set(8,15,6);scene.add(light);
const grid=new THREE.GridHelper(40,40,'#7d8b7b','#b4bcae');scene.add(grid);
const group=new THREE.Group();scene.add(group);
const targets:THREE.Mesh[]=[];
const ray=new THREE.Raycaster(),pointer=new THREE.Vector2();
let pressed:{id:number;x:number;y:number}|null=null;
renderer.domElement.addEventListener('pointerdown',event=>{if(pressed){pressed=null;return;} pressed={id:event.pointerId,x:event.clientX,y:event.clientY};});
renderer.domElement.addEventListener('pointercancel',()=>{pressed=null;});
renderer.domElement.addEventListener('pointerup',event=>{const start=pressed;pressed=null;if(!start||start.id!==event.pointerId||Math.hypot(event.clientX-start.x,event.clientY-start.y)>10)return;const box=renderer.domElement.getBoundingClientRect();pointer.set((event.clientX-box.left)/box.width*2-1,-((event.clientY-box.top)/box.height)*2+1);ray.setFromCamera(pointer,camera);const hit=ray.intersectObjects(targets,false)[0];if(hit)bridge({type:'pin',node:hit.object.userData.node,pin:hit.object.userData.pin});});
const unavailable=document.createElement('div');unavailable.textContent='3D model unavailable for this component';Object.assign(unavailable.style,{display:'none',position:'absolute',top:'8px',left:'8px',padding:'6px',color:'#34483b',background:'#eef1e9',borderRadius:'6px',font:'12px sans-serif',pointerEvents:'none'});document.body.appendChild(unavailable);
function dispose(){targets.length=0;group.traverse(object=>{const mesh=object as THREE.Mesh;if(mesh.geometry)mesh.geometry.dispose();if(mesh.material){for(const mat of Array.isArray(mesh.material)?mesh.material:[mesh.material]){for(const value of Object.values(mat))if(value instanceof THREE.Texture)value.dispose();mat.dispose();}}});group.clear();}
function update(nodes:Node[],wires:Wire[],preview=false,selected:{node:number;pin:number}[]=[]){dispose();unavailable.style.display='none';let imported=0;nodes.forEach((n,nodeIndex)=>{const def=CATALOG_MAP[n.model];if(!def)return;const model=buildModel(def);if(model.userData['geometry']==='imported')imported++;if(model.userData["modelUnavailable"]){unavailable.style.display='block';return;}model.position.set(n.x,MODEL_Y,n.z);model.rotation.y=-(n.rot??0)*Math.PI/2;group.add(model);def.pins.forEach((pin,pinIndex)=>{const chosen=selected.some(item=>item.node===nodeIndex&&item.pin===pinIndex);const hit=new THREE.Mesh(new THREE.SphereGeometry(.13,12,8),new THREE.MeshBasicMaterial({color:chosen?'#14b8a6':'#ffffff',transparent:true,opacity:chosen?0.7:0,depthWrite:false}));hit.position.set(...pinLocal(def,pinIndex));hit.userData={node:nodeIndex,pin:pinIndex};model.add(hit);targets.push(hit);});});wires.forEach(w=>{const a=nodes[w.from],b=nodes[w.to];const ad=a&&CATALOG_MAP[a.model],bd=b&&CATALOG_MAP[b.model];if(!ad||!bd||!ad.pins[w.fromPin]||!bd.pins[w.toPin])return;const start=new THREE.Vector3(...pinLocal(ad,w.fromPin)).applyAxisAngle(new THREE.Vector3(0,1,0),-(a.rot??0)*Math.PI/2).add(new THREE.Vector3(a.x,MODEL_Y,a.z));const end=new THREE.Vector3(...pinLocal(bd,w.toPin)).applyAxisAngle(new THREE.Vector3(0,1,0),-(b.rot??0)*Math.PI/2).add(new THREE.Vector3(b.x,MODEL_Y,b.z));const mid=start.clone().lerp(end,.5);mid.y=Math.max(start.y,end.y)+1;const curve=new THREE.CatmullRomCurve3([start,mid,end]);group.add(new THREE.Mesh(new THREE.TubeGeometry(curve,24,.045,6,false),new THREE.MeshStandardMaterial({color:w.color,roughness:.5})));});if(preview&&group.children.length){const bounds=new THREE.Box3().setFromObject(group);const center=bounds.getCenter(new THREE.Vector3());const radius=Math.max(bounds.getBoundingSphere(new THREE.Sphere()).radius,.1);controls.target.copy(center);camera.position.copy(center).add(new THREE.Vector3(2,3,4).normalize().multiplyScalar(radius*3.6));camera.near=radius/100;camera.far=radius*100;camera.updateProjectionMatrix();controls.minDistance=radius*1.2;controls.maxDistance=radius*9;controls.update();}requestAnimationFrame(()=>{renderer.render(scene,camera);bridge({type:'rendered',nodes:nodes.length,wires:wires.length,...(imported?{imported}:{})});});}
// Scenes are applied in order; a newer scene supersedes one still waiting for its assets.
let sceneSeq=0;
async function receive(event:MessageEvent){try{const data=JSON.parse(event.data);if(data.type==='scene'&&Array.isArray(data.nodes)&&Array.isArray(data.wires)){const seq=++sceneSeq;if(Array.isArray(data.generated))for(const def of data.generated as PartDef[])if(def?.id?.startsWith('generated-')&&Array.isArray(def.pins))CATALOG_MAP[def.id]=normalizeGeneratedDefinition(def);
// Ready-made models arrive as base64 from the app; each is checksum-verified and strictly parsed before use.
if(data.assets&&typeof data.assets==='object')await Promise.all(Object.entries(data.assets as Record<string,unknown>).filter(([sha,b64])=>/^[0-9a-f]{64}$/.test(sha)&&typeof b64==='string'&&b64.length<6_000_000).map(([sha,b64])=>registerComponentAsset(sha,base64ToBytes(b64 as string))));
if(seq!==sceneSeq)return;update(data.nodes,data.wires,data.preview===true,Array.isArray(data.selected)?data.selected:[]);}}catch{/* Ignore messages from unrelated WebView internals. */}}
window.addEventListener('message',event=>{void receive(event);});document.addEventListener('message',(event=>{void receive(event as MessageEvent);}) as EventListener);
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
let running=true;function draw(){if(!running)return;requestAnimationFrame(draw);controls.update();renderer.render(scene,camera);}draw();
addEventListener('pagehide',()=>{running=false;dispose();controls.dispose();renderer.dispose();});
bridge({type:'ready'});
