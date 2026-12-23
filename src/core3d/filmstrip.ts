import { Cloud, type Pixels, type Bind } from './cloud';
import type { GaussianCloud } from './types';

/** A continuous, bent 35 mm strip. The middle negative is lifted away from
 * the acetate by the measured depth. Two adjacent contact prints wrap over
 * the ends. The perforations are empty space, not black painted dots. */
export function filmstrip(image:Pixels, depth:Float32Array,intensity=.5,sides:Pixels[]=[],bind?:Bind):GaussianCloud {
  const {width:w,height:h}=image;
  const curl=Math.max(0,Math.min(1,intensity));
  const flex=.45+1.1*curl;
  const cloud=new Cloud(235000);
  const {floor,sin,cos,PI,abs,min,max}=Math;
  const tau=2*PI;
  type Color=[number,number,number];
  const brass:Color=[1,.65,.26],ice:Color=[.61,.8,1],red:Color=[.83,.28,.08];
  function mark(x:number,y:number,z:number,rgb:Color,sx:number,sy:number,alpha=1,angle=0){
    const k=cloud.add(x,y,z,...rgb,alpha,sx,sy,.0035);
    cloud.rotations[k]=cos(angle*.5);cloud.rotations[k+3]=sin(angle*.5);
  }
  function ribbon(t:number,v:number,delta:number){
    const u=min(1,max(-1,t)), sign=t<0?-1:1, fold=abs(t-u);
    const z=(-.18*cos(3.02*u)+.09*u+.24*sin(fold*4.8))*flex+delta;
    const x=u*.83+sign*.38*sin(4*fold);
    const y=-.19*u+.065*flex*sin(3.2*u)-sign*(.26*fold+.10*sin(fold*3.5));
    const taper=1-.085*u*u-.24*fold;
    return [x+.038*v,y+v*taper,z];
  }
  const rose:Color=[.94,.43,.19],night:Color=[.044,.06,.089];
  for(let i=0;i<764;i++){
    const t=(i+.5)*3.16/764-1.58;
    const d=abs(t),isMain=d<.98, sign=t<0?-1:1;
    const u=(d-1)*sign;
    const adjacent=isMain?undefined:sides[t<0?0:1];
    const {data}=adjacent??image;
    const filmX=isMain?t*.5/.98+.5:adjacent?.5+u*.87:t<0?1+u*.87:u*.87;
    const perforation=abs((i+4)%22-11);
    const shade=.35+.34*cos(t*3.2)+.31*sin(t*5.73);
    const sparkle=.38+.60*cos(3.6*t+.17)**28;
    const ply:Color=[.065+.038*shade,.068+.045*shade,.09+.046*shade];
    for(let j=0;j<300;j++){
      const v=(j+.5)/300,a=abs(v-.5)*2;
      const ix=min(w-1,max(0,floor(filmX*w))),iy=min(h-1,max(0,floor((v-.115)/.77*h)));
      const p=iy*w+ix,b=p*4;
      const rgb=[data[b],data[b+1],data[b+2]].map(c=>c/255);
      const edge=abs(d-.995)<.019;
      if(a>.77||edge){
        if(a>.815&&a<.927&&perforation<(a>.914||a<.831?4:5))continue;
        if(a>.81&&a<.93&&perforation>5&&j%2)continue;
        const [x,y,z]=ribbon(t,(v-.5)*1.24,0);
        const color:Color=a>.985?ice.map(c=>c*sparkle) as Color:
          a>.767&&a<.782||a>.945&&a<.951||edge&&d<.982?brass.map(c=>c*(.61+.22*shade)) as Color:
          a>.812&&a<.928&&perforation===5?[.52,.48,.37]:ply;
        mark(x,y,z,color,.0039,.0037);
        continue;
      }
      if(!data[b+3])continue;
      const lum=.21*rgb[0]+.70*rgb[1]+.09*rgb[2];
      const lift=-(.018+(isMain?.155*depth[p]:0));
      const [x,y,z]=ribbon(t,(v-.5)*1.24,lift);
      const grain=.013*sin(i*341.3+j*981.1+sin(i+j)*87);
      const sepia=isMain||adjacent?min(.99,max(0,1.14*lum-.046+grain)):1-lum;
      const col=night.map((n,k)=>n*(1-sepia)+[1,.95,.79][k]*sepia) as Color;
      const flare=.47*Math.exp(-((t+.97)**2/.011+(v-.46)**2/.053));
      const gleam=.032*Math.exp(-((t-.57)**2/.046))*(.3+curl);
      for(let k=0;k<3;k++)col[k]=col[k]*(isMain?1:adjacent?.77:.54)+rose[k]*flare+ice[k]*gleam;
      if(isMain)bind?.(cloud.count,p);
      mark(x,y,z,col,.0030,.0034,data[b+3]/255);
    }
    if(i%3===0){
      const [x,y,z]=ribbon(t,0,0);
      mark(x*.91,.972+.035*sin(4*x),z+.26,[.037,.052,.086],.024,.011,.18);
    }
  }
  // Frame numbers and transport arrows are assembled from individual grains.
  const stamp=(t:number,y:number,n:number)=>{
    const chars=['110010010010010','111001111100111','111001011001111','101101111001001'];
    for(let i=0;i<15;i++)if(chars[n][i]==='1'){
      const [x0,y0,z0]=ribbon(t+(i%3)*.007,y+floor(i/3)*.0058,-.012);
      mark(x0,y0,z0,brass,.0032,.0028);
    }
  };
  for(let i=0;i<4;i++){
    const t=-.88+i*.51;
    stamp(t,-.607,0);stamp(t+.033,-.607,i);
    for(let j=0;j<14;j++){
      const [x,y,z]=ribbon(t+.1+j*.004,-.595,-.01);
      mark(x,y,z,red,.0027,.014*(1-j/14));
    }
    for(let j=0;j<48;j++){
      const [x,y,z]=ribbon(t+.005*j,.595,-.009);
      if(j%3)mark(x,y,z,brass,.0015,.005+(j%5)*.0017,.77);
    }
  }
  // Delicate loops of leaders trail off the two edges of the strip.
  for(const sign of [-1,1]){
    for(let k=0;k<960;k++){
      const s=k/960,theta=s*tau*.66;
      const [x,y,z]=ribbon(sign*1.58,.61*sign,0);
      mark(x-sign*(.24-.24*cos(theta)),y+sign*(.19*sin(theta)+.36*s),z+.28*s,
        sign<0?ice:brass,.0024,.0017,.4*(1-s));
    }
  }
  if(cloud.count>235000)throw new Error('胶片采样超过上限。');
  return cloud.finish();
}
