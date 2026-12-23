import type {Cloud,Pixels} from './cloud';
import type {Place} from './structure';

const {min,max,abs,round,floor,ceil,sin,cos,sqrt,PI}=Math;
const clamp=(x:number,l=0,r=1)=>min(r,max(l,x));
const mix=(a:number,b:number,t:number)=>a+t*(b-a);
const smooth=(x:number)=>{const t=clamp(x);return t*t*(3-2*t)};

/** Fixed relief in camera coordinates. Infer a valley where a large subject
 * hides the horizon. An invented mountain running the full width at a constant
 * elevation otherwise covers the very object the viewer is trying to inspect. */
export function buildTerrain(im:Pixels,d:Float32Array,Z:Float32Array,solid:Uint8Array,sky:Uint8Array,
   ridge:Int32Array,horizon:number,f:number,depthAt:(v:number)=>number,noise:(x:number,y:number)=>number,
   cloud:Cloud,limit:number,add:Place){
  const {width:w,height:h,data}=im,n=w*h;
  const columns:number[]=[];
  for(let x=0;x<w;x++){
    const first=min(h-1,ridge[x]+3),end=min(h,first+max(6,round(h*.045)));
    let valid=true;
    for(let y=first;y<end;y++){
      const i=y*w+x;
      if(!Z[i]||solid[i]||sky[i]||d[i]<.021||d[i]>.126){valid=false;break}
    }
    if(valid)columns.push(x);
  }
  if(!columns.length||limit<=cloud.count)return;
  const plane=depthAt(.017),unit=plane/f;
  const tones=columns.map(x=>min(h-1,ridge[x]+3)*w+x).sort((a,b)=>data[4*a+1]-data[4*b+1]);
  const reference=tones[floor(tones.length*.38)];
  const floorZ=depthAt(.98),base=(h*.5-.5)*floorZ/f;
  const rim=base*.065,half=(w*.5-.5)*unit;
  const span=clamp(h*.24,8,w*.36)*unit;
  const back=plane+span;
  const length=back-floorZ;
  // Estimate a common cell size from the available area, not row order.
  const area=2*half*(base+span+length)+2*length*base;
  const q=max(unit*1.16,sqrt(area/max(1,limit-cloud.count))*1.15);
  const nx=max(1,ceil(2*half/q)),ny=max(2,ceil((base+span*.68)/q));
  const pitch=2*half/nx;
  const lows=new Int32Array(w);
  for(let i=0;i<n;i++)if(solid[i])lows[i%w]=floor(i/w);
  const tops=new Float32Array(w),donors=new Int32Array(w);
  let at=0;
  for(let x=0;x<w;x++){
    while(at+1<columns.length&&abs(columns[at+1]-x)<abs(columns[at]-x))at++;
    const s=donors[x]=columns[at];
    let low=0;
    const r=ceil(w*.10);
    for(let i=max(0,x-r);i<=min(w-1,x+r);i++)low=max(low,lows[i]-abs(x-i));
    const unseen=smooth((abs(x-s)-.005*w)/(.18*w));
    const valley=min(horizon+h*.123,max(low,horizon+h*.043));
    const support=smooth((low-horizon)/(.13*h));
    // A lack of reliable mountain pixels alone is insufficient evidence to
    // erase a real summit. Lower the hidden silhouette only under a subject.
    tops[x]=mix(ridge[x],valley,support*unseen);
  }
  const heights=tops.slice(),radius=max(1,round(w*.009));
  for(let x=0;x<w;x++){
    let sum=0,count=0;
    for(let u=max(0,x-radius);u<=min(w-1,x+radius);u++){
      sum+=heights[u];count++;
    }
    tops[x]=mix(heights[x],sum/count,.68);
  }
  // Trim the underside to the visible near boundary of each column.
  // A single global near plane creates a bare slab in front of distant
  // subjects such as water or a valley. Discard isolated depth outliers.
  const near=new Float32Array(w),foot=new Float32Array(w);
  for(let x=0;x<w;x++){
    const strip=[];
    for(let y=max(0,floor(.94*h));y<h;y++){
      const z=Z[y*w+x];
      if(z)strip.push(z);
    }
    strip.sort((a,b)=>a-b);
    near[x]=max(floorZ,(strip[floor(strip.length*.18)]??floorZ)-q);
  }
  // Keep the established base for photographs with a continuous, near
  // foreground. A substantial distant opening must justify trimming.
  const distantFoot=near.reduce((n,z)=>n+Number(z>floorZ+.22*(plane-floorZ)),0)>.28*w;
  for(let x=0;x<w;x++){
    let edge=near[x];
    for(let i=max(0,x-2*radius);i<=min(w-1,x+2*radius);i++)
      edge=min(edge,near[i]+abs(i-x)*q*.88);
    foot[x]=distantFoot?edge:floorZ;
  }
  // Pick interior foliage/earth donors consistently for adjacent cells.
  // Exclude image borders and the bottom strip, often containing a signature.
  // A lake or valley may have no earth donor on most vertical rays.
  // Reusing one horizontal row would stretch reflections into tall streaks.
  // Sample short, staggered patches from measured, textured near ground.
  const earth:number[]=[];
  if(distantFoot)for(let y=ceil(.61*h);y<.89*h;y+=2)for(let x=1;x<w-1;x+=2){
    const i=y*w+x;
    if(!sky[i]&&!solid[i]&&data[4*i+3]>128&&d[i]>.43&&data[4*i+1]<150)earth.push(i);
  }
  const material=(x:number,t:number)=>{
    const X=clamp(round(x+(sin(t*15+x*.04)+sin(t*7-x*.12))*w*.012),0,w-1);
    const y=clamp(round(h*(.623+.231*t+.023*sin(x*.057+t*4)+.018*noise(x,round(t*13)))),0,h-1);
    if(earth.length>12){
      const row=floor(t*18+sin(.08*x)*.65),col=floor(x*32/w+sin(t*37)*.64);
      const seed=earth[floor(noise(col,row)*earth.length)];
      const i=seed+round(sin(x*.18+t*15)*3)+w*round(3*sin(t*68+x*.06));
      if(i>=0&&i<n&&!sky[i]&&!solid[i]&&data[4*i+3]>128&&d[i]>.34)return i;
      return seed;
    }
    for(let u=y;u<h*.90;u+=2){
      const i=u*w+X;
      if(!sky[i]&&!solid[i]&&data[i*4+3]>128&&d[i]>.33&&data[i*4+1]<150)return i;
    }
    return clamp(round(h*.82),0,h-1)*w+X;
  };
  const lay=(X:number,Y:number,z:number,t:number,x:number,a:number,b:number,c:number)=>{
    const hue=noise(round(X/q),round(z/q+Y/q)),edge=clamp((Y-base+rim)/rim);
    const src=material(x,t),j=cloud.count;
    const tone=.88+.23*hue+.12*sin(39*X+19*Y)*cos(z*48+Y*21);
    add(X,Y,z,src,a,b,c,.95-.2*t);
    if(cloud.count===j)return;
    for(let k=0;k<3;k++){
      const shade=(.235-.052*k)*(.86+.07*cos(100*t)+hue*.17);
      cloud.colors[4*j+k]=clamp(mix(tone*(.85*min(.52,cloud.colors[4*j+k])+.15*shade),shade,edge));
    }
  };
  const by=(x:number)=>(tops[x]+.5-h*.5)*unit;
  // A sloping mountain and forest share one closed contour. The summit
  // extends farther along Z than a low saddle. The side and base reuse
  // these coordinates so neighbouring surfaces meet at their boundaries.
  function crest(x:number){
    return plane+unit*clamp((horizon-tops[x])*.34,-.016*h,.056*h);
  }
  function run(x:number,t:number){
    const undulation=.05*sin(x*.079+7*t)+.028*cos(x*.173+4*t)+.018*sin(x*.31-15*t);
    return mix(crest(x),back,.52*t+.48*sqrt(t)+undulation*sin(PI*t));
  }
  const cutoff=cloud.count+round((limit-cloud.count)*.56);
  for(let ix=0;ix<=nx&&cloud.count<cutoff;ix++){
    const x=round(ix*(w-1)/nx),X=(ix-nx*.5)*pitch;
    const src=donors[x],top=by(x),height=max(q,base-top);
    const rise=clamp((horizon-tops[x])/(h*.11));
    const snow=clamp((horizon+.082*h-tops[x])*unit/height,.02,.62);
    for(let it=0;it<=ny&&cloud.count<cutoff;it++){
      const u=it/ny,t=.48*u+.52*u*u;
      const relief=sin(PI*t)*(.026*sin(x*.081+t*5)+.018*cos(x*.14-t*7));
      const Y=mix(top,base,t+relief),z=run(x,t);
      const j=cloud.count;
      const ridgeT=clamp(t/snow),blend=smooth((ridgeT-.55)/.45);
      const foliage=blend>0&&t<.84;
      const jx=foliage?(noise(x,it)-.5)*q*.36:0;
      const jy=foliage?(noise(it,x)-.5)*q*.35:0;
      const thick=max(q*.8,it?abs(z-run(x,.48*(it-1)/ny+.52*((it-1)/ny)**2))*.88:q*.8);
      const sy=max(q*.64,height*(.58+1.05*u)/ny*.78);
      lay(X+jx,Y+jy,z,t,x,q*.83,sy,thick);
      if(j===cloud.count||blend>=1)continue;
      const y=clamp(round(ridge[src]+3+h*.07*ridgeT),0,h-1),s=y*w+src;
      const donor=d[s]<.106&&d[s]>.02&&!solid[s]&&!sky[s]?s:clamp(ridge[src]+3,0,h-1)*w+src;
      const lighting=.89+.105*rise-.24*ridgeT+.04*sin(x*.064+ridgeT*3)+.038*cos(x*.145-ridgeT*3);
      for(let k=0;k<3;k++){
        const neutral=data[4*reference+k],detail=clamp(data[4*donor+k]-neutral,-38,32);
        const hill=clamp((neutral+.62*detail)*lighting/255);
        cloud.colors[4*j+k]=mix(hill,cloud.colors[4*j+k],blend);
      }
    }
  }
  if(columns.length<=max(2,w*.045))return;
  // Find the observed boundary at each distance, rather than erecting a
  // triangle at both sides of the scene. This keeps foreground trees on
  // the side where the source actually saw them.
  const nz=max(1,ceil(length/q));
  const widthAt=(z:number)=>half*min(1,z/plane);
  const sideLimit=cloud.count+round((limit-cloud.count)*.57);
  for(const dir of [-1,1]){
    const x=dir<0?0:w-1;
    const heights=new Float32Array(nz+1).fill(Infinity);
    for(let y=0;y<h;y++){
      for(let k=0;k<=round(.012*w);k++){
        const i=y*w+x-dir*k,depth=Z[i];
        if(!depth||solid[i])continue;
        const j=clamp(round((depth-floorZ)/length*nz),0,nz);
        heights[j]=min(heights[j],(y+.5-h*.5)*depth/f);
      }
    }
    // Fill depth intervals between sparse samples. Anchor the far edge to the mountain.
    const far=clamp(round((crest(x)-floorZ)/length*nz),1,nz);
    if(!isFinite(heights[0]))heights[0]=base;
    heights[far]=by(x);
    let prev=0;
    for(let j=1;j<=far;j++)if(isFinite(heights[j])){
      for(let k=prev+1;k<j;k++)heights[k]=mix(heights[prev],heights[j],(k-prev)/(j-prev));
      prev=j;
    }
    for(let j=far+1;j<=nz;j++){
      const z=floorZ+length*j/nz;
      let t=0;
      while(t<1&&run(x,t)<z)t+=.02;
      heights[j]=mix(by(x),base,clamp(t));
    }
    const sideStep=max(q,sqrt(length*base*2/max(1,sideLimit-cloud.count)*1.35));
    for(let k=0;k<=nz&&cloud.count<sideLimit;k++){
      const z=floorZ+length*k/nz;
      if(z<foot[x]-q)continue;
      const top=min(base,max(by(x)-q,heights[k]));
      const layers=max(1,ceil((base-top)/sideStep));
      for(let j=0;j<=layers&&cloud.count<sideLimit;j++){
        const t=j/layers,Y=mix(top,base,t);
        const rib=sin(PI*t)*q*(noise(k,j)-.45);
        const u=clamp(round(x-dir*w*(.053+.12*sin(PI*k/nz)+.036*sin(6*t+k*.085)+.05*noise(k,j))),0,w-1);
        lay((widthAt(z)+rib)*dir,Y,z,t,u,sideStep*.86,sideStep*.87,q*.88);
      }
    }
  }
  const floorStep=max(q*1.28,sqrt(2*half*length/max(1,limit-cloud.count))*1.1);
  const layers=max(1,ceil(length/floorStep));
  for(let j=0;j<=layers&&cloud.count<limit;j++){
    const z=floorZ+length*j/layers,extent=widthAt(z),size=max(1,ceil(2*extent/floorStep));
    for(let k=0;k<=size&&cloud.count<limit;k++){
      const x=round(k*(w-1)/size);
      if(z<foot[x]-floorStep)continue;
      const first=cloud.count;
      lay((2*k/size-1)*extent,base,z,1,x,floorStep*.83,q*.68,floorStep*.83);
      if(!distantFoot||cloud.count===first)continue;
      const donor=material(x,clamp(1-(z-foot[x])/length));
      for(let c=0;c<3;c++){
        const i=4*first+c;
        cloud.colors[i]=mix(cloud.colors[i],data[4*donor+c]/255,.51+.09*noise(x,j));
      }
    }
  }
}
