import type { Bind } from './cloud';
import type { Reconstruction } from './reconstruction';
import type { Scene } from './scenes';
import type { GaussianCloud } from './types';

type Style=Exclude<Scene,'space'>;
const {abs,min,max,floor,round,sqrt}=Math;
// Local depth in design units per camera-space unit. Paper and glass need
// tighter bounds than a relief, so the image stays inside its physical mount.
const depthGain:Record<Style,number>={
  island:.17, theatre:.058, globe:.094, tide:.108, fan:.042, atlas:.064,
  filmstrip:.085, cathedral:.036, voxel:.073, silk:.126, orbit:.066,
};
const extraBudget={lite:42000,normal:82000,fine:156000};

function grow(a:Float32Array,extra:number){
  const target=new Float32Array(a.length+extra);
  target.set(a);
  return target;
}

/** Adapt the camera-space normal to the compressed depth, then compose
 * with the native brush rotation (w,0,0,z) rather than overwriting it. */
function orient(dst:Float32Array,j:number,src:Float32Array,i:number,weight:number){
  const a=dst[j],b=dst[j+3];
  const w=1-weight+weight*src[i],x=weight*src[i+1],y=weight*src[i+2],z=weight*src[i+3];
  const norm=1/sqrt(w*w+x*x+y*y+z*z);
  dst[j]=(w*a-z*b)*norm;
  dst[j+1]=(x*a-y*b)*norm;
  dst[j+2]=(y*a+x*b)*norm;
  dst[j+3]=(z*a+w*b)*norm;
}

/** Material adapters supply the exact photo → splat correspondence as they
 * shape each object. Keep the mount, paint, alpha and ornaments intact. */
export function adapt(core:Reconstruction,scene:Style,paint:(bind:Bind)=>GaussianCloud):GaussianCloud{
  const {image:{width:w,height:h},index,cloud:src,quality}=core;
  const camera=src.camera!,gain=depthGain[scene];
  const anchor=new Int32Array(w*h).fill(-1);
  // All design samplers are capped at 235k. Island binds at most w*h.
  const source=new Int32Array(max(235000,w*h)).fill(-1);
  const base=paint((j,pixel)=>{
    if(index[pixel]>=0)source[j]=pixel;
  });
  const end=src.environmentStart!,primary=src.primaryCount!,grid=src.latticeCount!;
  const quota=min(end-grid,extraBudget[quality]);
  const positions=grow(base.positions,3*quota),scales=grow(base.scales,3*quota);
  const rotations=grow(base.rotations,4*quota),colors=grow(base.colors,4*quota);
  let observed=0,count=base.count;
  for(let j=0;j<min(base.count,source.length);j++){
    const pixel=source[j];
    if(pixel<0||colors[j*4+3]<.01)continue;
    const id=index[pixel],p=j*3,q=id*3,Z=src.positions[q+2],z=positions[p+2];
    // Move on the original design ray so there is no drift at yaw zero.
    // Fade towards the island's base to avoid detaching it from the plinth.
    const fade=scene==='island'?min(1,(1-floor(pixel/w)/h)*4):1;
    const dz=gain*(Z-3)*fade,stretch=1+dz/(3.25+z);
    positions[p]*=stretch;positions[p+1]*=stretch;positions[p+2]+=dz;
    const unit=Z/camera.fx;
    scales[p]*=stretch*max(.85,min(1.15,src.scales[q]/(.70*unit)));
    scales[p+1]*=stretch;
    scales[p+2]=max(scales[p+2],gain*src.scales[q+2]);
    orient(rotations,j*4,src.rotations,id*4,min(.55,2.5*gain)*fade);
    anchor[pixel]=j;observed++;
  }

  // The mounted texture can be coarser than the source (voxel bricks in
  // particular). Allow only a small local search. Never fill outside the
  // style's cutout from a distant unrelated part of the photograph.
  const step=scene==='voxel'?max(1,round(max(w,h)/160)):1;
  function nearest(x:number,y:number){
    for(let r=1;r<=step;r++){
      if(x>=r&&anchor[y*w+x-r]>=0)return anchor[y*w+x-r];
      if(x+r<w&&anchor[y*w+x+r]>=0)return anchor[y*w+x+r];
      if(y>=r&&anchor[(y-r)*w+x]>=0)return anchor[(y-r)*w+x];
      if(y+r<h&&anchor[(y+r)*w+x]>=0)return anchor[(y+r)*w+x];
    }
    return -1;
  }
  // Transfer subpixel edges first. Then map the structural, disocclusion,
  // terrain and support samples, distributing the budget over the full range.
  // Nothing from the unbounded sky is projected into a physical object.
  let baseCount=count;
  const stride=max(1,(end-primary)/max(1,quota-(primary-grid)));
  for(let cursor=grid;cursor<end&&count<base.count+quota;){
    const i=floor(cursor),detail=i<primary,p=i*3,c=i*4,Z=src.positions[p+2];
    cursor+=detail?1:stride;
    const u=camera.cx+camera.fx*src.positions[p]/Z,v=camera.cy+camera.fy*src.positions[p+1]/Z;
    const x=floor(u),y=floor(v);
    if(x<0||x>=w||y<0||y>=h||index[y*w+x]<0)continue;
    let a=anchor[y*w+x];
    if(a<0)a=nearest(x,y);
    if(a<0)continue;
    const pix=source[a],ref=index[pix],t=3*a,b=4*a;
    const origin=src.positions[3*ref+2];
    const dx=u-(pix%w+.5),dy=v-(floor(pix/w)+.5);
    const z=positions[t+2];
    const dz=detail?-.0007:min(gain*1.8,max(scales[t+2],gain*(Z-origin)));
    const stretch=1+dz/(3.25+z),j=3*count,k=4*count;
    const unit=Z/camera.fx;
    // Use the mounted sample footprint, so adaptive grains do not spill out
    // of the theatre aperture or bridge perforations on the film.
    const sx=min(2.2/w,scales[t]/.70),sy=min(1.55/h,scales[t+1]/.70);
    positions[j]=(positions[t]+sx*dx)*stretch;
    positions[j+1]=(positions[t+1]+sy*dy)*stretch;
    positions[j+2]=z+dz;
    scales[j]=sx*max(.27,min(3,src.scales[p]/unit))*stretch;
    scales[j+1]=sy*max(.27,min(3,src.scales[p+1]/unit))*stretch;
    scales[j+2]=max(.00045,min(.052,src.scales[p+2]*gain));
    rotations[k]=1;
    orient(rotations,k,src.rotations,c,min(.55,gain*2.5));
    // Keep the style's palette. Edge samples carry real subpixel colour
    // residuals. The reverse takes its shading from the recovered geometry.
    const lum=(src.colors[c]+src.colors[c+1]+src.colors[c+2])/3;
    const shade=detail?1:.52+.43*lum;
    for(let channel=0;channel<3;channel++){
      const residual=src.colors[c+channel]-src.colors[4*ref+channel];
      colors[k+channel]=max(0,min(1,shade*colors[b+channel]+residual*(detail?.75:.18)));
    }
    colors[k+3]=src.colors[c+3]*colors[b+3];
    count++;
    if(detail){observed++;baseCount++;}
  }
  return {...base,relief:true,count,sourceCount:count,baseCount,
    positions:positions.subarray(0,3*count),scales:scales.subarray(0,3*count),
    rotations:rotations.subarray(0,4*count),colors:colors.subarray(0,4*count),
    core:{version:core.version,scene,quality,observed,inferred:count-baseCount,sourceCount:end}};
}
