import { defaults, frame, type SceneOptions } from './tuning';
import { artScene } from './artScenes';
import { craftScene } from './craftScenes';
import { terrainScene } from './terrainScenes';
import { filmstrip } from './filmstrip';
import { liftPhoto, relief, resample } from './lift';
import { miniature } from './diorama';
import { complete } from './complete';
import { adapt } from './adapt';
import { frameDepth, layersOf } from './observation';
import { reconstruct, type Reconstruction } from './reconstruction';
import type { Pixels } from './cloud';
import type { Scene } from './scenes';
import { CORE_VERSION, type GaussianCloud, type DepthField } from './types';

/** All twelve modes share one immutable canonical source. */
export function compose(core:Reconstruction,scene:Scene,options:SceneOptions=defaults,sides:Pixels[]=[]):GaussianCloud{
  if(core.version!==CORE_VERSION)throw Error('三维核心版本不匹配。');
  if(scene==='space')return layersOf(core.cloud,options.layers);
  const {image,relief:depth}=core;
  return adapt(core,scene,bind=>{
    switch(scene){
      case 'island':{
        const island=relief(image,depth,core.index);
        const uv=island.uv!;
        for(let i=0;i<island.primaryCount!;i++){
          bind(i,Math.floor(uv[2*i]*image.width)+Math.floor(uv[2*i+1]*image.height)*image.width);
        }
        return island;
      }
      case 'theatre': case 'globe': case 'fan': return craftScene(scene,image,depth,options,bind);
      case 'atlas': case 'voxel': case 'tide': return terrainScene(scene,image,depth,options,bind);
      case 'orbit': case 'cathedral': case 'silk': return artScene(scene,image,depth,options,bind);
      case 'filmstrip': return filmstrip(image,depth,options.intensity,sides,bind);
    }
  });
}

function cropPixels(image:Pixels,{left,top,size}:ReturnType<typeof frame>):Pixels {
  if(size===1)return image;
  const {width,height}=image,data=new Uint8ClampedArray(4*width*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const sx=Math.min(width-1,Math.floor(left*width+(x+.5)*size));
    const sy=Math.min(height-1,Math.floor(top*height+(y+.5)*size));
    const start=4*(sy*width+sx);
    data.set(image.data.subarray(start,start+4),4*(y*width+x));
  }
  return {width,height,data};
}

/** The explicitly selected v1.2 comparison modes are separate from the
 * default reconstruction. They never override a selected art style. */
export function buildScene(scene:Scene,image:Pixels,field:DepthField,options:SceneOptions=defaults,sides:Pixels[]=[],detail?:Pixels):GaussianCloud {
  const framing=frame(options);
  image=cropPixels(image,framing);
  field=frameDepth(field,options.focalMM,framing);
  if(detail)detail=cropPixels(detail,framing);
  if(scene==='space'&&options.back&&options.back!=='solid'){
    if(options.back==='stage')return miniature(image,resample(image,field),undefined);
    const photo=liftPhoto(image,field,false);
    return options.back==='original'||!photo.count?photo:complete(photo,image,field,options.back==='extend');
  }
  return compose(reconstruct(image,field,options.preview?'lite':field.stats?.quality,detail),scene,options,sides);
}
