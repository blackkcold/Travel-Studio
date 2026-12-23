import type {Cloud,Pixels} from './cloud';
import type {Place} from './structure';

const {abs,min,max,floor,ceil,sqrt,round,sin,cos}=Math;

/** Depth tests for real yaw and pitch about the gallery's pivot (0,0,3).
 * The z buffers are coarse. They only decide whether to add an inferred
 * surface, never remove a real sample. Work is independent of viewer motion. */
export function visibility(w:number,h:number,f:number,z:Float32Array) {
  const pitch=max(2,ceil(max(w,h)/380)),width=ceil(w*1.6/pitch),height=ceil(h*1.6/pitch);
  const views=[[-.46,0],[.46,0],[0,-.32],[0,.32],[-.23,-.20],[.23,-.20],[-.23,.20],[.23,.20]].map(([a,b])=>
    ({c:cos(a),s:sin(a),cp:cos(b),sp:sin(b),z:new Float32Array(width*height).fill(Infinity)}));
  const px=f/pitch;
  function project(x:number,y:number,depth:number,write:boolean) {
    const X=(x+.5-w*.5)*depth/f,Y=(y+.5-h*.5)*depth/f,Z=depth-3;
    for(const v of views){
      const A=v.c*Z-v.s*X,dist=3+v.cp*A+v.sp*Y;
      if(dist<=.01)continue;
      const u=floor(width*.5+px*(v.c*X+v.s*Z)/dist);
      const t=floor(height*.5+px*(v.cp*Y-v.sp*A)/dist);
      if(u<0||t<0||u>=width||t>=height)continue;
      const idx=t*width+u;
      if(write){if(dist<v.z[idx])v.z[idx]=dist;}
      else if(v.z[idx]>dist+dist/px*.44)return true;
    }
    return false;
  }
  for(let i=0;i<z.length;i++)if(z[i])project(i%w,floor(i/w),z[i],true);
  return (x:number,y:number,depth:number)=>project(x,y,depth,false);
}

/** Search a neighbourhood in the image, then retain only samples uncovered
 * from another direction. Diagonals and vertical disocclusions matter around
 * roofs and crowns. The nearest consistent far layer wins over distant sky. */
export function fillOcclusions(im:Pixels,Z:Float32Array,solid:Uint8Array,
   ridge:Int32Array,open:boolean,f:number,cloud:Cloud,limit:number,add:Place){
  const {width:w,height:h,data}=im,long=max(w,h);
  if(w<4||h<4||cloud.count>=limit)return;
  const visible=visibility(w,h,f,Z);
  const step=max(1,long/510),reach=min(80,round(long*.073));
  const stride=max(1,ceil(step*1.25),ceil(sqrt(w*h*.17/max(1,limit-cloud.count))));
  const dirs=[[1,0],[-1,0],[0,-1],[0,1],[1,1],[-1,-1],[1,-1],[-1,1]];
  for(let y=0;y<h&&cloud.count<limit;y+=stride)for(let x=0;x<w&&cloud.count<limit;x+=stride){
    const i=y*w+x,z=Z[i];
    if(!z||!data[4*i+3]||open&&y<ridge[x])continue;
    let best=0,sample=-1;
    for(const [dx,dy] of dirs){
      const maxDist=min(reach,dx<0?x:dx>0?w-1-x:w,dy<0?y:dy>0?h-1-y:h);
      const move=dx+dy*w;
      for(let s=1;s<=maxDist;s+=stride){
        const j=i+s*move;
        if(!data[4*j+3])break;
        // Bright mixed sky taps must never become an exposed rear panel.
        if(!Z[j]||solid[j]||open&&(y+s*dy<ridge[x+s*dx]+2*step||data[4*j+1]>170))continue;
        const gap=(Z[j]-z)*f/z;
        if(gap<max(5,1.65*s))continue;
        let donor=j;
        if(s+stride<=maxDist){
          const k=j+move*stride;
          if(Z[k]>=Z[j]-.015&&!solid[k]&&abs(Z[k]-Z[j])<.085&&data[4*k+3]&&(!open||data[4*k+1]<=170))donor=k;
        }
        const score=min(gap,reach*2)/(s*(dx&&dy?1.42:1)+stride);
        if(score>best){best=score;sample=donor}
        break;
      }
    }
    if(sample<0)continue;
    const depth=Z[sample]*(1+.9/f),unit=depth/f*stride;
    if(visible(x,y,depth))add((x+.5-w/2)*depth/f,(y+.5-h/2)*depth/f,depth,sample,
      unit*.88,unit*.88,unit*.56,.97);
  }
}

/** Recover additional subpixel colours from the same input bitmap, on the
 * depth layer of the matching parent sample. Skip ambiguous taps crossing a
 * colour edge. These are observations and are included in primaryCount. */
export function refineEdges(image:Pixels,detail:Pixels,Z:Float32Array,solid:Uint8Array,
  f:number,cloud:Cloud,limit:number){
  const {width:w,height:h,data}=image;
  if(detail.width<w*1.5||detail.height<h*1.5||cloud.count>=limit)return;
  const edge=new Uint8Array(Z.length);
  const delta=(i:number,j:number)=>max(abs(data[i*4]-data[j*4]),
    abs(data[i*4+1]-data[j*4+1]),abs(data[i*4+2]-data[j*4+2]));
  let mass=0;
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x;if(!Z[i]||data[i*4+3]<165)continue;
    const contrast=max(delta(i,i+1),delta(i,i-1),delta(i,i+w),delta(i,i-w));
    const occluded=max(abs(Z[i]-Z[i+w]),abs(Z[i]-Z[i-w]),abs(Z[i]-Z[i+1]),abs(Z[i]-Z[i-1]))>.055;
    if(contrast<14&&!(occluded&&solid[i]))continue;
    const rank=occluded?10:solid[i]?6:contrast>45?3:1;
    edge[i]=rank;mass+=rank;
  }
  if(!mass)return;
  const quota=(limit-cloud.count)/mass;
  let carry=0;
  for(let i=0;i<Z.length&&cloud.count<limit;i++)if(edge[i]){
    carry+=min(1,edge[i]*quota*.5);
    if(carry<1)continue;
    carry--;
    const x=i%w,y=floor(i/w),unit=Z[i]/f;
    const horizontal=delta(i-1,i+1)>delta(i-w,i+w);
    for(const side of [-1,1]){
      const u=x+.5+(horizontal?side*.27:0),v=y+.5+(horizontal?0:side*.27);
      const source=(floor(u*detail.width/w)+floor(v*detail.height/h)*detail.width)*4;
      const d=detail.data;
      if(d[source+3]<180||cloud.count>=limit)continue;
      const mismatch=max(abs(d[source]-data[i*4]),abs(d[source+1]-data[i*4+1]),abs(d[source+2]-data[i*4+2]));
      if(mismatch>78)continue;
      cloud.add((u-w/2)*unit,(v-h/2)*unit,Z[i],d[source]/255,d[source+1]/255,d[source+2]/255,
        .94*d[source+3]/255,unit*(horizontal?.31:.53),unit*(horizontal?.53:.31),unit*.32);
    }
  }
}
