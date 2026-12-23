import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, ArrowRight, Box, Check, ChevronLeft, Download, Eye, Film, ImagePlus, Images,
  LayoutGrid, LoaderCircle, MapPin, Maximize, Minimize, Minus, Orbit, Pause, Play, Plus, RotateCcw,
  Upload, X, Shapes, ChevronRight, Hand, SlidersHorizontal, PanelsTopLeft, Snowflake, Sunset, Fan, Map as MapIcon, GalleryHorizontalEnd, Flower2, Blocks, Waves } from 'lucide-react';
import type { PhotoRecord } from '../../domain';
import { useAssetURL, useProject, useServices, saveBlob } from '../context';
import { createStage, type Stage } from './stage';
import { sampleCaptions, sampleIsland, sampleTitles } from './islands';
import { DEPTH_URL } from './depthModel';
import { stages } from './queue';
import type { Look } from './renderer';
import type { GaussianCloud } from './types';
import {useCapture,backgrounds} from './useCapture';
import type {Background} from './multiview.worker';
import { atlasRoute, defaults, effects, backs, type Back, type Tuning } from './tuning';
import { presets, labelFor, type Scene } from './scenes';
import type { Motion } from './motion';
import type {ComputeMode} from './accelerator';
import type {Calibration} from './observation';
import {ComputePicker, Inspection} from './Inspection';
import './gallery.css';

const sceneIcons={theatre:PanelsTopLeft,globe:Snowflake,tide:Sunset,fan:Fan,atlas:MapIcon,
  filmstrip:GalleryHorizontalEnd,cathedral:Flower2,voxel:Blocks,silk:Waves,orbit:Orbit};

type Props={onClose:()=>void;onImport:(files:File[])=>Promise<void>;phase:string;notice:string;onMap:(id:string)=>void};
type Panel='rebuild'|'adjust'|'grid'|'export'|'queue'|'presets';
const looks:Record<Look,string>={natural:'原色',paint:'油彩',points:'星尘',cyan:'蓝晒'};
const pad=(n:number)=>String(n).padStart(2,'0');
const titleOf=(p:PhotoRecord)=>p.name.replace(/\.[^.]+$/,'')||p.name;
const errorText=(e:unknown)=>e instanceof Error?e.message:'此操作未完成，请重试。';
function Thumbnail({photo}:{photo:PhotoRecord}){
  const url=useAssetURL(photo.thumbnailAssetId??photo.proxyAssetId);
  return url?<img src={url} alt="" loading="lazy"/>:<span/>;
}
function png(canvas:HTMLCanvasElement){
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('无法生成图片。')),'image/png'));
}

export default function SpatialGallery({onClose,onImport,phase,notice,onMap}:Props){
  const {spatial,document:projectStore}=useServices(),{library}=useProject(),photos=library.photos;
  const jobs=useSyncExternalStore(spatial.subscribe,spatial.snapshot);
  const [sample,setSample]=useState(!photos.length),[index,setIndex]=useState(0);
  const [panel,setPanel]=useState<Panel>(),[scene,setScene]=useState<Scene>('space'),[look,setLook]=useState<Look>('natural');
  const [playing,setPlaying]=useState(false),[motion,setMotion]=useState<Motion>('still');
  const [model,setModel]=useState<GaussianCloud>(),[error,setError]=useState(''),[gpuError,setGpuError]=useState('');
  const [switching,setSwitching]=useState(false);
  const [loadError,setLoadError]=useState(''),[attempt,retry]=useState(0);
  const [temporary,setTemporary]=useState(false);
  const ownsFull=useRef(false);
  async function fullscreen(){
    try{
      if(ownsFull.current&&document.fullscreenElement===document.documentElement){
        await document.exitFullscreen();
      }else if(!document.fullscreenElement){
        ownsFull.current=true;
        await document.documentElement.requestFullscreen();
        if(!dialog.current&&document.fullscreenElement===document.documentElement)await document.exitFullscreen();
      }
    }catch{ownsFull.current=false;setError('设备不支持全屏。');}
  }
  const [full,setFull]=useState(false),[saving,setSaving]=useState(''),[comparing,setComparing]=useState(false);
  const [format,setFormat]=useState('auto'),[importing,setImporting]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null),canvas=useRef<HTMLCanvasElement>(null),stage=useRef<Stage>(undefined);
  const picker=useRef<HTMLInputElement>(null),weights=useRef<HTMLInputElement>(null),abort=useRef<AbortController>(undefined);
  const [compute,setCompute]=useState<ComputeMode>('auto');
  const [adjustments,setAdjustments]=useState<Record<string,Calibration>>({});
  const [back,setBack]=useState<Back>('solid');
  const capture=useCapture(()=>{setPanel(undefined);setPlaying(false);setMotion('still');setLook('natural');setComparing(false);});
  const reconstruction=capture.active;
  const pack=useRef<HTMLInputElement>(null);
  const previousSource=useRef<File|string>(undefined);
  const demo=sample||!photos.length,total=demo?sampleTitles.length:photos.length;
  const n=Math.min(index,total-1),photo=demo||reconstruction?undefined:photos[n],id=photo?.assetId;
  const place=photo?.placeId?library.places.find(p=>p.id===photo.placeId):undefined;
  const location=place&&place.source!=='photo-gps'?place.name:undefined;
  const title=reconstruction?reconstruction.name:photo?location||titleOf(photo):sampleTitles[n];
  const status=id?jobs.get(id):undefined;
  const ready=photos.filter(p=>jobs.get(p.assetId)?.stage==='ready').length;
  const failures=photos.filter(p=>jobs.get(p.assetId)?.stage==='failed').length;
  const pending=photos.length-ready-failures,paused=spatial.isPaused();
  const original=useAssetURL(photo?.proxyAssetId??id);
  const selectedStyle=reconstruction?backgrounds[reconstruction.mode]:demo?'浮岛':scene==='space'&&back!=='solid'?backs[back]:labelFor(scene);
  const presetIndex=presets.findIndex(([id])=>scene===id);
  const [saved,setSaved]=useState<Record<string,Tuning>>({});
  const [draft,setDraft]=useState(defaults);
  const preset=reconstruction?undefined:presets[presetIndex]?.[0];
  const key=JSON.stringify([photo?.id,scene]);
  const settings=saved[key]??defaults;
  const route=useMemo(()=>scene==='atlas'?atlasRoute(library):undefined,[scene,library]);
  const multi=scene==='filmstrip'&&photos.length>1;
  const extra=!reconstruction&&(scene==='atlas'&&!!route||multi);
  const calibration=id&&back==='solid'?adjustments[id]:undefined;
  const options=useMemo(()=>scene==='space'?{...settings,back,...calibration}:extra&&settings.personal?{...settings,route}:settings,[settings,extra,route,scene,back,calibration]);
  const selectScene=(next:Scene)=>{
    setPanel(undefined);setPlaying(false);setComparing(false);
    setMotion('still');setScene(next);setLook('natural');setError('');
  };
  const stepScene=(step:number)=>selectScene(presets[(presetIndex+step+presets.length)%presets.length][0]);
  const busy=!!saving||importing;
  const aspect=format==='auto'?(model?.camera?model.camera.width/model.camera.height:1):Number(format);
  const move=(step:number)=>{
    if(busy||reconstruction)return;
    setIndex((n+total+step)%total);setError('');setComparing(false);
  };
  const open=(p?:Panel)=>{setPanel(panel===p?undefined:p);setError('');setPlaying(false);setComparing(false);};
  const choose=(i:number,isSample:boolean)=>{
    capture.leave();setSample(isSample);setIndex(i);setPanel(undefined);setError('');setComparing(false);
  };
  const dismiss=()=>{capture.cancel();setPanel(undefined)};
  const close=()=>{abort.current?.abort();onClose();};

  // The first demo is generated synchronously by the layout effect below.
  // Mount the stage first so its initial model is uploaded before first paint.
  useLayoutEffect(()=>{
    const root=dialog.current!;
    root.showModal();
    const changed=()=>{
      if(document.fullscreenElement!==document.documentElement)ownsFull.current=false;
      setFull(ownsFull.current);
    };
    document.addEventListener('fullscreenchange',changed);
    try{stage.current=createStage(canvas.current!,setGpuError,()=>{setMotion('still');setPlaying(false);});}
    catch(e){setGpuError(errorText(e));}
    return ()=>{
      abort.current?.abort();stage.current?.destroy();stage.current=undefined;document.removeEventListener('fullscreenchange',changed);
      if(ownsFull.current&&document.fullscreenElement===document.documentElement)void document.exitFullscreen().catch(()=>{});
      root.close();
    };
  },[]);
  useEffect(()=>{stage.current?.drift(motion);},[motion]);
  useEffect(()=>{stage.current?.suspend(!!panel||comparing||!model);},[panel,comparing,model]);
  useEffect(()=>{stage.current?.style(look);},[look]);
  useLayoutEffect(()=>{
    if(reconstruction){
      const next=reconstruction.clouds[reconstruction.mode]!;
      setModel(next);setError('');setLoadError('');setSwitching(false);setComparing(false);
      try{stage.current?.set(next,previousSource.current===reconstruction.source)}catch(e){setGpuError(errorText(e))}
      previousSource.current=reconstruction.source;
      return;
    }
    const preserve=!!id&&previousSource.current===id&&scene==='space';
    const controller=new AbortController();
    setSwitching(!!model&&!!photo&&status?.stage==='ready');
    if(!preserve||status?.stage!=='ready')setModel(undefined);setLoadError('');setError('');setComparing(false);
    if(id)spatial.prioritize(id);
    if(photo&&status?.stage!=='ready'&&status?.stage!=='refining')return;
    const load=async()=>{
      try{
        const result=photo?await spatial.scene(photo,scene,controller.signal,options,
          multi&&settings.personal?[photos[(n+total-1)%total],photos[(n+1)%total]]:[]):sampleIsland(n);
        if(controller.signal.aborted)return;
        setModel(result);
        try{
          stage.current?.set(result,preserve);
          previousSource.current=scene==='space'?id:undefined;
        }catch(e){setGpuError(errorText(e));}
      }catch(e){if(!controller.signal.aborted){setModel(undefined);setLoadError(errorText(e));}}
      finally{if(!controller.signal.aborted)setSwitching(false);}
    };
    void load();
    return ()=>controller.abort();
    // Only a changed asset, geometry, or readiness should rebuild the GPU texture.
  },[id,demo,n,scene,status?.stage,spatial,options,photos,attempt,reconstruction]);
  useEffect(()=>{
    if(!playing||panel||busy||reconstruction||total<2)return;
    const timer=setTimeout(()=>setIndex((n+1)%total),model?7400:status?.stage==='failed'?2200:15000);
    return ()=>clearTimeout(timer);
  },[playing,panel,busy,n,total,model,status?.stage,reconstruction]);
  function keyboard(e:React.KeyboardEvent){
    if(e.key==='Escape'){
      e.preventDefault();
      if(saving)abort.current?.abort();else if(panel)dismiss();else if(comparing)setComparing(false);else close();
      return;
    }
    if(busy||panel||['INPUT','SELECT'].includes((e.target as HTMLElement).tagName))return;
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();const dir=e.key==='ArrowRight'?1:-1;
      if(e.shiftKey||reconstruction)stage.current?.orbit(dir*.14,0);else move(dir);
    }
    if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();stage.current?.orbit(0,e.key==='ArrowUp'?-.12:.12);}
    if(e.key==='+'||e.key==='=')stage.current?.zoom(1.18);
    if(e.key==='-')stage.current?.zoom(1/1.18);
    if(e.key==='0')stage.current?.reset();
    if(!reconstruction&&e.key===' '&&(e.target as HTMLElement).tagName!=='BUTTON'){e.preventDefault();setPlaying(!playing);}
  }
  async function add(files:File[]){
    if(!files.length||busy||capture.progress)return;
    if(files.length===1&&/\.tsmv$/i.test(files[0].name)){
      setPanel('rebuild');setMotion('still');setPlaying(false);void capture.load(files[0]);return;
    }
    const before=photos.length;
    setPlaying(false);setPanel(undefined);setImporting(true);
    try{
      await onImport(files);
      if(projectStore.getSnapshot().library.photos.length>before)choose(before,false);
    }catch(e){setError(errorText(e));}
    finally{setImporting(false);}
  }
  async function install(file:File){
    setImporting(true);setError('');
    try{const cached=await spatial.install(file);setTemporary(!cached);if(cached)setPanel(undefined);}
    catch(e){setError(errorText(e));}
    finally{setImporting(false);}
  }
  async function output(kind:'model'|'still'|'video'){
    if(!model||busy||switching||status?.stage==='refining')return;
    const controller=new AbortController();abort.current=controller;
    const file=title+'-'+selectedStyle;
    setSaving('正在准备导出');setError('');
    let operation:ReturnType<Stage['beginExport']>|undefined;
    try{
      if(kind==='model'){
        const {writeGaussianPly}=await import('./gaussianPly');
        controller.signal.throwIfAborted();
        saveBlob(writeGaussianPly(model),file+'.ply');
      }else{
        operation=stage.current!.beginExport();
        const name=file+'-'+looks[look];
        if(kind==='still'){
          const w=Math.min(2560,Math.max(2,Math.round(2560*aspect))),h=Math.min(2560,Math.max(2,Math.round(2560/aspect)));
          const image=await png(operation.render(w,h));
          controller.signal.throwIfAborted();saveBlob(image,name+'.png');
        }else{
          const {spatialFilm}=await import('./film');
          const result=await spatialFilm(operation.render,aspect,controller.signal,f=>setSaving('正在渲染运镜视频 · '+Math.round(f*100)+'%'));
          controller.signal.throwIfAborted();saveBlob(result.blob,name+'.'+result.extension);
        }
      }
      setPanel(undefined);
    }catch(e){if(!controller.signal.aborted)setError(errorText(e));}
    finally{operation?.finish();setSaving('');abort.current=undefined;}
  }
  const nav=(label:string,action:()=>void,icon:React.ReactNode,disabled=false,active?:boolean)=>
    <button type="button" className="sg-icon" aria-label={label} title={label} onClick={action} disabled={disabled||busy} aria-pressed={active}>{icon}</button>;
  return <dialog ref={dialog} className="sg" aria-label="空间相册" onKeyDown={keyboard}
    onCancel={e=>{e.preventDefault();if(panel&&!busy)dismiss();else close();}}
    onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();e.stopPropagation();void add(Array.from(e.dataTransfer.files));}}>
    <input type="file" ref={picker} multiple hidden accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp,.heic,.heif" data-testid="spatial-input"
      onChange={e=>{void add(Array.from(e.target.files??[]));e.target.value='';}}/>
    <input type="file" ref={pack} hidden accept=".tsmv" aria-label="选择多帧采集包"
      onChange={e=>{const file=e.target.files?.[0];if(file)void capture.load(file);e.target.value='';}}/>
    <input type="file" ref={weights} hidden accept=".onnx" aria-label="选择本地深度模型"
      onChange={e=>{const file=e.target.files?.[0];if(file)void install(file);e.target.value='';}}/>
    <canvas ref={canvas} className="sg-view" tabIndex={0} aria-label="三维场景，拖动可水平环绕和上下翻看，双指或滚轮缩放，双击复位"
      style={{visibility:(model||switching)&&!gpuError&&!comparing?'visible':'hidden'}}/>
    {(comparing||!model&&!switching||gpuError)&&original&&<img className={'sg-original'+(comparing?' compare':'')} alt="原始照片" src={original}/>}
    <div className="sg-ui" inert={!!panel||busy}>
      <header>
        <button className="sg-back" onClick={close} aria-label="返回工作台"><ChevronLeft/><Orbit/><span>Travel Studio</span></button>
        <div className="sg-tools">
          <button onClick={()=>open('queue')} className="sg-job" hidden={!photos.length} title="查看建模队列">
            {pending&&!paused?<LoaderCircle size={15} className="spin"/>:<Box size={15}/>}
            {paused?'已暂停':failures?failures+' 张异常':ready+' / '+photos.length}
          </button>
          {nav('立体建模',()=>open('rebuild'),<PanelsTopLeft/>)}
          {nav('导入照片',()=>picker.current?.click(),<ImagePlus/>)}
          {document.fullscreenEnabled&&nav(full?'退出全屏':'全屏',()=>void fullscreen(),full?<Minimize/>:<Maximize/>)}
          <button className="sg-all" onClick={()=>open('grid')} aria-label="全部场景"><LayoutGrid/><span>全部场景</span></button>
          {nav('导出场景',()=>open('export'),<Download/>,!model||switching||status?.stage==='refining')}
        </div>
      </header>
      <div className="sg-looks" aria-label="场景风格" role="group">
        {!demo&&!reconstruction&&<div className="sg-geometry">
          <button aria-pressed={scene==='space'} onClick={()=>selectScene('space')}>空间</button>
          <button aria-pressed={scene==='island'} onClick={()=>selectScene('island')}>浮岛</button>
        </div>}
        {(Object.keys(looks) as Look[]).map(key=><button key={key} aria-pressed={look===key} onClick={()=>setLook(key)}>
          <i className={'sg-pigment '+key}/>{looks[key]}
        </button>)}
      </div>
      {reconstruction&&<div className="sg-switch">
        <button className="sg-scene-menu" onClick={()=>open('rebuild')}><SlidersHorizontal/>{selectedStyle}<span>{reconstruction.count} 帧</span></button>
      </div>}
      {!demo&&!reconstruction&&<div className="sg-switch"  role="group" aria-label="场景造型">
        {presetIndex>=0&&nav('上个造型',()=>stepScene(-1),<ChevronLeft/>)}
        <button className="sg-scene-menu" aria-label="选择造型" onClick={()=>open('presets')}>
          <Shapes/>{presetIndex<0?'探索造型':selectedStyle}<span>{presetIndex<0?'10':pad(presetIndex+1)+' / 10'}</span>
        </button>
        {scene==='space'&&<button className="sg-adjust" onClick={()=>open('rebuild')}>背面与多帧</button>}
        {presetIndex>=0&&nav('下个造型',()=>stepScene(1),<ChevronRight/>)}
        {preset&&<button className="sg-adjust" aria-label="调整造型" onClick={()=>{
          setDraft(settings);setMotion('still');open('adjust');
        }}><SlidersHorizontal/>调整</button>}
      </div>}
      <div className="sg-camera">
        {nav('放大场景',()=>stage.current?.zoom(1.2),<Plus/>)}
        {nav('缩小场景',()=>stage.current?.zoom(1/1.2),<Minus/>)}
        {nav('重置视角',()=>stage.current?.reset(),<RotateCcw/>)}
        <label className="sg-motion" title="运镜幅度">
          {motion==='still'?<Hand/>:<Orbit/>}
          <select aria-label="运镜幅度" value={motion} onChange={e=>setMotion(e.target.value as Motion)}>
            <option value="still">静止</option><option value="gentle">微动</option><option value="wide">舒展</option>
          </select>
        </label>
        {!demo&&!reconstruction&&nav('对比原图',()=>setComparing(!comparing),<Eye/>,!original,comparing)}
      </div>
      {(!model&&!switching||gpuError||comparing)&&<div className="sg-wait" role="status">
        {comparing?<button onClick={()=>setComparing(false)}>原图 · 返回三维场景</button>
          :gpuError?<p>{gpuError}</p>
          :status?.stage==='failed'?<><p>{status.error}</p><button onClick={()=>open('queue')}>查看与重试</button></>
          :loadError?<><p>{loadError}</p><button onClick={()=>retry(value=>value+1)}>重试造型</button></>:error?<p>{error}</p>:<><LoaderCircle className="spin"/><p>{paused&&!model&&status?.stage!=='ready'?'已暂停建模':status&&status.stage!=='ready'?stages[status.stage]:'正在布置场景'}</p>
          {paused&&<button onClick={()=>spatial.pause(false)}>继续建模</button>}</>}
      </div>}
      {reconstruction?<footer>
        <div className="sg-caption">
          <div className="sg-number"><b>{reconstruction.count} 帧</b><i/>{selectedStyle} · {looks[look]}</div>
          <h2 title={title}>{title}</h2>
          <p>{reconstruction.mode==='observed'?'多帧支持 '+Math.round(100*reconstruction.support)+'%':'含艺术补全'} · {reconstruction.refine?'精修':'快速'} · {model?.count.toLocaleString('zh-CN')} 个高斯</p>
        </div>
        <div className="sg-nav"><button className="sg-text" onClick={()=>{capture.leave();setMotion('still')}}>返回单图</button></div>
      </footer>:<footer>
        <div className="sg-caption">
          <div className="sg-number"><b>{pad(n+1)}</b><i/>{pad(total)} <span>{demo?'示例浮岛':selectedStyle+' · '+looks[look]}</span></div>
          <h2 title={title}>{title}</h2>
          <p>{photo?[location&&titleOf(photo),photo.time.value?.slice(0,10),scene==='atlas'?(settings.personal&&route?'到访连线':'装饰路线'):multi&&settings.personal?'相邻照片':'',status?.stage==='refining'?'预览 · 正在精修':model&&model.count.toLocaleString('zh-CN')+' 个高斯'].filter(Boolean).join(' · ')||'本地照片':sampleCaptions[n]}</p>
        </div>
        <div className="sg-nav">
          {place?.coordinate&&photo?.visitId&&nav('回到拍摄地点',()=>onMap(photo.visitId!),<MapPin/>)}
          {nav('上一幕',()=>move(-1),<ArrowLeft/>,total<2)}
          <button className="sg-play" aria-label={playing?'暂停轮播':'自动轮播'} onClick={()=>setPlaying(!playing)} disabled={total<2}>
            {playing?<Pause fill="currentColor"/>:<Play fill="currentColor"/>}
          </button>
          {nav('下一幕',()=>move(1),<ArrowRight/>,total<2)}
        </div>
        <div className="sg-track" style={{'--count':Math.min(60,total)} as React.CSSProperties}>
          {total<=60?Array.from({length:total},(_,i)=><button key={i} aria-label={'第 '+(i+1)+' 幕'} aria-current={n===i} onClick={()=>choose(i,demo)}/>)
            :<input type="range" aria-label="选择场景" min="1" max={total} value={n+1} onChange={e=>choose(+e.target.value-1,demo)}/>}
        </div>
      </footer>}
      {demo&&!reconstruction&&<button className="sg-add" onClick={()=>photos.length?choose(0,false):picker.current?.click()}>
        <ImagePlus/>{photos.length?'我的照片':'用我的照片建模'}
      </button>}
    </div>
    {!panel&&switching&&<div className="sg-progress" role="status">正在生成{selectedStyle}…</div>}
    {!panel&&!switching&&(phase||importing||notice||error&&model)&&<div role="status" className="sg-notice">{phase||(importing?'处理中…':error||notice)}</div>}
    {panel&&<div className="sg-shade" onClick={e=>{if(e.target===e.currentTarget&&!busy)dismiss();}}>
      <section className={'sg-panel '+panel}>
        <header><h2>{panel==='rebuild'?'立体建模':panel==='grid'?'全部场景':panel==='queue'?'本机建模':panel==='presets'?'选择造型':panel==='adjust'?selectedStyle:'导出场景'}</h2>
          {nav('关闭面板',dismiss,<X/>)}</header>
        {panel==='rebuild'&&<>
          {capture.progress?<div className="sg-actions"><span role="status">{capture.progress}</span>
            <button onClick={capture.cancel}>取消建模</button></div>:<>
            {photo&&<>
              <h3>单图重建</h3>
              <p>标准档优先平衡速度和细节。精细档为实验功能，尝试多次整图估深，耗时更长，部分照片可能退化。背面由可见结构推断。</p>
              <ComputePicker mode={compute} onChange={setCompute} disabled={busy||status?.stage!=='ready'}/>
              <div className="sg-actions">{(['lite','normal','fine'] as const).map((quality,i)=>
                <button key={quality} disabled={status?.stage!=='ready'||busy} aria-pressed={quality===status?.stats?.quality}
                  onClick={()=>{setBack('solid');selectScene('space');spatial.rebuild(photo.assetId,quality,compute)}}>
                    {['轻量重建','标准重建','精细重建'][i]}</button>)}</div>
              {status?.stats&&<p className="sg-compute">{status.reused?'复用深度缓存 · 以下为上次估深记录 · ':'本次调用 · '}{status.stats.backend}{status.stats.passes?.length?' · 整图 '+status.stats.passes.length+' 路':''}{status.stats.input&&' · '+status.stats.input} · 局部精修 {status.stats.accepted}/{status.stats.requested}
                {' · 全图 '+(status.stats.firstMs/1000).toFixed(2)+' 秒 · 估深共 '+(status.stats.elapsedMs/1000).toFixed(2)+' 秒 · 本次建模 '+((status.buildMs??0)/1000).toFixed(2)+' 秒'}
                {calibration?.focalMM&&scene==='space'?' · 已校正 '+calibration.focalMM+' mm':status.camera&&' · '+({fallback:'默认视角',exif:'相机焦距',lines:'透视线估计'}[status.camera.source])}
                {status.stats.trial&&' · CPU / GPU 自检 '+Math.round(status.stats.trial.cpuMs)+' / '+Math.round(status.stats.trial.gpuMs)+' ms · 归一化差 '+status.stats.trial.mae.toFixed(4)}
                {status.stats.fallback&&' · '+status.stats.fallback}</p>}
              {status?.stage==='ready'&&<Inspection key={photo.assetId} status={status} stage={stage.current}
                disabled={busy||switching} solid={scene==='space'&&back==='solid'} calibration={calibration??{}}
                apply={value=>{setAdjustments(v=>({...v,[photo.assetId]:value}));selectScene('space');}}
                inspect={a=>{setMotion('still');setPlaying(false);setComparing(false);stage.current?.inspect(a);dismiss();}}/>}
              {model?.parts&&<p>原片采样 {model.primaryCount?.toLocaleString('zh-CN')} · 推断表面 {((model.environmentStart??0)-(model.primaryCount??0)).toLocaleString('zh-CN')} · 天空 {model.parts.sky.toLocaleString('zh-CN')}。几何数组约 {(model.count*56/1048576).toFixed(1)} MiB，不含推理、贴图和显存。</p>}
              <h3>场景表现</h3>
              <div className="sg-actions">{(Object.keys(backs) as Back[]).map(mode=>
                <button key={mode} aria-pressed={scene==='space'&&back===mode}
                  onClick={()=>{setBack(mode);selectScene('space')}}>{backs[mode]}</button>)}</div>
              <p>单图重建保留前后遮挡，支持环绕查看。侧面补全、背景延伸、微缩舞台和原始空间保留旧版效果。</p>
            </>}
            {reconstruction&&<>
              <h3>{reconstruction.count} 帧 · {Math.round(reconstruction.support*100)}% 的观测高斯有多帧深度支持</h3>
              {reconstruction.support<.3&&<p>重叠偏低，可能有空洞和重影。</p>}
              <div className="sg-actions">{(Object.keys(reconstruction.clouds) as Background[]).map(mode=>
                <button key={mode} aria-pressed={reconstruction.mode===mode} onClick={()=>capture.display(mode)}>{backgrounds[mode]}</button>)}</div>
              {reconstruction.clouds.theatre&&<p>舞台会压缩纵深。曲面背景保留观测点位置，补入柔化的远景。</p>}
            </>}
            <h3>多帧高斯融合</h3>
            <p>导入含相机位姿与对齐深度的 .tsmv 采集包，支持 2–80 帧。仅本次查看，关闭前可导出 PLY。可先用合成灯塔试转一圈。</p>
            <label>轻量建模 · 减少高斯数量<input type="checkbox" checked={capture.draft} onChange={e=>capture.setDraft(e.target.checked)}/></label>
            <label>精修颜色 · 用时更长<input type="checkbox" checked={capture.refine} onChange={e=>capture.setRefine(e.target.checked)}/></label>
            <div className="sg-actions">
              <button onClick={()=>pack.current?.click()}>导入多帧</button>
              <button onClick={()=>void capture.load('harbor')}>灯塔 · 18 帧</button>
              {reconstruction&&<button onClick={()=>void capture.load(reconstruction.source)}>重新建模</button>}
            </div>
            {capture.issue&&<p role="alert">{capture.issue}</p>}
          </>}
        </>}
        {panel==='adjust'&&preset&&<>
          <div className="sg-framing" style={{aspectRatio:photo?photo.width/photo.height:1,
            width:'min(100%, '+(23*(photo?photo.width/photo.height:1))+'dvh)'}}>
            {original&&<img src={original} alt="调整取景的原图"/>}
            <i style={{width:(1-draft.crop)*100+'%',height:(1-draft.crop)*100+'%',
              top:draft.crop*(draft.focusY+1)*50+'%',left:draft.crop*(draft.focusX+1)*50+'%'}}/>
          </div>
          <p>金框内的画面将用于建模，原图保持不变。应用后可旋转查看效果。</p>
          {([['intensity',effects[preset],0,100],['crop','裁去比例',0,60],
            ['focusX','左右取景',-100,100],['focusY','上下取景',-100,100]] as const).map(([name,title,min,max])=>
            <label className="sg-range" key={name}><span>{title}</span>
              <input type="range" min={min} max={max} step={1} aria-label={title}
                disabled={name.startsWith('focus')&&!draft.crop} value={Math.round(draft[name]*100)}
                onChange={e=>setDraft({...draft,[name]:Number(e.currentTarget.value)/100})}/>
              <output>{Math.round(draft[name]*100)}%</output>
            </label>)}
          {(scene==='atlas'||scene==='filmstrip')&&<>
            <label className="sg-personal"><input type="checkbox" checked={extra&&draft.personal} disabled={!extra}
              onChange={e=>setDraft({...draft,personal:e.target.checked})}/>
              {scene==='atlas'?'使用已确认的到访点':'使用相邻照片'}</label>
            <p>{scene==='atlas'?(route?'按录入顺序连接地点，跳过未确认位置。连线仅示意相对位置，地形来自照片。':'至少需要两个不同的已确认地点，当前为装饰路线。'):
              (multi?'两侧将显示相册里前后两张照片的局部，首尾相接。':'至少需要两张照片，当前为同一张照片的负片。')}</p>
          </>}
          <div className="sg-actions"><button onClick={()=>setDraft(defaults)}>恢复默认</button>
            <button className="sg-apply" onClick={()=>{
              setSaved(prev=>({...prev,[key]:{...draft,personal:draft.personal&&extra}}));setPanel(undefined);
            }}>应用调整</button></div>
        </>}
        {panel==='presets'&&<>
          <p>同一张照片，十种立体造型。拖动可 360° 环绕查看，点“调整”修改效果和取景。</p>
          <div className="sg-collection">{presets.map(([key,name,note],i)=>{
            const Icon=sceneIcons[key];
            return <button key={key} aria-label={name} aria-pressed={scene===key} onClick={()=>selectScene(key)}>
              <img className="sg-thumb" src={import.meta.env.BASE_URL+'scenes/'+key+'.webp'} alt="" loading="lazy"
                onError={e=>{e.currentTarget.hidden=true;}}/><Icon/><span><strong>{name}</strong><small>{note}</small></span><b>{pad(i+1)}</b>
            </button>;
          })}</div>
          <p>缩略图使用同一张示例照片。造型中的光影、地形和路径仅供艺术展示。</p>
        </>}
        {panel==='grid'&&<>
          <button className="sg-text" onClick={()=>picker.current?.click()}><ImagePlus/>导入照片</button>
          <div className="sg-actions"><button onClick={()=>open('rebuild')}><PanelsTopLeft/>单图背面与多帧建模</button></div>
          {!!photos.length&&<div className="sg-grid">{photos.map((p,i)=><button key={p.id} onClick={()=>choose(i,false)} aria-current={!demo&&n===i}>
            <Thumbnail photo={p}/><strong>{titleOf(p)}</strong><small>{stages[jobs.get(p.assetId)?.stage??'queued']}</small>
          </button>)}</div>}
          <h3>示例浮岛</h3><div className="sg-demos">{sampleTitles.map((t,i)=><button key={t} onClick={()=>choose(i,true)}><Orbit/>{t}</button>)}</div>
        </>}
        {panel==='queue'&&<>
          <p>已建模 {ready} / {photos.length} 张。照片只在此设备处理。单图估计相对深度，遮挡区域可能不完整。</p>
          <div className="sg-actions">
            {!!pending&&<button onClick={()=>spatial.pause(!paused)}>{paused?'继续建模':'暂停建模'}</button>}
            {!!failures&&<button onClick={()=>spatial.retry()}>重试失败项</button>}
            <button disabled={busy||!!pending&&!paused} onClick={()=>weights.current?.click()}><Upload/>载入离线模型</button>
          </div>
          {temporary&&<p role="status">模型已载入，但浏览器未能缓存。空闲释放后可能需要再次载入。</p>}
          <p>首次自动获取 <a href={DEPTH_URL} target="_blank" rel="noreferrer">Depth Anything V2 Small · 27 MB</a>。可暂停后载入同版本 ONNX 文件，或安装已验证的 GPU 模型后重新建模。</p>
          <div className="sg-list">{photos.map((p,i)=>{
            const job=jobs.get(p.assetId);
            return <button key={p.id} onClick={()=>choose(i,false)} disabled={busy}><Thumbnail photo={p}/><span>{titleOf(p)}<small>{job?.error||stages[job?.stage??'queued']}{job?.cached===false?' · 仅本次可用':''}</small></span>{job?.stage==='ready'&&<Check/>}</button>;
          })}</div>
        </>}
        {panel==='export'&&<>
          <p>{title} · {model?.count.toLocaleString('zh-CN')} 个高斯</p>
          {model?.parts&&<p>PLY 仅包含实体与推断表面，排除环境天空和原片贴图。共 {model.environmentStart?.toLocaleString('zh-CN')} 个高斯。</p>}
          {(reconstruction?reconstruction.mode!=='observed':photo&&scene==='space'&&back!=='original')&&<p>含推测或装饰性补全，不代表实际背面。</p>}
          {settings.personal&&extra&&<p>{scene==='atlas'?'导出内容包含到访点的相对位置。':'导出内容包含相邻照片的局部画面。'}</p>}
          {saving?<div className="sg-actions"><span role="status">{saving}</span><button onClick={()=>abort.current?.abort()}>取消导出</button></div>:<>
            <label>画幅 <select aria-label="空间导出画幅" value={format} onChange={e=>setFormat(e.target.value)}>
              <option value="auto">跟随场景</option><option value={16/9}>横屏 16∶9</option><option value={9/16}>竖屏 9∶16</option><option value="1">方形 1∶1</option>
            </select></label>
            <div className="sg-outputs">
              <button disabled={!!gpuError} onClick={()=>void output('still')}><Images/>保存画面<small>PNG · 2560 px</small></button>
              <button disabled={!!gpuError} onClick={()=>void output('video')}><Film/>运镜视频<small>6 秒 · 24 fps</small></button>
              <button onClick={()=>void output('model')}><Box/>高斯模型<small>3DGS · PLY</small></button>
            </div>
            <p>图片和视频保留当前风格。视频默认水平微动，选择“舒展”可增大幅度。PLY 仅保存高斯几何和点颜色，不包含高清纹理、屏幕滤镜和 EXIF。</p>
          </>}
        </>}
        {error&&<p role="alert">{error}</p>}
      </section>
    </div>}
  </dialog>;
}
