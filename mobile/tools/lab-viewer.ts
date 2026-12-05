import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
// Resolved to the existing web model factory by build-viewer.cjs.
import {buildModel} from 'labassist-models';
import {CATALOG_MAP,pinLocal,type PartDef} from '../src/lib/hardware/catalog';
type Node={model:string;x:number;z:number};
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
const unavailable=document.createElement('div');unavailable.textContent='3D model unavailable for this component';Object.assign(unavailable.style,{display:'none',position:'absolute',top:'8px',left:'8px',padding:'6px',color:'#34483b',background:'#eef1e9',borderRadius:'6px',font:'12px sans-serif',pointerEvents:'none'});document.body.appendChild(unavailable);
function dispose(){group.traverse(object=>{const mesh=object as THREE.Mesh;if(mesh.geometry)mesh.geometry.dispose();if(mesh.material){for(const mat of Array.isArray(mesh.material)?mesh.material:[mesh.material]){for(const value of Object.values(mat))if(value instanceof THREE.Texture)value.dispose();mat.dispose();}}});group.clear();}
function update(nodes:Node[],wires:Wire[],preview=false){dispose();unavailable.style.display='none';nodes.forEach(n=>{const def=CATALOG_MAP[n.model];if(!def)return;const model=buildModel(def);if(model.userData["modelUnavailable"]){unavailable.style.display='block';return;}model.position.set(n.x,.05,n.z);group.add(model);});wires.forEach(w=>{const a=nodes[w.from],b=nodes[w.to];const ad=a&&CATALOG_MAP[a.model],bd=b&&CATALOG_MAP[b.model];if(!ad||!bd||!ad.pins[w.fromPin]||!bd.pins[w.toPin])return;const start=new THREE.Vector3(...pinLocal(ad,w.fromPin)).add(new THREE.Vector3(a.x,.1,a.z));const end=new THREE.Vector3(...pinLocal(bd,w.toPin)).add(new THREE.Vector3(b.x,.1,b.z));const mid=start.clone().lerp(end,.5);mid.y=Math.max(start.y,end.y)+1;const curve=new THREE.CatmullRomCurve3([start,mid,end]);group.add(new THREE.Mesh(new THREE.TubeGeometry(curve,24,.045,6,false),new THREE.MeshStandardMaterial({color:w.color,roughness:.5})));});if(preview&&group.children.length){const bounds=new THREE.Box3().setFromObject(group);const center=bounds.getCenter(new THREE.Vector3());const radius=Math.max(bounds.getBoundingSphere(new THREE.Sphere()).radius,.1);controls.target.copy(center);camera.position.copy(center).add(new THREE.Vector3(2,3,4).normalize().multiplyScalar(radius*3.6));camera.near=radius/100;camera.far=radius*100;camera.updateProjectionMatrix();controls.minDistance=radius*1.2;controls.maxDistance=radius*9;controls.update();}requestAnimationFrame(()=>{renderer.render(scene,camera);bridge({type:'rendered',nodes:nodes.length,wires:wires.length});});}
function receive(event:MessageEvent){try{const data=JSON.parse(event.data);if(data.type==='scene'&&Array.isArray(data.nodes)&&Array.isArray(data.wires)){if(Array.isArray(data.generated))for(const def of data.generated as PartDef[])if(def?.id?.startsWith('generated-')&&Array.isArray(def.pins))CATALOG_MAP[def.id]=def;update(data.nodes,data.wires,data.preview===true);}}catch{/* Ignore messages from unrelated WebView internals. */}}
window.addEventListener('message',receive);document.addEventListener('message',receive as EventListener);
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
let running=true;function draw(){if(!running)return;requestAnimationFrame(draw);controls.update();renderer.render(scene,camera);}draw();
addEventListener('pagehide',()=>{running=false;dispose();controls.dispose();renderer.dispose();});
bridge({type:'ready'});
