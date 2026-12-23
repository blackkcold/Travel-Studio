import { DEPTH_BYTES, DEPTH_FILENAME, DEPTH_HASH, loadDepthModel, saveDepthModel, verifyDepthModel } from './depthModel';
import packs from './depthPacks.json';
import { depthInput, depthOutput, depthShape } from './depthPixels';
import {createAccelerator,isGpuDepthSize,saveGpuDepth,type Accelerator,type ComputeMode} from './accelerator';
import {getNativeFailure,requestNative} from './nativeDepth';
import {reconstructDepth} from './depthFusion';
import type {DepthField} from '../../storage';

const local=new URL((import.meta.env.DEV?'../../../':'../')+'models/'+DEPTH_FILENAME,self.location.href);
type PhotoJob={id:number;bitmap:ImageBitmap;native?:boolean;compute?:ComputeMode;focal?:number;quality?:'lite'|'normal'|'fine'};
type Job=PhotoJob|{id:number;modelFile:Blob};
type Stats=NonNullable<DepthField['stats']>;
type Dispatch=NonNullable<Stats['calls']>[number];
let model:Accelerator|undefined,loading:AbortController|undefined;
let selected:ComputeMode|undefined,temporary:ArrayBuffer|undefined;
const roundMs=(start:number)=>Math.round(performance.now()-start);

async function dispose(){
  const previous=model;
  model=undefined;
  selected=undefined;
  await previous?.release();
}

async function install(file:Blob){
  if(isGpuDepthSize(file.size)){
    const cached=await saveGpuDepth(file,local);
    await dispose();
    return cached;
  }
  if(file.size!==DEPTH_BYTES)throw Error('请选择支持的 Depth Anything V2 Small 模型。');
  const bytes=await file.arrayBuffer();
  await verifyDepthModel(bytes);
  const cached=await saveDepthModel(bytes);
  temporary=cached?undefined:bytes;
  return cached;
}

class ModelUnavailable extends Error {}

async function webEngine(preference:ComputeMode,call:Dispatch){
  if(model&&selected===preference){call.session='reused';return model}
  await dispose();
  const controller=loading=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),180000);
  const start=performance.now();
  try{
    call.session='new';
    const bytes=temporary??await loadDepthModel(local,controller.signal).catch(error=>{
      throw new ModelUnavailable(error instanceof Error?error.message:'无法读取本地模型。');
    });
    model=await createAccelerator(bytes,local,preference);
    selected=preference;
    return model;
  }finally{
    call.initMs=roundMs(start);
    clearTimeout(timeout);
    loading=undefined;
  }
}

async function predict({id,bitmap,native,focal,quality,compute='auto'}:PhotoJob){
  const start=performance.now(),{width,height}=bitmap;
  if(!globalThis.OffscreenCanvas)throw Error('此浏览器不支持离屏画布，请升级系统或浏览器。');
  const canvas=new OffscreenCanvas(1,1);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw Error('无法读取照片像素。');
  const memoryGiB=(navigator as Navigator&{deviceMemory?:number}).deviceMemory;
  const tier=quality??((memoryGiB??4)<=2||navigator.hardwareConcurrency<4?'lite':'normal');
  const calls:Dispatch[]=[];
  const messages=new Set<string>();
  const warn=(s:string)=>messages.add(s);
  let firstMs=0,trial:Stats['trial'];
  const preferHost=!!native&&compute!=='cpu';
  if(!native&&(compute==='native'||compute==='npu'))warn('当前环境没有原生推理接口，改用网页模型');
  if(selected&&selected!==compute)await dispose();
  // A failure is scoped to this photo. A fixed-shape host may still handle
  // square tiles when the dynamic full view is incompatible.
  let nativeFailed=false;
  const unsupported=new Set<string>();
  postMessage({id,stage:model||preferHost||temporary?'inference':'download'});
  const result=await reconstructDepth({width,height,focal,quality:tier,memoryGiB,warn,
    preview(base,count){
      firstMs=roundMs(start);
      if(count)postMessage({id,stage:'refining',preview:base});
    },
    async infer(r,pass,part){
      const begin=performance.now();
      const shape=depthShape(r.width,r.height,pass);
      const {width:w,height:h,stride,rows}=shape;
      canvas.width=w;canvas.height=h;
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(bitmap,r.x,r.y,r.width,r.height,0,0,w,h);
      const rgba=ctx.getImageData(0,0,w,h).data;
      const layout=stride===518&&rows===518?'square':'dynamic';
      const call:Dispatch={part,mode:pass,width:w,height:h,stride,rows,
        native:native?'skipped':'absent',runtime:'',ms:0};
      calls.push(call);
      try{
        if(preferHost){
          if(pass==='dynamic742'||unsupported.has(layout))call.reason='shape-unsupported';
          else if(nativeFailed)call.reason='earlier-native-failure';
          else{
            const t=performance.now();
            const reply=await requestNative(id,rgba,w,h,{mode:compute,shape:layout}).catch(()=>undefined);
            call.nativeMs=roundMs(t);
            if(reply&&reply.shape===layout){
              try{
                const depth=depthOutput(reply.raw,{width:w,height:h,rows:h,stride:w});
                call.runtime=reply.backend;
                call.native='ok';
                call.provider=reply.provider;
                call.modelHash=reply.modelHash;
                call.policy=reply.policy;
                call.initMs=reply.initMs;
                call.inferMs=reply.inferMs;
                if(reply.fallback){
                  call.reason=reply.fallback;
                  warn('原生运行时发生回退 · '+call.reason);
                }
                return {field:{width:w,height:h,depth},rgba};
              }catch{call.reason='invalid-depth'}
            }
            call.reason??=reply?'shape-unsupported':getNativeFailure()??'native-error';
            call.native='failed';
            if(call.reason==='shape-unsupported')unsupported.add(layout);
            else nativeFailed=true;
          }
          if(call.reason==='shape-unsupported')warn('原生图不支持部分输入尺寸，使用网页模型');
          else warn('本次原生调用失败，改用网页模型');
        }
        const engine=await webEngine(compute,call);
        const pixels=depthInput(rgba,shape);
        const previousTrial=engine.info.trial;
        const t=performance.now();
        const raw=await engine.infer(pixels,shape);
        call.inferMs=roundMs(t);
        const info=engine.info;
        const depth=depthOutput(raw,shape);
        if(info.trial!==previousTrial)trial=info.trial;
        call.runtime=info.backend==='wasm'?'CPU · WASM '+info.threads+' 线程':'WebGPU · '+info.precision.toUpperCase();
        call.provider=info.backend==='wasm'?'WASM':'WebGPU + WASM';
        call.modelHash=info.backend==='wasm'?DEPTH_HASH:packs.models.find(p=>p.precision===info.precision)?.sha256;
        if(info.fallback){
          warn('网页会话 · '+info.fallback);
          call.reason=call.reason?call.reason+' / '+info.fallback:info.fallback;
        }
        return {field:{width:w,height:h,depth},rgba};
      }catch(error){
        call.reason=call.reason?call.reason+' / web-error':'web-error';
        // Do not retain a failed ORT engine on the next photo.
        await dispose().catch(()=>undefined);
        throw error;
      }finally{call.ms=roundMs(begin)}
    },
  });
  const {depth,camera,input,requested,accepted,passes,acceptedByPass}=result;
  // Count all successful runtime calls, including crops rejected by fusion.
  const runtimes=[...new Set(calls.map(c=>c.runtime).filter(Boolean))];
  const backend=(runtimes.length>1?'混合调用 · ':'')+runtimes.join(' + ');
  const stats:Stats={backend,calls,input,trial,compute,passes,acceptedByPass,quality:tier,
    fallback:[...messages].join(' · ')||undefined,firstMs,elapsedMs:roundMs(start),requested,accepted};
  postMessage({id,width:result.width,height:result.height,depth,camera,stats},{transfer:[depth.buffer]});
}

let queue=Promise.resolve();
globalThis.addEventListener('message',({data}:MessageEvent<Job|{nativeResult:unknown}>)=>{
  if('nativeResult' in data)return;
  if('modelFile' in data)loading?.abort();
  queue=queue.then(async()=>{
    const {id}=data;
    try{
      if('modelFile' in data)postMessage({id,installed:true,cached:await install(data.modelFile)});
      else await predict(data);
    }catch(e){
      postMessage({id,error:e instanceof Error?e.message:'本地建模失败。',unavailable:e instanceof ModelUnavailable&&'bitmap' in data&&!data.native});
    }finally{if('bitmap' in data)data.bitmap.close()}
  });
});
