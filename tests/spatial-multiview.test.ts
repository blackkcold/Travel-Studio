import {it,expect} from 'vitest';
import {readFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {decode} from '../src/app/spatial/decode';
import {fuse,project,parseCapture} from '../src/app/spatial/fusion';
import {polish} from '../src/app/spatial/refine';
import {limited,miniature,cyclorama,surround} from '../src/app/spatial/diorama';
import {complete} from '../src/app/spatial/complete';
import {buildScene} from '../src/app/spatial/buildScene';

it('decodes the shipped orbit and keeps the open model for wide coverage',async()=>{
  const b=await readFile('public/scenes/harbor.tsmv');
  const capture=await decode(new Blob([Uint8Array.from(b)]));
  expect(capture.frames.length).toBe(18);
  expect(limited(capture)).toBe(false);
  const [a]=capture.frames;
  expect(project(a,0,0,0)[0]).toBeCloseTo(a.k[2]);
  const {cloud,verified}=fuse(capture,180000);
  expect(cloud.count).toBeLessThanOrEqual(180000);
  expect(verified).toBeGreaterThan(.85*cloud.count);
},30000);

it('rejects truncated, miscalibrated and over-budget input before rendering',async()=>{
  expect(()=>parseCapture(new ArrayBuffer(2))).toThrow();
  const f={w:32,h:24,pose:[1,0,0,0,0,1,0,0,0,0,1,-1],k:[25,25,15.5,11.5]};
  const bad=(overrides:object)=>{
    const text=Buffer.from(JSON.stringify({format:'TSMV1',voxel:.01,frames:[{...f,...overrides},f]}));
    const size=Buffer.alloc(4);size.writeUInt32LE(text.length);
    return decode(new Blob([Uint8Array.from(gzipSync(Buffer.concat([size,text])))]));
  };
  await expect(bad({})).rejects.toThrow(/不完整/);
  await expect(bad({pose:Array(12).fill(0)})).rejects.toThrow(/姿态/);
  await expect(bad({w:5000})).rejects.toThrow(/参数/);
});
it('fits shared colour and keeps measured splats unchanged when adding a curtain',()=>{
  const f={w:32,h:24,pose:[1,0,0,0,0,1,0,0,0,0,1,-1],k:[25,25,15.5,11.5],rgb:new Uint8Array(32*24*3).fill(160),z:new Float32Array(32*24).fill(1)};
  const input={name:'pair',voxel:.022,frames:[f,{...f,pose:[1,0,0,.04,0,1,0,0,0,0,1,-1]}]};
  const {cloud,verified}=fuse(input,2000);
  expect(verified).toBeGreaterThan(500);
  const fit=polish(cloud,input);
  expect(fit.losses.every(Number.isFinite)).toBe(true);
  expect(fit.cloud.positions).toBe(cloud.positions);
  expect(limited(input)).toBe(true);
  const before=cloud.positions.slice(),back=cyclorama(cloud),box=surround(cloud);
  expect(back.positions.subarray(0,before.length)).toEqual(before);
  expect(cloud.positions).toEqual(before);
  expect(box.count).toBeGreaterThan(cloud.count);
  expect(box.colors.every(Number.isFinite)).toBe(true);
});
it('keeps source colours intact and generates a repeatable solid case',()=>{
  const width=80,height=60,im={width,height,data:new Uint8ClampedArray(width*height*4).fill(255)};
  const field={width,height,depth:Float32Array.from({length:width*height},(_,i)=>i%width<40?.9:.05)};
  const base=buildScene('space',im,field),c=complete(base,im,field);
  expect(c.count).toBeGreaterThan(base.count);
  expect(c.colors.subarray(0,base.colors.length)).toEqual(base.colors);
  const box=miniature(im,field.depth,undefined);
  expect(box.count).toBeGreaterThan(width*height);
  expect(box.positions.every(Number.isFinite)).toBe(true);
  expect(box.colors.every(Number.isFinite)).toBe(true);
  const again=miniature(im,field.depth,undefined);
  expect(box.colors.every((x,i)=>x===again.colors[i])).toBe(true);
});
