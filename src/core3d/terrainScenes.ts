import { Cloud, type Pixels, type Bind } from './cloud';
import type { GaussianCloud } from './types';

type Stop = [number,number];
type Tuning = {focusX:number,focusY:number,intensity:number,route?:Stop[]};
type Point = [number,number,number];
type RGB = [number,number,number];
const { abs, cos, sin, floor, max, min, sqrt, PI } = Math;
const tau = 2 * PI;
const clamp = (a:number) => max(0,min(a,1));
const smooth = (a:number) => { const t=clamp(a); return t*t*(3-2*t); };
const scale = (color:RGB, amount:number):RGB => [color[0]*amount,color[1]*amount,color[2]*amount];
const rgb = (color:number):RGB => [(color>>>16)/255,(color>>8&255)/255,(color&255)/255];
const mix = (a:RGB,b:RGB,f:number):RGB => [a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f,a[2]+(b[2]-a[2])*f];
const light = ([r,g,b]:RGB) => .25*r+.64*g+.11*b;

// Work in the reference camera's image plane, then lift every dab into its
// physical depth. This keeps silhouettes intact as the source's aspect changes.
function palette(image:Pixels, depth:Float32Array, capacity:number,bind?:Bind) {
  const {width:w,height:h,data}=image;
  const cloud=new Cloud(capacity);
  let seed=473;
  const rand=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
  const jitter=(n:number)=>(rand()*2-1)*n;
  const pixel=(u:number,v:number)=>min(w-1,floor(clamp(u)*w))+min(h-1,floor(clamp(v)*h))*w;
  const color=(i:number):RGB=>data[4*i+3] ? [data[4*i]/255,data[4*i+1]/255,data[4*i+2]/255] : [0,0,0];
  const alpha=(i:number)=>data[i*4+3]/255;
  let sky=0;
  for(let i=0;i<80;i++) if(depth[pixel(i/80,.06)]<.042)sky++;
  const open=sky>23 && depth.some(d=>d>.075);
  function dot(x:number,y:number,z:number,ink:RGB,sx:number,sy=sx,opacity=1,angle=0,sz=sy){
    if(opacity<=.002 || cloud.count>=capacity)return;
    const f=1+z/3.25;
    const k=cloud.add(x*f,y*f,z,...ink,clamp(opacity),sx*f,sy*f,sz*f);
    if(angle){cloud.rotations[k]=cos(angle*.5);cloud.rotations[k+3]=sin(angle*.5);}
  }
  function line(a:Point,b:Point,ink:RGB,r:number,opacity=1){
    const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2];
    const length=Math.hypot(dx,dy),steps=max(1,Math.ceil(length/.021));
    for(let j=0;j<steps;j++){
      const t=(j+.5)/steps;
      dot(a[0]+dx*t,a[1]+dy*t,a[2]+dz*t,ink,max(r,length*.63/steps),r,opacity,Math.atan2(dy,dx));
    }
  }
  return {cloud,bind,depth,open,color,alpha,pixel,rand,jitter,dot,line,aspect:w/h};
}
type Paint = ReturnType<typeof palette>;

// Cartographic relief. The surface and the contours share a single height field.
// These are artistic isopleths of the photograph, not measured elevation data.
function atlas({cloud,bind,depth,open,color,alpha,pixel,dot,line,aspect,jitter}:Paint, intensity:number, route?:Stop[]) {
  const gold=rgb(0xffcf72), cream=rgb(0xffedb5), copper=rgb(0xb57b3e);
  const w=min(1.03,max(.69,.86*aspect));
  const shore=(u:number)=>.626+.012*sin(11*u)-.018*cos(4*u);
  const levels=7+intensity*22;
  const n=352,m=302,field=new Float32Array(n*m),height=new Float32Array(n*m);
  const xx=(u:number)=>w*u;
  const front=(u:number)=>.68-.312*abs(u)-.056*u;
  const back=(u:number)=>open?-.991:-.74+.14*abs(u)+.024*u;
  const edgeZ=(u:number,v:number)=>.56-.62*v-.17*u-.402*clamp((v-shore(u))/(1-shore(u)));
  for(let y=0;y<m;y++)for(let x=0;x<n;x++){
    const i=y*n+x,u=x/(n-1),v=y/(m-1),s=pixel(u,v);
    const ridge=sin(19*u+4*sin(8*v+3*u))+sin(15*v+6*u)+.48*sin(41*u-10*v+sin(25*v));
    field[i]=.48*depth[s]+.20*light(color(s))+.071*ridge+.18*v;
  }
  // Separable blur on the scalar field, retaining the photograph's fine texture.
  const copy=new Float32Array(field.length);
  for(let pass=0;pass<18;pass++){
    const step=pass%2?n:1;
    copy.set(field);
    for(let y=3;y<m-3;y++)for(let x=3;x<n-3;x++){
      const i=y*n+x;
      field[i]=(copy[i]*4+2*(copy[i-step]+copy[i+step])+copy[i-step*2]+copy[i+step*2])*.1;
    }
  }
  // A monotone cross section keeps even the shortest edge wide enough for
  // travel points. Every contour, grid line and marker shares this projection.
  const surface=(u:number,v:number,h:number)=>{
    const rim=shore(u), distance=(v-rim)/(1-rim);
    const rear=.014-.048*u+.016*sin(u*8);
    if(distance<0)return back(u)*(1-v/rim)+rear*v/rim-.132*(h-.44);
    return rear+(front(u)-rear)*distance-.132*(h-.44)*(1-distance);
  };
  const point=(u:number,v:number,h:number):Point=>[xx(u),surface(u,v,h),edgeZ(u,v)-.31*h];
  for(let y=0;y<m;y++)for(let x=0;x<n;x++){
    const i=y*n+x,u=2*x/(n-1)-1,v=y/(m-1);
    const s=pixel(.5+.5*u,v),c=color(s),l=light(c);
    const relief=field[i],slope=(field[i-1]??relief)-relief;
    const p=point(u,v,relief); height[i]=p[1];
    const tint=mix(rgb(0x021822),rgb(0x226768),clamp(l*1.14));
    const ink=mix(tint,c,.79-.74*smooth((v-shore(u)+.088)/.135));
    if(open&&v<.55&&depth[s]<.011) continue;
    const dy=(field[i-n]??relief)-relief;
    const shade=.99+max(-.45,min(.48,slope*20+dy*17))+jitter(.044);
    const sy=abs(height[i]-(height[i-n]??height[i]));
    const index=cloud.count;
    dot(...p,scale(ink,shade),.0046,max(.0034,min(.017,sy*.84)),alpha(s),0,.005);
    if(cloud.count>index)bind?.(index,s);
  }
  // Interpolate every level crossing rather than painting bands on a texture.
  const crossing=(a:number,b:number,u:number,v:number,du:number,dv:number)=>{
    if(v<shore(u) || v>.98 || cloud.count>177000)return;
    const q=field[a]*levels,r=field[b]*levels;
    if(floor(q)===floor(r))return;
    const level=Math.ceil(min(q,r)),t=(level-q)/(r-q);
    const p=point(u+t*du,v+t*dv,level/levels);
    const major=level%4===0;
    dot(p[0],p[1]+.006,p[2]-.022,rgb(0x00151c),.004,.003,.54);
    dot(p[0],p[1],p[2]-.042,major?cream:gold,major?.0037:.0031,major?.0027:.0022,major?.96:.63);
  };
  const dx=2/(n-1),dy=1/(m-1);
  for(let y=4;y<m-5;y++)for(let x=4;x<n-5;x++){
    const i=y*n+x,u=x*dx-1,v=y*dy;
    crossing(i,i+1,u,v,dx,0);crossing(i,i+n,u,v,0,dy);
  }
  for(let i=0;i<=480;i++){
    const u=i/240-1,z=edgeZ(u,1)-.31*field[(m-1)*n+Math.round((u+1)*.5*(n-1))];
    for(let k=0;k<34;k++){
      const f=k/33;
      const ink=[0,3,29,31].includes(k)?(k===3?gold:copper):scale(rgb(u<0?0x184350:0x102e3b),1+jitter(.1)-f*.32);
      dot(xx(u),front(u)+.169*f,z-.027,ink,.004,.0037);
    }
    if(!(i%4))line([xx(u),front(u)+.034,z-.050],[xx(u),front(u)+(i%20?.053:.086),z-.050],cream,.0017,.88);
  }
  // Convert projected map coordinates to the same relief as the contour ink.
  // Bilinear interpolation keeps a continuous route over short terrain steps.
  function map(x:number,y:number):Point {
    const u=2*x-1, v=shore(u)+(1-shore(u))*y;
    const a=x*(n-1), b=v*(m-1), i=min(n-2,floor(a)), j=min(m-2,floor(b));
    const row=(k:number)=>field[n*k+i]*(1-a+i)+field[n*k+i+1]*(a-i);
    return point(u,v,row(j)*(1-b+j)+row(j+1)*(b-j));
  }
  // Engraved graticule and small registration crosses.
  for(let i=1;i<12;i++){
    for(let j=0;j<=125;j++){
      const [x,y,z]=map(i/12,j/125);
      dot(x,y,z-.018,cream,.0012,.003,.22);
    }
    for(let j=1;j<6;j++){
      const [x,y,z]=map(i/12,j/6);
      for(const a of [0,PI/2])dot(x,y,z-.021,cream,.007,.0013,.78,a);
    }
  }
  for(let j=1;j<6;j++)for(let i=0;i<=315;i++){
    const [x,y,z]=map(i/315,j/6);
    dot(x,y,z-.018,cream,.004,.0013,.2);
  }
  // Only use the illustrative traverse when no route was provided. Bound the
  // work for dense tracks, retaining both endpoints and the order of stops.
  const path:Stop[]=[], pins:number[]=[];
  if(route){
    const count=min(1024,route.length);
    for(let i=0;i<count;i++){
      const [x,y]=route[Math.round(i*(route.length-1)/max(1,count-1))];
      if(Number.isFinite(x)&&Number.isFinite(y))path.push([clamp(x),clamp(y)]);
    }
    const marks=min(path.length,24);
    for(let i=0;i<marks;i++)pins.push(Math.round(i*(path.length-1)/max(1,marks-1)));
  } else {
    for(let i=0;i<=96;i++){
      const t=i/96;
      path.push([.09+.82*t,.57-.31*t+.134*sin(t*13)+.081*sin(t*25)]);
    }
    pins.push(0,48,96);
  }
  const lengths=path.map(([x,y],i)=>i?Math.hypot(2*w*(x-path[i-1][0]),.74*(y-path[i-1][1])):0);
  const step=max(.0035,lengths.reduce((a,b)=>a+b,0)/5000);
  const vermilion=rgb(0xff5729),tar=rgb(0x071c25);
  for(let i=1;i<path.length;i++){
    const [a,b]=path[i-1], [c,d]=path[i], samples=Math.ceil(lengths[i]/step);
    for(let j=0;j<samples;j++){
      const f=j/samples, [x,y,z]=map(a+(c-a)*f,b+(d-b)*f);
      dot(x,y,z-.065,tar,.009,.009,.90);
      dot(x,y,z-.078,vermilion,.0055);
      dot(x,y-.002,z-.081,cream,.002,.0018,.39);
    }
  }
  for(const i of pins){
    const [x,y,z]=map(...path[i]);
    const end=i===0||i===path.length-1;
    const ink=i===0?rgb(0x3fe7c3):vermilion;
    const rise=end?.104:.048, r=end?.028:.017;
    dot(x,y,z-.09,tar,.024,.009);
    dot(x,y,z-.10,cream,.014,.006);
    line([x,y,z-.105],[x,y-rise,z-.105],cream,.0028);
    for(let k=0;k<48;k++){
      const a=tau*k/48;
      dot(x+cos(a)*r,y-rise+sin(a)*r,z-.128,cream,.0029);
      dot(x+cos(a)*r*.54,y-rise+sin(a)*r*.54,z-.123,ink,r*.33);
    }
    dot(x,y-rise,z-.137,cream,r*.31);
    dot(x,y-rise,z-.116,ink,.043,.043,.31);
  }
  // Suspended eight-point compass and a graduated azimuth dial.
  const cx=.765,cy=-.829;
  for(let i=0;i<240;i++){
    const a=i*tau/240,rad=(r:number):Point=>[cx+cos(a)*r,cy+sin(a)*r,-.16];
    dot(...rad(.191),gold,.0024,.0024,.79);
    if(!(i%3))line(rad(.151),rad(i%15?.159:.18),cream,.0018);
    if(!(i%30))for(const s of [-1,1])for(let j=0;j<10;j++){
      const t=(j+.5)*.0028;
      line(rad(i%60?.084:.151),[cx-s*sin(a)*t,cy+s*cos(a)*t,-.16],s>0?copper:cream,.0019);
    }
  }
  dot(cx,cy,-.19,cream,.014);
  for (let i=0;i<240;i++){
    const a=tau*i/240;
    if(i%4===0) dot(cx+.216*cos(a),cy+.216*sin(a),-.15,copper,.0025,.0025,.8);
  }
  // A perforated brass bezel surrounds the printed north star.
  for(let i=0;i<24;i++){
    const a=i*tau/24,rr=(r:number):Point=>[cx+cos(a)*r,cy+sin(a)*r,-.2];
    line(rr(.195),rr(i%6===0?.237:.202),gold,.0017,.81);
  }
  if(open && aspect>=1){
    const x=-.787,y=-.793;
    for(let i=0;i<=40;i++){
      const a=x-.16+i*.008;
      line([a,y,.43],[a,y-(i%10===0?.051:i%5===0?.036:.017),.43],gold,.0013,.8);
    }
    line([x-.16,y+.016,.43],[x+.165,y+.016,.43],cream,.0016,.85);
    line([x-.16,y+.029,.43],[x+.165,y+.029,.43],copper,.0016,.76);
    for(let i=0;i<4;i+=2)line([x-.16+i*.08,y+.022,.43],[x-.08+i*.08,y+.022,.43],gold,.0045,.91);
  }
  for(let i=0;i<4;i++){
    const x=(i%2?1:-1)*(w+.065),y=i<2?-.44:.51;
    line([x-.027,y,.12],[x+.027,y,.12],gold,.002);
    line([x,y-.027,.12],[x,y+.027,.12],gold,.002);
  }
  return cloud.finish();
}

export function terrainScene(id:'atlas'|'voxel'|'tide', image:Pixels, depth:Float32Array,
  tuning:Tuning={focusX:0,focusY:0,intensity:.5},bind?:Bind):GaussianCloud {
  if(depth.length!==image.width*image.height || image.data.length!==depth.length*4 || !depth.every(Number.isFinite)){
    throw new Error('空间照片与深度数据不匹配。');
  }
  const data=palette(image,depth,id==='atlas'?224000:id==='voxel'?218000:216000,bind);
  const intensity=Number.isFinite(tuning.intensity)?clamp(tuning.intensity):.5;
  if (!image.data.some((v,i)=>i%4===3 && v>0)) return data.cloud.finish();
  if(id==='atlas')return atlas(data,intensity,tuning.route);
  if(id==='voxel')return voxel(data,intensity);
  return tide(data,intensity);
}

// A face-by-face voxel relief. Short oriented strokes fill each exposed plane,
// so edges stay stepped when rotating instead of becoming a point grid.
function voxel({cloud,bind,depth,open,color,alpha,pixel,dot,rand,jitter,aspect}:Paint,intensity:number){
  const w=min(.966,max(.57,.79*aspect)), h=min(1.41,max(1,1.8/aspect));
  const n=min(83,Math.round(94*w)),m=Math.round(n*h/(2*w)),a=2*w/n;
  function block(x:number,y:number,z:number,r:number,b:number,c:RGB,lit=1){
    const side=r*.43, rise=r*.36;
    const face=scale(c,lit);
    const top=mix(face,rgb(0xfffcea),.34), shade=scale(face,.53);
    const size=.171*r;
    for(let i=0;i<4;i++)for(let j=0;j<4;j++){
      const u=(i+.5)/4, v=(j+.5)/4;
      dot(x+(u-.5)*r,y+(v-.5)*b,z,face,size,.171*b,1,0,size);
      if(j<2){
        const f=(j+.5)/2;
        dot(x+r*.5+side*f,y+(u-.5)*b-rise*f,z+side*f,shade,.141*r,.18*b,1,0,.135*r);
        dot(x+(u-.5)*r+side*f,y-b*.5-rise*f,z+side*f,top,.19*r,.13*r,1,0,.134*r);
      }
    }
  }
  const ground=(u:number)=>.57-.291*abs(u)-u*.05;
  const palette=[0x3756ac,0x3c77e3,0x43a5f7,0x8bdbff,0xeafffb].map(rgb);
  const rolling=.7+.3*smooth((aspect-.65)/.9);
  // The rear atmosphere is a stack of luminous, offset cumulus terraces.
  function cumulus(x:number,y:number,z:number,r:number){
    const heights=[1,1,2,2,3,4,4,4,3,3,2,2,2,1,1,1];
    for(let i=0;i<heights.length;i++)for(let j=0;j<heights[i];j++){
      block(x+(i-7)*r,y-j*r,z+.02*(i%3),r,r,palette[j===heights[i]-1?4:j===0?1:3]);
    }
    for(let i=0;i<5;i++)block(x+(i-6)*r,y+1.35*r,z+.11,r,r*.41,palette[2]);
  }
  cumulus(-.547,-.675,.4,.047*rolling);
  cumulus(.64,-.67,.48,.038*rolling);
  cumulus(.18,-.522,.51,.021);
  for(let i=-5;i<=5;i++)for(let j=-5;j<=5;j++){
    if(i*i+j*j>29)continue;
    const tone=j<-1?0xffec97:j<3?0xffc54e:0xff8c25;
    block(.193+.034*i,-.739+.034*j,.62,.034,.034,rgb(tone));
  }
  for(let k=0;k<10;k++){
    const x=jitter(.93),y=-.7+jitter(.204);
    if (Math.hypot(x-.193,y+.739)>.23) block(x,y,.56,.012,.014,palette[3]);
  }
  // Estimate a distant reference for each row. A closer silhouette above
  // that plane (e.g. a building in front of a mountain) can be extruded
  // independently of its surroundings without treating darkness as height.
  const horizon=new Float32Array(m),row=new Float32Array(n);
  for(let j=0;j<m;j++){
    for(let i=0;i<n;i++)row[i]=depth[pixel((i+.5)/n,(j+.5)/m)];
    horizon[j]=row.sort()[floor(n*.19)];
  }
  // A column has a fixed maximum height. Keep its closest sample per course
  // before filling any gaps, so alternating near/far pixels cannot exhaust
  // the cloud budget and cut off later columns.
  type Brick={z:number,c:RGB,j:number};
  const zero=Math.ceil(1.01/a), column:Array<Brick|undefined>=Array(zero+Math.ceil(.61/a)+1);
  for(let i=0;i<n;i++){
    const u=(i+.5)/n,x=2*u-1;
    column.fill(undefined);
    for(let j=0;j<m;j++){
      const v=(j+.5)/m,p=pixel(u,v);
      if(!alpha(p)||(open&&depth[p]<.018&&v<.63))continue;
      const raw=mix(color(p),mix(color(pixel(u-.27/n,v)),color(pixel(u+.27/n,v)),.5),.34),l=light(raw);
      const c=raw.map(t=>Math.round(clamp(-.026+1.12*l+1.83*(t-l))*12)/12) as RGB;
      const d=Math.round(depth[p]*24)/24;
      // Thin details like fence posts should not grow into towers.
      const proximity=(du:number)=>smooth((depth[pixel(u+du/n,v)]-horizon[j]-.048)/.142);
      const support=(proximity(-2)+proximity(-1)+proximity(1)+proximity(2))*.25;
      const landmark=proximity(0)*(.22+.78*support)*smooth((.72-v)/.23)*smooth(v/.17);
      const z=.34-.67*d-.155*v-.09*x-landmark*(.12+.22*intensity);
      const bend=-.033*x+(.521-ground(x))*(1-v*v*v);
      const lift=intensity*(.25*landmark+.134*(1-v));
      const row=zero+Math.round(max(-1.01,ground(x)-(1-v)*(h-.051)+bend-lift)/a);
      if(!column[row]||column[row].z>z)column[row]={z,c,j};
    }
    let last=-1;
    for(let k=0;k<column.length;k++){
      const brick=column[k];
      if(!brick)continue;
      const prev=column[last];
      // Fill disoccluded courses with shaded masonry, keeping transparent
      // gaps in cut-out photographs. Use a brighter edge on a raised roof.
      if(prev&&brick.j===prev.j+1)for(let t=last+1;t<k;t++){
        const f=(t-last)/(k-last),shade=(i+2*t)%5===0?.84:1;
        const ink=mix(prev.c,brick.c,f);
        block(x*w,(t-zero)*a,prev.z+(brick.z-prev.z)*f,a,a*1.02,ink,shade);
      }
      const roof=prev&&prev.z-brick.z>.095;
      const tint=roof?mix(brick.c,rgb(0xffdfab),.24):brick.c;
      const index=cloud.count;
      block(x*w,(k-zero)*a,brick.z,a,a*1.02,tint,1.01-.065*(k%2)+.049*sin(i*4+k));
      if(bind){
        const source=pixel(u,(brick.j+.5)/m);
        for(let t=index;t<cloud.count;t++)bind(t,source);
      }
      last=k;
    }
  }
  // The cliff beneath the image has staggered basalt columns and an eroded
  // underside, with a separate turf course sampled from the photo.
  for(let i=0;i<42;i++){
    const x=(i+.5)/21-1, r=2*w/42;
    const base=ground(x)-.033*x-.022,z=-.675+.137*abs(x)-.042*x;
    const levels=3+Math.round((1-abs(x))*1.8+rand()*1.7);
    for(let k=0;k<levels;k++){
      const turf=color(pixel(.5+.5*x,.92+rand()*.08));
      const g=mix(rgb(0x8fce42),turf,.46);
      const stone=scale(rgb([0x404561,0x5e536e,0x594650,0x2c3149,0x714e49][floor(rand()*5)]),1.19-.10*k);
      block(x*w,base+(k+.4)*r,z-.016*k,r,r,k===0?g:k===1?scale(turf,.68):stone,x<0?1:.79);
    }
    if(rand()<.24)block(x*w,base+levels*r+.056,z+.09,r*.46,r*.47,rgb(0x7187a4));
  }
  // A pair of staggered, stepped firs is rooted in the closest turf.
  for (const [x,r] of [[.81,.029],[.68,.018],[-.78,.019]]){
    const base=ground(x)-.033*x-.036;
    for(let j=0;j<5;j++)block(x*w,base-r*j,-.755,r*.68,r,rgb(0x70412b));
    const rows=[3,2,1,2,1,1,0];
    for(let j=0;j<rows.length;j++) for(let i=-rows[j];i<=rows[j];i++){
      const ink=rgb(i<0?0x458d45:i>0?0x15534a:0x327053);
      block(x*w+r*i,base-r*(j+2),-.79-r*(.52*abs(i)+.1*j),r,r,ink,.95+j*.057+jitter(.079));
    }
  }
  // Wildflowers add a finer course at the rim.
  for(let i=0;i<22;i++){
    const x=jitter(.96), y=ground(x)-.033*x-.036;
    const r=.009+rand()*.007;
    block(x*w,y-r,-.787,r*.53,r*2,rgb(0x297442));
    block(x*w,y-r*2,-.8,r,r,rgb(i%2?0xffb523:0xff6852));
  }
  // Pixel-scale glints.
  for(let i=0;i<75;i++){
    const x=jitter(1.075),y=jitter(.86),z=.67*rand();
    if(abs(x)<w && y>-.55)continue;
    const s=.002+rand()*.004;
    dot(x,y,z,rgb(0xfff6b6),s*2,s*.65,.9);
    dot(x,y,z,rgb(0xfff6b6),s*.65,s*2,.9);
  }
  return cloud.finish();
}

// A shared shoreline for the subject and its mirror image. Farther reflections
// break into horizontal glints as the reconstructed camera approaches the water.
function tide({cloud,bind,depth,open,color,alpha,pixel,dot,line,aspect,rand,jitter}:Paint,intensity:number){
  const width=min(1.047,max(.66,.87*aspect)), height=min(1.31,max(1.04,1.79/aspect));
  // A waterline is a cut through the photo, not a vertical stretch. Keep the
  // skyline fixed and take the reflected samples from above the new cut.
  const cut=1-.38*intensity, sea=.293-height*(1-cut), sunset=.285;
  const extent=.987-sea, shoreZ=-.395;
  const dusk=rgb(0x202240),apricot=rgb(0xff9267),yellow=rgb(0xffdf9a),plum=rgb(0x4a2542),cream=rgb(0xfff2c7);
  const ring=(u:number,v:number)=>.94+.06*sin(18*u+4*v)+.024*sin(38*u+3*v);
  const sunY=open?-.541:-.62;
  for(let j=0;j<180;j++){
    const angle=tau*rand(),r=.36+.091*rand(),s=.084+rand()*.085;
    dot(sunset+cos(angle)*r,sunY+sin(angle)*r,.891,apricot,s,s,.063,0,.014);
  }
  // Amber disc with a gradient and a handful of fine rim glints.
  const sunR=open?.412:.384;
  for(let i=0;i<15700;i++){
    const theta=tau*rand(),r=sunR*sqrt(rand());
    const x=cos(theta)*r,y=sin(theta)*r;
    const f=clamp((y+sunR)/(sunR*2));
    const ink=mix(cream,apricot,smooth((f-.08)/.85));
    dot(sunset+x,sunY+y,.73+.043*(r/sunR)**2,scale(ink,.97+rand()*.064),.008,.0065);
    if(i<940)dot(sunset+(sunR+.003)*cos(theta),sunY+(sunR+.003)*sin(theta),.69,cream,.0033,.002,.66,theta+PI/2);
  }
  for(let k=0;k<15;k++){
    const mid=jitter(.79), length=.056+rand()*.302, base=-.277-rand()*.421;
    const tone=mix(plum,apricot,rand());
    for(let i=0;i<108;i++){
      const t=jitter(1),e=(1-t*t);
      dot(mid+t*length,base+.011*t+e*jitter(.009)+.007*sin(4*t+k),.585+.04*rand(),tone,.022,.0012+rand()*.002,e*.56);
    }
  }
  const n=442,m=268;
  const reflectedSun=(x:number,dist:number)=>{
    const t=(x-sunset)**2+(sea-dist*height-sunY)**2;
    return smooth((sunR*sunR+.027-t)/.055);
  };
  for(let j=0;j<m;j++)for(let i=0;i<n;i++){
    const u=(i+.5)/n,v=cut*(j+.5)/m,p=pixel(u,v),d=depth[p],a=alpha(p);
    if(!a)continue;
    const dist=cut-v, x=(u*2-1)*width, y=sea-height*dist;
    const z=shoreZ+(.43-.674*d-.297*v-shoreZ)*smooth(dist/.124);
    const outer=ring(u,v)-abs(x/width)-.17*(1-v)**2;
    const edge=smooth((outer+jitter(.043))/.114);
    const mask=edge*smooth((v+.023*sin(16*u)+jitter(.019))/.091);
    const sky=open?(1-smooth((d-.005)/.016))*(1-smooth((v-.49)/.26)):0;
    const envelope=mask*a*(1-sky);
    const raw=color(p),l=light(raw);
    const t=clamp(.16+(.36-.31*d)*Math.exp(-((x-sunset)**2)*2.9));
    const ink=mix(raw,mix(dusk,yellow,l),t);
    const tone:RGB=[ink[0]*1.15+.085*(1-d),ink[1]*.90,ink[2]*.87+.034];
    const index=cloud.count;
    if(envelope>.035)dot(x,y,z,scale(tone,.64+.36*smooth(dist/.061)),width*.00366,height*cut*.00297,envelope,0,.005);
    if(cloud.count>index)bind?.(index,p);
    if(i%2)continue;
    // Shallow ripples get wider and more irregular towards the viewer. Mirror
    // from the sampled mountain silhouette, so the sun only shows in open sky.
    const travel=dist/cut,ripple=sin(183*dist+sin(x*14))*sin(71*dist+x*17);
    const mx=x+(.001+.023*travel)*(ripple+jitter(.5));
    const my=sea+.002+dist*height*.926+(.0007+.008*travel)*(ripple+jitter(.6));
    const tLake=(my-sea)/extent, mz=shoreZ-.67*tLake;
    const edgeFade=smooth((v-.12*abs(mx)+jitter(.052)+.034*sin(mx*21))/.156);
    const fade=edge*a*edgeFade*smooth((1-tLake-.118*abs(mx)+jitter(.072)+.035*sin(21*mx))/.212);
    const mirror=mix(tone,mix(plum,apricot,.04+.16*ripple),.16+.18*travel);
    const disc=reflectedSun(mx,dist+ripple*.023+jitter(.01));
    const skyTone=mix(rgb(0x513352),mix(apricot,yellow,.38+ripple*.23),disc*clamp(.73+.43*ripple));
    const wash=mix(mirror,skyTone,sky*.87);
    const glow=Math.exp(-((mx-sunset)**2)/(.005+.056*tLake));
    const tint=mix(wash,apricot,glow*.46*(1-travel*.41));
    dot(mx,my,mz,scale(tint,.79+jitter(.108)),.0064+rand()*(.002+.018*travel),.00175+rand()*.0011,fade*.93);
  }
  // Shoreline contact shadows with broken copper edges.
  for(let i=0;i<360;i++){
    const x=(i/180-1)*width*.876;
    dot(x,sea,shoreZ-.012,dusk,.009,.0043,.81);
    if(sin(28*x)+.6*cos(91*x)>.16)dot(x,sea+.005,shoreZ-.022,apricot,.008,.001,.54);
  }
  // Reflection of the illuminated solar disc broken into staggered ribbons.
  for(let i=0;i<1250;i++){
    const t=rand(),spread=.02+.092*t;
    const x=sunset+jitter(spread)+.028*sin(t*181);
    dot(x,sea+.008+t*min(height*cut*.86,extent*.873),shoreZ-.057-.675*t,mix(yellow,cream,rand()),
      .003+.022*rand(),.00075+.00067*rand(),(.084+.51*rand())*(1-.7*t));
  }
  for(let i=0;i<4200;i++){
    const t=rand(),x=jitter(width)*(1-.21*t*t);
    const ridge=sin(t*211+sin(22*x))*sin(x*8+t*306);
    const strength=Math.exp(-((x-sunset)**2)/(.006+.06*t));
    const ink=mix(apricot,cream,strength);
    dot(x,sea+t*min(extent*.922,height*cut*.868),shoreZ-.036-.63*t,ink,.004+rand()*.028,.0009,
      max(0,ridge+.21)*(.097+strength*.91)*(1-t*.78));
  }
  // Reed silhouettes break the water line. Their reflected stems are flecked
  // rather than drawn continuously to leave the surface light and translucent.
  for(const dir of [-1,1])for(let k=0;k<91;k++){
    const root=dir*width*(.57+rand()*.45),y=sea+.048+jitter(.032);
    const rise=.034+.38*rand()*(abs(root/width)-.47)*1.52;
    const lean=jitter(.092),z=shoreZ-.106-rand()*.15;
    const reed=mix(rgb(0x140f26),rgb(0x70322e),rand()*.64);
    for(let j=0;j<=22;j++){
      const t=j/22,x=root+lean*t*t;
      dot(x,y-rise*t,z,reed,.009,.0017,.94,Math.atan2(-rise,2*lean*t));
      if(j%2===0)dot(x+jitter(.012),y+rise*t*.56,z-.189,reed,.009,.0019,.64);
      if(j>12 && k%3===0){
        const ax=x+jitter(.013);
        line([x,y-rise*t,z],[ax,y-rise*t-.018,z],reed,.0022);
        dot(ax,y-rise*t-.019,z-.005,apricot,.0015,.0011,.59);
      }
    }
  }
  for(let j=0;j<6;j++){
    const x=-.82+j*.111,y=-.652-.053*sin(j*1.6)-.023*j;
    const s=.022+rand()*.036,z=.19+rand()*.077;
    for(const side of [-1,1])for(let k=0;k<13;k++){
      const t=k/12,arc=-sin(2.7*t)*.44+side*t*.31;
      dot(x+side*s*t,y+s*arc,z,scale(cream,.93),s*.106,s*.042,.97,side*(-cos(2.7*t)+.31*side));
    }
  }
  return cloud.finish();
}
