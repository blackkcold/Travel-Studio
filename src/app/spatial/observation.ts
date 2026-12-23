import type { GaussianCloud } from './types';
import type { DepthField } from '../../storage';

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
  return {...cloud,count:n,sourceCount:n,environmentStart:n,baseCount:Math.min(n,cloud.baseCount??cloud.primaryCount),
    parts,positions:cloud.positions.subarray(0,n*3),scales:cloud.scales.subarray(0,n*3),
    colors:cloud.colors.subarray(0,n*4),rotations:cloud.rotations.subarray(0,n*4),uv:cloud.uv?.subarray(0,n*2)};
}

export class FrameSample {
  private last?:number;
  private sample:number[]=[];
  reset(){this.sample=[];this.last=undefined;}
  end(){this.last=undefined;}
  render(time:number){
    if(this.last!==undefined&&time>this.last){
      this.sample.push(time-this.last);
      if(this.sample.length>300)this.sample.shift();
    }
    this.last=time;
  }
  summary(){
    const times=this.sample.slice().sort((a,b)=>a-b),n=times.length;
    if(n<5)return {samples:n};
    const p=(q:number)=>Number(times[Math.ceil(q*n)-1].toFixed(2));
    return {samples:n,p50Ms:p(.5),p95Ms:p(.95)};
  }
}
