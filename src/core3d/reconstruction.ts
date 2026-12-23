import type { Pixels } from './cloud';
import { landscape } from './landscape';
import { CORE_VERSION, type GaussianCloud, type DepthField, type Quality } from './types';

export interface Reconstruction {
  readonly version: typeof CORE_VERSION;
  readonly quality: Quality;
  readonly image: Pixels;
  readonly cloud: GaussianCloud;
  /** Source pixel → calibrated surface sample. -1 is transparent or open sky. */
  readonly index: Int32Array;
  /** Inverse depth after silhouette, ridge and structure fitting. */
  readonly relief: Float32Array;
}

/** Build the sampling lattice from the actual output rays, never from a
 * second pass over raw model depth. Adaptive detail is kept as separate
 * subpixel observations and cannot replace a pixel's central ray. */
export function indexReconstruction(image:Pixels,cloud:GaussianCloud):Reconstruction {
  const {width:w,height:h}=image;
  const {camera:k,core,positions,latticeCount}=cloud;
  if(!k||w!==k.width||h!==k.height||image.data.length!==4*w*h||
      core?.version!==CORE_VERSION||core.scene!=='space'||latticeCount===undefined||
      !cloud.parts||cloud.environmentStart!==core.sourceCount)
    throw Error('三维核心版本或取景尺寸不匹配。');
  const scale=1.08/Math.max(.92,k.fx/Math.max(w,h));
  const index=new Int32Array(w*h).fill(-1),relief=new Float32Array(w*h);
  for(let i=0;i<latticeCount;i++){
    const p=3*i,z=positions[p+2];
    const x=Math.floor(k.cx+k.fx*positions[p]/z),y=Math.floor(k.cy+k.fy*positions[p+1]/z);
    if(x<0||x>=w||y<0||y>=h)continue;
    const j=y*w+x;
    index[j]=i;
    // Invert the calibrated z mapping in landscape(). Preserve wide-angle
    // relief in physical splat positions independently of the stylised dye.
    relief[j]=Math.min(1,Math.max(0,(3/(3+(z-3)/scale)-.835)/.525));
  }
  return {version:CORE_VERSION,quality:core.quality,image,cloud,index,relief};
}

/** Inputs are borrowed read-only, already framed to the same field of view.
 * The result can be composed repeatedly without detaching any source arrays. */
export function reconstruct(image:Pixels,field:DepthField,quality:Quality=field.stats?.quality??'normal',detail?:Pixels):Reconstruction{
  const cloud=landscape(image,field,quality,detail);
  const observed=cloud.primaryCount!,sourceCount=cloud.environmentStart!;
  cloud.core={version:CORE_VERSION,scene:'space',quality,observed,inferred:sourceCount-observed,sourceCount};
  return indexReconstruction(image,cloud);
}
