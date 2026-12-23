import {depthShape, type DepthPass} from './depthPixels';
import {
  estimateCamera, fuseDepth, sample, selectRegions,
  type CameraEstimate, type DetailTile, type Field, type Region,
} from './refineDepth';

import type { Quality } from './types';
export type DepthPrediction = {field:Field;rgba:Uint8ClampedArray};
export type DepthOperation = {
  width:number;
  height:number;
  quality:Quality;
  memoryGiB?:number;
  focal?:number;
  infer(region:Region, pass:DepthPass, part:'full'|'tile'):Promise<DepthPrediction>;
  preview?(base:Field & {camera:CameraEstimate}, count:number):void;
  progress?(text:string):void;
  warn?(reason:string):void;
};

export function additionalPasses({width,height,quality,memoryGiB}:Pick<DepthOperation,'width'|'height'|'quality'|'memoryGiB'>) {
  const passes:DepthPass[]=[];
  if(quality!=='fine'||Math.max(width,height)<=518)return {passes};
  const primary=depthShape(width,height);
  // Nearly square images already have exactly the same padding. For very
  // narrow panoramas the duplicated border would occupy most of the graph.
  const short=Math.min(primary.stride,primary.rows);
  if(short<518&&short>=196)passes.push('square518');
  const large=depthShape(width,height,'dynamic742');
  const ram=memoryGiB??4;
  // Attention scales quadratically in patch count. Device memory is an
  // approximate browser hint, not a measurement of available memory.
  if(ram<=2||(ram<=4&&large.stride*large.rows>450_000)){
    return {passes,warning:'已按内存预算跳过 742 像素全图'};
  }
  passes.push('dynamic742');
  return {passes};
}

function project(field:Field,index:number,w:number,h:number){
  if(field.width===w&&field.height===h)return field.depth[index];
  return sample(field,((index%w)+.5)*field.width/w-.5,(Math.floor(index/w)+.5)*field.height/h-.5);
}

// Guard against mismatched or reversed output from a second runtime.
// Use sampled shape agreement, without fitting to any external depth map.
export function consistent(base:Field,other:Field){
  const {width:w,height:h,depth:a}=base;
  if(other.depth.length!==other.width*other.height||!other.depth.length||
      !other.depth.every(x=>x>=0&&x<=1))return false;
  const step=Math.max(1,Math.floor(a.length/8192));
  let n=0,x=0,y=0,xx=0,yy=0,xy=0;
  for(let i=0;i<a.length;i+=step){
    const u=a[i],v=project(other,i,w,h);
    n++;x+=u;y+=v;xx+=u*u;yy+=v*v;xy+=u*v;
  }
  const variance=(xx*n-x*x)*(yy*n-y*y);
  return variance>0&&xy*n-x*y>.35*Math.sqrt(variance);
}

/** Each pass uses its own robust transform for the exact same crop array.
 * All predictions use the same percentile normalisation. Average only
 * after reprojecting every pass into the baseline pixel-centre grid. */
export function combinePasses(base:Field,others:Field[]):Field {
  if(!others.length)return base;
  const {width,height}=base;
  const depth=new Float32Array(base.depth.length);
  for(let i=0;i<depth.length;i++){
    let sum=base.depth[i];
    for(const f of others)sum+=project(f,i,width,height);
    depth[i]=sum/(1+others.length);
  }
  return {width,height,depth};
}

/** Shared by the normal worker and the offline single-file app. No second
 * photo, worker pool or second copy of the original bitmap is required. */
export async function reconstructDepth(op:DepthOperation){
  const {width,height,quality,infer}=op;
  const full={x:0,y:0,width,height};
  const {field:base,rgba}=await infer(full,'dynamic518','full');
  const camera=estimateCamera(base,rgba,op.focal);
  const plan=additionalPasses(op);
  if(plan.warning)op.warn?.(plan.warning);
  const limit=quality==='lite'?1:quality==='fine'&&Math.max(width,height)>1036?6:3;
  const regions=selectRegions(base,rgba,width,height,limit);
  op.preview?.({...base,camera},regions.length+plan.passes.length);
  const tiles:DetailTile[]=[];
  for(const [idx,region] of regions.entries()){
    op.progress?.('正在精修局部 · '+(idx+1)+' / '+regions.length);
    try{tiles.push({region,field:(await infer(region,'dynamic518','tile')).field})}
    catch{op.warn?.('部分局部区域无法估深，保留已有结果');break}
  }
  const reference=fuseDepth(base,tiles,width,height);
  const passes:DepthPass[]=['dynamic518'],acceptedByPass=[reference.accepted];
  const extra:Field[]=[];
  for(const pass of plan.passes){
    op.progress?.(pass==='square518'?'正在复核边界深度':'正在计算高分辨率深度');
    try{
      const {field}=await infer(full,pass,'full');
      if(!consistent(base,field)){op.warn?.('全图远近关系不一致，跳过 '+pass);continue}
      const refined=fuseDepth(field,tiles,width,height);
      extra.push(refined);
      acceptedByPass.push(refined.accepted);
      passes.push(pass);
    }catch{op.warn?.('此设备未能完成 '+pass+'，已保留其余深度')}
  }
  return {...combinePasses(reference,extra),camera,passes,acceptedByPass,
    accepted:reference.accepted,requested:regions.length,input:base.width+' × '+base.height};
}
