import { createCanvas, loadImage } from '@napi-rs/canvas';
import { imageCrops } from '../../src/generated-catalog/image-quality';

it('crops around foreground rather than splitting the empty photograph and preserves source pixels', async () => {
 const canvas=createCanvas(2000,1200),ctx=canvas.getContext('2d');
 ctx.fillStyle='#fff';ctx.fillRect(0,0,2000,1200);ctx.fillStyle='#12582c';ctx.fillRect(700,400,600,400);
 const crops=await imageCrops(canvas.toBuffer('image/png'));
 expect(crops).toHaveLength(2);
 expect(crops[0]!.x).toBeGreaterThan(500); expect(crops[0]!.y).toBeGreaterThan(250);
 expect(crops[0]!.width).toBeLessThan(1000); expect(crops[0]!.height).toBeLessThan(700);
 const decoded=await loadImage(crops[0]!.bytes);const check=createCanvas(decoded.width,decoded.height),context=check.getContext('2d');context.drawImage(decoded,0,0);
 const x=750-crops[0]!.x,y=450-crops[0]!.y;
 expect([...context.getImageData(x,y,1,1).data]).toEqual([18,88,44,255]);
});
