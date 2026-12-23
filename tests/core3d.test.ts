import { describe, expect, it } from 'vitest';
import {
  CORE_VERSION, buildScene, compose, defaults, frame, frameDepth, indexReconstruction,
  presets, reconstruct, writeGaussianPly, type DepthField, type Pixels, type Scene,
} from '../src/core3d';

function landscapeInput(){
  const width=96,height=64,n=width*height;
  const image:Pixels={width,height,data:new Uint8ClampedArray(4*n)};
  const field:DepthField={width,height,depth:new Float32Array(n),camera:{focalRatio:1.08},stats:{quality:'lite'}};
  const detail:Pixels={width:width*2,height:height*2,data:new Uint8ClampedArray(16*n)};
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*width+x,near=x>54&&x<78&&y>16&&y<53,red=near?196:45+30*((x+y)%4);
    field.depth[i]=near?.72:.06+.44*y/height;
    image.data.set([red,near?71:20+2*y,near?35:174,255],4*i);
    for(let row=0;row<2;row++)for(let col=0;col<2;col++){
      const j=4*((2*y+row)*2*width+2*x+col);
      detail.data.set(image.data.subarray(i*4,i*4+4),j);
      detail.data[j]+=9*col;
    }
  }
  return {image,field,detail};
}

const styles:Exclude<Scene,'space'>[]=['island',...presets.map(([scene])=>scene)];
const {image,field,detail}=landscapeInput();
const source=reconstruct(image,field),calibrated=reconstruct(image,frameDepth(field,115,frame(defaults)));
const positions=source.cloud.positions.slice(),colors=source.cloud.colors.slice();
const rotations=source.cloud.rotations.slice(),scales=source.cloud.scales.slice();
// Perturb geometry without modifying photo, relief map, camera or material.
// This distinguishes reusing 3D geometry from just carrying version metadata.
const deeper={...source,cloud:{...source.cloud,positions:positions.map(v=>v*1.04)}};

describe('3D Core 1',()=>{
  it('keeps the spatial source, style counts and inspection layers distinct',()=>{
    expect(styles).toHaveLength(11);
    expect(compose(source,'space')).toBe(source.cloud);
    expect(source.cloud.core).toMatchObject({version:CORE_VERSION,scene:'space',quality:'lite'});
    const front=compose(source,'space',{...defaults,layers:'observed'});
    expect(front.count).toEqual(source.cloud.primaryCount);
    expect(front.core?.inferred).toBe(0);
    expect(source.cloud.core!.inferred).toBeGreaterThan(0);
    expect(()=>indexReconstruction(image,front)).toThrow();
    expect(()=>compose({...source,version:2 as 1},'island')).toThrow(/版本/);
  });

  it.each(styles)('mounts observed and hidden geometry in %s and serializes real vertices',async scene=>{
    const a=compose(source,scene),b=compose(deeper,scene),c=compose(calibrated,scene);
    const info=a.core!;
    expect(info).toMatchObject({version:1,scene,quality:'lite',sourceCount:source.cloud.environmentStart});
    expect(info.observed).toBeGreaterThan(0);
    expect(info.inferred).toBeGreaterThan(0);
    expect(info.observed+info.inferred).toBeLessThanOrEqual(a.count);
    expect(a.count-a.baseCount!).toBe(info.inferred);
    // Measurable movement on the decorated photo itself, before the first
    // inferred point. A separately appended cloud would fail this condition.
    const j=a.positions.subarray(0,a.baseCount!*3).findIndex((z,i)=>i%3===2&&Math.abs(z-b.positions[i])>.001);
    expect(j).toBeGreaterThan(0);
    expect(a.positions.subarray(0,a.baseCount!*3).some((z,i)=>i%3===2&&Math.abs(z-c.positions[i])>.0001)).toBe(true);
    expect(a.positions.subarray(a.baseCount!*3).some((z,k)=>Math.abs(z-b.positions[a.baseCount!*3+k])>.0001)).toBe(true);
    expect(a.scales.every(s=>Number.isFinite(s)&&s>0)).toBe(true);
    let maxError=0;
    for(let i=0;i<a.rotations.length;i+=4){
      const q=a.rotations;
      maxError=Math.max(maxError,Math.abs(1-(q[i]**2+q[i+1]**2+q[i+2]**2+q[i+3]**2)));
    }
    expect(maxError).toBeLessThan(.00001);
    const file=writeGaussianPly(a),header=await file.slice(0,512).text();
    expect(header).toContain(`comment TravelStudioCore 1 ${scene} lite ${info.observed} ${info.inferred} ${info.sourceCount}\n`);
    const start=header.indexOf('end_header\n')+11;
    for(const k of [j,3*(a.count-1)+2]){
      const at=start+56*Math.floor(k/3)+8;
      const value=new DataView(await file.slice(at,at+4).arrayBuffer()).getFloat32(0,true);
      expect(value).toBe(a.positions[k]);
    }
  });

  it('leaves canonical attributes unchanged after adapting eleven objects',()=>{
    const c=source.cloud;
    expect(c.positions.every((v,i)=>v===positions[i])).toBe(true);
    expect(c.colors.every((v,i)=>v===colors[i])).toBe(true);
    expect(c.rotations.every((v,i)=>v===rotations[i])).toBe(true);
    expect(c.scales.every((v,i)=>v===scales[i])).toBe(true);
  });
  it('retains subpixel detail across styling and re-indexes cloned worker data',()=>{
    const fine=reconstruct(image,field,'fine',detail);
    const cached=indexReconstruction(image,structuredClone(fine.cloud));
    expect(cached.quality).toBe('fine');
    expect(fine.cloud.primaryCount!).toBeGreaterThan(fine.cloud.latticeCount!);
    const a=compose(fine,'island'),b=compose(cached,'island');
    expect(a.core!.observed).toBeGreaterThan(a.primaryCount!);
    expect(b.positions.every((v,i)=>v===a.positions[i])).toBe(true);
    expect(b.colors.every((v,i)=>v===a.colors[i])).toBe(true);
    expect(b.core).toEqual(a.core);
  });
  it('registers image and field crops to the same rays and never changes the input camera',()=>{
    const options={...defaults,crop:.5,focusX:1,focusY:-1,focalMM:60};
    const c=buildScene('space',image,field,options),f=frameDepth(field,60,frame(options));
    expect(f.depth[0]).toBe(field.depth[image.width/2]);
    expect(f.depth.at(-1)).toBe(field.depth[image.width*image.height/2-1]);
    expect(c.camera!.fx).toBeCloseTo(f.camera!.focalRatio*image.width);
    expect(field.camera!.focalRatio).toBe(1.08);
    expect(c.colors[0]).toBeCloseTo(image.data[image.width*2]/255);
  });
});
