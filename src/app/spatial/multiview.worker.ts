import {decode} from './decode';
import {fuse} from './fusion';
import {limited,surround,cyclorama} from './diorama';
import {polish} from './refine';
import type {GaussianCloud} from './types';

export type Background='observed'|'theatre'|'curtain';
export type Request={file:Blob;draft:boolean;refine:boolean};
export type Reconstruction={
  count:number; support:number; name:string;
  clouds:{observed:GaussianCloud}&Partial<Record<Background,GaussianCloud>>;
};
globalThis.addEventListener('message',async ({data}:MessageEvent<Request>)=>{
  try{
    const input=await decode(data.file);
    postMessage({progress:'融合 '+input.frames.length+' 帧并检查遮挡…'});
    const {cloud,verified}=fuse(input,data.draft?180000:440000);
    if(data.refine)postMessage({progress:'按建模机位精修颜色…'});
    const observed=data.refine?polish(cloud,input).cloud:cloud;
    const clouds:Reconstruction['clouds']={observed};
    if(limited(input)){
      clouds.theatre=surround(observed);
      clouds.curtain=cyclorama(observed);
    }
    const result:Reconstruction={count:input.frames.length,support:verified/cloud.count,name:input.name,clouds};
    const transfer=Array.from(new Set(Object.values(clouds).flatMap(c=>
      [c.positions.buffer,c.scales.buffer,c.rotations.buffer,c.colors.buffer] as ArrayBuffer[])));
    postMessage({result},{transfer});
  }catch(e){postMessage({error:e instanceof Error?e.message:'无法读取多帧采集包。'})}
});
