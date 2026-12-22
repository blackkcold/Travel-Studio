import {complete} from './complete';
import {resample} from './lift';
import {miniature} from './diorama';
import {frame,type SceneOptions} from './tuning';
import { buildScene } from './buildScene';
import type { DepthField } from '../../storage';
import type { Scene } from './scenes';

type Job={bitmap:ImageBitmap;field:DepthField;scene:Scene;options:SceneOptions};
globalThis.addEventListener('message',async ({data:{bitmap,field,scene,options}}:MessageEvent<Job>)=>{
  try {
    const ratio=Math.min(1,Math.sqrt(172800/(bitmap.width*bitmap.height)),1024/Math.max(bitmap.width,bitmap.height));
    const w=Math.max(1,Math.round(bitmap.width*ratio)),h=Math.max(1,Math.round(bitmap.height*ratio));
    const canvas=new OffscreenCanvas(w,h);
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    if(!ctx)throw new Error('无法读取照片像素。');
    ctx.imageSmoothingQuality='high';
    const {left,top,size}=frame(options);
    ctx.drawImage(bitmap,left*bitmap.width,top*bitmap.height,size*bitmap.width,size*bitmap.height,0,0,w,h);
    if(size<1){
      // Apply exactly the same normalized crop to the cached inverse depth.
      const {width,height,depth}=field, cropped=new Float32Array(depth.length);
      for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const sx=Math.min(width-1,Math.floor(left*width+(x+.5)*size));
        const sy=Math.min(height-1,Math.floor(top*height+(y+.5)*size));
        cropped[y*width+x]=depth[sy*width+sx];
      }
      depth.set(cropped);
    }
    const image=ctx.getImageData(0,0,w,h);
    if(!image.data.some((v,i)=>i%4===3&&v>0))throw new Error('取景范围内没有可见画面，请调整取景。');
    const sides:ImageData[]=[];
    for(const blob of options.neighbors??[]){
      if(sides.length&&blob===options.neighbors?.[0]){sides.push(sides[0]);continue;}
      const side=await createImageBitmap(blob);
      try{
        ctx.clearRect(0,0,w,h);
        const fit=Math.min(side.width/w,side.height/h);
        ctx.drawImage(side,(side.width-w*fit)/2,(side.height-h*fit)/2,w*fit,h*fit,0,0,w,h);
        sides.push(ctx.getImageData(0,0,w,h));
      }finally{side.close();}
    }
    let cloud;
    if(scene==='space'&&options.back==='stage'){
      cloud=miniature(image,resample(image,field),undefined);
    }else{
      cloud=buildScene(scene,image,field,options,sides);
      if(scene==='space'&&options.back!=='original'&&cloud.count){
        cloud=complete(cloud,image,field,options.back==='extend');
      }
    }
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
