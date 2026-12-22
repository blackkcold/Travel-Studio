import { buildScene } from './buildScene';
import type { DepthField } from '../../storage';
import type { Scene } from './scenes';

type Job={bitmap:ImageBitmap;field:DepthField;scene:Scene};
globalThis.addEventListener('message',({data:{bitmap,field,scene}}:MessageEvent<Job>)=>{
  try {
    const ratio=Math.min(1,Math.sqrt(172800/(bitmap.width*bitmap.height)),1024/Math.max(bitmap.width,bitmap.height));
    const w=Math.max(1,Math.round(bitmap.width*ratio)),h=Math.max(1,Math.round(bitmap.height*ratio));
    const canvas=new OffscreenCanvas(w,h);
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    if(!ctx)throw new Error('无法读取照片像素。');
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(bitmap,0,0,w,h);
    const cloud=buildScene(scene,ctx.getImageData(0,0,w,h),field);
    if(!cloud.count)throw new Error('照片没有可见像素。');
    const transfer=[cloud.positions.buffer,cloud.scales.buffer,cloud.rotations.buffer,cloud.colors.buffer];
    if(cloud.uv)transfer.push(cloud.uv.buffer);
    if(cloud.camera||cloud.uv){
      // Preserve the import proxy for per-pixel reprojection. Limit the
      // fallback when older projects only have the full-resolution original.
      const r=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
      const width=canvas.width=Math.max(1,Math.round(bitmap.width*r));
      const height=canvas.height=Math.max(1,Math.round(bitmap.height*r));
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(bitmap,0,0,width,height);
      const rgba=ctx.getImageData(0,0,width,height).data;
      cloud.surface={width,height,rgba};
      transfer.push(rgba.buffer);
    }
    postMessage({cloud},{transfer});
  } catch(error) {
    postMessage({error:error instanceof Error?error.message:'无法重建此照片。'});
  } finally {bitmap.close();}
});
