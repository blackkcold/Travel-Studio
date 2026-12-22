import {Cloud} from './cloud';
import type {GaussianCloud} from './types';
export type Frame={w:number,h:number,k:number[],pose:number[],z:Float32Array,rgb:Uint8Array};
export type Capture={name:string,voxel:number,frames:Frame[]};
const {min,max,hypot,round,floor,abs}=Math;
export function parseCapture(buffer:ArrayBuffer):Capture {
  if(buffer.byteLength<12)throw Error('采集包不完整');
  const size=new DataView(buffer).getUint32(0,true);
  if(size+4>buffer.byteLength||size>500000||size<8)throw Error('采集包头无效');
  const h=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,size)));
  if(h.format!=='TSMV1'||!Array.isArray(h.frames)||h.frames.length<2||h.frames.length>80||
      !Number.isFinite(h.voxel)||!(h.voxel>=.001&&h.voxel<=.12))throw Error('请导入 2–80 帧的 TSMV1 文件');
  let p=size+4,pixels=0;
  const frames=h.frames.map(({w,h,k,pose}:Frame)=>{
    if(!Number.isInteger(w)||!Number.isInteger(h)||min(w,h)<8||max(w,h)>4096||
       !Array.isArray(k)||k.length!==4||!Array.isArray(pose)||pose.length!==12||
       ![...k,...pose].every(Number.isFinite)||min(k[0],k[1])<=0||max(...k.map(abs))>1e6||max(...pose.map(abs))>1e4)throw Error('相机参数错误');
    const [a,b,c,,d,e,f,,g,i,j]=pose;
    if(abs(a*(e*j-f*i)+b*(f*g-d*j)+c*(d*i-e*g)-1)>.005||
       [hypot(a,b,c),hypot(d,e,f),hypot(g,i,j)].some(x=>abs(x-1)>.003))throw Error('相机姿态无效');
    const n=w*h;pixels+=n;if(pixels>20000000||p+n*7>buffer.byteLength)throw Error('采集包过大或不完整');
    const rgb=new Uint8Array(buffer,p,n*3);p+=n*3;
    const z=new Float32Array(buffer.slice(p,p+n*4));p+=n*4;
    return {w,h,k,pose,z,rgb};
  });
  if(p!==buffer.byteLength)throw Error('未知的附加帧');
  return {name:String(h.name||'多帧场景').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').slice(0,80),voxel:h.voxel,frames}
}
export function project(f:Frame,x:number,y:number,z:number){
  const m=f.pose; x-=m[3];y-=m[7];z-=m[11];
  const t=m[2]*x+m[6]*y+m[10]*z;
  const u=f.k[0]*(m[0]*x+m[4]*y+m[8]*z)/t+f.k[2],v=f.k[1]*(m[1]*x+m[5]*y+m[9]*z)/t+f.k[3];
  return [u,v,t]
}
// Backproject to one fixed world frame. Accumulate first moments, independent
// of preview angle. Small depth jumps determine the tangent, never a far wall.
function integrate(capture:Capture,pitch:number,maxNodes:number){
  const map=new Map<number,number>(),stride=15;
  const q=new Float64Array(maxNodes*stride);
  for(const [frame,f] of capture.frames.entries()){
    const {w,h,k,pose:m,z:depth,rgb}=f,[fx,fy,cx,cy]=k;
    for(let v=1;v<h-1;v++)for(let u=1;u<w-1;u++){
      const i=v*w+u,z=depth[i];
      if(!(z>.001&&z<50))continue;
      const a=(u-cx)/fx,b=(v-cy)/fy;
      const x=z*(a*m[0]+b*m[1]+m[2])+m[3],y=z*(a*m[4]+b*m[5]+m[6])+m[7],p=z*(a*m[8]+b*m[9]+m[10])+m[11];
      if(max(abs(x),abs(y),abs(p))>2.4)continue;
      const key=(floor(x/pitch)*8192+floor(y/pitch))*8192+floor(p/pitch);
      let o=map.get(key);
      if(o===undefined){
        if(map.size>=maxNodes)return;
        o=map.size*stride;map.set(key,o);
      }
      const dl=z-depth[i-1],dr=depth[i+1]-z,dt=z-depth[i-w],db=depth[i+w]-z;
      const threshold=max(pitch*2.2,z*.006);
      const grad=(l:number,r:number)=>abs(l)+abs(r)<threshold?.5*(l+r):abs(l)<abs(r)?l:r;
      let dx=grad(dl,dr),dy=grad(dt,db);
      const edge=max(abs(dl),abs(dr),abs(dt),abs(db))>threshold;
      if(!(abs(dx)<threshold))dx=0;if(!(abs(dy)<threshold))dy=0;
      const A=dx*fx/z,B=dy*fy/z,C=-1-a*A-b*B,inv=1/hypot(A,B,C);
      const facing=min(1,inv/hypot(1,a,b));
      const weight=(edge?.3:1)*(.10+.90*facing*facing);
      q[o]+=x*weight;q[o+1]+=y*weight;q[o+2]+=p*weight;
      q[o+3]+=(A*m[0]+B*m[1]+C*m[2])*inv*weight;
      q[o+4]+=(A*m[4]+B*m[5]+C*m[6])*inv*weight;
      q[o+5]+=(A*m[8]+B*m[9]+C*m[10])*inv*weight;
      for(let l=0;l<3;l++)q[o+6+l]+=rgb[i*3+l]*weight;
      q[o+9]+=weight;q[o+10]+=z/fx*weight;
      if(q[o+11]!==frame+1){q[o+11]=frame+1;q[o+12]++}
      q[o+13]+=Number(edge)*weight;q[o+14]=max(q[o+14],facing);
    }
  }
  return {q,count:map.size,stride}
}
export function fuse(capture:Capture,budget=440000,refine=true){
  let pitch=capture.voxel;
  let cells=integrate(capture,pitch,budget);
  for(let i=0;!cells&&i<12;i++){pitch*=1.18;cells=integrate(capture,pitch,budget)}
  if(!cells)throw Error('采样超出预算，请缩小取景或降低输入分辨率');
  const {q,count,stride}=cells,cloud=new Cloud(count);
  let rejected=0,verified=0;
  for(let idx=0;idx<count;idx++){
    const o=idx*stride,w=q[o+9],x=q[o]/w,y=q[o+1]/w,z=q[o+2]/w;
    const inv=1/max(1e-10,hypot(q[o+3],q[o+4],q[o+5]));
    let nx=q[o+3]*inv,ny=q[o+4]*inv,nz=q[o+5]*inv;
    if(nz<0){nx=-nx;ny=-ny;nz=-nz}
    let r=q[o+6]/w,g=q[o+7]/w,b=q[o+8]/w,good=0,bad=0;
    if(refine){
      // Iteratively reweighted least squares (fixed geometry). Depth-tested,
      // subpixel measurements with a Cauchy loss prevent foreground bleeding.
      let rr=0,gg=0,bb=0,sw=0;
      for(const f of capture.frames){
        const [u,v,t]=project(f,x,y,z);
        if(!(t>.015&&u>=0&&v>=0&&u<f.w-1&&v<f.h-1))continue;
        const ix=floor(u),iy=floor(v),u0=u-ix,v0=v-iy;
        const d=f.z[round(v)*f.w+round(u)],tol=max(1.5*pitch,t*.005);
        if(!(d>0))continue;
        if(d>t+tol*2){bad++;continue}
        if(abs(d-t)>tol)continue;
        const m=f.pose,ang=abs(nx*(x-m[3])+ny*(y-m[7])+nz*(z-m[11]))/t;
        good++;
        for(let j=0;j<4;j++){
          const k=(iy+(j>>1))*f.w+ix+(j&1),dz=f.z[k]-t;
          if(!(abs(dz)<tol))continue;
          const cr=f.rgb[3*k],cg=f.rgb[3*k+1],cb=f.rgb[3*k+2];
          const err=(cr-r)**2+(cg-g)**2+(cb-b)**2;
          const a=(j&1?u0:1-u0)*(j&2?v0:1-v0)*(.06+ang**2)/(1+err/1800+3*(dz/tol)**2);
          rr+=cr*a;gg+=cg*a;bb+=cb*a;sw+=a;
        }
      }
      if(bad>max(1,good*2)&&q[o+12]<2){rejected++;continue}
      if(good>=2)verified++;
      const anchor=.40;
      r=(rr+anchor*r)/(sw+anchor);g=(gg+anchor*g)/(sw+anchor);b=(bb+anchor*b)/(sw+anchor);
    }
    const rad=max(pitch*(refine?.565:.685),q[o+10]/w*(refine?.68:.74)),flat=refine?.25:1;
    const a=cloud.add(x,y,z,r/255,g/255,b/255,.987,rad,rad,rad*flat);
    if(refine){
      const s=Math.sqrt(.5*(1+nz));cloud.rotations[a]=s;cloud.rotations[a+1]=-ny/(2*s);cloud.rotations[a+2]=nx/(2*s)
    }
  }
  if(cloud.count<64)throw Error('有效深度太少或场景超出取景范围');
  if(refine&&capture.frames.length>1&&verified/cloud.count<.01)throw Error('帧之间缺少共同观测，请检查位姿、深度尺度与重叠范围');
  return {cloud:cloud.finish(),verified,rejected,pitch}
}
