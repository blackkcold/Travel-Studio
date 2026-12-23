import type {Pixels,Cloud} from './cloud';

const {abs,min,max,floor,round,sqrt,ceil}=Math;
const clamp=(x:number,l:number,h:number)=>min(h,max(l,x));
const median=(v:number[])=>v.sort((a,b)=>a-b)[v.length>>1];

export type Band={l:number;r:number;center:number;half:number;d:number;rod:boolean};
export type Profile=(Band|undefined)[];
export type Place=(x:number,y:number,z:number,i:number,sx:number,sy:number,sz:number,shade?:number,a?:number)=>void;

/** Recover the narrow continuation above a wider seed. Depth at a mixed
 * foreground/sky pixel can be off by most of the silhouette's thickness.
 * Follow RGB-supported runs, but never bridge across different labels. */
export function recoverAxis(im:Pixels,d:Float32Array,sky:Uint8Array,solid:Uint8Array,
                            profile:Profile,id:number){
  const {width:w,height:h,data}=im;
  const first=profile.findIndex(Boolean);if(first<0)return;
  const top=profile[first]!;
  let x=round(top.center),anchor=top.d;
  const search=max(3,ceil(.028*w));
  for(let y=first-1;y>=0;y--){
    const row=y*w,match=(u:number)=>u>=0&&u<w&&!sky[row+u]&&!solid[row+u]&&
      data[4*(row+u)+3]>192&&d[row+u]>max(.12,anchor*.46)&&d[row+u]<anchor+.145;
    let k=x;
    for(let s=1;s<=search&&!match(k);s++){
      if(match(x-s))k=x-s;
      else if(match(x+s))k=x+s;
    }
    if(!match(k))break;
    let l=k,r=k;
    while(match(l-1))l--;
    while(match(r+1))r++;
    const center=(l+r)*.5,half=(r-l+1)*.5;
    if(half>max(w*.041,top.half*1.15)||abs(center-x)>search*1.3)break;
    x=round(center);
    anchor=.88*anchor+.12*d[row+x];
    profile[y]={l,r,half,center,d:anchor,rod:half<max(2.5,w*.025)};
    solid.fill(id,row+l,row+r+1);
  }
  // An isolated thin spire is much better constrained by its attachment
  // than by depth at its translucent edges. Keep the front depth connected.
  const rods=profile.filter((b):b is Band=>!!b&&b.rod);
  if(rods.length){
    const shaft=median(rods.map(b=>b.d));
    const joint=profile.find(b=>b&&!b.rod&&abs(b.d-shaft)<.105);
    const depth=joint?.d??shaft;
    for(const b of rods)b.d=depth;
  }
}

export function edgeDepth(b:Band,x:number,unit:number){
  const u=clamp((x-b.center)/b.half,-1,1);
  // Rounded pole or nearly planar wall with a narrow chamfer.
  return (b.rod?1-sqrt(1-u*u):.11*abs(u)**4)*b.half*unit;
}

/** Loft one closed rear and two sides between successive measured sections.
 * A rapid change in width is a horizontal soffit/ledge. Intermediate sections
 * are sampled in *world space*, so even a 1 px overhang has a continuous rim.
 * Backface colours are from the row's own material and never from the sky. */
export function buildStructures(im:Pixels,profiles:Profile[],solid:Uint8Array,
  f:number,depthAt:(a:number)=>number,cloud:Cloud,limit:number,add:Place){
  const {width:w,height:h}=im;
  type Section={b:Band; y:number;front:number; left:number; right:number; base:number;
    rear:number;unit:number;id:number;seam:number};
  const available=limit-cloud.count;
  if(available<=0)return;
  const tiers:Section[][]=[];
  let work=0;
  for(let p=0;p<profiles.length;p++){
    const bands=profiles[p],body=bands.filter((b):b is Band=>!!b&&!b.rod);
    const width=body.length?median(body.map(b=>b.half)):1;
    const sections:Section[]=[];
    let prev:Section|undefined;
    for(let y=0;y<h;y++){
      const b=bands[y];if(!b)continue;
      const front=depthAt(b.d),unit=front/f;
      const radius=max(.48,b.half-.5);
      const thickness=b.rod?1.85*radius:1.24*min(width,b.half)+.54*max(0,b.half-width);
      const rear=front+unit*thickness;
      const left=(b.center+.5-w/2-radius)*unit,right=(b.center+.5-w/2+radius)*unit;
      const base=(y+.5-h/2)*unit;
      const seam=prev?max(abs(prev.left-left),abs(prev.right-right),abs(prev.rear-rear),abs(prev.base-base))/unit:1;
      work+=(1+seam*.82)*(2*radius+2*thickness+4);
      prev={b,y,front,left,right,base,rear,unit,id:p+1,seam};
      sections.push(prev);
    }
    if(sections.length)tiers.push(sections);
  }
  // Jointly budget all subjects, including roofs whose contours shift by many
  // samples from one row to the next. Leave a margin for end caps and rounding.
  const pitch=clamp(sqrt(work/max(1,available*.46)),1.16,12);
  for(const sections of tiers){
    let prev:Section|undefined;
    const shell=(a:Section,b:Section,t:number,k:number,cap=false)=>{
      const lerp=(u:number,v:number)=>u+(v-u)*t;
      const front=lerp(a.front,b.front),rear=lerp(a.rear,b.rear);
      const left=lerp(a.left,b.left),right=lerp(a.right,b.right),Y=lerp(a.base,b.base);
      const unit=lerp(a.unit,b.unit),thick=rear-front,span=right-left;
      const donor=t<.5?a:b,band=donor.b,row=donor.y*w;
      const rod=band.rod;
      const q=rod?min(pitch,1.65):pitch;
      const samples=max(2,ceil(span/(unit*q))),depthSamples=max(2,ceil(thick/(unit*q)));
      const edge=max(.49,min(.98,.43*q+.12))*unit;
      const tap=(v:number)=>{
        let x=clamp(round(band.center+(v-.5)*(band.r-band.l)*(rod?.70:.91)),band.l,band.r);
        if(solid[row+x]!==donor.id)x=round(band.center);
        return solid[row+x]===donor.id?row+x:-1;
      };
      const size=unit*q*.77,ry=min(1.05,q*.74)*unit;
      for(let j=0;j<=samples&&cloud.count<limit;j++){
        const v=j/samples,u=v*2-1;
        const i=tap(v);if(i<0)continue;
        const roundness=rod?.48*(1-sqrt(max(0,1-u*u))):.08*abs(u)**6;
        const z=cap?front+thick*k:rear-thick*roundness;
        const X=left+span*v;
        const shade=cap?.64:.84+.07*u;
        add(X,Y,z,i,rod?edge:size,ry,cap?size:edge,shade);
      }
      if(cap)return;
      for(const side of [-1,1]){
        for(let j=0;j<=depthSamples&&cloud.count<limit;j++){
          const v=j/depthSamples;
          const u=rod?sqrt(max(0,1-(2*v-1)**2)):1-.055*(2*v-1)**6;
          const X=(left+right+side*span*u)*.5;
          const i=tap(.5+side*(.38-.62*v));
          if(i<0)continue;
          const shade=(side<0?.79:.89)+.055*(1-v);
          add(X,Y,front+thick*v,i,edge,ry,rod?edge:size,shade);
        }
      }
    };
    for(let i=0;i<sections.length&&cloud.count<limit;i++){
      const b=sections[i];
      if(!prev||i===sections.length-1){
        const layers=ceil((b.rear-b.front)/(b.unit*pitch));
        for(let j=1;j<layers&&cloud.count<limit;j++)shell(b,b,1,j/layers,true);
      }
      const a=prev??b;
      const slices=prev?max(1,ceil((b.seam-.4)/pitch)):1;
      // Rings seal the changing perimeter. A solid front already exists
      // at each source pixel, so no synthetic layer covers the facade.
      for(let k=1;k<=slices&&cloud.count<limit;k++)shell(a,b,k/slices,0);
      prev=b;
    }
  }
}
