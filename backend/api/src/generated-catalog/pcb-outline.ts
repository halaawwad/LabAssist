import type { BodyPart } from './engineering-model';

/** Validate the documented local X/Z polygon; never infer or rotate its plane. */
export function pcbOutlineError(body: BodyPart): string | null {
  if (body.shape !== 'extrusion') return null;
  const points=body.outlineMm;
  if (points.length < 3) return 'PCB outline needs at least three points';
  if (points.some(p=>Math.abs(p.x)>body.sizeMm.width/2+1e-6 || Math.abs(p.z)>body.sizeMm.depth/2+1e-6))
    return 'PCB outline exceeds its declared local X/Z size; coordinates or dimensions are inconsistent';
  const cross=(a:typeof points[number],b:typeof points[number],c:typeof points[number])=>(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);
  let area=0;
  for(let i=0;i<points.length;i++){
    const a=points[i]!,b=points[(i+1)%points.length]!;
    if (Math.hypot(a.x-b.x,a.z-b.z)<1e-8) return 'PCB outline has duplicate adjacent vertices';
    area+=a.x*b.z-b.x*a.z;
    for(let j=i+1;j<points.length;j++){
      if(j===i+1 || (i===0 && j===points.length-1)) continue;
      const c=points[j]!,d=points[(j+1)%points.length]!;
      const intersects=(a1:number,a2:number,b1:number,b2:number)=>Math.max(Math.min(a1,a2),Math.min(b1,b2))<=Math.min(Math.max(a1,a2),Math.max(b1,b2))+1e-8;
      const ab1=cross(a,b,c),ab2=cross(a,b,d),cd1=cross(c,d,a),cd2=cross(c,d,b);
      if(ab1*ab2<=0 && cd1*cd2<=0 && intersects(a.x,b.x,c.x,d.x) && intersects(a.z,b.z,c.z,d.z)) return 'PCB outline self-intersects';
    }
  }
  if (Math.abs(area)<=1e-8) return 'PCB outline has zero area';
  for (const hole of body.cutouts) {
    const x=hole.positionMm.x,z=hole.positionMm.z,r=Math.min(hole.sizeMm.width,hole.sizeMm.depth)/2;
    let inside=false;
    for(let i=0,j=points.length-1;i<points.length;j=i++) {
      const a=points[j]!,b=points[i]!;
      if ((a.z>z)!==(b.z>z) && x < (b.x-a.x)*(z-a.z)/(b.z-a.z)+a.x) inside=!inside;
      const dx=b.x-a.x,dz=b.z-a.z, t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz)));
      if(Math.hypot(x-(a.x+t*dx),z-(a.z+t*dz)) < r-1e-7) return 'PCB hole crosses its polygon outline';
    }
    if(!inside) return 'PCB hole lies outside its polygon outline';
  }
  return null;
}
