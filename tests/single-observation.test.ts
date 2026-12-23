import {expect,it} from 'vitest';
import {layersOf,calibrated,FrameSample} from '../src/app/spatial/observation';
import type {GaussianCloud} from '../src/app/spatial/types';
import {readGaussianPly,writeGaussianPly} from '../src/app/spatial/gaussianPly';
it('applies a calibrated focal to a portrait without changing cached camera or depth',()=>{
  const f={width:400,height:600,depth:new Float32Array(1),camera:{source:'lines' as const,confidence:.55,roll:.02,focalRatio:1.5}};
  const manual=calibrated(f,24);
  expect(manual.camera?.focalRatio).toBeCloseTo(24/36,8);
  expect(manual.depth).toBe(f.depth);
  expect(f.camera.focalRatio).toBe(1.5);
  expect(calibrated(f)).toBe(f);
  for(const n of [9,601,NaN,Infinity])expect(()=>calibrated(f,n)).toThrow();
});
it('separates observation, reconstruction and environment without trimming cached geometry',async()=>{
  const scene:GaussianCloud={count:6,sourceCount:6,primaryCount:2,environmentStart:5,
    positions:new Float32Array(18).fill(.24),scales:new Float32Array(18).fill(.1),
    rotations:new Float32Array(24).map((v,i)=>+(i%4===0)),colors:new Float32Array(24).fill(.6),
    parts:{structure:1,hidden:1,terrain:1,support:0,sky:1}};
  expect(layersOf(scene,'all')).toBe(scene);
  for(const [mode,n] of [['observed',2],['geometry',5]] as const){
    const c=layersOf(scene,mode);
    expect(c.count).toBe(n);
    expect(c.parts?.sky).toBe(0);
    expect(c.positions.length).toBe(n*3);
    expect((await readGaussianPly(writeGaussianPly(c))).count).toBe(n);
  }
  expect(scene.count).toBe(6);
  expect(scene.parts?.sky).toBe(1);
});
it('does not turn idle time into missed frames or report fps without samples',()=>{
 const t=new FrameSample();t.render(10);t.end();t.render(6000);
 expect(t.summary()).toEqual({samples:0});
 for(let i=1;i<=6;i++)t.render(6000+i*16);
 expect(t.summary()).toEqual({samples:6,p50Ms:16,p95Ms:16});
 t.reset();expect(t.summary()).toEqual({samples:0});
});
