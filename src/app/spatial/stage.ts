import { createRenderer, home, type Look, type View } from './renderer';
import type { GaussianCloud } from './types';

const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v));
const ease=(x:number)=>x*x*(3-2*x);

export function createStage(canvas:HTMLCanvasElement,fail:(message:string)=>void){
  const renderer=createRenderer(canvas);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let view=home(),look:Look='natural',auto=!reduced.matches;
  let current:GaussianCloud|undefined,pending:GaussianCloud|undefined;
  let start=0,animation=0,raf=0,previous=0,dirty=true,exporting=false,disposed=false;
  const pointers=new Map<number,[number,number]>();
  const limits=()=>current?.camera?[.15,.105]:current?.relief?[.52,.3]:[1.04,.58];
  function reset(){view=home();animation=0;dirty=true;}
  function zoom(scale:number){view.zoom=clamp(view.zoom*scale,.6,3.4);dirty=true;}
  function orbit(dx:number,dy:number){
    const [x,y]=limits();
    view.yaw=clamp(view.yaw+dx*x,-x,x);view.pitch=clamp(view.pitch+dy*y,-y,y);dirty=true;
  }
  function pointerDistance(){
    const [a,b]=[...pointers.values()];return Math.hypot(a[0]-b[0],a[1]-b[1]);
  }
  function down(e:PointerEvent){
    if(e.button!==0)return;
    canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,[e.clientX,e.clientY]);
  }
  function move(e:PointerEvent){
    const p=pointers.get(e.pointerId);if(!p)return;
    const initial=pointers.size===2?pointerDistance():0;
    pointers.set(e.pointerId,[e.clientX,e.clientY]);
    if(initial>0)zoom(pointerDistance()/initial);
    else if(pointers.size===1)orbit(2.25*(e.clientX-p[0])/canvas.clientWidth,2.35*(e.clientY-p[1])/canvas.clientHeight);
  }
  function up(e:PointerEvent){pointers.delete(e.pointerId);}
  function wheel(e:WheelEvent){e.preventDefault();zoom(Math.exp(-clamp(e.deltaY*(e.deltaMode?16:1),-160,160)*.0019));}
  const controller=new AbortController(),options={signal:controller.signal};
  canvas.addEventListener('pointerdown',down,options);
  canvas.addEventListener('pointermove',move,options);
  for(const type of ['pointerup','pointercancel','lostpointercapture'] as const)canvas.addEventListener(type,up,options);
  canvas.addEventListener('wheel',wheel,{...options,passive:false});
  canvas.addEventListener('dblclick',reset,options);
  const observer=new ResizeObserver(()=>{dirty=true;});observer.observe(canvas);
  function bind(model:GaussianCloud){renderer.set(model);current=model;reset();}
  function set(model:GaussianCloud){
    if(model===current&&!pending)return;
    if(!current||reduced.matches){pending=undefined;bind(model);start=0;}
    else{pending=model;start=performance.now();dirty=true;}
  }
  function motion(base:View,angle:number,film=false){
    const [x,y]=limits(),amplitude=film?.65:.32;
    return {
      yaw:clamp(base.yaw+Math.sin(angle)*x*amplitude,-x,x),
      pitch:clamp(base.pitch+Math.sin(angle*2)*y*amplitude*.36,-y,y),
      zoom:base.zoom*(1+(1-Math.cos(angle))*(film?.048:.012))
    };
  }
  function tick(time:number){
    if(disposed)return;
    raf=requestAnimationFrame(tick);
    const animate=auto&&!pointers.size;
    if(!current||exporting||document.hidden||canvas.style.visibility==='hidden'||(!dirty&&!animate&&!start)||(!dirty&&time-previous<30))return;
    if(!renderer.canDraw())return;
    if(animate)animation+=Math.min(time-previous,80)/3300;
    previous=time;
    try{
      let scatter=0;
      if(start){
        const t=clamp((time-start)/1550,0,1);
        if(t>=.5&&pending){bind(pending);pending=undefined;}
        scatter=ease(1-Math.abs(2*t-1))*.93;
        if(t===1)start=0;
      }
      const w=canvas.clientWidth,h=canvas.clientHeight;
      if(!w||!h)return;
      const dpr=Math.min(devicePixelRatio,2,1840/Math.max(w,h));
      renderer.draw(Math.round(w*dpr),Math.round(h*dpr),motion(view,animation),look,scatter,animation*3.3);
      dirty=false;
    }catch(error){cancelAnimationFrame(raf);fail((error as Error).message);}
  }
  raf=requestAnimationFrame(tick);
  function beginExport(){
    if(pending){bind(pending);pending=undefined;}
    start=0;exporting=true;
    const fixed=motion(view,animation),style=look;
    return {
      render:(w:number,h:number,phase?:number)=>{
        if(disposed)throw new DOMException('已关闭','AbortError');
        const angle=(phase??0)*Math.PI*2;
        return renderer.draw(w,h,phase===undefined?fixed:motion(fixed,angle,true),style,0,animation*3.3+angle/.9,true);
      },
      finish:()=>{exporting=false;dirty=true;}
    };
  }
  return {
    set,reset,zoom,orbit,beginExport,
    style(value:Look){look=value;dirty=true;},
    drift(value:boolean){auto=value;if(!auto){view=motion(view,animation);animation=0;}dirty=true;},
    destroy(){disposed=true;observer.disconnect();controller.abort();cancelAnimationFrame(raf);renderer.destroy();}
  };
}
export type Stage=ReturnType<typeof createStage>;
