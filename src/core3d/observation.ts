import type { GaussianCloud } from './types';
import type { DepthField } from './types';

export type Layers = 'all' | 'observed' | 'geometry';
export type Calibration = { focalMM?: number; layers?: Layers };

// The long edge of a cropped photo need not coincide with the 36 mm sensor edge.
// Keep the original field immutable so closing this view restores the estimate.
export function calibrated(field:DepthField,mm?:number):DepthField {
  if(mm===undefined)return field;
  if(!Number.isFinite(mm)||mm<10||mm>600)throw Error('等效焦距应在 10 至 600 mm 之间。');
  const ratio=mm*Math.hypot(field.width,field.height)/(Math.hypot(36,24)*Math.max(field.width,field.height));
  return {...field,camera:{...field.camera??{source:'fallback',roll:0,confidence:0},focalRatio:ratio}};
}

// The first N samples are observations. The remaining prefix is the inferred
// structure and background, followed by the independent sky. Never re-sort the
// cached buffers in place when switching inspection modes or writing PLY.
export function layersOf(cloud:GaussianCloud,mode:Layers='all'):GaussianCloud {
  if(mode==='all'||!cloud.parts||!cloud.primaryCount)return cloud;
  const n=mode==='observed'?cloud.primaryCount:(cloud.environmentStart??cloud.count);
  const parts=mode==='observed'?{structure:0,hidden:0,terrain:0,support:0,sky:0}:{...cloud.parts,sky:0};
  const core=cloud.core?{...cloud.core,inferred:n-cloud.primaryCount}:undefined;
  return {...cloud,core,count:n,sourceCount:n,environmentStart:n,baseCount:Math.min(n,cloud.baseCount??cloud.primaryCount),
    parts,positions:cloud.positions.subarray(0,n*3),scales:cloud.scales.subarray(0,n*3),
    colors:cloud.colors.subarray(0,n*4),rotations:cloud.rotations.subarray(0,n*4),uv:cloud.uv?.subarray(0,n*2)};
}


/** Apply focal override before digital zoom, in the same field of view as
 * the decoded colour guide. The persisted field is always left untouched. */
export function frameDepth(field:DepthField,mm:number|undefined,{left,top,size}:{left:number;top:number;size:number}):DepthField{
  const result=calibrated(field,mm);
  if(size===1)return result;
  const {width,height,depth}=result,cropped=new Float32Array(depth.length);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const sx=Math.min(width-1,Math.floor(left*width+(x+.5)*size));
    const sy=Math.min(height-1,Math.floor(top*height+(y+.5)*size));
    cropped[y*width+x]=depth[sy*width+sx];
  }
  return {...result,depth:cropped,camera:{...result.camera,focalRatio:(result.camera?.focalRatio??1.08)/size}};
}
