import { openDB } from 'idb';

/** Disposable depth data is kept outside the user's project and undo history.
 * Only the current algorithm's inverse depth needs to be persisted. Gaussian
 * attributes can be regenerated from this and the saved proxy. */
export interface DepthField { width:number; height:number; depth:Float32Array;
  camera?:{focalRatio:number;roll:number;source:'exif'|'lines'|'fallback';confidence:number};
  stats?:{backend:string;input?:string;quality:'lite'|'normal'|'fine';requested:number;accepted:number;
    compute?:'auto'|'cpu'|'gpu'|'native'|'npu';passes?:string[];acceptedByPass?:number[];
    trial?:{cpuMs:number;gpuMs:number;mae:number;cpuFirstMs?:number;gpuFirstMs?:number;cpuWarmMs?:number[];
      gpuWarmMs?:number[];gpuInitMs?:number;accepted?:boolean;precision?:string};
    calls?:{part:'full'|'tile';width:number;height:number;native:'absent'|'ok'|'failed'|'skipped';runtime:string;ms:number;
      mode?:string;stride?:number;rows?:number;reason?:string;nativeMs?:number;initMs?:number;inferMs?:number;
      policy?:string;provider?:string;modelHash?:string;session?:'new'|'reused'}[];
    firstMs:number;elapsedMs:number;fallback?:string};
}
export function spatialCache() {
  const open = () => openDB('travel-studio-spatial-v1',1,{
    upgrade(db){ db.createObjectStore('fields'); }
  });
  let connection:ReturnType<typeof open>|undefined;
  const db=()=>connection??=open();
  const key=(id:string)=>'single-15-r1:'+id;
  return {
    async get(id:string):Promise<DepthField|undefined>{
      const field=await (await db()).get('fields',key(id));
      if(!field || !Number.isInteger(field.width)||!Number.isInteger(field.height)
        ||field.width<1||field.height<1||field.width*field.height>1024*1024||
        !(field.depth instanceof Uint16Array)||field.depth.length!==field.width*field.height)return;
      return {camera:field.camera,stats:field.stats,width:field.width,height:field.height,depth:Float32Array.from(field.depth as Uint16Array,x=>x/65535)};
    },
    async put(id:string,field:DepthField){
      const {width,height,depth}=field;
      const values=Uint16Array.from(depth,n=>Math.round(Math.max(0,Math.min(1,n))*65535));
      await (await db()).put('fields',{width,height,camera:field.camera,stats:field.stats,depth:values},key(id));
    },
    async remove(id:string){const cache=await db();await Promise.all([key(id),'single-13-r1:'+id,'dav2-q8-r1:'+id].map(k=>cache.delete('fields',k)));},
    async clear(){await (await db()).clear('fields');}
  };
}
