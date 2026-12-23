import {expect,it} from 'vitest';
import {landscape,segment} from '../src/app/spatial/landscape';
import {estimateCamera} from '../src/app/spatial/refineDepth';
import {previewOrbit} from '../src/app/spatial/renderer';
import {readGaussianPly,writeGaussianPly} from '../src/app/spatial/gaussianPly';

// Synthetic RGB-D, no neural-network input or network access required.
const width=240,height=160;
function twins(left=18,right=18,closed=false){
  const depth=new Float32Array(width*height),data=new Uint8ClampedArray(4*width*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*width+x;
    const near=(x>=45&&x<65&&y>=left&&y<105)||(x>=175&&x<195&&y>=right&&y<105);
    const land=y>=72||closed;
    depth[i]=near?.51:land?(y>108?.73:.08):0;
    data.set(near?[180,42,29,255]:land?[78,75,83,255]:[200,235,255,255],4*i);
  }
  return {field:{width,height,depth},im:{width,height,data}};
}
it('retains both separated towers despite one-pixel perturbations',()=>{
  for(const [left,right] of [[18,18],[19,18],[18,19]]){
    const {field,im}=twins(left,right);
    const {solid}=segment(im,field.depth);
    let l=0,r=0,extra=0;
    for(let y=0;y<72;y++)for(let x=0;x<width;x++)if(solid[y*width+x]){
      if(x>=45&&x<65&&y>=left)l++;
      else if(x>=175&&x<195&&y>=right)r++;
      else extra++;
    }
    expect([l,r,extra]).toEqual([(72-left)*20,(72-right)*20,0]);
    const c=landscape(im,field,'lite');
    let leftRear=0,rightRear=0;
    for(let i=c.primaryCount!;i<c.primaryCount!+c.parts!.structure;i++){
      if(c.positions[3*i]<0)leftRear++;else rightRear++;
    }
    expect(Math.min(leftRear,rightRear)).toBeGreaterThan(0);
  }
  const {im,field}=twins(18,18,true);
  expect(segment(im,field.depth).solid.some(Boolean)).toBe(false);
});
it('keeps wide and long focal lengths through visible geometry and PLY',async()=>{
  const {im,field}=twins();
  const distinct=new Set<number>();
  for(const mm of [10,14,24,28,33,35,50,100,144,200,300,600]){
    const camera=estimateCamera(field,im.data,mm);
    const c=landscape(im,{...field,camera},'lite');
    const fx=width*mm/36;
    expect(c.camera!.fx).toBeCloseTo(fx,8);
    expect(c.camera!.fy).toBeCloseTo(fx,8);
    // Independent source K, rather than reusing the implementation's output.
    let residual=0;
    for(let i=0;i<c.primaryCount!*3;i+=3){
      const z=c.positions[i+2];
      const u=fx*c.positions[i]/z+width/2-.5,v=fx*c.positions[i+1]/z+height/2-.5;
      residual=Math.max(residual,Math.abs(u-Math.round(u)),Math.abs(v-Math.round(v)));
    }
    expect(residual).toBeLessThan(.0001);
    distinct.add(c.positions[0]);
    if([14,24,600].includes(mm)){
      const back=await readGaussianPly(writeGaussianPly(c));
      expect(back.camera!.fx).toBe(Math.fround(fx));
      expect(back.camera!.fy).toBe(Math.fround(fx));
      expect(back.positions[0]).toBe(c.positions[0]);
    }
  }
  expect(distinct.size).toBe(12);
});
it('keeps the source eye at home and all wide-angle splats in front of the orbit',()=>{
  const {im,field}=twins();
  for(const mm of [10,14,24,28,33]){
    const camera=estimateCamera(field,im.data,mm);
    const c=landscape(im,{...field,camera},'lite');
    const pose=previewOrbit(c);
    expect(pose(1)).toEqual({distance:3,zoom:1});
    for(let angle=0;angle<=180;angle+=5){
      const z=Math.cos(Math.PI*angle/180),r=Math.sin(Math.PI*angle/180);
      const {distance,zoom}=pose(z);
      expect(distance/zoom).toBeCloseTo(3,8);
      let min=Infinity;
      for(let p=0;p<c.count*3;p+=3){
        const along=(c.positions[p+2]-3)*z-r*Math.sqrt(c.positions[p]**2+c.positions[p+1]**2);
        const pad=2.8*Math.max(c.scales[p],c.scales[p+1],c.scales[p+2]);
        min=Math.min(min,distance+along-pad);
      }
      expect(min).toBeGreaterThan(.01);
    }
  }
});
