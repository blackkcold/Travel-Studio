import { describe,expect,it } from 'vitest';
import { centerMomentCrop,momentCover,momentLayout,momentSeam,sequenceLayout,wrapMomentCredits } from '../src/composition';
describe('same-place diptych geometry',()=>{
 it('composes each format natively and keeps photo and map separate',()=>{
  const a=momentLayout('portrait'),b=momentLayout('landscape');
  expect([a.w,a.h,b.w,b.h]).toEqual([1080,1920,1920,1080]);
  expect(a.folio.y).toBeGreaterThan(a.photo.y+a.photo.h);
  expect(b.folio.x).toBeGreaterThan(b.photo.x+b.photo.w);
 });
 it('keeps full-bleed coverage even when cropping at limits',()=>{
  const b=momentLayout('portrait').photo;
  for(const [width,height] of [[500,1000],[1800,600],[952,1120]]){
   for(const x of [-1,1])for(const y of [-1,1]){
    const d=momentCover({width,height},b,{x,y,zoom:2.5});
    expect(d.x).toBeLessThanOrEqual(b.x);
    expect(d.y).toBeLessThanOrEqual(b.y);
    expect(d.x+d.w+.0001).toBeGreaterThanOrEqual(b.x+b.w);
    expect(d.y+d.h+.0001).toBeGreaterThanOrEqual(b.y+b.h);
   }
  }
  expect(()=>momentCover({width:0,height:100},b,centerMomentCrop())).toThrow();
 });
 it('uses the actual left and right edge at 0 and 100 per cent',()=>{
  const b=momentLayout('landscape').photo;
  expect(momentSeam(b,-20)).toBe(b.x);
  expect(momentSeam(b,130)).toBe(b.x+b.w);
  expect(momentSeam(b,50)).toBe(b.x+b.w/2);
 });
});

describe('two-shot sequence',()=>{
 for(const shape of ['landscape','portrait'] as const)for(const map of [false,true]){
  it(shape+' with map='+map+' keeps panels ordered and endpoints uncropped by neighboring panels',()=>{
   const {w,h,split}=momentLayout(shape);
   const start=sequenceLayout(shape,0,map),end=sequenceLayout(shape,100,map);
   expect(start.shots[0]).toEqual({x:0,y:0,w,h});expect(end.shots[1]).toEqual({x:0,y:0,w,h});
   for(let n=0;n<=100;n++){
    const {shots:[a,b],map:m}=sequenceLayout(shape,n,map);
    expect(a.x+a.w).toBeLessThanOrEqual(split?m.x:w);
    expect(a.y+a.h).toBeLessThanOrEqual(split?h:m.y);
    expect(m.x+m.w).toBeLessThanOrEqual(split?b.x:w);
    expect(m.y+m.h).toBeLessThanOrEqual(split?h:b.y);
    expect([b.x+b.w,b.y+b.h]).toEqual([w,h]);
    if(!map)expect(m.w*m.h).toBe(0);
   }
   expect(sequenceLayout(shape,45,map)).toEqual(sequenceLayout(shape,56,map));
  });
 }
});

describe('moment source attribution',()=>{
 it('wraps measured words and URLs without dropping characters',()=>{
  const text='地图参考 · OpenFreeMap · https://www.openstreetmap.org/copyright';
  const lines=wrapMomentCredits(text,17,value=>Array.from(value).length);
  expect(lines.every(line=>Array.from(line).length<=17)).toBe(true);
  expect(lines.join('').replace(/\s/g,'')).toBe(text.replace(/\s/g,''));
 });
});
