import { describe,expect,it } from 'vitest';
import { centerMomentCrop,momentCover,momentLayout,momentSeam } from '../src/composition';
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
