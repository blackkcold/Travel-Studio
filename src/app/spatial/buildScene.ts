import { artScene } from './artScenes';
import { craftScene } from './craftScenes';
import { terrainScene } from './terrainScenes';
import { filmstrip } from './filmstrip';
import { liftPhoto, resample } from './lift';
import type { Pixels } from './cloud';
import type { DepthField } from '../../storage';
import type { Scene } from './scenes';
import type { GaussianCloud } from './types';

export function buildScene(scene:Scene,image:Pixels,field:DepthField):GaussianCloud {
  if(scene==='space'||scene==='island')return liftPhoto(image,field,scene==='island');
  const depth=resample(image,field);
  let cloud:GaussianCloud;
  switch(scene){
    case 'theatre': case 'globe': case 'fan': cloud=craftScene(scene,image,depth);break;
    case 'atlas': case 'voxel': case 'tide': cloud=terrainScene(scene,image,depth);break;
    case 'orbit': case 'cathedral': case 'silk': cloud=artScene(scene,image,depth);break;
    case 'filmstrip': cloud=filmstrip(image,depth);break;
  }
  return {...cloud,relief:true};
}
