import {describe,expect,it} from 'vitest';
import {atlasRoute,defaults,frame,effects} from '../src/app/spatial/tuning';
import {presets} from '../src/app/spatial/scenes';
import {filmstrip} from '../src/app/spatial/filmstrip';
import type {TravelLibrary} from '../src/domain';

describe('framing, maps and film negatives',()=>{
  it('keeps all styles editable and the crop inside the photo',()=>{
    expect(Object.keys(effects).sort()).toEqual(presets.map(([id])=>id).sort());
    for(const focus of [-1,0,1]){
      const {left,top,size}=frame({...defaults,focusX:focus,focusY:-focus,crop:.6});
      expect(left+size).toBeLessThanOrEqual(1);
      expect(top+size).toBeLessThanOrEqual(1);
      expect(left+top).toBeCloseTo(.6);
    }
  });
  it('uses confirmed visits only, preserving repeated stops and crossing the date line locally',()=>{
    const library:TravelLibrary={photos:[],places:[179,0,-179].map((lng,i)=>({
      id:String(i),name:'test',coordinate:[lng,i===2?2:0],source:'photo-gps',crs:'WGS84',
      precision:'exact',status:i===1?'candidate':'confirmed'
    })),visits:[0,1,2,0].map((id,i)=>({
      id:'v'+i,placeId:String(id),time:{precision:'unknown',source:'unknown'} as const,photoIds:[],stableIndex:i,createdAt:''
    })).reverse()};
    const points=atlasRoute(library)!;
    expect(points.length).toBe(3);expect(points[0]).toEqual(points[2]);
    expect(points[1][0]).toBeGreaterThan(.89);expect(points[1][1]).toBeCloseTo(.1);
    library.places[2].status='candidate';
    expect(atlasRoute(library)).toBeUndefined();
  });
  it('changes the film curvature and places different photos on adjacent frames without changing the centre',()=>{
    const solid=(c:number)=>({width:1,height:1,data:Uint8ClampedArray.of(c,c,c,255)});
    const depth=Float32Array.of(.6), img=solid(90);
    const a=filmstrip(img,depth,0), b=filmstrip(img,depth,1), c=filmstrip(img,depth,0,[solid(0),solid(255)]);
    expect(a.count).toEqual(b.count);
    expect(a.positions.some((v,i)=>Math.abs(v-b.positions[i])>.08)).toBe(true);
    const changed=[0,0,0];
    for(let i=0;i<c.count;i++)if(Math.abs(c.colors[i*4]-a.colors[i*4])>.03){
      const x=a.positions[i*3];changed[x<-.7?0:x>.7?2:1]++;
    }
    expect(changed[0]).toBeGreaterThan(100);expect(changed[2]).toBeGreaterThan(100);
    expect(changed[1]).toBe(0);
  });
});
