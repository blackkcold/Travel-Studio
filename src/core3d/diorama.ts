import {Cloud,type Pixels} from './cloud';
import type {GaussianCloud} from './types';
import type {Capture} from './fusion';
const {abs,sin,cos,max,min,round,PI,exp,sqrt}=Math;
type RGB=[number,number,number];
const lerp=(a:RGB,b:RGB,t:number):RGB=>[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])];
const clamp=(t:number)=>min(1,max(0,t));
const gold:RGB=[.99,.755,.385], pine:RGB=[.045,.135,.155],cream:RGB=[1,.895,.664];
function addBack(a:GaussianCloud,b:Cloud):GaussianCloud{
  const n=a.count+b.count;
  function cat(x:Float32Array,y:Float32Array,d:number){
    const v=new Float32Array(n*d);v.set(x);v.set(y.subarray(0,b.count*d),x.length);return v;
  }
  return {...a,count:n,positions:cat(a.positions,b.positions,3),colors:cat(a.colors,b.colors,4),
    scales:cat(a.scales,b.scales,3),rotations:cat(a.rotations,b.rotations,4)}
}
// The display case is geometry. The illustrated reverse has its own palette,
// contour, lighting and parallax. No camera-facing card or rear photo projection.
export function cabinet(front:GaussianCloud,hw:number,hh:number,near:number,far:number,seedLine:number[],photo:RGB){
  const g=new Cloud(159000);
  let seed=205;
  function rand(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
  function dot(x:number,y:number,z:number,c:RGB,sx:number,sy:number,sz:number,shade=1){
    if(g.count>=159000)throw Error('舞台预算不足');
    g.add(x,y,z,c[0]*shade,c[1]*shade,c[2]*shade,.996,sx,sy,sz)
  }
  const back=far+.018,thick=back-near,H=hh+.012,W=hw+.012;
  const cyan=lerp([.065,.21,.26],photo,.18),blush=lerp([.985,.562,.318],photo,.13);
  const dark:RGB=[.047,.095,.125];
  // Gold foil disk and fan of printed rays over layered terrain.
  const width=328,height=211;
  const trees=Array.from({length:57},(_,i)=>[(i+rand())/57,.03+.135*rand()**2,.005+.015*rand()]);
  function ridges(u:number){return seedLine[round(clamp(u)*(seedLine.length-1))]||.35}
  for(let i=0;i<width;i++)for(let j=0;j<height;j++){
    const u=(i+.5)/width,v=(j+.5)/height,x=W*(1-2*u),y=H*(2*v-1);
    const dx=(u-.62)*W/H,dy=v-.36,d=Math.hypot(dx,dy),a=Math.atan2(dy,dx);
    const halo=clamp(1-d*1.36);
    let col=lerp(dark,blush,clamp(v*1.32+.32*halo));
    if(d<.127)col=lerp(cream,gold,v);
    if(abs(d-.145)<.002||abs(d-.26)<.0018)col=gold;
    if(d>.15&&d<.26&&cos(42*a)>.95)col=lerp(col,gold,.55);
    let ink=0;
    const r=.435+.32*(ridges(u)-.32)+.048*sin(u*12)+.022*cos(u*31);
    if(v>r){ink=1;col=lerp([.195,.29,.32],cyan,clamp((v-r)*4));if(v-r<.009+rand()*.016)col=lerp(col,cream,.78)}
    if(v>.565+.070*cos(u*9)+.015*sin(24*u)+.010*sin(57*u)){
      ink=2;col=lerp(cyan,pine,clamp(.16+.64*u));
    }
    if(v>.708){
      ink=3;col=lerp([.33,.57,.57],cyan,(v-.708)*4);
      if(rand()<.31&&abs(u-.62)<(.014+.25*(v-.7))*(1+rand()))col=gold;
      if(j%4===0&&sin(u*20+j*8)>.3)col=lerp(col,cream,.22);
    }
    const bank=(t:number)=>.89-.19*(cos(t*PI*2)*.52+.5)+.035*sin(t*11);
    if(v>bank(u)){col=dark;ink=4}
    const k=round(u*57);
    for(let l=max(0,k-3);l<min(trees.length,k+3);l++){
      const [p,h,w]=trees[l],h0=bank(p),t=(v-h0+h)/h;
      if(t>=0&&t<1.1&&abs(u-p)<w*(t*.7+.30*((t*5)%1))){col=dark;ink=4}
    }
    const border=min(u*W/H,(1-u)*W/H,v,1-v);
    if(border<.019)col=pine;
    if(abs(border-.022)<.003)col=gold;
    if(abs(border-.032)<.002)col=lerp(pine,cream,.7);
    const paper=.97+.05*rand()-.075*(1-halo);
    dot(x,y,back+ink*.002,col,1.66*W/width,1.66*H/height,.005,paper)
  }
  // Closed sides, top, and a stepped plinth. Finish varies with world position only.
  function material(t:number,u:number){
    const ring=min(t,1-t);
    if(ring<.025||abs(ring-.071)<.009||abs(ring-.12)<.008)return gold;
    return lerp([.085,.045,.039],[.50,.24,.117],.52+.10*sin(83*t+u)+.09*sin(183*t+3*sin(u*5))+.05*rand())
  }
  for(let i=0;i<88;i++){
    const t=i/87,z=near+t*thick,side=material(t,0);
    for(let j=0;j<111;j++){
      const v=j/110,y=(2*v-1)*H,c=material(t,v);
      for(const sign of [-1,1])dot(sign*W,y,z,c,.009,H*.015,thick*.010, .74+.2*cos(v*3)+.06*sign);
    }
    for(let j=0;j<151;j++)dot(W*(j/75-1),-H,z,side,W*.012,.008,thick*.010,1.09);
  }
  for(let i=0;i<141;i++)for(let j=0;j<61;j++){
    const x=(i/70-1)*(W+.055),z=near-.055+j/60*(thick+.118);
    dot(x,H+.079,z,dark,W*.014,.013,(thick+.12)*.017,.65);
    dot(x,H+.012,z,material(j/60,i/140),W*.014,.012,(thick+.12)*.017,.95);
  }
  for(let i=0;i<13;i++){
    const a=i/12,c=i===2||i===9?gold:lerp(dark,pine,.4+.32*cos(PI*a*4)),y=H+.007+.072*a;
    const bevel=.053+.003*sin(PI*a*4);
    for(const sign of [-1,1]){
      for(let j=0;j<245;j++)dot((W+bevel)*(j/122-1),y,sign>0?back+bevel:near-bevel,c,W*.008,.0049,.008,.95+.12*cos(j/22));
      for(let j=0;j<82;j++)dot(sign*(W+bevel),y,near-bevel+j/81*(thick+2*bevel),c,.008,.0049,(thick+.12)*.011,.84);
    }
  }
  // Narrow front brass mouldings.
  for(const sign of [-1,1])for(let j=0;j<221;j++){
    const t=j/110-1;
    dot(W*t,sign*H,near, gold,W*.010,.008,.009);
    dot(W*sign,H*t,near, gold,.008,H*.010,.009)
  }
  return addBack(front,g)
}
// Keep the relief in a bounded shadow box. Perspective precompensation
// preserves the source crop when looking straight into the box.
export function miniature(image:Pixels,depth:Float32Array,surface:GaussianCloud['surface']){
  const {width:w,height:h,data}=image;
  const W=min(1.02,.81*w/h),H=min(.81,1.02*h/w);
  const cloud=new Cloud(w*h+52000),uv=new Float32Array(w*h*2),line:number[]=[];
  const color:RGB=[0,0,0];
  const coords=(x:number,y:number,z:number)=>[(2*(x+.5)/w-1)*W*(1+z/3.25),(2*(y+.5)/h-1)*H*(1+z/3.25)];
  const dist=(d:number)=>.158-.38*(1-exp(-3*d));
  const s=W*1.52/w,t=H*1.52/h;
  for(let x=0;x<w;x++){
    let cut=0;
    for(let y=0;y<h;y++){
      const i=y*w+x,k=i*4,d=depth[i],z=dist(d),[u,v]=coords(x,y,z);
      if(!cut&&y>.05*h&&d>.016)cut=y;
      if(!data[k+3])continue;
      uv[2*cloud.count]=(x+.5)/w;uv[2*cloud.count+1]=(y+.5)/h;
      cloud.add(u,v,z,data[k]/255,data[k+1]/255,data[k+2]/255,data[k+3]/255*.997,s,t,.002);
      for(let l=0;l<3;l++)color[l]+=data[k+l]/(255*w*h);
    }
    line.push(cut/h||.35)
  }
  const primaryCount=cloud.count;
  // Hidden, continuous picture-coloured backing for small disocclusions.
  for(let y=0;y<h;y+=2)for(let x=0;x<w;x+=2){
    const i=y*w+x;let j=i;
    for(const dx of [-6,-3,3,6])if(x+dx>=0&&x+dx<w&&depth[i+dx]<depth[j]-.04)j=i+dx;
    const k=j*4;
    cloud.add(((x+.5)*2/w-1)*W*1.057,((y+.5)*2/h-1)*H*1.057,.18,data[k]/263,data[k+1]/263,data[k+2]/263,.99,s*2.45,t*2.45,.004)
  }
  const base={...cloud.finish(),surface,uv:uv.subarray(0,primaryCount*2),primaryCount,relief:true,miniature:[W,H] as [number,number]};
  return cabinet(base,W*1.057,H*1.057,-.225,.192,line,color)
}
// Cameras must face across the opening. A full orbit never receives a backboard.
export function limited(capture:Capture){
  return capture.frames.every(f=>f.pose[10]>.32);
}
export function surround(front:GaussianCloud){
  let w=0,h=0,start=Infinity,end=-Infinity;
  const c:RGB=[0,0,0],line=Array(128).fill(1);
  for(let i=0;i<front.count;i++){
    const [x,y,z]=front.positions.subarray(i*3,i*3+3);
    w=max(w,abs(x));h=max(h,abs(y));start=min(start,z);end=max(end,z);
    for(let j=0;j<3;j++)c[j]+=front.colors[i*4+j]/front.count
  }
  for(let i=0;i<front.count;i++){
    const [x,y,z]=front.positions.subarray(i*3,i*3+3);
    if(z<(start+end)*.5){
      const k=round(127*clamp(x/max(.001,w)*.5+.5));
      line[k]=min(line[k],clamp(y/max(h,.001)*.45+.5))
    }
  }
  // Compress only the display copy into a stage. Neither the observed
  // cloud nor the measurements are changed. Smooth building silhouettes.
  const half=max(.16,min(.275,(end-start)*.5));
  const positions=front.positions.slice();
  const scales=front.scales.slice();
  const factor=2*half/max(.001,end-start);
  for(let i=0;i<front.count;i++){
    positions[i*3+2]=(front.positions[i*3+2]-.5*(end+start))*min(1,factor);
  }
  const curve=line.map((_,i)=>{
    let s=0;for(let k=-4;k<=4;k++)s+=line[min(127,max(0,i+k))];
    return min(.75,max(.08,s/9))
  });
  // Cover gaps at the back of a shallow capture using its farthest measured colours.
  // This is a separate decorative layer. The street or room never gains fake support.
  const W=max(.3,w+.02),H=max(.3,h+.02),cols=186,rows=132;
  const best=new Int32Array(cols*rows).fill(-1),queue=new Int32Array(cols*rows);
  let head=0,tail=0;
  for(let i=0;i<front.count;i++){
    const ix=round((positions[3*i]/W+1)*(cols-1)*.5);
    const iy=round((positions[3*i+1]/H+1)*(rows-1)*.5);
    const at=iy*cols+ix,old=best[at];
    if(old<0)queue[tail++]=at;
    if(old<0||positions[3*i+2]>positions[3*old+2])best[at]=i
  }
  while(head<tail){
    const at=queue[head++];
    for(const step of [-1,1,-cols,cols]){
      if((step===1&&at%cols===cols-1)||(step===-1&&at%cols===0))continue;
      const q=at+step;if(q<0||q>=best.length||best[q]!==-1)continue;
      best[q]=best[at];queue[tail++]=q;
    }
  }
  const liner=new Cloud(cols*rows);
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const ix=best[j*cols+i]*4,u=(i+.5)*2/cols-1,v=(j+.5)*2/rows-1;
    const l=.88-.18*(u*u+v*v);
    liner.add(u*W*1.012,v*H*1.012,half+.015,front.colors[ix]*l,front.colors[ix+1]*l,
      front.colors[ix+2]*l,.994,1.92*W/cols,1.92*H/rows,.003)
  }
  return cabinet(addBack({...front,positions,scales},liner),W,H,-half-.018,half+.025,curve,c)
}

// A low-frequency cyclorama behind the entire capture. Its colours are
// extrapolated once in world space, never re-sampled when the viewer moves.
export function cyclorama(front:GaussianCloud){
  const n=front.count,p=front.positions,c=front.colors;
  let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity,end=-Infinity;
  for(let i=0;i<3*n;i+=3){
    x0=min(x0,p[i]);x1=max(x1,p[i]);y0=min(y0,p[i+1]);y1=max(y1,p[i+1]);end=max(end,p[i+2])
  }
  const W=336,H=236,N=W*H,dx=max(.2,x1-x0)*1.65/W,dy=max(.2,y1-y0)*1.6/H;
  const left=(x0+x1-dx*(W-1))*.5,top=(y0+y1-dy*(H-1))*.5;
  const index=new Int32Array(N).fill(-1),queue=new Int32Array(N);
  let tail=0,head=0;
  for(let i=0;i<n;i++){
    const k=round((p[i*3]-left)/dx)+W*round((p[3*i+1]-top)/dy);
    if(index[k]<0)queue[tail++]=k;
    if(index[k]<0||p[3*i+2]>p[index[k]*3+2])index[k]=i
  }
  // Eight-way propagation, then diffuse stripes without touching observed splats.
  const field=new Float32Array(N*3),buf=field.slice();
  while(head<tail){
    const k=queue[head++],x=k%W;
    for(let l=0;l<3;l++)field[k*3+l]=c[index[k]*4+l];
    for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
      if(x+i<0||x+i>=W)continue;
      const v=k+j*W+i;
      if(index[v]===-1){index[v]=index[k];queue[tail++]=v}
    }
  }
  for(const stride of [1,2,4,6]){
    for(let i=0;i<N;i++)for(let l=0;l<3;l++){
      const x=i%W;
      buf[3*i+l]=.5*field[i*3+l]+.25*(field[3*(i-min(stride,x))+l]+field[3*(i+min(stride,W-x-1))+l])
    }
    for(let i=0;i<N;i++)for(let l=0;l<3;l++)
      field[3*i+l]=.5*buf[3*i+l]+.25*(buf[3*max(i-W*stride,i%W)+l]+buf[3*min(i+W*stride,N-W+i%W)+l])
  }
  const avg=[0,0,0];
  for(let i=0;i<N*3;i++)avg[i%3]+=field[i]/N;
  const back=new Cloud(N);
  for(let i=0;i<N;i++){
    const x=i%W,y=Math.floor(i/W);
    const weight=clamp(min(x,y,W-1-x,H-1-y)*.1)*.994;
    const a=left+dx*x,b=top+dy*y;
    const outside=max(0,x0-a,a-x1,y0-b,b-y1);
    const slope=min(4.6,outside*32);
    const depth=end+.026-min(1.65,outside*slope);
    const fog=.88*(1-exp(-outside*7));
    const tone=(l:number)=>field[i*3+l]*(1-fog)+avg[l]*fog*(1.18-.36*y/H);
    back.add(a,b,depth,tone(0),tone(1),tone(2),weight,dx*.88,dy*.88,.002+slope*max(dx,dy));
  }
  return addBack(front,back)
}
