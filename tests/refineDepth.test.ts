import { afterEach, describe, expect, it, vi } from 'vitest';
import { estimateCamera, fuseDepth, selectRegions, type Field } from '../src/app/spatial/refineDepth';
import { createEmptyProject, validateProject } from '../src/domain';
import { importPhoto } from '../src/photo';
import { createMemoryStore } from '../src/storage';

const field = (width:number, height:number, fn:(x:number, y:number)=>number):Field => ({
  width,height,depth: Float32Array.from({length:width*height},(_,i)=>fn(i%width,Math.floor(i/width)))
});
function rgba({depth}:Field) {
  return Uint8ClampedArray.from({length:4*depth.length},(_,i)=>i%4===3 ? 255 : (1-depth[i>>2])*255);
}

describe('automatic single-photo refinement',()=>{
  it.each([[180,126],[126,180],[192,35]])('selects prominent silhouettes in %i x %i, clips to the bitmap and avoids duplicates',(w,h)=>{
    const cx=Math.floor(w*.72), cy=Math.floor(h*.4);
    const b=field(w,h,(x,y)=>Math.abs(x-cx)<=3 && Math.abs(y-cy)<=h*.15 ? .81 : .1);
    const r=selectRegions(b,rgba(b),w*5,h*5,6);
    expect(r).toHaveLength(1);
    const {x,y,width,height}=r[0];
    expect(x>=0 && y>=0 && x+width<=w*5 && y+height<=h*5).toBe(true);
    expect(x<cx*5 && cx*5<x+width && y<cy*5 && cy*5<y+height).toBe(true);
    expect(selectRegions(b,rgba(b),w*5,h*5,1)).toEqual(r);
  });
  it('keeps a no-detail or undersized image on the single-pass path',()=>{
    const b=field(100,60,()=>.2);
    expect(selectRegions(b,rgba(b),400,240,4)).toEqual([]);
    expect(selectRegions(b,rgba(b),100,60,4)).toEqual([]);
    expect(fuseDepth(b,[],400,240).depth).toBe(b.depth);
    expect(()=>selectRegions(b,new Uint8ClampedArray(5),400,240,4)).toThrow();
  });
  it('aligns independent relative scales, preserves an occluder and rejects a rogue patch',()=>{
    const b=field(96,72,(x)=>x<48 ? .2 : .75);
    const old=b.depth.slice();
    const region={x:48,y:24,width:96,height:96};
    const tile=field(96,96,(x,y)=>x>60 && y>64 && y<72 ? 0 : x<48 ? .05 : .95);
    const f=fuseDepth(b,[{region,field:tile}],192,144);
    expect(f.accepted).toBe(1);
    expect(f.width).toBe(192);expect(f.height).toBe(144);
    expect(b.depth).toEqual(old);
    const at=(x:number,y:number)=>f.depth[y*f.width+x];
    expect(at(95,64)).toBeCloseTo(.2,2);
    expect(at(96,64)).toBeCloseTo(.75,2);
    expect(at(122,92)).toBeGreaterThan(.74);
    expect(at(17,80)).toBeCloseTo(.2);
    expect(at(185,80)).toBeCloseTo(.75);
  });
  it('blends overlapping crops independently of input order and respects shared calibration',()=>{
    const b=field(96,72,x=>.1+.8*(x+.5)/96);
    const tiles=[0,32].map(x=>({
      region:{x,y:16,width:128,height:112},
      field:field(128,112,(i,j)=>(i+.5)/128 + .002*Math.sin((x+j)*.6))
    }));
    const f=fuseDepth(b,tiles,192,144),g=fuseDepth(b,tiles.reverse(),192,144);
    expect(f.accepted).toBe(2);
    expect(f.depth.every((v,i)=>Math.abs(v-g.depth[i])<.00001)).toBe(true);
    expect(f.depth.every((v,i)=>Math.abs(v-(.1+.8*(i%192+.5)/192))<.004)).toBe(true);
  });
  it('discards flipped, unanchored, malformed and off-image local results',()=>{
    const b=field(80,60,x=>x/80);
    const region={x:20,y:20,width:80,height:80};
    const f=fuseDepth(b,[
      {region,field:field(80,80,x=>1-x/80)},
      {region,field:field(80,80,()=>.3)},
      {region,field:field(80,80,x=>x ? x/80 : NaN)},
      {region:{...region,x:-4},field:field(80,80,x=>x/80)},
      {region,field:field(80,40,x=>x/80)}
    ],160,120);
    expect(f.accepted).toBe(0);
    expect(f.depth).toBe(b.depth);
  });
});

describe('single-image intrinsics',()=>{
  it('supports sensor-equivalent focal length across image orientations',()=>{
    for (const [w,h] of [[180,120],[120,180]]) {
      const b=field(w,h,()=>0);
      const a=estimateCamera(b,rgba(b),72);
      expect(a.source).toBe('exif');
      expect(a.focalRatio).toBeCloseTo(2,5);
      for(const f of [0,NaN,Infinity,65535,undefined])
        expect(estimateCamera(b,rgba(b),f)).toMatchObject({focalRatio:1.08,source:'fallback',confidence:0});
    }
  });
  it('finds two orthogonal vanishing directions and ignores a lone parallel family',()=>{
    const w=400,h=300;
    const converging=field(w,h,(x,y)=>+[-95,-50,28,87].some(b=>Math.abs(
      y+.5-h/2-b*(1-Math.abs(x+.5-w/2)/(w*.65)))<2));
    const camera=estimateCamera(converging,rgba(converging));
    expect(camera.source).toBe('lines');
    expect(camera.focalRatio).toBeCloseTo(.65,1);
    expect(camera.roll).toBeCloseTo(0,1);
    const parallels=field(w,h,(_,y)=>+(y%25<5));
    expect(estimateCamera(parallels,rgba(parallels)).source).toBe('fallback');
  });
});

afterEach(()=>vi.unstubAllGlobals());
it.each([50,0,65535])('reads the actual EXIF tag 0xA405, value %i, and keeps legacy projects valid',async(focal)=>{
  vi.stubGlobal('FileReader',class {
    result?:ArrayBuffer;
    onloadend?:()=>void;
    async readAsArrayBuffer(blob:Blob){this.result=await blob.arrayBuffer();this.onloadend?.();}
  });
  // APP1 with a TIFF EXIF pointer and a single SHORT tag. Proxies are pre-cached
  // to test the real import/metadata path without needing a DOM JPEG decoder.
  const jpeg = new Uint8Array([255,216,255,225,0,52,69,120,105,102,0,0,73,73,42,0,8,0,0,0,1,0,
    105,135,4,0,1,0,0,0,26,0,0,0,0,0,0,0,1,0,5,164,3,0,1,0,0,0,focal&255,focal>>8,0,0,0,0,0,0,
    255,192,0,11,8,2,88,3,32,1,1,17,0,255,217]);
  const file=new File([jpeg],'scene.jpg',{type:'image/jpeg'}),{assets}=createMemoryStore();
  const source=await assets.putAsset(file,{kind:'original',license:'user-owned'});
  for(const kind of ['thumbnail','proxy'] as const)
    await assets.putAsset(new Blob([kind],{type:'image/webp'}),{kind,sourceAssetId:source.id});
  const result=await importPhoto(file,assets);
  expect(result.photo.exif?.FocalLengthIn35mmFormat).toBe(focal===50 ? 50 : undefined);
  expect(result.warnings).toEqual([]);
  const project=createEmptyProject();
  project.library.photos=[result.photo]; project.assets=result.assets;
  expect(validateProject(project).valid).toBe(true);
  delete project.library.photos[0].exif;
  expect(validateProject(project).valid).toBe(true);
});
