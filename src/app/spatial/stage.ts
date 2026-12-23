import { FrameSample } from './observation';
import { createRenderer, home, type Look, type View } from './renderer';
import { dragView, orbitView, pose, type Motion } from './motion';
import type { GaussianCloud } from './types';

const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v));

export function createStage(canvas:HTMLCanvasElement,fail:(message:string)=>void,stopMotion:()=>void){
  const renderer=createRenderer(canvas),intervals=new FrameSample();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let view=home(),look:Look='natural',mode:Motion='still';
  let current:GaussianCloud|undefined;
  let phase=0,raf=0,previous=0,dirty=true,exporting=false,disposed=false,suspended=false;
  let pending:GaussianCloud|undefined;
  const pointers=new Map<number,[number,number]>();
  const fixed=()=>pose(view,current,mode,phase);
  function freeze(){
    if(mode!=='still'){
      view=fixed();mode='still';phase=0;dirty=true;
    }
    stopMotion();
  }
  function reset(){clearPointers();freeze();view=home();dirty=true;}
  function zoom(scale:number){freeze();view.zoom=clamp(view.zoom*scale,.35,3.2);dirty=true;}
  function orbit(dx:number,dy:number){
    freeze();
    view=orbitView(view,dx,dy);
    dirty=true;
  }
  function pointerDistance(){
    const [a,b]=[...pointers.values()];return Math.hypot(a[0]-b[0],a[1]-b[1]);
  }
  function clearPointers(){
    for(const id of pointers.keys())if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
    if(pointers.size)dirty=true;
    pointers.clear();
  }
  function down(e:PointerEvent){
    if(e.button!==0||exporting||suspended||!current||pointers.size>=2)return;
    // Holding the scene also pauses slide advance, even if the camera was already still.
    freeze();
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,[e.clientX,e.clientY]);
  }
  function move(e:PointerEvent){
    const p=pointers.get(e.pointerId);
    if(!p||exporting||suspended)return;
    if(e.pointerType==='mouse'&&!(e.buttons&1)){up(e);return;}
    const initial=pointers.size===2?pointerDistance():0;
    pointers.set(e.pointerId,[e.clientX,e.clientY]);
    if(initial>0)zoom(clamp(pointerDistance()/initial,.86,1.16));
    else if(pointers.size===1){
      view=dragView(view,e.clientX-p[0],e.clientY-p[1],canvas.clientWidth,canvas.clientHeight);
      dirty=true;
    }
  }
  function up(e:PointerEvent){
    if(!pointers.has(e.pointerId))return;
    // A final coalesced move can arrive with pointerup. Account for that last
    // segment without allowing cancellation or capture loss to shift the view.
    if(e.type==='pointerup'&&pointers.size===1&&!exporting&&!suspended){
      const [x,y]=pointers.get(e.pointerId)!;
      view=dragView(view,e.clientX-x,e.clientY-y,canvas.clientWidth,canvas.clientHeight);
    }
    pointers.delete(e.pointerId);if(!pointers.size)intervals.end();
    if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);
    dirty=true;
  }
  function wheel(e:WheelEvent){
    e.preventDefault();
    if(exporting||suspended)return;
    zoom(Math.exp(-clamp(e.deltaY*(e.deltaMode?16:1),-120,120)*.0011));
  }
  const controller=new AbortController(),options={signal:controller.signal};
  window.addEventListener('blur',clearPointers,options);
  document.addEventListener('visibilitychange',clearPointers,options);
  canvas.addEventListener('pointerdown',down,options);
  canvas.addEventListener('pointermove',move,options);
  for(const type of ['pointerup','pointercancel','lostpointercapture'] as const)canvas.addEventListener(type,up,options);
  canvas.addEventListener('wheel',wheel,{...options,passive:false});
  canvas.addEventListener('dblclick',reset,options);
  reduced.addEventListener('change',()=>{if(reduced.matches)freeze();},options);
  const observer=new ResizeObserver(()=>{dirty=true;});observer.observe(canvas);
  function set(model:GaussianCloud,preserveView=false){
    if(preserveView&&pointers.size){pending=model;return}
    pending=undefined;
    if(model===current)return;
    clearPointers();
    intervals.reset();renderer.set(model);current=model;if(!preserveView)view=home();phase=0;dirty=true;
  }
  function tick(time:number){
    if(disposed)return;
    raf=requestAnimationFrame(tick);
    if(pending&&!pointers.size&&!exporting){try{set(pending,true);}catch(e){fail((e as Error).message);return}}
    const animate=mode!=='still'&&!pointers.size&&!suspended;
    if(!pointers.size||!dirty||document.hidden||exporting||suspended)intervals.end();
    if(!current||exporting||document.hidden||canvas.style.visibility==='hidden'||(!dirty&&(!animate||time-previous<30)))return;
    if(!renderer.canDraw())return;
    if(animate)phase=(phase+Math.min(time-previous,65)/16500)%1;
    previous=time;
    try{
      const w=canvas.clientWidth,h=canvas.clientHeight;
      if(!w||!h)return;
      // Use a bounded render target during a drag. A final dirty frame
      // restores the full photo detail as soon as the last pointer is released.
      const budget=pointers.size?(matchMedia('(pointer: coarse)').matches?921600:2073600):4200000;
      const dpr=Math.min(devicePixelRatio,2.75,2560/Math.max(w,h),Math.sqrt(Math.min(budget,4200000)/(w*h)));
      renderer.draw(Math.round(w*dpr),Math.round(h*dpr),fixed(),look);
      if(pointers.size)intervals.render(time);
      dirty=false;
    }catch(error){cancelAnimationFrame(raf);fail((error as Error).message);}
  }
  raf=requestAnimationFrame(tick);
  function beginExport(){
    clearPointers();if(pending)set(pending,true);exporting=true;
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
    measure:()=>({...intervals.summary(),width:canvas.width,height:canvas.height}),
    inspect(degrees:number){
      if(!Number.isFinite(degrees))return;
      clearPointers();freeze();view={yaw:degrees*Math.PI/180,pitch:0,zoom:.83};dirty=true;
    },
    style(value:Look){look=value;dirty=true;},
    drift(value:Motion){view=fixed();phase=0;mode=value;dirty=true;},
    suspend(value:boolean){suspended=value;if(value)clearPointers();},
    destroy(){clearPointers();disposed=true;observer.disconnect();controller.abort();cancelAnimationFrame(raf);renderer.destroy();}
  };
}
export type Stage=ReturnType<typeof createStage>;
