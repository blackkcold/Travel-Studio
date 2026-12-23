import { describe,expect,it,vi } from 'vitest';
import { additionalPasses, combinePasses, consistent, reconstructDepth } from '../src/app/spatial/depthFusion';
import {depthShape,type DepthPass} from '../src/app/spatial/depthPixels';

const ramp=(width:number,height:number,reverse=false)=>({width,height,
  depth:Float32Array.from({length:width*height},(_,i)=>{
    const x=(i%width+.5)/width;
    return reverse?1-x:x;
  })});
const estimate=(width=32,height=24,reverse=false)=>({
  field:ramp(width,height,reverse),
  rgba:Uint8ClampedArray.from({length:4*width*height},(_,i)=>i%4===3?255:i%251),
});

describe('single-image calibrated ensemble',()=>{
  it('shares the effective crop but keeps padded tensor dimensions independent',()=>{
    expect(depthShape(2048,1365)).toEqual({width:518,height:345,stride:518,rows:350});
    expect(depthShape(2048,1365,'square518')).toEqual({width:518,height:345,stride:518,rows:518});
    expect(depthShape(1365,2048,'dynamic742')).toEqual({width:495,height:742,stride:504,rows:742});
    expect(()=>depthShape(Infinity,16)).toThrow();
  });
  it('avoids duplicate square graphs and caps phones and tiny photos',()=>{
    const extra=(width:number,height:number,memoryGiB?:number)=>additionalPasses({width,height,memoryGiB,quality:'fine'}).passes;
    expect(extra(2048,1365,8)).toEqual(['square518','dynamic742']);
    expect(extra(2048,1365,2)).toEqual(['square518']);
    expect(extra(2048,2048,8)).toEqual(['dynamic742']);
    expect(extra(2048,2048,4)).toEqual([]);
    expect(extra(360,240,8)).toEqual([]);
    expect(extra(3600,400,8)).toEqual(['dynamic742']);
    expect(additionalPasses({width:2048,height:1365,quality:'normal'}).passes).toEqual([]);
  });
  it('matches the shared pixel centre grid and never changes the original field',()=>{
    const a=ramp(6,4),b=ramp(12,8),c=ramp(18,12);
    expect(consistent(a,b)).toBe(true);
    expect(consistent(a,ramp(12,8,true))).toBe(false);
    expect(consistent(a,{...b,depth:b.depth.fill(NaN)})).toBe(false);
    b.depth.fill(.5);c.depth.fill(.625);
    const copy=a.depth.slice();
    const out=combinePasses(a,[b,c]);
    expect(out.depth).toEqual(copy.map(x=>(x+.5+.625)/3));
    expect(a.depth).toEqual(copy);
    expect(combinePasses(a,[])).toBe(a);
  });
  it('shares local predictions between three independent whole-frame estimates',async()=>{
    const infer=vi.fn(async(_r:unknown,pass:DepthPass,part:string)=>
      pass==='dynamic742'?estimate(48,36):part==='full'?estimate():estimate(32,32));
    const preview=vi.fn();
    const result=await reconstructDepth({width:1400,height:1050,quality:'fine',memoryGiB:8,infer,preview});
    expect(preview).toHaveBeenCalledOnce();
    expect(result.passes).toEqual(['dynamic518','square518','dynamic742']);
    expect(result.acceptedByPass.length).toBe(3);
    expect(result.requested).toBeGreaterThan(0);
    expect(infer).toHaveBeenCalledTimes(3+result.requested);
    expect(result.depth.every(d=>d>=0&&d<=1)).toBe(true);
  });
  it('keeps the baseline after a bad crop, reversed secondary field and high-resolution error',async()=>{
    const warn=vi.fn();
    const result=await reconstructDepth({width:800,height:600,quality:'fine',memoryGiB:8,warn,
      async infer(_r,pass,part){
        if(part==='tile'||pass==='dynamic742')throw new Error('model output missing');
        return estimate(32,24,pass==='square518');
      }});
    expect(result.passes).toEqual(['dynamic518']);
    expect(result.depth).toEqual(ramp(32,24).depth);
    expect(warn).toHaveBeenCalledTimes(3);
  });
});
