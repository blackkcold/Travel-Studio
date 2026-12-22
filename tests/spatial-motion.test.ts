import { describe, expect, it } from 'vitest';
import { limits, pose } from '../src/app/spatial/motion';
import { buildScene } from '../src/app/spatial/buildScene';
import { presets } from '../src/app/spatial/scenes';
const width=61,height=43;
const image={width,height,data:Uint8ClampedArray.from({length:width*height*4},(_,i)=>i%4===3?255:i%233)};
const field={width,height,depth:Float32Array.from({length:width*height},(_,i)=>i/(width*height))};

describe('scene geometry and stable viewing',()=>{
  it('has ten separate builders with finite depth and positive scale',()=>{
    const ids=new Set(presets.map(([id])=>id));
    expect(ids.size).toBe(10);
    const hashes=new Set<string>();
    for(const id of ids){
      const model=buildScene(id,image,field);
      expect(model.count).toBeGreaterThan(10000);
      expect(model.positions.length).toBe(3*model.count);
      expect(model.scales.every(x=>x>0&&Number.isFinite(x))).toBe(true);
      expect(model.positions.every(Number.isFinite)).toBe(true);
      expect(model.relief).toBe(true);
      hashes.add(model.positions.slice(0,30).join(','));
    }
    expect(hashes.size).toBe(10);
  });
  it('keeps the horizon and zoom fixed for the entire clip and decreases motion at close zoom',()=>{
    for(const id of ['space','island'] as const){
      const cloud=buildScene(id,image,field),x=limits(cloud)[0],v={yaw:0,pitch:.018,zoom:1};
      expect(cloud.primaryCount).toBeGreaterThan(0);
      if(id==='island')expect(cloud.uv?.length).toEqual(cloud.primaryCount!*2);
      for(let i=0;i<=144;i++){
        const t=i/144;
        expect(pose(v,cloud,'still',t)).toBe(v);
        for(const mode of ['gentle','wide'] as const){
          const a=pose(v,cloud,mode,t);
          expect(a.pitch).toBe(v.pitch);
          expect(a.zoom).toBe(v.zoom);
          expect(Math.abs(a.yaw)).toBeLessThanOrEqual(.52*x);
          expect(pose({...v,zoom:2},cloud,mode,t).yaw).toBeCloseTo(a.yaw*.5);
        }
      }
      expect(pose(v,cloud,'gentle',.25).yaw).toBeCloseTo(.23*x);
      expect(pose(v,cloud,'gentle',1).yaw).toBeCloseTo(0);
    }
  });
});
