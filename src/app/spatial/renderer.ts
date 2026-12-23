import type { GaussianCloud } from './types';

export type Look='natural'|'paint'|'points'|'cyan';
export type View={yaw:number;pitch:number;zoom:number};
export const home=():View=>({yaw:0,pitch:0,zoom:1});

// Bound the rendered 2.8σ ellipsoids around the actual pivot once per model.
// Orbiting does not change this bound. Zoom changes only the focal length.
export function orbitDistance({camera,positions,scales,count}:GaussianCloud){
  const pivot=camera?3:0;
  let distance=camera?3:3.25;
  for(let p=0;p<count*3;p+=3){
    const x=positions[p],y=positions[p+1],z=positions[p+2]-pivot;
    const support=2.8*Math.max(scales[p],scales[p+1],scales[p+2]);
    distance=Math.max(distance,Math.sqrt(x*x+y*y+z*z)+support+.05);
  }
  return distance;
}

// For a wide-angle photo the usual bounding sphere can move the eye
// behind the calibrated source camera even at yaw=pitch=0. Fit the front
// half of an ellipsoid with axial radius 3. Its support function gives
// continuous clearance at every orientation. Use the sphere at the back.
// Only preview uniforms change; the cloud and exported K stay untouched.
export function previewOrbit(cloud:GaussianCloud){
  const distance=orbitDistance(cloud),fixed=()=>({distance,zoom:1});
  const {camera,positions,scales,count}=cloud;
  if(!camera||distance<=3||camera.fx>=.92*Math.max(camera.width,camera.height))return fixed;
  let transverse=distance;
  for(let p=0;p<count*3;p+=3){
    const pad=2.8*Math.max(scales[p],scales[p+1],scales[p+2])+.05;
    const near=(Math.max(0,3-positions[p+2])+pad)/3;
    if(near>=1)return fixed;
    const radius=Math.sqrt(positions[p]**2+positions[p+1]**2)+pad;
    transverse=Math.max(transverse,radius/Math.sqrt(1-near*near));
  }
  return (forwardZ:number)=>{
    const c=Math.max(0,Math.min(1,forwardZ));
    const d=Math.sqrt(9*c*c+transverse**2*(1-c*c));
    return {distance:d,zoom:d/3};
  };
}

// Use the original high-resolution photo within the normal viewing cone,
// then blend to the splats' own colour before any side or rear view.
export function photoWeight(forwardZ:number){
  const t=Math.min(1,Math.max(0,(forwardZ-.5)/.44));
  return t*t*(3-2*t);
}

// Canonicalise the camera before sorting. With sin(2π) slightly negative,
// a full turn could change which tied splat was drawn first.
export function orbitAngle(angle:number){
  const circle=2*Math.PI;
  const turn=angle-circle*Math.floor(angle/circle+.5);
  return Math.round(turn*1e10)/1e10||0;
}

const vertex=`#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D model;

uniform mat3 view;
uniform vec3 target;
uniform float distanceZ;
uniform int textured,baseCount,environmentStart;
uniform float detailWeight,rearWeight;
uniform vec4 intrinsics;
uniform vec2 resolution,focal,offset;
uniform int look;
out vec2 local;
out vec4 ink;
out vec2 photoUV;
flat out float photoMix;
float rand(float x){return fract(sin(x)*43758.5453);}
vec3 turn(vec4 q,vec3 a){return a+2.*cross(q.yzw,cross(q.yzw,a)+q.x*a);}
void main(){
  uint id=uint(gl_VertexID)>>2u;
  ivec2 uv=ivec2((int(id)%512)*4,int(id)/512);
  vec4 point=texelFetch(model,uv,0), scaleUV=texelFetch(model,uv+ivec2(1,0),0);
  vec3 w=point.xyz-target, s=scaleUV.xyz;
  int surface=point.w>=0.&&look==0?textured:0;
  photoMix=0.;
  photoUV=vec2(0.);
  vec4 q=texelFetch(model,uv+ivec2(2,0),0);
  ink=texelFetch(model,uv+ivec2(3,0),0);
  if(int(id)>=environmentStart){
    // Overlapping sky splats compound opacity close to a grazing angle.
    float skyFade=smoothstep(0.,.94,view[2].z);
    ink.a*=skyFade*skyFade;
    if(ink.a<=0.){gl_Position=vec4(3.,3.,3.,1.);return;}
  }
  if(int(id)>=baseCount&&int(id)<environmentStart){
    // Keep the original straight-on view exact. Reveal the infill gradually
    // while rotating, including when crossing 360 degrees in reverse.
    ink.a*=smoothstep(0.,.022,1.-view[2].z);
    if(ink.a<=0.){gl_Position=vec4(3.,3.,3.,1.);return;}
  }
  vec3 p=view*w;
  p.z+=distanceZ;
  if(p.z<=0.01){gl_Position=vec4(3.,3.,3.,1.);return;}
  vec2 center=focal*p.xy/p.z+offset;
  // EWA footprint: J V R diag(s²) R^T V^T J^T, J is the perspective Jacobian.
  vec3 jx=vec3(1.,0.,-p.x/p.z)*focal.x/p.z*view;
  vec3 jy=vec3(0.,1.,-p.y/p.z)*focal.y/p.z*view;
  vec4 qi=vec4(q.x,-q.yzw);
  vec3 u=turn(qi,jx)*s,v=turn(qi,jy)*s;
  float filterSize=surface==0?.105:.16;
  float a=dot(u,u)+filterSize,b=dot(u,v),d=dot(v,v)+filterSize;
  float h=(a+d)*.5,t=length(vec2((a-d)*.5,b));
  vec2 axis=t<1.e-6?vec2(1.,0.):normalize(vec2(h+t-d,b)+vec2(1.e-8,0.));
  if(abs(b)<1.e-6&&d>a)axis=vec2(0.,1.);
  vec2 radius=clamp(sqrt(max(vec2(h+t,h-t),vec2(.12))),vec2(.35),vec2(90.));
  float seed=rand(float(id)+.1);
  float lum=dot(ink.rgb,vec3(.2126,.7152,.0722));
  if(look==1){
    float angle=sin(w.x*6.4+w.y*3.0)*.72+cos(w.y*8.0-w.x*4.0)*.55+seed*.56;
    if(radius.x<4.*radius.y){
      axis=normalize(axis*sign(axis.x)*.3+vec2(cos(angle),sin(angle)));
      radius=vec2(radius.x*(1.5+seed*1.17),radius.y*.78);
    }
    ink.rgb=mix(vec3(lum),ink.rgb,1.34)*vec3(1.055,1.012,.955)*(.85+seed*.31);
  }else if(look==2){
    radius=vec2(clamp(radius.y*.55,.42,2.2));
    ink.rgb=ink.rgb*1.28+vec3(.03,.07,.12);
  }else if(look==3){
    ink.rgb=mix(vec3(.014,.065,.14),vec3(.33,.79,.85),smoothstep(.0,.8,lum));
    ink.rgb=mix(ink.rgb,vec3(1.,.89,.61),smoothstep(.63,1.,lum));
    radius.x*=1.8;
    ink.rgb*=.93+.14*seed;
  }
  vec2 edge=vec2((gl_VertexID & 1)==0?-1.:1.,(gl_VertexID & 2)==0?-1.:1.);
  local=edge*2.8;
  vec2 px=center+mat2(axis,vec2(-axis.y,axis.x))*(local*radius);
  // Intersect each corner ray with this splat's own source-depth plane.
  // Neighbouring splats then agree on subpixel detail in the front view,
  // while occlusion fills and generated scenery keep their own colours.
  if(surface==2&&view[0].x==1.&&view[1].y==1.){
    photoUV=vec2(point.w,scaleUV.w)+(px-center)*distanceZ/focal*intrinsics.xy;
    photoMix=.9;
  }else if(surface==1&&rearWeight>0.){
    // Back of the original sheet. Use the source plane only when the entire
    // footprint intersects from behind. Hidden surfels have no photo UV.
    mat3 iv=transpose(view);
    vec3 eye=target-iv*vec3(0.,0.,distanceZ);
    float safe=(eye.z-point.z)/p.z-3.96*radius.x*length(view[2].xy/focal);
    if(safe>.48&&radius.x<6.*radius.y){
      vec3 ray=iv*vec3((px-offset)/focal,1.);
      vec3 hit=eye+ray*((point.z-eye.z)/ray.z);
      photoUV=intrinsics.zw+intrinsics.xy*hit.xy/hit.z;
      photoMix=rearWeight*smoothstep(.48,.85,safe)*(1.-smoothstep(2.,6.,radius.x/radius.y));
    }
  }else if(surface!=0&&detailWeight>0.){
    mat3 inverseView=transpose(view);
    vec3 eye=target-inverseView*vec3(0.,0.,distanceZ);
    // Bound ray.z over the whole quad, not just this corner. All four vertices
    // must share the same fade and cannot straddle a grazing intersection.
    float minZ=(point.z-eye.z)/p.z-3.96*radius.x*length(view[2].xy/focal);
    float sourceZ=point.z+(surface==1?0.:distanceZ);
    if(minZ>.12&&sourceZ>.01){
      vec3 ray=inverseView*vec3((px-offset)/focal,1.);
      photoMix=detailWeight*smoothstep(.12,.48,minZ);
      if(surface==1){
        vec3 hit=eye+ray*((point.z-eye.z)/ray.z);
        photoUV=intrinsics.zw+intrinsics.xy*hit.xy/hit.z;
      }else{
        // Undo the miniature's perspective stretch in its source plane.
        vec3 delta=inverseView*vec3((px-center)/focal,0.);
        vec2 planar=delta.xy-ray.xy*(delta.z/ray.z);
        photoUV=vec2(point.w,scaleUV.w)+planar*(distanceZ*p.z/sourceZ)*intrinsics.xy;
        photoMix*=.9;
      }
    }
  }
  gl_Position=vec4(px*vec2(2.,-2.)/resolution,0.,1.);
}`;
const fragment=`#version 300 es
precision highp float;
in vec2 local;
in vec4 ink;
in vec2 photoUV;
flat in float photoMix;
uniform highp sampler2D detail;
out vec4 color;
void main(){
  vec3 rgb=ink.rgb;
  if(photoMix>0.){
    vec4 fine=texture(detail,photoUV);
    rgb=mix(rgb,fine.rgb,fine.a*photoMix);
  }
  float r=dot(local,local);
  if(r>7.84)discard;
  float alpha=min(.998,ink.a*exp(-.5*r));
  color=vec4(rgb*alpha,alpha);
}`;
const backVertex=`#version 300 es
out vec2 uv;
void main(){
  uv=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
  gl_Position=vec4(2.*uv-1.,0.,1.);
}`;
const backFragment=`#version 300 es
precision highp float;
in vec2 uv;
uniform vec2 resolution;

uniform vec3 tint;
out vec4 color;
float hash(vec2 p){
  vec3 p3=fract(vec3(p.xyx)*.1031);
  p3+=dot(p3,p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
void main(){
  vec2 z=(uv-vec2(.5,.56))*resolution/min(resolution.x,resolution.y);
  vec3 bg=vec3(.021,.031,.054)+tint*exp(-dot(z,z)*4.6);
  bg+=.008*(hash(gl_FragCoord.xy)-.5);
  vec2 sky=z*22.;
  vec2 cell=floor(sky);
  float seed=hash(cell);
  vec2 r=fract(sky)-.55+.3*sin(vec2(18.,32.)*seed);
  float spark=smoothstep(.84,1.,seed)*exp(-dot(r,r)*600.)*(.3+.24*sin(seed*135.));
  color=vec4(bg+vec3(.95,.83,.58)*spark,1.);
}`;

function program(gl:WebGL2RenderingContext,vs:string,fs:string){
  const program=gl.createProgram()!;
  for(const [type,code] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]] as const){
    const shader=gl.createShader(type)!;
    gl.shaderSource(shader,code);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(shader)??'无法编译空间着色器。');
    gl.attachShader(program,shader);gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)??'无法初始化三维画布。');
  const uniforms=new Map<string,WebGLUniformLocation|null>();
  return {program,u:(name:string)=>{
    if(!uniforms.has(name))uniforms.set(name,gl.getUniformLocation(program,name));
    return uniforms.get(name)!;
  }};
}

// Stable back-to-front counting sort. Translation and zoom leave the order unchanged.
export class DepthOrder{
  private readonly bins=new Uint32Array(16384);
  private readonly depth:Float32Array;
  readonly ids:Uint32Array;
  constructor(private positions:Float32Array,n:number){this.depth=new Float32Array(n);this.ids=new Uint32Array(n);}
  sort(x:number,y:number,z:number){
    let near=Infinity,far=-Infinity;
    const {positions:p,depth,ids,bins}=this;
    for(let i=0;i<depth.length;i++){
      const v=depth[i]=x*p[i*3]+y*p[i*3+1]+z*p[i*3+2];
      near=Math.min(near,v);far=Math.max(far,v);
    }
    const k=(bins.length-1)/Math.max(.000001,far-near);
    bins.fill(0);
    for(let i=0;i<depth.length;i++){const j=Math.max(0,Math.min(bins.length-1,(far-depth[i])*k|0));depth[i]=j;bins[j]++;}
    for(let i=0,start=0;i<bins.length;i++){const size=bins[i];bins[i]=start;start+=size;}
    for(let i=0;i<depth.length;i++)ids[bins[depth[i]]++]=i;
    return ids;
  }
}
export function createRenderer(canvas:HTMLCanvasElement){
  const context=canvas.getContext('webgl2',{antialias:false,alpha:false,preserveDrawingBuffer:false,depth:false});
  if(!context)throw new Error('此设备未开启 WebGL 2。仍可下载高斯模型。');
  const gl=context,front=program(gl,vertex,fragment),back=program(gl,backVertex,backFragment);
  const texture=gl.createTexture(),indices=gl.createBuffer(),vao=gl.createVertexArray();
  gl.bindVertexArray(vao);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indices);
  gl.bindVertexArray(null);
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
  const detail=gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,detail);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.activeTexture(gl.TEXTURE0);
  gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  let cloud:GaussianCloud|undefined,order:DepthOrder,previousYaw=Infinity,previousPitch=Infinity;
  let triangles:Uint32Array<ArrayBuffer>;
  // Keep at most one live preview in flight. Offline exports capture every frame.
  let fence:WebGLSync|null=null;
  function canDraw(){
    if(!fence||gl.isContextLost())return true;
    if(gl.clientWaitSync(fence,0,0)===gl.TIMEOUT_EXPIRED)return false;
    gl.deleteSync(fence);fence=null;
    return true;
  }
  let tint=[.10,.15,.215],orbit:ReturnType<typeof previewOrbit>;
  function set(next:GaussianCloud){
    cloud=next;previousYaw=previousPitch=Infinity;
    orbit=previewOrbit(next);
    const n=next.count,rows=Math.ceil(n/512);
    order=new DepthOrder(next.positions,n);
    triangles=new Uint32Array(n*6);
    const pixels=new Float32Array(rows*2048*4);
    let red=0,green=0,blue=0;const tintCount=next.baseCount??n;
    for(let i=0;i<n;i++){
      const j=i*16,a=i*3,b=i*4;
      for(let k=0;k<3;k++){pixels[j+k]=next.positions[a+k];pixels[j+4+k]=next.scales[a+k];}
      for(let k=0;k<4;k++){pixels[j+8+k]=next.rotations[b+k];pixels[j+12+k]=next.colors[b+k];}
      pixels[j+3]=i<(next.primaryCount??0)?(next.uv?.[2*i]??0):-1;
      pixels[j+7]=next.uv?.[2*i+1]??0;
      if(i<tintCount){red+=next.colors[b];green+=next.colors[b+1];blue+=next.colors[b+2];}
    }
    tint=[.045+red/tintCount*.12,.077+green/tintCount*.125,.115+blue/tintCount*.145];
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,2048,rows,0,gl.RGBA,gl.FLOAT,pixels);
    const {surface}=next;
    gl.activeTexture(gl.TEXTURE1);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,surface?.width??1,surface?.height??1,0,gl.RGBA,gl.UNSIGNED_BYTE,surface?.rgba??null);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.activeTexture(gl.TEXTURE0);
  }
  function draw(width:number,height:number,view:View,look:Look,clean=false,cal?:{pose:number[];k:number[]}){
    if(gl.isContextLost())throw new Error('三维画布已失去连接，请重新打开空间相册。');
    if(width!==canvas.width||height!==canvas.height){canvas.width=width;canvas.height=height;}
    gl.viewport(0,0,width,height);
    gl.disable(gl.BLEND);gl.useProgram(back.program);gl.bindVertexArray(null);
    gl.uniform2f(back.u('resolution'),width,height);
    gl.uniform3fv(back.u('tint'),tint);
    gl.drawArrays(gl.TRIANGLES,0,3);
    if(!cloud)return canvas;
    const {pitch}=view,yaw=orbitAngle(view.yaw);
    const c=Math.cos(yaw),s=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
    const matrix=cal?cal.pose.filter((_,i)=>i%4!==3):[c,s*sp,-s*cp,0,cp,sp,s,-c*sp,c*cp];
    gl.useProgram(front.program);gl.enable(gl.BLEND);gl.bindVertexArray(vao);
    if(cal||yaw!==previousYaw||pitch!==previousPitch){
      const ids=order.sort(matrix[2],matrix[5],matrix[8]);
      // A single indexed batch avoids per-instance draw overhead on software
      // WebGL. The vertex index selects a Gaussian and one corner of its quad.
      for(let i=0,j=0;i<ids.length;i++){
        const base=ids[i]*4;
        triangles[j++]=base;triangles[j++]=base+1;triangles[j++]=base+2;
        triangles[j++]=base+2;triangles[j++]=base+1;triangles[j++]=base+3;
      }
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,triangles,gl.DYNAMIC_DRAW);
      previousYaw=yaw;previousPitch=pitch;
    }
    gl.uniformMatrix3fv(front.u('view'),false,matrix);
    const cam=cloud.camera;
    const preview=orbit(matrix[8]),zoom=view.zoom*preview.zoom;
    const fit=cam?Math.min(width*(clean?.96:.92)/cam.width,height*(clean?.94:.665)/cam.height):0;
    const f=Math.min(width*1.21,height*(clean?1.28:1.08));
    gl.uniform2f(front.u('focal'),(cam?cam.fx*fit:f)*zoom,(cam?cam.fy*fit:f)*zoom);
    gl.uniform2f(front.u('offset'),cam?(cam.cx-cam.width*.5)*fit*zoom:0,(clean?0:-height*.016)+(cam?(cam.cy-cam.height*.5)*fit*zoom:0));
    gl.uniform3f(front.u('target'),0,0,cam?3:0);
    gl.uniform1f(front.u('distanceZ'),preview.distance);
    gl.uniform1f(front.u('detailWeight'),photoWeight(matrix[8]));
    gl.uniform1f(front.u('rearWeight'),cloud.rearDetail?.78*photoWeight(-matrix[8]):0);
    gl.uniform1i(front.u('baseCount'),cloud.baseCount??(cloud.parts?cloud.primaryCount:undefined)??cloud.count);
    gl.uniform1i(front.u("environmentStart"),cloud.environmentStart??cloud.count);
    gl.uniform1i(front.u('detail'),1);
    gl.uniform1i(front.u('textured'),!cloud.surface?0:cam?1:cloud.uv?2:0);
    if(cam)gl.uniform4f(front.u('intrinsics'),cam.fx/cam.width,cam.fy/cam.height,cam.cx/cam.width,cam.cy/cam.height);
    else if(cloud.surface){
      const aspect=cloud.surface.width/cloud.surface.height;
      gl.uniform4f(front.u('intrinsics'),.5/(cloud.miniature?.[0]??Math.min(1.01,Math.max(.53,.72*aspect))),1/(cloud.miniature?cloud.miniature[1]*2:Math.min(1.51,Math.max(1.12,2.05/aspect))),0,0);
    }
    gl.uniform2f(front.u('resolution'),width,height);
    gl.uniform1i(front.u('look'),['natural','paint','points','cyan'].indexOf(look));
    if(cal){
      const {k,pose:p}=cal;
      gl.uniform2f(front.u('focal'),k[0],k[1]);
      gl.uniform2f(front.u('offset'),k[2]+.5-width/2,k[3]+.5-height/2);
      gl.uniform3f(front.u('target'),p[3],p[7],p[11]);
      gl.uniform1f(front.u('distanceZ'),0);
      previousPitch=Infinity;
    }
    gl.drawElements(gl.TRIANGLES,cloud.count*6,gl.UNSIGNED_INT,0);
    if(!clean){
      if(fence)gl.deleteSync(fence);
      fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
      gl.flush();
    }
    return canvas;
  }
  function destroy(){
    if(fence)gl.deleteSync(fence);
    gl.deleteTexture(detail);gl.deleteTexture(texture);gl.deleteBuffer(indices);gl.deleteVertexArray(vao);
    gl.deleteProgram(front.program);gl.deleteProgram(back.program);
  }
  return {set,draw,canDraw,destroy};
}
export type Renderer=ReturnType<typeof createRenderer>;
