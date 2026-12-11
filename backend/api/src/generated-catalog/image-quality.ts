import {createHash} from 'node:crypto';
import {createCanvas,loadImage} from '@napi-rs/canvas';

/** Pixel-based heuristics, not proof of product identity or photographic content. */
export async function inspectImage(bytes: Buffer) {
  const decoded=await loadImage(bytes);
  const width=decoded.width,height=decoded.height;
  if(width<350 || height<250 || width*height>40_000_000) throw Error('resolution outside supported range');
  const canvas=createCanvas(64,64),ctx=canvas.getContext('2d');
  ctx.drawImage(decoded,0,0,64,64);
  const data=ctx.getImageData(0,0,64,64).data, gray:number[]=[];
  for(let i=0;i<data.length;i+=4) gray.push(.299*data[i]!+.587*data[i+1]!+.114*data[i+2]!);
  let sum=0,edges=0; for(let y=1;y<63;y++)for(let x=1;x<63;x++){const i=y*64+x,lap=4*gray[i]!-gray[i-1]!-gray[i+1]!-gray[i-64]!-gray[i+64]!;sum+=lap*lap; edges++;}
  const sharpness=sum/edges;
  if(sharpness<2) throw Error('image lacks visible detail or is severely blurred');
  let bits=''; for(let y=0;y<8;y++)for(let x=0;x<8;x++)bits+=gray[(y*8+4)*64+x*8+4]!>gray[(y*8+4)*64+Math.min(x*8+12,63)]!?'1':'0';
  return {width,height,sharpness:Math.round(sharpness*100)/100, perceptualHash:BigInt('0b'+bits).toString(16).padStart(16,'0'),sha256:createHash('sha256').update(bytes).digest('hex')};
}
export const hashDistance=(a:string,b:string)=>{let n=BigInt('0x'+a)^BigInt('0x'+b),count=0;while(n){count+=Number(n&1n);n>>=1n;}return count;};

/** Conservative foreground bounding box against the median corner colour. */
export async function imageCrops(bytes:Buffer) {
  const image=await loadImage(bytes); if(Math.max(image.width,image.height)<1500 || Math.min(image.width,image.height)<700) return [];
  const n=128, sample=createCanvas(n,n), sc=sample.getContext('2d'); sc.drawImage(image,0,0,n,n);
  const pixels=sc.getImageData(0,0,n,n).data;
  const corners:number[][]=[[],[],[]];
  for(const cy of [0,1,2,3,124,125,126,127]) for(const cx of [0,1,2,3,124,125,126,127]) for(let c=0;c<3;c++) corners[c]!.push(pixels[(cy*n+cx)*4+c]!);
  const bg=corners.map(v=>v.sort((a,b)=>a-b)[Math.floor(v.length/2)]!);
  let left=n,top=n,right=-1,bottom=-1,count=0;
  for(let y=0;y<n;y++) for(let x=0;x<n;x++) { const i=(y*n+x)*4; const delta=Math.max(...bg.map((v,c)=>Math.abs(v-pixels[i+c]!))); if(delta>38 && pixels[i+3]!>32){ left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);count++; } }
  if(count<40 || right<left || bottom<top) return [];
  const pad=4; left=Math.max(0,left-pad);top=Math.max(0,top-pad);right=Math.min(n,right+1+pad);bottom=Math.min(n,bottom+1+pad);
  // Complex backgrounds cannot be reliably segmented. Keep the original only.
  if((right-left)*(bottom-top)>n*n*.9) return [];
  const bx=Math.floor(left*image.width/n), by=Math.floor(top*image.height/n), bw=Math.ceil(right*image.width/n)-bx, bh=Math.ceil(bottom*image.height/n)-by;
  const horizontal=bw>=bh, result:{bytes:Buffer; x:number;y:number;width:number;height:number}[]=[];
  for(const fraction of [0,.35]) {
    const w=horizontal?Math.round(bw*.65):bw, h=horizontal?bh:Math.round(bh*.65);
    const x=bx+(horizontal?Math.round(bw*fraction):0),y=by+(horizontal?0:Math.round(bh*fraction));
    const canvas=createCanvas(w,h);canvas.getContext('2d').drawImage(image,x,y,w,h,0,0,w,h);
    result.push({bytes:canvas.toBuffer('image/png'),x,y,width:w,height:h});
  }
  return result;
}
