import type {ComputeMode} from './accelerator';
import {layersOf} from './observation';
import {hasNativeDepth,forwardNative} from './nativeDepth';
import {defaults,frame,type SceneOptions} from './tuning';
import type { Scene } from './scenes';
import type { PhotoRecord } from '../../domain';
import type { AssetStore, DepthField, spatialCache } from '../../storage';
import type { GaussianCloud } from './types';

export const stages={
  queued:'排队中',download:'准备深度模型 · 首次约 27 MB',inference:'估计远近层次',
  refining:'预览中 · 精修局部',building:'生成三维高斯',ready:'已建模',failed:'建模失败'
};
type Quality='lite'|'normal'|'fine';
export type Entry={totalMs?:number;reused?:boolean;stats?:DepthField['stats'];camera?:DepthField['camera'];buildMs?:number;stage:keyof typeof stages;count?:number;error?:string;cached?:boolean};
type Cache=ReturnType<typeof spatialCache>;
type Reply=Partial<DepthField>&{stage?:'download'|'inference'|'refining';error?:string;unavailable?:boolean;installed?:boolean;cached?:boolean};
const message=(e:unknown)=>e instanceof Error?e.message:'无法生成空间场景。';
const aborted=()=>new DOMException('已取消','AbortError');

async function pixels(assets:AssetStore,photo:PhotoRecord,quality?:Quality) {
  // Preserve fine edges when the original fits the decode budget. The proxy
  // still works in old projects with no local full-size asset.
  if(photo.proxyAssetId&&quality!=='lite'&&photo.width*photo.height<=(quality==='fine'?16000000:5000000)){
    const original=await assets.getAsset(photo.assetId).catch(()=>undefined);
    if(original)try{return await createImageBitmap(original)}catch{/* decoder fallback */}
  }
  const blob=(photo.proxyAssetId&&await assets.getAsset(photo.proxyAssetId))||await assets.getAsset(photo.assetId);
  if(!blob)throw new Error('找不到照片，请重新导入。');
  return createImageBitmap(blob);
}
const framing=(options:SceneOptions)=>JSON.stringify([frame(options),options.focalMM]);
function lift(bitmap:ImageBitmap,field:DepthField,scene:Scene,signal:AbortSignal,options:SceneOptions=defaults,
  canonical?:GaussianCloud,save?:(cloud:GaussianCloud)=>void):Promise<GaussianCloud>{
  if(signal.aborted){bitmap.close();return Promise.reject(aborted());}
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./lift.worker.ts',import.meta.url),{type:'module'});
    const stop=()=>{worker.terminate();clearTimeout(timer);signal.removeEventListener('abort',cancel);};
    const cancel=()=>{stop();reject(aborted());};
    const timer=setTimeout(()=>{stop();reject(new Error('场景生成超时，请重试。'));},45000);
    signal.addEventListener('abort',cancel,{once:true});
    worker.onmessage=({data})=>{stop();if(data.error)reject(new Error(data.error));else {if(data.cache)save?.(data.cache);resolve(data.cloud);}};
    worker.onerror=()=>{stop();reject(new Error('无法启动本地建模线程。'));};
    // Structured clone only the geometry. Transferring a cached buffer
    // would detach it from the renderer and break subsequent PLY exports.
    try{worker.postMessage({bitmap,field,scene,options,canonical:canonical?{...canonical,surface:undefined}:undefined},[bitmap]);}
    catch(error){stop();bitmap.close();reject(error);}
  });
}

/** One sequential inference queue, irrespective of import batch size. Only
 * retain the last cloud; other scenes can be rematerialized from compact depth. */
export class SpatialQueue {
  constructor(private assets:AssetStore,private cache:Cache){}
  private preview?:{id:string;field:DepthField};
  private pendingQuality=new Map<string,{quality:Quality;compute:ComputeMode}>();
  rebuild(id:string,quality:Quality,compute:ComputeMode='auto'){
    if(!this.photos.has(id)||this.running?.id===id||this.installing)return;
    if(this.last?.id===id)this.last=undefined;
    this.pendingQuality.set(id,{quality,compute});
    this.jobs=[id,...this.jobs.filter(key=>key!==id)];
    this.set(id,{stage:'queued'});
    this.unavailable=undefined;
    this.pause(false);
  }
  private photos=new Map<string,PhotoRecord>();
  private jobs:string[]=[];
  private state=new Map<string,Entry>();
  private listeners=new Set<()=>void>();
  private worker?:Worker;
  private serial=0;
  private running?:{id:string;controller:AbortController};
  private idle?:ReturnType<typeof setTimeout>;
  private unavailable?:string;
  private volatile=new Map<string,DepthField>();
  private last?:{id:string;cloud:GaussianCloud;key:string;full:boolean};
  private installing=false;
  private paused=false;
  private notify(){this.state=new Map(this.state);this.listeners.forEach(fn=>fn());}
  private set(id:string,entry:Entry){if(this.photos.has(id)){this.state.set(id,entry);this.notify();}}
  subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};
  snapshot=()=>this.state;
  isPaused=()=>this.paused;
  sync(photos:readonly PhotoRecord[]){
    const next=new Map(photos.map(photo=>[photo.assetId,photo]));
    let changed=false;
    for(const id of this.photos.keys())if(!next.has(id)){
      if(this.running?.id===id)this.running.controller.abort();
      if(this.last?.id===id)this.last=undefined;
      this.pendingQuality.delete(id);this.state.delete(id);this.volatile.delete(id);changed=true;
    }
    this.photos=next;
    this.jobs=this.jobs.filter(id=>next.has(id));
    for(const id of next.keys())if(!this.state.has(id)){this.jobs.push(id);this.state.set(id,{stage:'queued'});changed=true;}
    if(changed){this.notify();void this.pump();}
  }
  prioritize(id:string){
    const i=this.jobs.indexOf(id);if(i>0){this.jobs.splice(i,1);this.jobs.unshift(id);}
  }
  pause(value:boolean){
    this.paused=value;
    if(value&&this.running)this.running.controller.abort();
    this.notify();if(!value)void this.pump();
  }
  retry(){
    this.unavailable=undefined;
    for(const [id,item] of this.state)if(item.stage==='failed'){
      this.jobs.push(id);this.state.set(id,{stage:'queued'});
    }
    this.pause(false);
  }
  private dispose(){clearTimeout(this.idle);this.worker?.terminate();this.worker=undefined;}
  private request(payload:{bitmap:ImageBitmap;native:boolean;compute?:ComputeMode;focal?:number;quality?:Quality}|{modelFile:Blob},signal:AbortSignal,progress?:(stage: 'download'|'inference'|'refining')=>void):Promise<Reply>{
    clearTimeout(this.idle);
    if(signal.aborted){if('bitmap' in payload)payload.bitmap.close();return Promise.reject(aborted());}
    return new Promise((resolve,reject)=>{
      const worker=this.worker??=new Worker(new URL('./depth.worker.ts',import.meta.url),{type:'module'});
      const id=++this.serial;
      const clean=()=>{worker.onmessage=null;worker.onerror=null;clearTimeout(timer);signal.removeEventListener('abort',cancel);};
      const cancel=()=>{clean();this.dispose();reject(aborted());};
      const fail=(error:string)=>{clean();this.unavailable=error;this.dispose();reject(new Error(error));};
      const timer=setTimeout(()=>fail('本机模型加载超时，可导入离线模型。'),'quality' in payload&&payload.quality==='fine'?450000:210000);
      signal.addEventListener('abort',cancel,{once:true});
      worker.onerror=()=>fail('设备无法启动深度模型，请重试或更换浏览器。');
      worker.onmessage=({data})=>{
        if(data.id!==id)return;
        if(data.nativeInput){void forwardNative(worker,data,signal);return;}
        if(data.preview&&this.running)this.preview={id:this.running.id,field:data.preview};
        if(data.stage){progress?.(data.stage);return;}
        if(data.unavailable){fail(data.error);return;}
        clean();
        if(data.error)reject(new Error(data.error));else resolve(data);
      };
      worker.postMessage({id,...payload},'bitmap' in payload?[payload.bitmap]:[]);
    });
  }
  async install(modelFile:Blob){
    if(this.running||this.installing)throw new Error('请先暂停建模，稍后再试。');
    this.installing=true;
    try{
      const result=await this.request({modelFile},new AbortController().signal);
      if(!result.installed)throw new Error('模型安装失败。');
      this.retry();return result.cached;
    }finally{this.installing=false;void this.pump();}
  }
  private async field(id:string){return this.volatile.get(id)??await this.cache.get(id).catch(()=>undefined);}
  private async pump(){
    if(this.running||this.paused||this.installing)return;
    const id=this.jobs.shift();
    if(!id){
      clearTimeout(this.idle);this.idle=setTimeout(()=>this.dispose(),45000);return;
    }
    const photo=this.photos.get(id)!;
    const controller=new AbortController(),{signal}=controller;
    this.running={id,controller};
    try{
      const begin=performance.now();
      const requested=this.pendingQuality.get(id);
      let field=requested?undefined:await this.field(id);
      const reused=!!field;
      // Resolve the automatic tier before decoding. Reopening a lite scene
      // must use the same proxy, not a different source with the same depth.
      const memory=(globalThis.navigator as (Navigator&{deviceMemory?:number})|undefined)?.deviceMemory??4;
      const quality=requested?.quality??field?.stats?.quality??(memory<=2||(globalThis.navigator?.hardwareConcurrency??4)<4?'lite':'normal');
      signal.throwIfAborted();
      if(!field&&this.unavailable)throw new Error(this.unavailable);
      const bitmap=await pixels(this.assets,photo,field?.stats?.quality??quality);
      try{
        let persisted=!this.volatile.has(id);
        if(!field){
          this.set(id,{stage:'download'});
          const result=await this.request({bitmap:await createImageBitmap(bitmap),native:hasNativeDepth(),compute:requested?.compute??'auto',quality,focal:photo.exif?.FocalLengthIn35mmFormat},signal,stage=>this.set(id,{stage}));
          signal.throwIfAborted();
          if(!result.width||!result.height||result.depth?.length!==result.width*result.height)throw new Error('未获得有效的深度图。');
          // Quantize once so opening the persisted scene produces identical geometry.
          for(let j=0;j<result.depth.length;j++)result.depth[j]=Math.round(result.depth[j]*65535)/65535;
          field={width:result.width,height:result.height,depth:result.depth,camera:result.camera,stats:result.stats};
          this.volatile.delete(id);
          persisted=true;
          try{await this.cache.put(id,field);}catch{this.volatile.set(id,field);persisted=false;}
        }
        signal.throwIfAborted();if(!this.preview)this.set(id,{stage:'building'});
        const start=performance.now();
        const cloud=await lift(bitmap,field,'space',signal);
        signal.throwIfAborted();
        this.last={id,cloud,key:framing(defaults),full:true};this.pendingQuality.delete(id);
        this.set(id,{stage:'ready',count:cloud.count,cached:persisted,reused,totalMs:Math.round(performance.now()-begin),stats:field.stats,camera:field.camera,buildMs:Math.round(performance.now()-start)});
      }finally{bitmap.close();}
    }catch(error){
      if(signal.aborted){
        if(this.photos.has(id)&&!this.jobs.includes(id)){this.jobs.unshift(id);this.set(id,{stage:'queued'});}
      }else this.set(id,{stage:'failed',error:message(error)});
    }finally{
      this.preview=undefined;this.running=undefined;void this.pump();
    }
  }
  async scene(photo:PhotoRecord,scene:Scene,signal:AbortSignal,options:SceneOptions=defaults,neighbors:PhotoRecord[]=[]){
    signal.throwIfAborted();
    const id=photo.assetId,entry=this.state.get(id);
    if(this.preview?.id===id&&this.state.get(id)?.stage==='refining'){
      const field=this.preview.field;
      return lift(await pixels(this.assets,photo),field,scene,signal,{...options,preview:true});
    }
    const solid=scene==='space'&&(!options.back||options.back==='solid');
    const key=framing(options);
    const last=this.last?.id===id&&this.last.key===key?this.last:undefined;
    if(solid&&last?.full)return layersOf(last.cloud,options.layers);
    const field=await this.field(id);
    signal.throwIfAborted();
    if(!field){
      this.set(id,{stage:'failed',error:'本机深度缓存已清除，请重新生成。'});
      throw new Error('本机深度缓存已清除，请重新生成。');
    }
    if(scene==='filmstrip'&&options.personal&&neighbors.length===2){
      const sides:Blob[]=[];
      for(const p of neighbors){
        if(sides.length&&p.assetId===neighbors[0].assetId){sides.push(sides[0]);continue;}
        const blob=(p.proxyAssetId&&await this.assets.getAsset(p.proxyAssetId))||await this.assets.getAsset(p.assetId);
        signal.throwIfAborted();
        if(!blob)throw new Error('找不到相邻照片，请关闭相邻画面或重新导入。');
        sides.push(blob);
      }
      options={...options,neighbors:sides};
    }
    const shared=solid||scene!=='space';
    const canonical=shared&&last?.cloud.core?.quality===(field.stats?.quality??'normal')?last?.cloud:undefined;
    const save=(cloud:GaussianCloud,full=false)=>{
      if(!signal.aborted&&this.photos.has(id)&&this.state.get(id)===entry&&!this.pendingQuality.has(id))this.last={id,cloud,key,full};
    };
    const cloud=await lift(await pixels(this.assets,photo,field.stats?.quality),field,scene,signal,options,canonical,save);
    if(solid)save(cloud,true);
    return solid?layersOf(cloud,options.layers):cloud;
  }
}
