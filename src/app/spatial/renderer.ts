import type { GaussianCloud } from './types';

export type Look='natural'|'paint'|'points'|'cyan';
export type View={yaw:number;pitch:number;zoom:number};
export const home=():View=>({yaw:0,pitch:0,zoom:1});
const vertex=`#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D model;

uniform mat3 view;
uniform vec3 target;
uniform float distanceZ,scatter,clock;
uniform vec2 resolution,focal,offset;
uniform int look;
out vec2 local;
out vec4 ink;
float rand(float x){return fract(sin(x)*43758.5453);}
vec3 turn(vec4 q,vec3 a){return a+2.*cross(q.yzw,cross(q.yzw,a)+q.x*a);}
void main(){
  uint id=uint(gl_VertexID)>>2u;
  ivec2 uv=ivec2((int(id)%512)*4,int(id)/512);
  vec3 w=texelFetch(model,uv,0).xyz-target;
  vec3 s=texelFetch(model,uv+ivec2(1,0),0).xyz;
  vec4 q=texelFetch(model,uv+ivec2(2,0),0);
  ink=texelFetch(model,uv+ivec2(3,0),0);
  vec3 p=view*w;
  p.z+=distanceZ;
  if(p.z<=0.01){gl_Position=vec4(3.,3.,3.,1.);return;}
  vec2 center=focal*p.xy/p.z+offset;
  // EWA footprint: J V R diag(s²) R^T V^T J^T, J is the perspective Jacobian.
  vec3 jx=vec3(1.,0.,-p.x/p.z)*focal.x/p.z*view;
  vec3 jy=vec3(0.,1.,-p.y/p.z)*focal.y/p.z*view;
  vec4 qi=vec4(q.x,-q.yzw);
  vec3 u=turn(qi,jx)*s,v=turn(qi,jy)*s;
  float a=dot(u,u)+.16,b=dot(u,v),d=dot(v,v)+.16;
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
  if(scatter>.0001){
    float f=smoothstep(seed*.32,.71+seed*.29,scatter);
    float theta=atan(center.y,center.x+.001)+f*(1.4+seed*3.8);
    float reach=min(resolution.x,resolution.y)*(.14+.41*rand(float(id/83u)+.31));
    center=mix(center,vec2(cos(theta),sin(theta))*reach,f);
    axis=normalize(mix(axis,vec2(-sin(theta),cos(theta)),f));
    radius.x+=f*(.003+seed*.01)*min(resolution.x,resolution.y);
    radius.y*=1.-f*.58;
    ink.a*=1.-smoothstep(.23,.99,f);
    ink.rgb+=vec3(.28,.19,.08)*f;
  }
  vec2 edge=vec2((gl_VertexID & 1)==0?-1.:1.,(gl_VertexID & 2)==0?-1.:1.);
  local=edge*2.8;
  vec2 px=center+mat2(axis,vec2(-axis.y,axis.x))*(local*radius);
  gl_Position=vec4(px*vec2(2.,-2.)/resolution,0.,1.);
}`;
const fragment=`#version 300 es
precision highp float;
in vec2 local;
in vec4 ink;
out vec4 color;
void main(){
  float r=dot(local,local);
  if(r>7.84)discard;
  float alpha=min(.998,ink.a*exp(-.5*r));
  color=vec4(ink.rgb*alpha,alpha);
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
uniform float clock;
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
  vec2 r=fract(sky)-.55+.3*sin(vec2(18.,32.)*seed+clock*.13);
  float spark=smoothstep(.84,1.,seed)*exp(-dot(r,r)*600.)*(.3+.24*sin(seed*135.+clock*.9));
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
  let tint=[.10,.15,.215];
  function set(next:GaussianCloud){
    cloud=next;previousYaw=previousPitch=Infinity;
    const n=next.count,rows=Math.ceil(n/512);
    order=new DepthOrder(next.positions,n);
    triangles=new Uint32Array(n*6);
    const pixels=new Float32Array(rows*2048*4);
    let red=0,green=0,blue=0;
    for(let i=0;i<n;i++){
      const j=i*16,a=i*3,b=i*4;
      for(let k=0;k<3;k++){pixels[j+k]=next.positions[a+k];pixels[j+4+k]=next.scales[a+k];}
      for(let k=0;k<4;k++){pixels[j+8+k]=next.rotations[b+k];pixels[j+12+k]=next.colors[b+k];}
      red+=next.colors[b];green+=next.colors[b+1];blue+=next.colors[b+2];
    }
    tint=[.045+red/n*.12,.077+green/n*.125,.115+blue/n*.145];
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,2048,rows,0,gl.RGBA,gl.FLOAT,pixels);
  }
  function draw(width:number,height:number,view:View,look:Look,scatter=0,clock=0,clean=false){
    if(gl.isContextLost())throw new Error('三维画布已失去连接，请重新打开空间相册。');
    if(width!==canvas.width||height!==canvas.height){canvas.width=width;canvas.height=height;}
    gl.viewport(0,0,width,height);
    gl.disable(gl.BLEND);gl.useProgram(back.program);gl.bindVertexArray(null);
    gl.uniform2f(back.u('resolution'),width,height);gl.uniform1f(back.u('clock'),clock);
    gl.uniform3fv(back.u('tint'),tint);
    gl.drawArrays(gl.TRIANGLES,0,3);
    if(!cloud)return canvas;
    const {yaw,pitch,zoom}=view;
    const c=Math.cos(yaw),s=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
    const matrix=[c,s*sp,-s*cp,0,cp,sp,s,-c*sp,c*cp];
    gl.useProgram(front.program);gl.enable(gl.BLEND);gl.bindVertexArray(vao);
    if(Math.abs(yaw-previousYaw)+Math.abs(pitch-previousPitch)>.001){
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
    const fit=cam?Math.min(width*(clean?.96:.92)/cam.width,height*(clean?.94:.665)/cam.height):0;
    const f=Math.min(width*1.21,height*(clean?1.28:1.08));
    gl.uniform2f(front.u('focal'),(cam?cam.fx*fit:f)*zoom,(cam?cam.fy*fit:f)*zoom);
    gl.uniform2f(front.u('offset'),cam?(cam.cx-cam.width*.5)*fit*zoom:0,(clean?0:-height*.016)+(cam?(cam.cy-cam.height*.5)*fit*zoom:0));
    gl.uniform3f(front.u('target'),0,0,cam?3:0);
    gl.uniform1f(front.u('distanceZ'),cam?3:3.25);
    gl.uniform1f(front.u('scatter'),scatter);
    gl.uniform2f(front.u('resolution'),width,height);
    gl.uniform1i(front.u('look'),['natural','paint','points','cyan'].indexOf(look));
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
    gl.deleteTexture(texture);gl.deleteBuffer(indices);gl.deleteVertexArray(vao);
    gl.deleteProgram(front.program);gl.deleteProgram(back.program);
  }
  return {set,draw,canDraw,destroy};
}
export type Renderer=ReturnType<typeof createRenderer>;
