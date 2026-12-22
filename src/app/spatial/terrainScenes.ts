import { Cloud, type Pixels } from './cloud';
import type { GaussianCloud } from './types';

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
function palette(image:Pixels, depth:Float32Array) {
  const {width:w,height:h,data}=image;
  const capacity=239000;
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
  return {cloud,depth,open,color,alpha,pixel,rand,jitter,dot,line,aspect:w/h};
}
type Paint = ReturnType<typeof palette>;

// Cartographic relief. The surface and the contours share a single height field.
// These are artistic isopleths of the photograph, not measured elevation data.
function atlas({cloud,depth,open,color,alpha,pixel,dot,line,aspect,jitter}:Paint) {
  const gold=rgb(0xffcf72), cream=rgb(0xffedb5), copper=rgb(0xb57b3e);
  const w=min(1.03,max(.69,.86*aspect));
  const shore=(u:number)=>.625+.022*sin(11*u)-.043*cos(4*u);
  const n=352,m=302,field=new Float32Array(n*m),height=new Float32Array(n*m);
  const xx=(u:number)=>w*u;
  const front=(u:number)=>.665-.383*abs(u)-.065*u;
  const back=(u:number)=>open?-.991:-.74+.14*abs(u)+.024*u;
  const edgeZ=(u:number,v:number)=>.56-.98*v-.18*u;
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
  const surface=(u:number,v:number,h:number)=>back(u)*(1-v)+.664*v+(front(u)-.664)*v**3-(h*.116+.015)*smooth((1-abs(u))*5)*smooth((1-v)*4);
  const point=(u:number,v:number,h:number):Point=>[xx(u),surface(u,v,h),edgeZ(u,v)-.31*h];
  for(let y=0;y<m;y++)for(let x=0;x<n;x++){
    const i=y*n+x,u=2*x/(n-1)-1,v=y/(m-1);
    const s=pixel(.5+.5*u,v),c=color(s),l=light(c);
    const relief=field[i],slope=(field[i-1]??relief)-relief;
    const p=point(u,v,relief); height[i]=p[1];
    const tint=mix(rgb(0x021822),rgb(0x226768),clamp(l*1.14));
    const ink=mix(tint,c,.79-.74*smooth((v-shore(u)+.088)/.135));
    if(open&&v<.55&&depth[s]<.011) continue;
    const shade=.99+max(-.27,min(.33,slope*9))+jitter(.054);
    const sy=abs(height[i]-(height[i-n]??height[i]));
    dot(...p,scale(ink,shade),.0046,max(.0034,min(.017,sy*.84)),alpha(s),0,.005);
  }
  // Interpolate every level crossing rather than painting bands on a texture.
  const crossing=(a:number,b:number,u:number,v:number,du:number,dv:number)=>{
    if(v<shore(u) || v>.975 || cloud.count>197000)return;
    const q=field[a]*17,r=field[b]*17;
    if(floor(q)===floor(r))return;
    const level=Math.ceil(min(q,r)),t=(level-q)/(r-q);
    const p=point(u+t*du,v+t*dv,level/17);
    dot(p[0],p[1],p[2]-.042,level%3?gold:cream,level%3?.0032:.0037,.0026,level%3?.58:.96);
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
  // A winding traverse follows the surface; the three enamel survey pins
  // lie on this same path. It is a decorative guide, never a recorded route.
  for(let i=0;i<=660;i++){
    const t=i/660,u=-.76+1.51*t,v=.815-.153*t+.059*sin(t*13)+.038*sin(t*25);
    const h=field[Math.round(v*(m-1))*n+Math.round((u+1)*.5*(n-1))];
    const [x,y,z]=point(u,v,h);
    dot(x,y,z-.069,rgb(0xef632e),.0047);
    if(i%330===0){
      line([x,y,z-.08],[x,y-.103,z-.08],cream,.003);
      dot(x,y-.108,z-.086,cream,.026);dot(x,y-.108,z-.094,rgb(0xd65428),.016);
      dot(x,y-.108,z-.092,gold,.044,.044,.36);
    }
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

export function terrainScene(id:'atlas'|'voxel'|'tide', image:Pixels, depth:Float32Array):GaussianCloud {
  if(depth.length!==image.width*image.height || image.data.length!==depth.length*4 || !depth.every(Number.isFinite)){
    throw new Error('空间照片与深度数据不匹配。');
  }
  const data=palette(image,depth);
  if (!image.data.some((v,i)=>i%4===3 && v>0)) return data.cloud.finish();
  if(id==='atlas')return atlas(data);
  if(id==='voxel')return voxel(data);
  return tide(data);
}

// A face-by-face voxel relief. Short oriented strokes fill each exposed plane,
// so edges stay stepped when rotating instead of becoming a point grid.
function voxel({cloud,depth,open,color,alpha,pixel,dot,rand,jitter,aspect}:Paint){
  const w=min(.966,max(.57,.79*aspect)), h=min(1.41,max(1,1.8/aspect));
  const n=Math.round(72*w),m=Math.round(n*h/(2*w)),a=2*w/n;
  function block(x:number,y:number,z:number,r:number,b:number,c:RGB,lit=1){
    const side=r*.43, rise=r*.36;
    const face=scale(c,lit);
    const top=mix(face,rgb(0xfffcea),.34), shade=scale(face,.53);
    const size=.143*r;
    for(let i=0;i<5;i++)for(let j=0;j<5;j++){
      const u=(i+.5)/5, v=(j+.5)/5;
      dot(x+(u-.5)*r,y+(v-.5)*b,z,face,size,.143*b,1,0,size);
      if(j<3){
        const f=(j+.5)/3;
        dot(x+r*.5+side*f,y+(u-.5)*b-rise*f,z+side*f,shade,.094*r,.151*b,1,0,.096*r);
        dot(x+(u-.5)*r+side*f,y-b*.5-rise*f,z+side*f,top,.167*r,.078*r,1,0,.096*r);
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
  // Read the photo from the remote skyline down to the near edge. Quantize
  // depth independently of hue so a shadow does not become a hole.
  for(let j=0;j<m;j++)for(let i=0;i<n;i++){
    const u=(i+.5)/n,v=(j+.5)/m,x=2*u-1,p=pixel(u,v);
    if(!alpha(p)||(open&&depth[p]<.018&&v<.63))continue;
    const raw=mix(color(p),mix(color(pixel(u-.29/n,v)),color(pixel(u+.29/n,v)),.5),.44), l=light(raw);
    const c=raw.map(t=>Math.round(clamp(.014+1.04*l+1.75*(t-l))*9)/9) as RGB;
    const d=Math.round(depth[p]*18)/18, z=.34-.67*d-.155*v-.09*x;
    const bend=-.033*x+(.521-ground(x))*(1-v*v*v);
    const y=ground(x)-(1-v)*(h+.019)+bend-.013*(d-.4);
    block(x*w,Math.round(y/a)*a,z,a,a*1.02,c,.93+.11*rand());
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
function tide({cloud,depth,open,color,alpha,pixel,dot,line,aspect,rand,jitter}:Paint){
  const width=min(1.047,max(.66,.87*aspect)), height=min(1.09,max(.78,1.48/aspect));
  const sea=.086, sunset=.285;
  const dusk=rgb(0x202240),apricot=rgb(0xff9267),yellow=rgb(0xffdf9a),plum=rgb(0x4a2542),cream=rgb(0xfff2c7);
  const ring=(u:number,v:number)=>.94+.06*sin(18*u+4*v)+.024*sin(38*u+3*v);
  const sunY=open?-.51:-.58;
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
  const n=426,m=255;
  for(let j=0;j<m;j++)for(let i=0;i<n;i++){
    const u=(i+.5)/n,v=(j+.5)/m,p=pixel(u,v),d=depth[p],a=alpha(p);
    if(!a)continue;
    const x=(u*2-1)*width, y=sea-height*(1-v), z=.43-.674*d-.297*v;
    const outer=ring(u,v)-abs(x/width)-.21*(1-v)**2;
    const mask=smooth((outer+jitter(.055))/.13)*smooth((v+.023*sin(16*u)+jitter(.019))/.091);
    const sky=open?(1-smooth((d-.005)/.016))*(1-smooth((v-.49)/.26)):0;
    const envelope=mask*a*(1-sky);
    const raw=color(p),l=light(raw);
    const t=clamp(.27+(.38-.28*d)*Math.exp(-((x-sunset)**2)*2.9));
    const ink=mix(raw,mix(dusk,yellow,l),t);
    const tone:RGB=[ink[0]*1.15+.098*(1-d),ink[1]*.91,ink[2]*.83+.04];
    const rim=1-.56*smooth((v-.75)/.24);
    if(envelope>.035)dot(x,y,z,scale(tone,rim),width*.00381,height*.00325,envelope,0,.005);
    if(i%2)continue;
    const dist=1-v,ripple=sin(181*v+sin(x*14))*sin(68*v+x*17);
    const mx=x+(.008+.026*dist)*(ripple+jitter(.76)), my=sea+.003+dist*.854+jitter(.004);
    const mz=-.28-.62*dist;
    const fade=mask*a*smooth((.91-dist-.18*abs(mx)+jitter(.108)+.038*sin(24*mx))/.23);
    const mirror=mix(tone,mix(plum,apricot,.09+.11*ripple),.24+.14*dist);
    const glow=Math.exp(-((mx-sunset)**2)/(.013+.069*dist));
    const lamp=glow*max(0,(sky*.51+.26+jitter(.5))*(.88-.5*dist));
    const tint=mix(mirror,yellow,lamp*1.27);
    dot(mx,my,mz,scale(tint,.74+jitter(.22)),.006+rand()*(.012+.019*dist),.0018+rand()*.0015,fade*.84);
  }
  // Reflection of the illuminated solar disc broken into staggered ribbons.
  for(let i=0;i<1250;i++){
    const t=rand(),spread=.02+.092*t;
    const x=sunset+jitter(spread)+.028*sin(t*181);
    dot(x,sea+.008+t*.672,-.34-.675*t,mix(yellow,cream,rand()),
      .003+.022*rand(),.00075+.00067*rand(),(.095+.46*rand())*(1-.7*t));
  }
  for(let i=0;i<4200;i++){
    const t=rand(),x=jitter(width)*(1-.21*t*t);
    const ridge=sin(t*211+sin(22*x))*sin(x*8+t*306);
    const strength=Math.exp(-((x-sunset)**2)/(.006+.06*t));
    const ink=mix(apricot,cream,strength);
    dot(x,sea+t*.803,-.311-.646*t,ink,.004+rand()*.028,.0009,
      max(0,ridge+.21)*(.097+strength*.91)*(1-t*.78));
  }
  // Reed silhouettes break the water line. Their reflected stems are flecked
  // rather than drawn continuously to leave the surface light and translucent.
  for(const dir of [-1,1])for(let k=0;k<91;k++){
    const root=dir*width*(.57+rand()*.45),y=sea+.048+jitter(.032);
    const rise=.034+.38*rand()*(abs(root/width)-.47)*1.52;
    const lean=jitter(.092),z=-.38-rand()*.15;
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
