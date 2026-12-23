import {buildStructures,edgeDepth,recoverAxis,type Profile} from './structure';
import {buildTerrain} from './terrain';
import {fillOcclusions,refineEdges} from './disocclusion';
import {Cloud, type Pixels} from './cloud';
import {resample,tangent} from './lift';
import type {GaussianCloud} from './types';
import type {DepthField} from './types';

const {min,max,round,floor,abs,sqrt,cos,sin}=Math;
const clamp=(t:number,a=0,b=1)=>max(a,min(b,t));
const middle=(v:number[])=>v.sort((a,b)=>a-b)[v.length>>1];
const noise=(x:number,y:number)=>{
  let a=Math.imul(x+1,0x19660d)^Math.imul(y+1,0x1b873593);
  a=Math.imul(a^(a>>>16),0x7feb352d);
  return ((a^(a>>>15))>>>0)/4294967296;
};
// 0 denotes background, otherwise solid encodes a one-based profile ID.
type Silhouette={profiles:Profile[];solid:Uint8Array;sky:Uint8Array;ridge:Int32Array;landscape:boolean};

/** Conservative skyline from depth + image contrast. A foreground island which
 * breaks a distant horizon must not be joined to the sky by an opaque wall. */
export function segment({width:w,height:h,data}:Pixels,d:Float32Array):Silhouette {
  const sky=new Uint8Array(w*h),solid=new Uint8Array(w*h);
  const ridge=new Int32Array(w),profiles:Profile[]=[];
  let top=0,skyN=0;
  const light=(i:number)=>(data[4*i]+2*data[4*i+1]+data[4*i+2])*.25;
  for(let x=0;x<w;x++)if(d[x]<.02&&data[x*4+3]>200)top++;
  if(top<w*.35||w<24||h<24)return {sky,solid,ridge,profiles,landscape:false};
  // Preserve the first non-sky sample in every ray, including low-contrast ridges.
  for(let x=0;x<w;x++){
    let y=0;
    for(;y<h*.86;y++){
      const i=y*w+x;
      if(d[i]>.017||data[i*4+3]<128||(y>0&&abs(light(i)-light(i-w))>34))break;
      sky[i]=1;skyN++;
    }
    ridge[x]=y;
  }
  if(skyN<w*h*.055){sky.fill(0);return {sky,solid,ridge,profiles,landscape:false};}
  // Correct mixed depth taps on both sides of a high-contrast sky boundary.
  // Skip weak edges (a misty mountain can be nearly as bright as sky).
  for(let y=0;y<h*.8;y++){
    const row=y*w;
    for(let x=0;x<w;x++){
      const i=row+x;
      if(!sky[i]&&d[i]<.016&&y&&abs(light(i)-light(i-w))<30)sky[i]=1;
    }
    const seedRow=sky.slice(row,row+w);
    for(const dir of [1,-1])for(let n=0;n<w-1;n++){
      const x=dir===1?n:w-1-n,i=row+x,j=i+dir;
      if(!seedRow[x]||seedRow[x+dir])continue;
      const v=light(i);
      for(let s=1;s<=max(2,w*.008)&&x+dir*s>=0&&x+dir*s<w;s++){
        const q=i+s*dir;
        if(abs(light(q)-v)>(d[q]<.10?10:28)||d[q]>.33||data[4*q+3]<200)break;
        sky[q]=1;
      }
    }
  }
  const horizon=middle([...ridge]);
  const lower=round(min(.90*h,horizon+.26*h));
  // Keep a seed for each separated skyline island. Rank only to bound
  // memory and work; emit in image order so a 1 px height change does
  // not swap unrelated profiles. Keep the original single-island tie break.
  const candidates:{seed:number;best:number}[]=[];
  const threshold=max(7,.095*h);
  let island:{seed:number;best:number}|undefined;
  for(let x=1;x<w-1;x++){
    let run=0,best=0,seed=-1;
    for(let y=0;y<horizon;y++){
      const i=y*w+x;run=!sky[i]&&d[i]>.145&&data[4*i+3]>192?run+1:0;
      if(run>best){best=run;seed=i}
    }
    if(best<=threshold){island=undefined;continue}
    if(!island){island={seed,best};candidates.push(island)}
    else if(best>island.best){island.seed=seed;island.best=best}
  }
  const selected=candidates.sort((a,b)=>b.best-a.best).slice(0,8)
    .sort((a,b)=>(a.seed%w)-(b.seed%w));
  for(const {seed,best} of selected){
    if(solid[seed])continue;
    const bands:Profile=new Array(h),id=profiles.push(bands);
    const start=floor(seed/w)-best+1,axis=seed%w;
    let center=axis,depth=d[seed-round(best*.4)*w],miss=0;
    for(let y=start;y<lower;y++){
      const row=y*w,mingap=max(.085,depth*.28);
      const stem=bands[y-1];
      // At mixed boundaries the narrow shaft can oscillate strongly in
      // depth. Colour and position must both agree before extending it.
      const match=(x:number)=>x>=0&&x<w&&data[(row+x)*4+3]>140&&!solid[row+x]&&!sky[row+x]&&
        (abs(d[row+x]-depth)<mingap||!!stem?.rod&&abs(x-stem.center)<=stem.half+1&&
         d[row+x]>max(.12,depth*.46)&&d[row+x]<depth+.17&&
         abs(light(row+x)-light(row-w+round(stem.center)))<28);
      let k=round(center);
      if(!match(k))for(let j=1;j<w*.025;j++){
        if(match(k-j)){k-=j;break}
        if(match(k+j)){k+=j;break}
      }
      if(!match(k)){if(++miss>h*.02)break;continue}
      miss=0;
      let l=k,r=k;
      while(l>0&&(match(l-1)||(!sky[row+l-1]&&!solid[row+l-1]&&match(l-2))))l--;
      while(r<w-1&&(match(r+1)||(!sky[row+r+1]&&!solid[row+r+1]&&match(r+2))))r++;
      if((r-l)>.53*w||abs((l+r)*.5-axis)>.115*w||l===0||r===w-1)break;
      const half=(r-l+1)/2,rod=half<max(2.5,w*.025);
      const mid=(l+r)*.5;
      center=rod?mid:.85*center+.15*mid;
      depth=depth*.93+.07*d[row+k];
      bands[y]={l,r,center:mid,half,d:depth,rod};
      for(let x=l;x<=r;x++)if(!sky[row+x]&&abs(d[row+x]-depth)<mingap+.04)solid[row+x]=id;
    }
    recoverAxis({width:w,height:h,data},d,sky,solid,bands,id);
  }
  // Infer the skyline hidden behind the elevated object from its two neighbours.
  const valid=(x:number)=>{
    if(ridge[x]>=h*.84||ridge[x]<horizon*.55)return false;
    for(let s=0;s<max(5,h*.054)&&ridge[x]+s<h;s++){
      const j=(ridge[x]+s)*w+x;
      if(d[j]>.155||solid[j]||sky[j])return false;
    }
    return true;
  };
  for(let x=0;x<w;){
    if(valid(x)){x++;continue}
    let a=x;while(x<w&&!valid(x))x++;
    const ya=a?ridge[a-1]:x<w?ridge[x]:horizon,yb=x<w?ridge[x]:ya;
    for(let k=a;k<x;k++)ridge[k]=round(ya+(yb-ya)*(k-a+1)/(x-a+1));
  }
  // Classify the mixed fringe without treating it as observed sky colour.
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x;
    if(!data[i*4+3]||solid[i])continue;
    if(d[i]>.13&&!sky[i]){
      for(let p=0;p<profiles.length;p++){
        const b=profiles[p][y];
        if(b&&x>=b.l-2&&x<=b.r+2&&abs(b.d-d[i])<.27){solid[i]=p+1;break}
      }
    }
    if(y>=ridge[x])continue;
    if(!solid[i]&&d[i]<.146)sky[i]=d[i]<.014&&sky[i]?1:2;
    // A narrow foreground fragment at the edge of a roof can have a mixed
    // disparity even when connected in colour. Anchor only to a nearby band.
    if(!solid[i]&&!sky[i]&&d[i]>.146){
      for(let p=0;p<profiles.length;p++){
        const b=profiles[p][y];
        if(!b||b.rod)continue;
        if(x>=b.l-w*.024&&x<=b.r+w*.024&&abs(b.d-d[i])<.24){solid[i]=p+1;break}
      }
    }
  }
  return {sky,solid,ridge,profiles,landscape:true};
}

/** View-independent scene in the original camera's frame. First come observed
 * surfaces, then inferred surfaces, then the environment (excluded from PLY).
 * All geometry is generated once, before orbiting. */
export function landscape(im:Pixels,field:DepthField,quality:'lite'|'normal'|'fine'='normal',detail?:Pixels):GaussianCloud{
  const {width:w,height:h,data}=im,n=w*h,long=max(w,h),d=resample(im,field);
  const {sky,solid,ridge,profiles,landscape:open}=segment(im,d);
  const ratio=field.camera?.focalRatio??1.08;
  // Preserve the actual calibrated rays (10–600 mm equivalents including
  // crop). Bound relative relief independently of the projection matrix.
  const focalRatio=Number.isFinite(ratio)&&ratio>=.2&&ratio<=128?ratio:1.08;
  const f=long*focalRatio;
  const budget=quality==='lite'?260000:quality==='fine'?730000:465000;
  const cloud=new Cloud(max(n+1,budget)),Z=new Float32Array(n),Y=new Float32Array(n);
  const scale=1.08/max(.92,focalRatio);
  // The network already predicts inverse depth. A second square-root tone
  // curve on depth disproportionately moves the outlines of distant objects.
  const depthAt=(a:number)=>3+scale*(3/(.835+.525*a)-3);
  const centre=w/2,ground=h/2,step=max(1,long/510);
  const pos=(x:number,z:number)=>(x+.5-centre)*z/f;
  const floorY=(y:number,z:number)=>(y+.5-ground)*z/f;
  const horizon=middle([...ridge]);
  // Preserve the summit, but give its front a continuous sloping surface.
  // Only low disparity, contiguous distant terrain may be constrained.
  const toe=horizon+.083*h;
  const add=(x:number,y:number,z:number,i:number,sx:number,sy:number,sz:number,shade=1,a=.995)=>{
    if(cloud.count>=cloud.positions.length/3||!data[4*i+3])return;
    const c=i*4;
    cloud.add(x,y,z,data[c]*shade/255,data[c+1]*shade/255,data[c+2]*shade/255,
      a*data[c+3]/255,sx,sy,sz);
  };
  // Edge-aware robust fit. Flattening applies only to neighbours of compatible
  // depth. Do not enlarge the splat along a ray at a discontinuity.
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x;
    if(sky[i]||!data[i*4+3])continue;
    let value=d[i],sum=value*3,mass=3;
    const band=solid[i]?profiles[solid[i]-1][y]:undefined;
    for(const j of [x?i-1:i,x<w-1?i+1:i,y?i-w:i,y<h-1?i+w:i]){
      if(!sky[j]&&abs(d[j]-value)<.058){sum+=d[j];mass++}
    }
    const a=sum/mass;
    let z=depthAt(a);
    if(band&&solid[i]){
      const front=depthAt(band.d);
      z=front+edgeDepth(band,x,front/f);
    }else if(open&&y>=ridge[x]&&y<toe&&a<.105){
      const rise=clamp((horizon-ridge[x])/(h*.10));
      const t=clamp((y-ridge[x])/max(1,toe-ridge[x]));
      const fit=depthAt(.019+.035*t**1.15);
      const trust=rise*clamp((.105-a)/.046)*.68;
      z+=trust*(fit-z);
    }
    Z[i]=z;Y[i]=floorY(y,z);
  }
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,z=Z[i];if(!z)continue;
    const unit=z/f,rx=pos(x,z);
    const slope=(j:number)=>Z[j]&&abs(Z[j]-z)<unit*4?abs(Z[j]-z)/unit:0;
    const sx=x&&x<w-1?max(slope(i+1),slope(i-1)):0;
    const sy=y&&y<h-1?max(slope(i+w),slope(i-w)):0;
    const offset=cloud.count*4;
    const slender=solid[i]&&profiles[solid[i]-1][y]?.rod;
    add(rx,Y[i],z,i,(slender?.54:.70)*unit,.70*unit,unit*(solid[i]?.52:.48+.12*max(sx,sy)));
    if(!solid[i]&&x&&y&&x<w-1&&y<h-1){
      const gradient=(j:number)=>slope(i+j)&&slope(i-j)?clamp((Z[i+j]-Z[i-j])/(2*unit),-1.8,1.8):0;
      tangent(cloud,offset,rx/z,Y[i]/z,gradient(1),gradient(w));
    }
  }
  const latticeCount=cloud.count;
  if(detail)refineEdges(im,detail,Z,solid,f,cloud,min(round(.56*budget),cloud.count+round(.12*n)));
  const primaryCount=cloud.count;
  const skyRoom=open?min(round(n*.24),round(budget*.12)):0;
  const cap=budget-skyRoom,limit=(part:number)=>round(primaryCount+(cap-primaryCount)*part);
  buildStructures(im,profiles,solid,f,depthAt,cloud,limit(.31),add);
  const structure=cloud.count-primaryCount;
  fillOcclusions(im,Z,solid,ridge,open,f,cloud,limit(.47),add);
  const hidden=cloud.count-primaryCount-structure;
  if(open){
    buildTerrain(im,d,Z,solid,sky,ridge,horizon,f,depthAt,noise,cloud,limit(.89),add);
    // Street blocks are sparse and limited to the textured far layer below
    // the ridge. Each has a lit top and a darker wall tucked behind it.
    const block=max(2,round(3*step));
    for(let y=block;y<h-block&&cloud.count<limit(.93);y+=block)for(let x=block;x<w-block;x+=block){
      const i=y*w+x;
      if(!Z[i]||solid[i]||d[i]<.044||d[i]>.165||y<ridge[x]+.026*h)continue;
      if(abs(data[i*4+1]-data[(i+block)*4+1])<16)continue;
      const z=Z[i],q=z/f*block,depth=q*(.9+noise(x,y));
      add(pos(x,z),Y[i],z+depth,i,q*.58,q*.24,depth,1.02);
      add(pos(x,z),Y[i]+q*.62,z+depth,i,q*.53,q*.65,depth,.77);
    }
  }
  const terrain=cloud.count-primaryCount-structure-hidden;
  // Give the remaining observed sheets continuous rear support. Outer
  // contours are closed locally. High-frequency crowns use clustered lobes.
  const spacing=max(2,Math.ceil(sqrt(n/max(1,cap-cloud.count)*1.8)));
  for(let y=0;y<h&&cloud.count<cap;y+=spacing)for(let x=0;x<w&&cloud.count<cap;x+=spacing){
    const i=y*w+x,z=Z[i];if(!z||solid[i]||open&&(y<ridge[x]+2*spacing||data[4*i+1]>190))continue;
    // A lone outlier must not be promoted into a large detached canopy.
    let neighbors=0;
    for(const j of [i-w,i+w,x?i-1:-1,x<w-1?i+1:-1])
      if(Z[j]&&!solid[j]&&abs(Z[j]-z)<.062)neighbors++;
    if(neighbors<2)continue;
    const close=open&&d[i]>.18&&y>h*.36;
    const leaf=close&&x<w-spacing&&abs(data[4*i+1]-data[4*(i+spacing)+1])>9&&
      abs(Z[i+spacing]-z)<.11;
    const unit=z/f,q=spacing*unit;
    const organic=sin(x/step*.21)*sin(y/step*.18)+.6*cos(x/step*.073+y/step*.06);
    const thick=step*unit*(close?8+3*organic:2.5);
    const X=pos(x,z),Y0=Y[i];
    add(X,Y0,z+thick,i,q*.94,q*.95,q*1.2,.85);
    if(leaf){
      const t=noise(x,y),s=q*(.72+.56*t);
      add(X+(t-.5)*q,Y0+(noise(y,x)-.5)*q,z+thick+s,i,s,s*.92,s*1.6,.91+t*.16);
    }
    if(!x||x+spacing>=w||y+spacing>=h||!Z[i-spacing]||!Z[i+spacing]){
      add(X,Y0,z+thick*.5,i,q*.8,q*.82,thick*.51,.74);
    }
  }
  const skyStart=cloud.count;
  if(open){
    // Low-frequency environment independent of the object's UV lookup. Far
    // samples behind thin features use the sky bracketing them on this row.
    const stepSky=max(1,Math.ceil(sqrt(n/max(1,budget-skyStart))));
    const left=new Int32Array(w),right=new Int32Array(w);
    for(let y=0;y<h;y+=stepSky){
      let l=-1,r=-1;
      for(let x=0;x<w;x++){
        const xr=w-1-x;
        const clean=(c:number)=>{
          const i=y*w+c;
          if(sky[i]!==1||!data[4*i+3]||y>=ridge[c]-step*3)return false;
          // Erode the donor mask in both directions. An otherwise bright
          // antialiased roof edge would be stretched across the sky opening.
          for(let j=1;j<=max(2,round(step*3));j++){
            if((c>=j&&sky[i-j]!==1)||(c+j<w&&sky[i+j]!==1)||
              (y>=j&&sky[i-w*j]!==1)||(y+j<h&&sky[i+w*j]!==1))return false;
          }
          return true;
        };
        if(clean(x))l=x;
        if(clean(xr))r=xr;
        left[x]=l;right[xr]=r;
      }
      if(l<0)continue;
      const z=depthAt(0),s=z/f*stepSky;
      for(let x=0;x<w;x+=stepSky){
        if(!data[(y*w+x)*4+3]||(y>ridge[x]+stepSky*4&&!sky[y*w+x]))continue;
        const a=left[x]<0?right[x]:left[x],b=right[x]<0?a:right[x],t=a===b?0:(x-a)/(b-a);
        const c=cloud.count*4;
        add(pos(x,z),floorY(y,z),z,y*w+a,s*.84,s*.84,s*.14);
        if(cloud.count*4>c&&a!==b)for(let k=0;k<3;k++)
          cloud.colors[c+k]=((1-t)*data[4*(y*w+a)+k]+t*data[4*(y*w+b)+k])/255;
      }
    }
  }
  const scene=cloud.finish({width:w,height:h,cx:w*.5,cy:h*.5,fx:f,fy:f});
  return {...scene,latticeCount,primaryCount,environmentStart:skyStart,parts:{structure,hidden,terrain,
    support:skyStart-primaryCount-structure-hidden-terrain,sky:cloud.count-skyStart}};
}
