import { openDB } from 'idb';

/** Disposable depth data is kept outside the user's project and undo history.
 * Only the current algorithm's inverse depth needs to be persisted. Gaussian
 * attributes can be regenerated from this and the saved proxy. */
export interface DepthField { width:number; height:number; depth:Float32Array }
export function spatialCache() {
  const open = () => openDB('travel-studio-spatial-v1',1,{
    upgrade(db){ db.createObjectStore('fields'); }
  });
  let connection:ReturnType<typeof open>|undefined;
  const db=()=>connection??=open();
  const key=(id:string)=>'dav2-q8-r1:'+id;
  return {
    async get(id:string):Promise<DepthField|undefined>{
      const field=await (await db()).get('fields',key(id));
      if(!field || !Number.isInteger(field.width)||!Number.isInteger(field.height)
        ||field.width<1||field.height<1||field.width*field.height>1024*1024||
        !(field.depth instanceof Uint16Array)||field.depth.length!==field.width*field.height)return;
      return {width:field.width,height:field.height,depth:Float32Array.from(field.depth as Uint16Array,x=>x/65535)};
    },
    async put(id:string,field:DepthField){
      const {width,height,depth}=field;
      const values=Uint16Array.from(depth,n=>Math.round(Math.max(0,Math.min(1,n))*65535));
      await (await db()).put('fields',{width,height,depth:values},key(id));
    },
    async remove(id:string){await (await db()).delete('fields',key(id));},
    async clear(){await (await db()).clear('fields');}
  };
}
