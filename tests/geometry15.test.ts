import {describe,it,expect} from 'vitest';
import {landscape,segment} from '../src/app/spatial/landscape';
import {visibility,fillOcclusions} from '../src/app/spatial/disocclusion';
import {Cloud} from '../src/app/spatial/cloud';
import {readGaussianPly,writeGaussianPly} from '../src/app/spatial/gaussianPly';

function temple(){
  const width=192,height=132,n=width*height;
  const depth=new Float32Array(n),data=new Uint8ClampedArray(n*4);
  const detail=new Uint8ClampedArray(16*n);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*width+x;
    const pole=y>=7&&y<38&&Math.abs(x-(y<22?115:116))<2;
    const roof=y>=38&&y<93&&(y-38)%18<5;
    const wall=y>=38&&y<93&&Math.abs(x-121)<(roof?23:12);
    const hill=y>61-Math.round(15*Math.exp(-((x-39)**2)/240));
    const tree=y>91+Math.round(4*Math.cos(.19*x));
    const rgb=pole?[42,38,27]:wall?[roof?85:190,43,30]:tree?[60,80+(x+y)%30,43]:hill?[138,145,140]:[212,222,244];
    depth[i]=pole?(.32+.1*Math.sin(y*.8)):wall?.43:tree?.71:hill?.057:0;
    data.set([...rgb,255],4*i);
    for(let k=0;k<2;k++)for(let j=0;j<2;j++){
      const at=(2*y+k)*2*width+2*x+j;
      detail.set([rgb[0]+j*8,rgb[1]+k*5,rgb[2],255],4*at);
    }
  }
  return {im:{width,height,data},field:{width,height,depth},guide:{width:width*2,height:height*2,data:detail}};
}

describe('single image surfaces',()=>{
  it('recovers the shaft above the eaves and keeps lateral support behind both sides',async()=>{
    const {im,field}=temple(),s=segment(im,field.depth);
    for(let y=7;y<38;y++)expect(s.solid[y*im.width+(y<22?115:116)]).toBeGreaterThan(0);
    const scene=landscape(im,field);
    const {fx,cx,cy}=scene.camera!;
    const count=scene.primaryCount!,roof=count+scene.parts!.structure;
    const poleDepth:number[]=[];const sides=[0,0];
    for(let i=0;i<roof;i++){
      const x=scene.positions[i*3],y=scene.positions[i*3+1],z=scene.positions[i*3+2];
      const row=Math.round(y*fx/z+cy-.5);
      if(i<count&&row<37)poleDepth.push(z);
      if(i>=count&&row>=38&&row<91&&z>3.012)sides[+(x>25*3/fx)]++;
    }
    expect(poleDepth.length).toBeGreaterThan(70);
    expect(Math.max(...poleDepth)-Math.min(...poleDepth)).toBeLessThan(.025);
    expect(Math.min(...sides)).toBeGreaterThan(50);
    expect(cx).toBe(im.width/2);
    const check=await readGaussianPly(writeGaussianPly(scene));
    expect(check.count).toBe(scene.environmentStart);
    expect(check.positions.every((v,i)=>v===scene.positions[i])).toBe(true);
  });
  it('only adds observed subpixels when a higher-resolution guide exists',()=>{
    const {im,field,guide}=temple();
    const base=landscape(im,field),coarse=landscape(im,field,'normal',im);
    const refined=landscape(im,field,'normal',guide);
    expect(coarse.primaryCount).toBe(base.primaryCount);
    expect(refined.primaryCount!).toBeGreaterThan(base.primaryCount!);
    expect(refined.count).toBeLessThanOrEqual(465000);
    expect(refined.positions.subarray(0,3*base.primaryCount!).every((v,i)=>v===base.positions[i])).toBe(true);
    expect(refined.parts!.structure).toBeGreaterThan(0);
  });
  it('discovers background behind a horizontal occluder with virtual pitch',()=>{
    const w=160,h=120,Z=new Float32Array(w*h).fill(3.55);
    Z.fill(2.45,w*30,w*90);
    const test=visibility(w,h,170,Z);
    expect(test(80,30,3.56)).toBe(true);
    expect(test(80,60,3.56)).toBe(false);
    const cloud=new Cloud(w*h),rgba=new Uint8ClampedArray(w*h*4).fill(255);
    const add=(x:number,y:number,z:number)=>cloud.add(x,y,z,.4,.3,.2,1,.1,.1,.1);
    fillOcclusions({width:w,height:h,data:rgba},Z,new Uint8Array(w*h),new Int32Array(w),false,170,cloud,w*h,add);
    expect(cloud.count).toBeGreaterThan(0);
    for(let j=0;j<cloud.count;j++)expect(cloud.positions[j*3+2]).toBeGreaterThan(3.54);
  });
});
