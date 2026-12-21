import { liftPhoto } from './lift';
import type { DepthField } from '../../storage';

type Job={bitmap:ImageBitmap;field:DepthField;island:boolean};
globalThis.addEventListener('message',({data:{bitmap,field,island}}:MessageEvent<Job>)=>{
  try {
    const ratio=Math.min(1,Math.sqrt(172800/(bitmap.width*bitmap.height)),1024/Math.max(bitmap.width,bitmap.height));
    const w=Math.max(1,Math.round(bitmap.width*ratio)),h=Math.max(1,Math.round(bitmap.height*ratio));
    const ctx=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
    if(!ctx)throw new Error('无法读取照片像素。');
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(bitmap,0,0,w,h);
    const cloud=liftPhoto(ctx.getImageData(0,0,w,h),field,island);
    if(!cloud.count)throw new Error('照片没有可见像素。');
    postMessage({cloud},{transfer:[cloud.positions.buffer,cloud.scales.buffer,cloud.rotations.buffer,cloud.colors.buffer]});
  } catch(error) {
    postMessage({error:error instanceof Error?error.message:'无法重建此照片。'});
  } finally {bitmap.close();}
});
