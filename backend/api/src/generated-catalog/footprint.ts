type Point = {x:number; z:number};
const cross = (a:Point,b:Point,c:Point) => (b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);
const onSegment = (a:Point,b:Point,p:Point) => Math.abs(cross(a,b,p)) < 1e-8 && p.x >= Math.min(a.x,b.x)-1e-8 && p.x <= Math.max(a.x,b.x)+1e-8 && p.z >= Math.min(a.z,b.z)-1e-8 && p.z <= Math.max(a.z,b.z)+1e-8;
/** Orientation with a scale-relative zero band, so floating-point noise on a shared boundary is not a crossing. */
const orient = (a:Point,b:Point,c:Point) => { const v=cross(a,b,c), scale=Math.hypot(b.x-a.x,b.z-a.z)*Math.max(1,Math.hypot(c.x-a.x,c.z-a.z)); return Math.abs(v)<=1e-9*scale ? 0 : Math.sign(v); };
function inside(p:Point, polygon:Point[]):boolean {
  let result=false;
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++) {
    const a=polygon[j]!,b=polygon[i]!;
    if(onSegment(a,b,p)) return true;
    if((a.z>p.z)!==(b.z>p.z) && p.x < (b.x-a.x)*(p.z-a.z)/(b.z-a.z)+a.x) result=!result;
  }
  return result;
}
function hull(points:Point[]):Point[] {
  const sorted=[...points].sort((a,b)=>a.x-b.x || a.z-b.z);
  const side=(values:Point[]) => {const out:Point[]=[]; for(const p of values){while(out.length>=2 && cross(out[out.length-2]!,out[out.length-1]!,p)<=1e-10) out.pop();out.push(p);} return out;};
  const lower=side(sorted), upper=side([...sorted].reverse()); lower.pop(); upper.pop(); return [...lower,...upper];
}
/** Conservative projected footprint of the rotated bounding box, in the board's local frame. */
export function footprintFitsBoard(board:{shape:string;sizeMm:{width:number;depth:number};outlineMm:Point[]}, part:{sizeMm:{width:number;height:number;depth:number}}, rotation:number[][], offset:[number,number,number]):boolean {
  const polygon=board.shape==='extrusion' && board.outlineMm.length>=3 ? board.outlineMm : [
    {x:-board.sizeMm.width/2,z:-board.sizeMm.depth/2},{x:board.sizeMm.width/2,z:-board.sizeMm.depth/2},
    {x:board.sizeMm.width/2,z:board.sizeMm.depth/2},{x:-board.sizeMm.width/2,z:board.sizeMm.depth/2},
  ];
  const corners:Point[]=[];
  for(const x of [-part.sizeMm.width/2,part.sizeMm.width/2]) for(const y of [-part.sizeMm.height/2,part.sizeMm.height/2]) for(const z of [-part.sizeMm.depth/2,part.sizeMm.depth/2]) corners.push({x:offset[0]+rotation[0]![0]!*x+rotation[0]![1]!*y+rotation[0]![2]!*z,z:offset[2]+rotation[2]![0]!*x+rotation[2]![1]!*y+rotation[2]![2]!*z});
  const footprint=hull(corners);
  if(footprint.length<3 || !footprint.every(p=>inside(p,polygon))) return false;
  // In a concave polygon all corners can be inside while a footprint edge crosses a notch.
  for(let i=0;i<footprint.length;i++) for(let j=0;j<polygon.length;j++) {
    const a=footprint[i]!,b=footprint[(i+1)%footprint.length]!,c=polygon[j]!,d=polygon[(j+1)%polygon.length]!;
    if(orient(a,b,c)*orient(a,b,d)<0 && orient(c,d,a)*orient(c,d,b)<0) return false;
  }
  return true;
}
