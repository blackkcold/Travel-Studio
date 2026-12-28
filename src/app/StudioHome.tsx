import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Box, ChevronLeft, ChevronRight, FolderOpen, ImagePlus, Images, Layers, Map, MapPinned, Palette, Pause, Play, Scan, Settings2, ShieldCheck } from 'lucide-react';
import { presets, labelFor, type Scene } from '../core3d';

const groups = [
  {name:'全部', styles:['orbit','globe','theatre','island','silk','voxel','space','tide','fan','filmstrip','atlas','cathedral']},
  {name:'重建', styles:['space','island']},
  {name:'光影', styles:['silk','tide','orbit','globe']},
  {name:'手作', styles:['theatre','fan','cathedral','filmstrip','voxel','atlas']},
] as const satisfies readonly {name:string; styles:readonly Scene[]}[];
const titles=(scene:Scene)=>scene==='space'?'空间重建':scene==='island'?'3D 浮岛':labelFor(scene);
const describe=(scene:Scene)=>scene==='space'?'保留原色，转动查看近景和远山':scene==='island'?'让风景悬浮在空中':presets.find(([id])=>id===scene)![2];
const num=(n:number)=>String(n).padStart(2,'0');
const path=(scene:Scene)=>`./showcase/${scene}.webp`;
export function StudioLogo(){
  return <><svg width="35" height="36" viewBox="0 0 36 36" aria-hidden="true" fill="currentColor">
    <path d="M1.5 22.3 18 31.5l16.5-9.2v4.1L18 35.6 1.5 26.4z" opacity=".45"/>
    <path d="M1.5 15.1 18 24.3l16.5-9.2v4.1L18 28.4 1.5 19.2z" opacity=".75"/>
    <path fillRule="evenodd" d="M18 1 35 10.5 18 20 1 10.5ZM8.5 12l6.3-6.8 5.4 5.6 2.9-2.6 4.6 4.1-9.7 5.4z"/>
  </svg><span>Travel Studio</span></>;
}

export function autoRotation(){
  try{return localStorage.getItem('travel-studio.rotate')!=='off';}catch{return true;}
}
export function saveRotation(value:boolean){
  try{localStorage.setItem('travel-studio.rotate',value?'on':'off');}catch{/* current session only */}
}

type HomeProps={
  busy:boolean; covered:boolean; photos:number; artwork:boolean; auto:boolean;
  onOpen:(tool:'project'|'settings'|'photo-print'|'color-specimen'|'spatial')=>void;
  onContinue:()=>void; onAtlas:()=>void; onArtwork:()=>void;
  scene:Scene; onScene:(scene:Scene,explicit:boolean)=>void; onUpload:()=>void; onDemo:()=>void;
};
export function StudioHome(p:HomeProps){
  const rail=useRef<HTMLDivElement>(null);
  const [group,setGroup]=useState(0);
  const [reduced,setReduced]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [paused,setPaused]=useState(()=>!p.auto||reduced);
  const [visible,setVisible]=useState(!document.hidden);
  const [inView,setInView]=useState(true);
  const stage=useRef<HTMLDivElement>(null);
  const swipe=useRef<{x:number;y:number}>(undefined);
  const styles:readonly Scene[]=groups[group].styles;
  const index=styles.indexOf(p.scene);
  const active=!paused&&visible&&inView&&!p.covered&&!p.busy;
  const advance=(n:number)=>styles[(index+n+styles.length)%styles.length];
  const select=(scene:Scene)=>{
    setPaused(true);
    p.onScene(scene,true);
  };
  useEffect(()=>{
    const onVisibility=()=>setVisible(!document.hidden);
    document.addEventListener('visibilitychange',onVisibility);
    const media=matchMedia('(prefers-reduced-motion: reduce)');
    const update=()=>setReduced(media.matches);
    media.addEventListener('change',update);
    const io=new IntersectionObserver(([e])=>setInView(e.isIntersecting));
    if(stage.current)io.observe(stage.current);
    return ()=>{media.removeEventListener('change',update);document.removeEventListener('visibilitychange',onVisibility);io.disconnect();};
  },[]);
  useEffect(()=>{setPaused(!p.auto||reduced);},[p.auto,reduced]);
  const onScene=p.onScene;
  useEffect(()=>{
    if(!active)return;
    const t=setTimeout(()=>onScene(styles[(index+1)%styles.length],false),7000);
    return ()=>clearTimeout(t);
  },[active,index,styles,onScene]);
  useEffect(()=>{
    const track=rail.current,btn=track?.querySelector<HTMLElement>('[aria-pressed=true]');
    if(!track||!btn||!inView)return;
    const x=btn.offsetLeft;
    if(x<track.scrollLeft||x+btn.offsetWidth>track.scrollLeft+track.clientWidth){
      track.scrollTo({left:x-track.clientWidth/2+btn.offsetWidth/2,behavior:reduced?'instant':'smooth'});
    }
  },[p.scene,group,reduced,inView]);
  return <div className="studio-home">
    <header className="studio-nav">
      <div className="studio-brand"><StudioLogo/></div>
      <nav aria-label="工作区">
        <span aria-current="page"><Box/>3D 创作</span>
        <button onClick={p.onAtlas}><Map/>旅行地图</button>
        <button onClick={()=>p.onOpen('photo-print')}><MapPinned/>地图相纸</button>
        <button onClick={()=>p.onOpen('color-specimen')}><Palette/>色彩标本</button>
        {p.artwork&&<button onClick={p.onArtwork}><Layers/>作品创作</button>}
      </nav>
      <div className="studio-tools">
        <button onClick={()=>p.onOpen('project')} aria-label="项目与作品" title="项目与作品"><FolderOpen/><span>我的项目</span></button>
        <button onClick={()=>p.onOpen('settings')} aria-label="设置" title="设置"><Settings2/></button>
      </div>
    </header>
    <div className="studio-inner">
      <section className="studio-intro" aria-label="单图 3D 重建">
        <div className="studio-copy">
          <div className="studio-kicker"><Scan/> 单图重建 <i/> 3D STUDIO</div>
          <h1>一张照片，<br/>重建 <em>3D</em> 世界</h1>
          <p>转动视角，重新看见远近与层次。<br/>试试立体浮岛和十种艺术造型，收藏旅途的另一面。</p>
        </div>
        <div className="studio-cta">
          <div>
            <button className="studio-primary" disabled={p.busy} onClick={p.onUpload}><ImagePlus/>导入照片</button>
            <button className="studio-secondary" disabled={p.busy} onClick={p.onDemo}><Play/>体验示例</button>
          </div>
          {p.photos>0?<button className="studio-return" aria-label="空间相册" onClick={p.onContinue}><Images/>继续创作 · 空间相册 · {p.photos} 张<ArrowUpRight/></button>:
          <small><ShieldCheck/>JPEG / PNG / WebP · 本机处理 <i/> 首次建模约需 27 MB 模型</small>}
        </div>
        <div ref={stage} className="studio-stage" role="region" aria-label="造型轮播" aria-roledescription="轮播"
          onPointerDown={e=>{if(e.button!==0||(e.target as Element).closest('button'))return;swipe.current={x:e.clientX,y:e.clientY};e.currentTarget.setPointerCapture(e.pointerId);}}
          onPointerCancel={()=>swipe.current=undefined}
          onPointerUp={e=>{const start=swipe.current;swipe.current=undefined;if(!start)return;
            const dx=e.clientX-start.x;if(Math.abs(dx)>32&&Math.abs(dx)>Math.abs(e.clientY-start.y))select(advance(dx<0?1:-1));}}>
          <div className="studio-render" key={p.scene}>
            <img draggable="false" fetchPriority="high" src={path(p.scene)} alt={`雪山木屋 · ${titles(p.scene)}渲染预览`}/>
          </div>
          <figure><img src="./showcase/photo.webp" alt="雪山木屋示例原图，AI 生成" draggable="false"/><figcaption>示例原图</figcaption></figure>
          <div className="studio-pager">
            <button aria-label="上一种造型" onClick={()=>select(advance(-1))}><ChevronLeft/></button>
            <div aria-live={paused?'polite':'off'}><strong>{titles(p.scene)}</strong><span>{num(index+1)} / {num(styles.length)}</span></div>
            <button aria-label="下一种造型" onClick={()=>select(advance(1))}><ChevronRight/></button>
            <button className="studio-pause" data-playing={active} aria-label={paused?'播放轮播':'暂停轮播'} onClick={()=>setPaused(!paused)}>{paused?<Play/>:<><Pause/><svg key={p.scene} className="studio-timer" aria-hidden="true" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" pathLength="1"/></svg></>}</button>
          </div>
        </div>
      </section>
      <section className="studio-styles" aria-label="选择造型">
        <div className="studio-subhead">
          <h2>探索造型</h2>
          <div role="group" aria-label="造型分类">{groups.map((g,i)=><button key={g.name} aria-pressed={group===i} onClick={()=>{setGroup(i);select(g.styles[0]);}}>{g.name}</button>)}</div>
          <span className="studio-note">{describe(p.scene)}</span>
        </div>
        <div className="studio-rail" ref={rail} onPointerDown={()=>setPaused(true)} onFocus={()=>setPaused(true)}>
          {styles.map((id,i)=><button key={id} data-style={id} aria-label={'预览'+titles(id)} aria-pressed={id===p.scene} onClick={()=>{
            select(id);
            const node=stage.current;
            if(node&&node.getBoundingClientRect().top<0)node.scrollIntoView({block:'center',behavior:reduced?'instant':'smooth'});
          }}>
            <img src={path(id)} alt="" loading={i<6?'eager':'lazy'}/><span>{titles(id)}</span><small>{num(i+1)}</small>
          </button>)}
        </div>
      </section>
    </div>
  </div>;
}
