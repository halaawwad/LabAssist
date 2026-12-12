/** Runtime-neutral XYZ rotation and anchor placement, in millimetres and degrees. */
export type Vector3Tuple=[number,number,number];
export type Matrix3Tuple=[Vector3Tuple,Vector3Tuple,Vector3Tuple];
export function rotationXYZ([x,y,z]:Vector3Tuple):Matrix3Tuple {
 x*=Math.PI/180;y*=Math.PI/180;z*=Math.PI/180;
 const a=Math.cos(x),b=Math.sin(x),c=Math.cos(y),d=Math.sin(y),e=Math.cos(z),f=Math.sin(z);
 return [[c*e,-c*f,d],[a*f+b*e*d,a*e-b*f*d,-b*c],[b*f-a*e*d,b*e+a*f*d,a*c]];
}
export function anchoredOffset(anchor:string,parent:{width:number;height:number;depth:number},child:{width:number;height:number;depth:number},rotation:Vector3Tuple,offset:Vector3Tuple=[0,0,0]):Vector3Tuple {
 const matrix=rotationXYZ(rotation), half=[child.width/2,child.height/2,child.depth/2];
 const extent=(axis:number)=>matrix[axis]!.reduce((sum,value,i)=>sum+Math.abs(value)*half[i]!,0);
 const p:Vector3Tuple=[...offset];
 if(anchor==='top')p[1]+=parent.height/2+extent(1);
 if(anchor==='bottom')p[1]-=parent.height/2+extent(1);
 if(anchor==='leftEdge')p[0]-=parent.width/2+extent(0);
 if(anchor==='rightEdge')p[0]+=parent.width/2+extent(0);
 if(anchor==='frontEdge')p[2]+=parent.depth/2+extent(2);
 if(anchor==='backEdge')p[2]-=parent.depth/2+extent(2);
 return p;
}
/** Local header contact centres; array order is visual only, never an electrical numbering claim. */
export function headerContactPositions(rows:number,columns:number,pitch:number,height:number):Vector3Tuple[] {
 const contacts:Vector3Tuple[]=[];
 for(let row=0;row<rows;row++) for(let column=0;column<columns;column++) contacts.push([(column-(columns-1)/2)*pitch,height/2,(row-(rows-1)/2)*pitch]);
 return contacts;
}
/** JST/USB template contact centres; undefined pitch retains the cosmetic template layout. */
export function connectorContactPositions(count:number,width:number,height:number,depth:number,pitch?:number):Vector3Tuple[] {
 const wall=Math.min(width,depth,height)*.12, spacing=pitch??(width-3*wall)/Math.max(count,2);
 if((count-1)*spacing>width-2*wall) throw Error('Connector contact pitch exceeds housing dimensions');
 return Array.from({length:count},(_,i)=>[(i-(count-1)/2)*spacing,-height/2+wall*1.3,0]);
}
export const identityMatrix = ():Matrix3Tuple => [[1,0,0],[0,1,0],[0,0,1]];
export function multiplyMatrix(a:Matrix3Tuple,b:Matrix3Tuple):Matrix3Tuple {return a.map(row=>[0,1,2].map(j=>row.reduce((sum,v,k)=>sum+v*b[k]![j]!,0)) as Vector3Tuple) as Matrix3Tuple;}
export function transposeMatrix(a:Matrix3Tuple):Matrix3Tuple {return [0,1,2].map(i=>[a[0][i]!,a[1][i]!,a[2][i]!] as Vector3Tuple) as Matrix3Tuple;}
export function applyMatrix(m:Matrix3Tuple,v:Vector3Tuple):Vector3Tuple {return m.map(row=>row.reduce((sum,x,i)=>sum+x*v[i]!,0)) as Vector3Tuple;}
/** XYZ Euler representation of a rotation, including a deterministic gimbal-lock representation. */
export function eulerXYZ(m:Matrix3Tuple):Vector3Tuple {
 const y=Math.asin(Math.max(-1,Math.min(1,m[0][2]))), lock=Math.abs(m[0][2])>=0.9999999;
 const x=lock?Math.atan2(m[2][1],m[1][1]):Math.atan2(-m[1][2],m[2][2]);
 const z=lock?0:Math.atan2(-m[0][1],m[0][0]);
 return [x*180/Math.PI,y*180/Math.PI,z*180/Math.PI];
}
/** Visual contact index only; the source must independently establish electrical mapping. */
export function packageContactPositions(template:string,count:number,pitch:number,width:number,height:number,depth:number):Vector3Tuple[] {
 if(!Number.isInteger(count)||count<1 || !Number.isFinite(pitch)||pitch<=0) throw Error('Invalid package contact layout');
 if(['qfp','qfn','lga'].includes(template)) {
  if(count%4)throw Error('Package contact count must be divisible by four');
  const n=count/4, scale=template==='qfp'?.67:.43;
  if((n-1)*pitch>Math.min(width,depth)*.9)throw Error('Pin pitch exceeds package dimensions');
  const out:Vector3Tuple[]=[];
  for(let i=0;i<n;i++){const t=(i-(n-1)/2)*pitch;for(const sign of [-1,1]){out.push([sign*width*scale,-height*.48,t],[t,-height*.48,sign*depth*scale]);}}
  return out;
 }
 if(['dip','soic','sot'].includes(template)) {
  if(template!=='sot' && count%2)throw Error('Package contact count must be even');
  const n=Math.ceil(count/2);if((n-1)*pitch>depth*.95)throw Error('Pin pitch exceeds package length');
  return Array.from({length:count},(_,i)=>{const side=i<n?-1:1, index=i<n?i:i-n, nSide=i<n?n:count-n, leadWidth=template==='dip'?width*.2:width*.15;
   return [side*(width/2+leadWidth*(template==='dip'?.28:.82)),height*(template==='dip'?-.35:-.49),(index-(nSide-1)/2)*pitch] as Vector3Tuple;});
 }
 throw Error('Unsupported package contact layout');
}
