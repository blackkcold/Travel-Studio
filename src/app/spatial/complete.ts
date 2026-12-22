import type {GaussianCloud} from './types';
import type {Pixels} from './cloud';
import {Cloud} from './cloud';
import {resample} from './lift';
import type {DepthField} from '../../storage';

const {min,max,abs,round,hypot}=Math;
const zAt=(d:number)=>3/(.835+.525*d);
function append(base:GaussianCloud,ext:Cloud):GaussianCloud {
  const n=base.count+ext.count;
  function join(a:Float32Array,b:Float32Array,s:number){
    const v=new Float32Array(n*s);
    v.set(a);v.set(b.subarray(0,ext.count*s),base.count*s);return v;
  }
  return {...base,count:n,positions:join(base.positions,ext.positions,3),
    colors:join(base.colors,ext.colors,4),scales:join(base.scales,ext.scales,3),
    rotations:join(base.rotations,ext.rotations,4)};
}

// One persistent hidden surface. At each depth discontinuity, prefer a far
// donor along the scanline. Vertical candidates pay a higher horizon penalty.
// Carry RGB from an actual offset patch; don't diffuse the whole photo.
export function complete(a:GaussianCloud,im:Pixels,field:DepthField,extend=false){
  const cam=a.camera;
  if(!cam||cam.width!==im.width||cam.height!==im.height)throw Error('仅接受空间模式的同尺寸高斯。');
  const {width:w,height:h,data}=im,f=cam.fx,dep=resample(im,field);
  const remain=max(0,262144-a.count);
  const extra=new Cloud(remain);
  const step=max(2,Math.ceil(Math.sqrt(w*h/45000)));
  const reach=round(.064*f);
  const directions=[[1,0],[-1,0],[0,-1],[0,1],[1,-1],[-1,-1],[1,1],[-1,1]];
  function put(x:number,y:number,z:number,k:number,wide:number,thick:number,alpha:number,shade=1){
    if(extra.count>=remain)return;
    const q=z/f;
    extra.add((x+.5-w/2)*q,(y+.5-h/2)*q,z,data[k]*shade/255,data[k+1]*shade/255,data[k+2]*shade/255,
      alpha*data[k+3]/255,wide*q,wide*q,thick*q);
  }
  if(extend)for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step){
    const i=y*w+x,d=dep[i];
    if(!data[4*i+3]||d<.035)continue;
    let best=.024,src=-1;
    for(const [dx,dy] of directions){
      const cost=(dy===0?.65:dx===0?1.9:2.1)/f;
      for(let t=2;t<=reach;t+=t<12?2:5){
        const u=x+t*dx,v=y+t*dy;
        if(u<0||u>=w||v<0||v>=h)break;
        const j=v*w+u;
        if(!data[4*j+3])break;
        const score=d-dep[j]-t*cost;
        if(score<=best)continue;
        best=score;src=j;
      }
    }
    if(src<0)continue;
    // Reject slow near-field slopes without an occlusion. Avoid creating
    // a second copy of the entire ground plane.
    const x0=src%w,y0=Math.floor(src/w),dist=max(abs(x-x0),abs(y-y0));
    let jump=0;
    for(let t=0;t<dist;t+=3){
      const at=(m:number)=>round(y+(y0-y)*m/dist)*w+round(x+(x0-x)*m/dist);
      jump=max(jump,dep[at(t)]-dep[at(min(t+3,dist))]);
    }
    if(jump<.04||dist>4+min(.043,d-dep[src]) * f)continue;
    // Only extend an actual discontinuity into its immediate neighbourhood.
    if(d>.70||y>h*.80||dist>max(4,.024*f))continue;
    const nearX=round(x+(x0-x)*min(1,8/dist)),nearY=round(y+(y0-y)*min(1,8/dist));
    if(d-dep[nearY*w+nearX]<.036)continue;
    // Offset into valid background to avoid the contaminated silhouette.
    const u=x0+Math.sign(x0-x)*(2+dist%9),v=y0+Math.sign(y0-y)*(2+dist%7);
    const p=v*w+u;
    if(u>=0&&u<w&&v>=0&&v<h&&abs(dep[p]-dep[src])<.022&&data[4*p+3])src=p;
    put(x,y,zAt(dep[src])*1.002,src*4,step*.79,.50,.94);
  }
  if(extend)return append(a,extra);
  // Close locally undersampled surface strips in 3D. The long axis follows
  // the source ray, not the image plane. Stratified spacing bounds memory.
  // Colour comes from a small interior patch on either side of the edge.

  const budget=min(62000,remain);
  let total=0;
  function visit(enabled:boolean,stride:number){
    let acc=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=y*w+x;
      if(!data[4*i+3])continue;
      for(let axis=0;axis<2;axis++){
        if(axis?y+1>=h:x+1>=w)continue;
        const j=i+(axis?w:1);
        if(!data[4*j+3])continue;
        const za=zAt(dep[i]),zb=zAt(dep[j]),g=abs(za-zb)*f/min(za,zb);
        if(g<4.3)continue;
        const count=Math.ceil(g/2.45);
        if(!enabled){total+=count;continue}
        const fore=za<zb?i:j,sign=za<zb?-1:1;
        const rx=(x+.5+(axis?0:.5)-w/2)/f,ry=(y+.5+(axis?.5:0)-h/2)/f;
        const inv=1/hypot(rx,ry,1),qw=Math.sqrt((1+inv)*.5);
        for(let m=0;m<count;m++){
          acc+=1/stride;if(acc<.999999)continue;acc-=1;
          const t=(m+.5)/count,z=za+(zb-za)*t;
          const side=za<zb?m:count-1-m;
          const fromNear=(side+.5)/count < .48;
          const edge=fromNear?fore:i+j-fore;
          const lane=1+Math.abs(((fromNear?side:count-1-side)%34)-17);
          const dir=fromNear?sign:-sign;
          const k=edge+dir*lane*(axis?w:1);
          const inside=k>=0&&k<w*h&&(axis||Math.floor(k/w)===y);
          const p=inside&&abs(dep[k]-dep[edge])<.05&&data[4*k+3]?k:edge;
          const offset=extra.count*4;
          if(extra.count>=remain)return;
          put(x+(axis?0:t),y+(axis?t:0),z,4*p,.90*Math.sqrt(min(stride,5)),1.65*min(stride,5),.96,fromNear?.93:.97);
          extra.rotations[offset]=qw;extra.rotations[offset+1]=-ry*inv/(2*qw);
          extra.rotations[offset+2]=rx*inv/(2*qw);
        }
      }
    }
  }
  visit(false,1);
  if(budget>0)visit(true,max(1,total/budget));
  return {...append(a,extra),rearDetail:true,baseCount:a.count};
}
