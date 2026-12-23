import {describe,expect,it} from 'vitest';
import {landscape} from '../src/app/spatial/landscape';
import type {GaussianCloud} from '../src/app/spatial/types';

// Controlled geometry-only fixtures. RGB and a noisy disparity map are generated
// from known depths; these tests do not score a learned monocular estimator.
const sizes = [[120,80],[84,120],[154,68]] as const;
const materials = ['clear','mist','alpha'] as const;
const views = ['centre','translated','cropped','edge'] as const;
const clip = (v:number)=>Math.min(1,Math.max(0,v));
type View = typeof views[number];
type Material = typeof materials[number];

function fixture(width:number,height:number,view:View,material:Material) {
  const count=width*height, data = new Uint8ClampedArray(4*count);
  const truth = new Float32Array(count), depth = new Float32Array(count);
  const sky=new Uint8Array(count),subject=new Uint8Array(count);
  const centre = view==='edge'?.98 : view==='translated'?.27 : .62;
  for (let y=0;y<height;y++) for(let x=0;x<width;x++){
    const i=y*width+x, xx=(x+.5)/width, yy=(y+.5)/height;
    // Vary the framing, clipping the spire at the top or the building at the side.
    const u=(xx-centre)*(view==='cropped'?.82:1), v=yy+(view==='cropped'?.12:0);
    const ridge=.47-.105*Math.exp(-((xx-.35)**2)/.024)+.015*Math.sin(18*xx);
    const alpha=material!=='alpha'?255 : (xx<.045 || (xx>.8 && yy>.85)) ? 0 : (xx<.07?110:255);
    const surface=v>ridge,city=v>.55,tree=v>.73+.045*Math.sin(24*xx);
    const thin=v>=.08 && v<.27 && Math.abs(u)<.014;
    const body=v>=.27 && v<.67 && Math.abs(u)<((v-.27)%.14<.045?.126:.075);
    const noise=Math.sin(37*x+71*y)*Math.sin(x+y*8);
    const z=(thin||body)?2.73+u*.20 : tree?2.38+.04*noise : city?3.34+.03*Math.cos(20*xx) :
      surface?3.51-.12*(v-ridge) : 3.6;
    truth[i]=z;
    subject[i]=+(alpha!==0 && (thin||body));
    sky[i]=+(alpha!==0 && !surface && !thin && !body);
    // Normalized inverse Z with known endpoints, independent of the implementation.
    depth[i]=clip((1/z-1/3.6)/(1/2.2-1/3.6)+noise*.003);
    const grey=material==='mist'?206:123;
    const rgb=thin?[40,34,27] : body?[156,31,19] : tree?[80,105+noise*61,35] :
      city?[133,141+noise*60,126] : surface?[grey,grey,grey+4]:[214,220,231];
    data.set([...rgb,alpha],4*i);
  }
  return {im:{width,height,data},field:{width,height,depth},truth,subject,sky};
}

function assertCloud(c:GaussianCloud) {
  expect(c.count).toBe(c.colors.length/4);
  expect(c.positions.length).toBe(c.count*3);
  expect(c.positions.every(Number.isFinite)).toBe(true);
  expect(c.scales.every(s=>s>0 && Number.isFinite(s))).toBe(true);
  expect(c.rotations.every(Number.isFinite)).toBe(true);
  expect(c.colors.every(v=>v>=0 && v<=1)).toBe(true);
  expect(c.primaryCount! + Object.values(c.parts!).reduce((a,b)=>a+b,0)).toBe(c.count);
  expect(c.environmentStart).toBe(c.count-c.parts!.sky);
}

function evaluate(f:ReturnType<typeof fixture>,c:GaussianCloud) {
  const {im,truth,subject,sky}=f,{fx,fy,cx,cy}=c.camera!;
  const observed=new Float32Array(truth.length);
  let residual=0;
  for(let j=0;j<c.primaryCount!;j++){
    const z=c.positions[3*j+2],x=fx*c.positions[3*j]/z+cx-.5,y=fy*c.positions[3*j+1]/z+cy-.5;
    residual=Math.max(residual,Math.abs(x-Math.round(x)),Math.abs(y-Math.round(y)));
    const pixel=Math.round(y)*im.width+Math.round(x);
    if (pixel<0 || pixel>=truth.length || observed[pixel] || !im.data[pixel*4+3])
      throw Error('Projected primary outside the source mask, or duplicated');
    observed[pixel]=z;
  }
  let skyI=0,skyU=0,objI=0,objU=0,absRel=0,n=0;
  for(let i=0;i<observed.length;i++){
    if(!im.data[i*4+3])continue;
    const missing=observed[i]===0;
    if(sky[i]&&missing)skyI++;
    if(sky[i]||missing)skyU++;
    // The generated subject is isolated in Z between background and foliage.
    const plausible=observed[i]>2.5 && observed[i]<3.11;
    if(subject[i]&&plausible)objI++;
    if(subject[i]||plausible)objU++;
    if(!missing&&!sky[i]){absRel+=Math.abs(observed[i]-truth[i])/truth[i];n++;}
  }
  return {skyIou:skyI/skyU,subjectIou:objI/objU,absRel:absRel/n,residual};
}

describe('landscape geometry regression',()=>{
  it('compares 36 independent RGB-D fixtures with known visible Z, sky and foreground masks',()=>{
    const results=[];
    for(const [w,h] of sizes)for(const material of materials)for(const view of views){
      const f=fixture(w,h,view,material);
      const c=landscape(f.im,f.field,'lite');
      assertCloud(c);
      const score=evaluate(f,c);
      results.push({w,h,view,material,...score,structure:c.parts!.structure,terrain:c.parts!.terrain});
    }
    expect(results).toHaveLength(36);
    if(process.env.TRAVEL_GEOMETRY_METRICS){
      for(const key of ['skyIou','subjectIou','absRel','residual','structure','terrain'] as const){
        const values=results.map(r=>r[key]);
        console.log(key, {mean:values.reduce((x,y)=>x+y,0)/values.length,min:Math.min(...values),max:Math.max(...values)});
      }
      console.log('No structure',results.filter(r=>!r.structure).length);
      console.log('Lowest sky IoU',results.slice().sort((a,b)=>a.skyIou-b.skyIou)[0]);
      console.log('Largest visible depth error',results.slice().sort((a,b)=>b.absRel-a.absRel)[0]);
    }
    for (const r of results){
      expect(r.skyIou).toBeGreaterThan(.98);
      expect(r.subjectIou).toBeGreaterThan(.92);
      expect(r.absRel).toBeLessThan(.04);
      expect(r.residual).toBeLessThan(.0001);
      expect(r.terrain).toBeGreaterThan(0);
      if(r.view!=='edge') expect(r.structure).toBeGreaterThan(0);
    }
  });

  it('repeats inferred geometry deterministically without modifying input',()=>{
    const f=fixture(120,80,'centre','alpha');
    const rgb=f.im.data.slice(), depth=f.field.depth.slice();
    const a=landscape(f.im,f.field,'normal'),b=landscape(f.im,f.field,'normal');
    expect(a.parts).toEqual(b.parts);
    expect(a.positions.every((v,i)=>v===b.positions[i])).toBe(true);
    expect(a.colors.every((v,i)=>v===b.colors[i])).toBe(true);
    expect(depth.every((v,i)=>v===f.field.depth[i])).toBe(true);
    expect(rgb.every((v,i)=>v===f.im.data[i])).toBe(true);
  });

  it('keeps the measured front geometry stable between point budgets',()=>{
    const f=fixture(416,280,'translated','clear');
    const a=landscape(f.im,f.field,'lite');
    for (const quality of ['normal','fine'] as const){
      const b=landscape(f.im,f.field,quality);
      expect(b.primaryCount).toBe(a.primaryCount);
      const p=a.primaryCount!;
      expect(a.positions.subarray(0,p*3).every((v,i)=>v===b.positions[i])).toBe(true);
      expect(a.colors.subarray(0,p*4).every((v,i)=>v===b.colors[i])).toBe(true);
      expect(b.count).toBeLessThanOrEqual(quality==='fine'?730000:465000);
    }
    expect(a.count).toBeLessThanOrEqual(260000);
  });

  it('handles small, opaque, closed scenes without manufacturing a distant sky',()=>{
    for(const [w,h] of [[1,1],[1,48],[37,4],[65,80]]){
      const f=fixture(w,h,'translated','clear');f.field.depth.fill(.42);
      const c=landscape(f.im,f.field,'lite');
      assertCloud(c);expect(c.primaryCount).toBe(w*h);
      expect(c.parts!.sky+c.parts!.terrain+c.parts!.structure).toBe(0);
    }
  });
  it('rejects non-finite depths and ignores fully transparent observations',()=>{
    const f=fixture(64,48,'edge','clear');
    f.im.data.fill(0);
    expect(landscape(f.im,f.field,'lite').count).toBe(0);
    f.field.depth[3]=NaN;
    expect(()=>landscape(f.im,f.field,'lite')).toThrow();
  });
});
