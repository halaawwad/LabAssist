import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
/** Model dimensions follow SOYO drawing060038079 at0.05 model units/mm.
 * Lead bends,finish,and fastener recesses are illustrative; no undocumented electrical connections. */
export function buildSoyoBipolar():THREE.Group{
 const g=new THREE.Group();const metal=new THREE.MeshStandardMaterial({color:'#aeb7bd',metalness:.85,roughness:.3}),body=new THREE.MeshStandardMaterial({color:'#252a2d',metalness:.55,roughness:.48});
 const add=(geometry:THREE.BufferGeometry,mat:THREE.Material,x:number,y:number,z:number,rotation?:[number,number,number])=>{const m=new THREE.Mesh(geometry,mat);m.position.set(x,y,z);if(rotation)m.rotation.set(...rotation);m.castShadow=m.receiveShadow=true;g.add(m);return m;};
 add(new RoundedBoxGeometry(2.115,1.48,2.115,2,.075),body,0,.95,0);
 for(const y of [.11,1.79])add(new RoundedBoxGeometry(2.115,.22,2.115,2,.075),metal,0,y,0);
 // Lamination seams and end-cap detail remain visible from below.
 for(let i=0;i<22;i++)add(new THREE.BoxGeometry(2.08,.008,2.08),new THREE.MeshStandardMaterial({color:i%2?'#242b2e':'#485053',metalness:.55,roughness:.65}),0,.24+i*.062,0);
 add(new THREE.CylinderGeometry(.55,.55,.1,40),metal,0,1.95,0);
 add(new THREE.CylinderGeometry(.125,.125,1.2,24),metal,0,2.6,0);
 add(new THREE.CylinderGeometry(.16,.16,.035,24),metal,0,.005,0);
 for(const x of [-.775,.775])for(const z of [-.775,.775]){
  add(new THREE.CylinderGeometry(.085,.085,.025,16),new THREE.MeshStandardMaterial({color:'#22282b',metalness:.75}),x,1.91,z);
  add(new THREE.CylinderGeometry(.08,.08,.025,16),metal,x,.003,z);
  add(new THREE.BoxGeometry(.09,.007,.015),body,x,-.014,z);
 }
 const colors=['#171b1d','#25a357','#d94040','#367bce'];
 colors.forEach((color,i)=>{const x=(i-1.5)*.18,curve=new THREE.CatmullRomCurve3([new THREE.Vector3(x,.2,1.0),new THREE.Vector3(x,.17,1.3),new THREE.Vector3(x,.2,1.6)]);add(new THREE.TubeGeometry(curve,12,.025,8,false),new THREE.MeshStandardMaterial({color,roughness:.65}),0,0,0);add(new THREE.CylinderGeometry(.016,.016,.09,8),metal,x,.2,1.6,[Math.PI/2,0,0]);});
 if(typeof document!=='undefined'){const c=document.createElement('canvas');c.width=512;c.height=160;const ctx=c.getContext('2d')!;ctx.fillStyle='#e0e3dd';ctx.fillRect(0,0,512,160);ctx.fillStyle='#293238';ctx.font='bold 37px Arial';ctx.fillText('SOYO',24,50);ctx.font='25px Arial';ctx.fillText('SY42STH38-1684A',24,93);ctx.font='21px Arial';ctx.fillText('1.68 A/phase · 1.8 deg',24,130);const mat=new THREE.MeshStandardMaterial({map:new THREE.CanvasTexture(c),roughness:.8});add(new THREE.PlaneGeometry(1.55,.48),mat,0,.95,1.061);}
 return g;
}
