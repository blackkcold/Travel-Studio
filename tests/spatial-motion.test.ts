import { describe, expect, it } from 'vitest';
import { dragView, limits, orbitView, pose } from '../src/app/spatial/motion';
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

describe('pointer-driven orbit', () => {
  const start = { yaw: 0, pitch: 0, zoom: 1 };
  it('moves a near point with the pointer on both axes', () => {
    const {yaw,pitch} = dragView(start,60,40,1000,600);
    // Renderer has a +Z optical axis, downward screen Y, and near points at Z < pivot.
    const x = -Math.sin(yaw), y = Math.cos(yaw)*Math.sin(pitch);
    expect(x).toBeGreaterThan(0);
    expect(y).toBeGreaterThan(0);
    expect(orbitView(start,-.2,-.1)).toMatchObject({yaw:.2,pitch:-.1});
  });
  it('keeps equal drag sensitivity on both axes in portrait, landscape and at close zoom', () => {
    for(const zoom of [.7, 1, 2.6]){
      const a = dragView({...start,zoom},100,100,1440,800);
      const b = dragView({...start,zoom},100,100,800,1440);
      expect(a).toEqual(b);
      expect(a.yaw).toBeCloseTo(-Math.PI/8);
      expect(a.pitch).toBeCloseTo(Math.PI/8);
      expect(a.zoom).toBe(zoom);
    }
    expect(dragView(start,30,70,0,0)).toEqual(start);
  });
  it('tracks repeated turns, reverse motion, and immediate reversal at either vertical pole', () => {
    let view=start;
    for(let i=0;i<40;i++)view=dragView(view,200,0,1000,800);
    expect(view.yaw).toBeCloseTo(-10*Math.PI);
    for(let i=0;i<40;i++)view=dragView(view,-200,0,1000,800);
    expect(view.yaw).toBeCloseTo(0);
    for(const sign of [-1,1]){
      const pole=dragView(view,0,sign*1200,1000,800);
      expect(sign*pole.pitch).toBeGreaterThan(1.56);
      expect(sign*pole.pitch).toBeLessThan(Math.PI/2);
      const reversed=dragView(pole,0,-sign,1000,800);
      expect(sign*reversed.pitch).toBeLessThan(sign*pole.pitch);
    }
  });
  it('keeps a small optional camera sweep relative to an oblique user-selected angle', () => {
    const back={yaw:Math.PI*3,pitch:.38,zoom:2};
    const motion=pose(back,undefined,'gentle',.25);
    expect(motion.yaw-back.yaw).toBeCloseTo(.23*limits()[0]/2);
    expect(motion.pitch).toBe(back.pitch);
    expect(pose(back,undefined,'gentle',1).yaw).toBeCloseTo(back.yaw);
    expect(pose(back,undefined,'still',.6)).toBe(back);
  });
});
