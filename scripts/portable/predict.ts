// One photo per worker. Releasing this worker also frees ORT's linear memory
// before the detailed Gaussian cloud and its WebGL buffers are allocated.
import * as ort from 'onnxruntime-web/wasm';
import { openSession } from '../../src/app/spatial/depthRuntime';
import { verifyDepthModel } from '../../src/app/spatial/depthModel';
import { depthInput, depthOutput, depthShape } from '../../src/app/spatial/depthPixels';
import { reconstructDepth } from '../../src/app/spatial/depthFusion';

type Job = {
  bitmap: ImageBitmap; quality: 'lite'|'normal'|'fine'; focal?: number;
  model: ArrayBuffer; wasm: Uint8Array;
};
globalThis.addEventListener('message', async ({data}: MessageEvent<Job>) => {
  const {bitmap, quality, model, wasm, focal} = data;
  try {
    if (!globalThis.OffscreenCanvas) throw Error('当前浏览器不支持离屏画布，请使用新版浏览器。');
    await verifyDepthModel(model);
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmBinary = wasm;
    const canvas = new OffscreenCanvas(1, 1);
    const ctx = canvas.getContext('2d',{willReadFrequently:true});
    if (!ctx) throw Error('无法创建画布。');
    const engine = await openSession(ort, model, false);
    const messages=new Set<string>();
    postMessage({progress:'正在估计全图深度'});
    const result=await reconstructDepth({
      width:bitmap.width,height:bitmap.height,focal,quality,
      memoryGiB:(navigator as Navigator&{deviceMemory?:number}).deviceMemory,
      progress:progress=>postMessage({progress}),
      warn:reason=>messages.add(reason),
      async infer(r,pass){
        const shape = depthShape(r.width,r.height,pass), {width,height} = shape;
        canvas.width = width; canvas.height = height;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap,r.x,r.y,r.width,r.height,0,0,width,height);
        const rgba = ctx.getImageData(0,0,width,height).data;
        const raw = await engine.infer(depthInput(rgba,shape),shape);
        return {field:{width,height,depth:depthOutput(raw,shape)},rgba};
      },
    }).finally(()=>engine.release());
    const {depth,accepted,requested,passes,acceptedByPass,width,height,camera}=result;
    for (let i=0;i<depth.length;i++) depth[i]=Math.round(depth[i]*65535)/65535;
    const field = {depth,width,height,camera,stats:{quality,accepted,requested,passes,acceptedByPass,fallback:[...messages].join(' · ')}};
    postMessage({field,bitmap},{transfer:[depth.buffer,bitmap]});
  } catch(e) {
    bitmap.close();
    postMessage({error:e instanceof Error?e.message:'深度计算失败。'});
  }
});
