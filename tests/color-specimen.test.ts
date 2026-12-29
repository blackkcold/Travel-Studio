import {describe,expect,it} from 'vitest';
import {containRect,extractSpecimen,hexColor,sampleColor,specimenSize} from '../src/composition';
function pixels(width:number,height:number,fn:(x:number,y:number)=>number[]){
  const data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)data.set(fn(x,y),(y*width+x)*4);
  return {data,width,height};
}
describe('photograph colour specimen',()=>{
  it('chooses stable distinct observed colors and returns normalized source coordinates',()=>{
    const image=pixels(60,20,(x)=>x<20?[200,30,10,255]:x<40?[20,160,50,255]:[20,40,210,255]);
    const first=extractSpecimen(image);
    expect(first).toEqual(extractSpecimen(image));
    expect(first.map(s=>hexColor(s.rgb)).sort()).toEqual(['#1428D2','#14A032','#C81E0A']);
    for(const s of first)expect(sampleColor(image,s.x,s.y)).toEqual(s);
  });
  it('rejects transparent and invalid samples and does not invent missing colors',()=>{
    const transparent=pixels(8,8,()=>[127,0,0,0]);
    expect(extractSpecimen(transparent)).toEqual([]);
    expect(sampleColor(transparent,.5,.5)).toBeUndefined();
    const mono=pixels(8,8,()=>[80,90,100,255]);
    expect(extractSpecimen(mono)).toHaveLength(1);
    expect(sampleColor(mono,-1,0)).toBeUndefined();
    expect(sampleColor(mono,NaN,0)).toBeUndefined();
  });
  it('keeps the original entire image in either native artboard',()=>{
    expect(containRect(400,200,10,20,400,400)).toEqual({x:10,y:120,width:400,height:200});
    expect(containRect(200,400,10,20,400,400)).toEqual({x:110,y:20,width:200,height:400});
    expect(specimenSize('portrait')).toEqual({width:1800,height:2250});
    expect(specimenSize('landscape')).toEqual({width:2400,height:1500});
  });
});
