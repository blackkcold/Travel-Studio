import { createRenderer, home, type Look, type View } from './renderer';
import { limits, pose, type Motion } from './motion';
import type { GaussianCloud } from './types';

const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v));

export function createStage(canvas:HTMLCanvasElement,fail:(message:string)=>void,stopMotion:()=>void){
  const renderer=createRenderer(canvas);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let view=home(),look:Look='natural',mode:Motion='still';
  let current:GaussianCloud|undefined;
  let phase=0,raf=0,previous=0,dirty=true,exporting=false,disposed=false,suspended=false;
  const pointers=new Map<number,[number,number]>();
  const fixed=()=>pose(view,current,mode,phase);
  function freeze(){
    if(mode==='still')return;
    view=fixed();mode='still';phase=0;stopMotion();dirty=true;
  }
  function reset(){freeze();view=home();dirty=true;}
  function zoom(scale:number){freeze();view.zoom=clamp(view.zoom*scale,.7,2.6);dirty=true;}
  function orbit(dx:number,dy:number){
    freeze();
    const [x,y]=limits(current);
    view.yaw=clamp(view.yaw+dx*x/view.zoom,-x,x);
    view.pitch=clamp(view.pitch+dy*y/view.zoom,-y,y);
    dirty=true;
  }
  function pointerDistance(){
    const [a,b]=[...pointers.values()];return Math.hypot(a[0]-b[0],a[1]-b[1]);
  }
  function down(e:PointerEvent){
    if(e.button!==0||exporting)return;
    freeze();
    canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,[e.clientX,e.clientY]);
  }
  function move(e:PointerEvent){
    const p=pointers.get(e.pointerId);if(!p||exporting)return;
    const initial=pointers.size===2?pointerDistance():0;
    pointers.set(e.pointerId,[e.clientX,e.clientY]);
    if(initial>0)zoom(clamp(pointerDistance()/initial,.86,1.16));
    else if(pointers.size===1)orbit(1.6*(e.clientX-p[0])/canvas.clientWidth,1.6*(e.clientY-p[1])/canvas.clientHeight);
  }
  function up(e:PointerEvent){pointers.delete(e.pointerId);}
  function wheel(e:WheelEvent){e.preventDefault();zoom(Math.exp(-clamp(e.deltaY*(e.deltaMode?16:1),-120,120)*.0011));}
  const controller=new AbortController(),options={signal:controller.signal};
  canvas.addEventListener('pointerdown',down,options);
  canvas.addEventListener('pointermove',move,options);
  for(const type of ['pointerup','pointercancel','lostpointercapture'] as const)canvas.addEventListener(type,up,options);
  canvas.addEventListener('wheel',wheel,{...options,passive:false});
  canvas.addEventListener('dblclick',reset,options);
  reduced.addEventListener('change',()=>{if(reduced.matches)freeze();},options);
  const observer=new ResizeObserver(()=>{dirty=true;});observer.observe(canvas);
  function set(model:GaussianCloud){
    if(model===current)return;
    renderer.set(model);current=model;view=home();phase=0;dirty=true;
  }
  function tick(time:number){
    if(disposed)return;
    raf=requestAnimationFrame(tick);
    const animate=mode!=='still'&&!pointers.size&&!suspended;
    if(!current||exporting||document.hidden||canvas.style.visibility==='hidden'||(!dirty&&(!animate||time-previous<30)))return;
    if(!renderer.canDraw())return;
    if(animate)phase=(phase+Math.min(time-previous,65)/16500)%1;
    previous=time;
    try{
      const w=canvas.clientWidth,h=canvas.clientHeight;
      if(!w||!h)return;
      const dpr=Math.min(devicePixelRatio,2.75,2560/Math.max(w,h),Math.sqrt(4200000/(w*h)));
      renderer.draw(Math.round(w*dpr),Math.round(h*dpr),fixed(),look);
      dirty=false;
    }catch(error){cancelAnimationFrame(raf);fail((error as Error).message);}
  }
  raf=requestAnimationFrame(tick);
  function beginExport(){
    exporting=true;
    const base=fixed(),style=look,filmMode=mode==='wide'?'wide':'gentle';
    return {
      render:(w:number,h:number,t?:number)=>{
        if(disposed)throw new DOMException('已关闭','AbortError');
        const shot:View=t===undefined?base:pose(base,current,filmMode,t);
        return renderer.draw(w,h,shot,style,true);
      },
      finish:()=>{exporting=false;dirty=true;}
    };
  }
  return {
    set,reset,zoom,orbit,beginExport,
    style(value:Look){look=value;dirty=true;},
    drift(value:Motion){view=fixed();phase=0;mode=value;dirty=true;},
    suspend(value:boolean){suspended=value;},
    destroy(){disposed=true;observer.disconnect();controller.abort();cancelAnimationFrame(raf);renderer.destroy();}
  };
}
export type Stage=ReturnType<typeof createStage>;
