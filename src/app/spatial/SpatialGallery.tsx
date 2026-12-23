import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, ArrowRight, Box, Check, ChevronLeft, Download, Eye, Film, ImagePlus, Images,
  LayoutGrid, LoaderCircle, MapPin, Maximize, Minimize, Minus, Orbit, Pause, Play, Plus, RotateCcw, Cpu, ScanLine, MousePointer2, CircleHelp, ChevronDown,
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
import {ComputePicker, Inspection, Diagnostics} from './Inspection';
import './gallery.css';

const sceneIcons={theatre:PanelsTopLeft,globe:Snowflake,tide:Sunset,fan:Fan,atlas:MapIcon,
  filmstrip:GalleryHorizontalEnd,cathedral:Flower2,voxel:Blocks,silk:Waves,orbit:Orbit};

type Props={onClose:()=>void;onImport:(files:File[],scene?:Scene)=>Promise<void>;phase:string;notice:string;onMap:(id:string)=>void;
  initialScene?:Scene;initialPanel?:Panel;initialPhoto?:string;onViewing?:(scene:Scene,photoId:string)=>void;
};
type Panel='rebuild'|'adjust'|'grid'|'export'|'queue'|'presets';
const panelTitles:Record<Panel,string>={
  rebuild:'立体建模',presets:'选择造型',queue:'本机建模',adjust:'调整造型',grid:'全部场景',export:'导出场景'
};
const grades={lite:'轻量',normal:'标准',fine:'精细'};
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

function StylePicker({current,choose,expanded=false}:{current?:Scene;choose:(scene:Scene)=>void;expanded?:boolean}){
  function tile(scene:Scene,title:string,description:string,Icon:typeof Orbit){
    const preview=import.meta.env.BASE_URL+'showcase/'+scene+'.webp';
    return <button key={scene} type="button" aria-label={title} aria-pressed={current===scene}
      onClick={()=>choose(scene)} title={description}>
      <span className="sg-thumb">
        <Icon/><img src={preview} alt="" loading="lazy" onError={e=>{
          const image=e.currentTarget;
          if(image.getAttribute('src')===preview&&scene!=='island'&&scene!=='space')image.src=import.meta.env.BASE_URL+'scenes/'+scene+'.webp';
          else image.hidden=true;
        }}/>
        {current===scene&&<i><Check/></i>}
      </span>
      <span><strong>{title}</strong>{expanded&&<small>{description}</small>}</span>
    </button>;
  }
  return <>
    <div className="sg-bases">
      {tile('space','空间','保留照片的视角与纵深',Box)}
      {tile('island','浮岛','将景色浓缩成一座微缩岛屿',Orbit)}
    </div>
    <div className="sg-collection">{presets.map(([key,name,note])=>tile(key,name,note,sceneIcons[key]))}</div>
  </>;
}

export default function SpatialGallery({onClose,onImport,phase,notice,onMap,initialScene='space',initialPhoto,initialPanel,onViewing}:Props){
  const {spatial,document:projectStore}=useServices(),{library}=useProject(),photos=library.photos;
  const jobs=useSyncExternalStore(spatial.subscribe,spatial.snapshot);
  const [sample,setSample]=useState(!photos.length),[index,setIndex]=useState(()=>
    Math.max(0,photos.findIndex(p=>p.id===initialPhoto||p.assetId===initialPhoto)));
  const [panel,setPanel]=useState<Panel|undefined>(initialPanel==='adjust'&&!photos.length?'presets':initialPanel);
  const [scene,setScene]=useState<Scene>(initialScene),[look,setLook]=useState<Look>('natural');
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
  const preset=reconstruction||demo?undefined:presets[presetIndex]?.[0];
  const key=JSON.stringify([photo?.id,scene]);
  const settings=saved[key]??defaults;
  const route=useMemo(()=>scene==='atlas'?atlasRoute(library):undefined,[scene,library]);
  const multi=scene==='filmstrip'&&photos.length>1;
  const extra=!reconstruction&&(scene==='atlas'&&!!route||multi);
  const solid=scene==='space'&&back==='solid';
  const calibration=id&&(solid||scene!=='space')?adjustments[id]:undefined;
  // The camera belongs to the source, while framing belongs to each treatment.
  // Layer inspection is meaningful only for the unstyled reconstruction.
  const options=useMemo(()=>({
    ...(scene==='space'&&!solid?defaults:settings),
    ...(scene==='space'?{back,...calibration}:{focalMM:calibration?.focalMM}),
    ...(extra&&settings.personal?{route}:{}),
  }),[settings,scene,solid,back,calibration,extra,route]);
  const photoId=photo?.id;
  useEffect(()=>{if(photoId)onViewing?.(scene,photoId);},[scene,photoId,onViewing]);
  const selectScene=(next:Scene)=>{
    setPanel(undefined);setPlaying(false);setComparing(false);
    setMotion('still');setScene(next);setError('');
  };
  const stepScene=(step:number)=>selectScene(presets[(presetIndex+step+presets.length)%presets.length][0]);
  const busy=!!saving||importing;
  const aspect=format==='auto'?(model?.camera?model.camera.width/model.camera.height:1):Number(format);
  const move=(step:number)=>{
    if(busy||reconstruction)return;
    setIndex((n+total+step)%total);setError('');setComparing(false);
  };
  const open=(p?:Panel)=>{
    if(!panel&&document.activeElement instanceof HTMLElement)returnFocus.current=document.activeElement;
    setPanel(panel===p?undefined:p);setError('');setPlaying(false);setComparing(false);
  };
  const choose=(i:number,isSample:boolean)=>{
    capture.leave();setSample(isSample);setIndex(i);setPanel(undefined);setError('');setComparing(false);
  };
  const chooseStyle=(next:Scene)=>{
    if(next==='space')setBack('solid');
    selectScene(next);
    if(demo){
      if(photos.length)choose(0,false);
      else picker.current?.click();
    }
  };
  const adjust=()=>{setDraft(settings);setMotion('still');open('adjust');};
  const dismiss=()=>{capture.cancel();setPanel(undefined)};
  const close=()=>{abort.current?.abort();onClose();};

  const sheet=useRef<HTMLElement>(null);
  const [jump,setJump]=useState('quality');
  const returnFocus=useRef<HTMLElement|null>(null);
  const [tips,setTips]=useState(false);
  const exportReady=!!model&&!switching&&status?.stage!=='refining';
  const openRebuild=(section:string)=>{setJump(section);open('rebuild');};
  const goTo=(section:string)=>{
    const area=sheet.current?.querySelector<HTMLElement>('.sg-body');
    const target=area?.querySelector<HTMLElement>('#sg-'+section);
    if(!target||!area)return;
    area.scrollTop=target.offsetTop;
    target.focus({preventScroll:true});
  };
  useLayoutEffect(()=>{
    if(!panel){
      const target=returnFocus.current;
      if(target)(target.isConnected?target:canvas.current)?.focus({preventScroll:true});
      returnFocus.current=null;
      return;
    }
    returnFocus.current??=canvas.current;
    setTips(false);
    sheet.current?.querySelector('button')?.focus({preventScroll:true});
    if(panel==='rebuild'&&jump!=='quality')goTo(jump);
  },[panel,jump]);

  // Keep the active treatment visible after a deep link, preset step or resize.
  useLayoutEffect(()=>{
    if(demo||reconstruction||panel&&panel!=='presets')return;
    const list=dialog.current?.querySelector<HTMLElement>(panel?'.presets .sg-body':'.sg-scroll');
    const selected=list?.querySelector<HTMLElement>('button[aria-pressed=true]');
    if(!list||!selected)return;
    const reveal=()=>{
      if(list.clientHeight)selected.scrollIntoView({block:'nearest',inline:'nearest'});
    };
    reveal();
    const observer=new ResizeObserver(reveal);
    observer.observe(list);
    return ()=>observer.disconnect();
  },[scene,demo,reconstruction,panel]);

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
    const preserve=!!id&&previousSource.current===id;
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
          previousSource.current=id;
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
      if(saving)abort.current?.abort();else if(importing)return;else if(panel)dismiss();else if(tips)setTips(false);else if(comparing)setComparing(false);else close();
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
      setJump('capture');setPanel('rebuild');setMotion('still');setPlaying(false);void capture.load(files[0]);return;
    }
    const before=photos.length;
    setPlaying(false);setPanel(undefined);setImporting(true);
    try{
      await onImport(files,scene);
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
    onCancel={e=>{e.preventDefault();if(saving)abort.current?.abort();else if(!busy){if(panel)dismiss();else close();}}}
    onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();e.stopPropagation();void add(Array.from(e.dataTransfer.files));}}>
    <input type="file" ref={picker} multiple hidden accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp,.heic,.heif" data-testid="spatial-input"
      onChange={e=>{void add(Array.from(e.target.files??[]));e.target.value='';}}/>
    <input type="file" ref={pack} hidden accept=".tsmv" aria-label="选择多帧采集包"
      onChange={e=>{const file=e.target.files?.[0];if(file)void capture.load(file);e.target.value='';}}/>
    <input type="file" ref={weights} hidden accept=".onnx" aria-label="选择本地深度模型"
      onChange={e=>{const file=e.target.files?.[0];if(file)void install(file);e.target.value='';}}/>
    <div className="sg-ui" inert={!!panel||busy}>
      <header className="sg-head">
        <button className="sg-back" onClick={close} aria-label="返回工作台" title="返回工作台">
          <ChevronLeft/><Orbit/><span>3D 工作室</span>
        </button>
        <div className="sg-tools">
          <button onClick={()=>open('queue')} className="sg-job" hidden={!photos.length} title="查看建模队列">
            {pending&&!paused?<LoaderCircle className="spin"/>:<Box/>}
            {paused?'已暂停':failures?failures+' 张异常':ready+' / '+photos.length}
          </button>
          <button onClick={()=>picker.current?.click()} aria-label="导入照片" title="导入照片"><ImagePlus/><span>导入照片</span></button>
          <button onClick={()=>open('grid')} aria-label="全部场景" title="全部场景"><LayoutGrid/><span>全部场景</span></button>
          {document.fullscreenEnabled&&nav(full?'退出全屏':'全屏',()=>void fullscreen(),full?<Minimize/>:<Maximize/>)}
          <button className="sg-apply" aria-label="导出场景" title="导出场景" onClick={()=>open('export')} disabled={!exportReady}>
            <Download/>导出
          </button>
        </div>
      </header>
      <div className="sg-stage">
        <canvas ref={canvas} className="sg-view" tabIndex={0} aria-label="三维场景，拖动可水平环绕和上下翻看，双指或滚轮缩放，双击复位"
          style={{visibility:(model||switching)&&!gpuError&&!comparing?'visible':'hidden'}}/>
        {(comparing||!model&&!switching||gpuError)&&original&&<img className={'sg-original'+(comparing?' compare':'')} alt="原始照片" src={original}/>}
        <div className="sg-switch">
          {demo&&!reconstruction&&<button className="sg-add" onClick={()=>photos.length?choose(0,false):picker.current?.click()}>
            <ImagePlus/>{photos.length?'我的照片':'用我的照片建模'}
          </button>}
          {reconstruction&&<button onClick={()=>openRebuild('capture')}><SlidersHorizontal/>{selectedStyle} · {reconstruction.count} 帧</button>}
          {photo&&<>
            {preset&&nav('上个造型',()=>stepScene(-1),<ChevronLeft/>)}
            <button aria-label="调整造型" disabled={scene==='space'&&!solid} onClick={adjust}>
              <SlidersHorizontal/>{preset?selectedStyle:'调整取景'}{preset&&<span>调整</span>}
            </button>
            {preset&&nav('下个造型',()=>stepScene(1),<ChevronRight/>)}
            {!preset&&<button onClick={()=>openRebuild('backs')}>背面与多帧</button>}
          </>}
        </div>
        <span className="sg-touch">拖动旋转 · 双指缩放</span>
        <div className="sg-camera">
          {nav('放大场景',()=>stage.current?.zoom(1.2),<Plus/>,!model||comparing)}
          {nav('缩小场景',()=>stage.current?.zoom(1/1.2),<Minus/>,!model||comparing)}
          {nav('重置视角',()=>stage.current?.reset(),<RotateCcw/>,!model||comparing)}
          {photo&&nav('对比原图',()=>setComparing(!comparing),<Eye/>,!original,comparing)}
          {nav('操作提示',()=>setTips(!tips),<CircleHelp/>,false,tips)}
        </div>
        {tips&&<div className="sg-tips">
          <b>查看 3D 场景</b>
          <p>拖动旋转，滚轮或双指缩放，双击复位。</p>
          <p>按 ← → 切换照片，按住 Shift 再按方向键旋转。按 + / − 缩放，按 0 复位。</p>
          <button onClick={()=>setTips(false)}>知道了</button>
        </div>}
        <div className="sg-viewbar">
          <span className="sg-hint"><MousePointer2/>拖动旋转 · 双击复位</span>
          <div className="sg-looks" aria-label="场景风格" role="group">
            {(Object.keys(looks) as Look[]).map(key=><button key={key} aria-pressed={look===key} onClick={()=>setLook(key)}>
              <i className={'sg-pigment '+key}/>{looks[key]}
            </button>)}
            <label className="sg-motion" title="运镜幅度">
              {motion==='still'?<Hand/>:<Orbit/>}
              <select aria-label="运镜幅度" value={motion} onChange={e=>setMotion(e.target.value as Motion)}>
                <option value="still">静止</option><option value="gentle">微动</option><option value="wide">舒展</option>
              </select>
              <ChevronDown/>
            </label>
          </div>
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
          <div className="sg-number">
            {total>1&&<><b>{pad(n+1)}</b><i/>{pad(total)}</>}
            <span>{demo?'示例浮岛':selectedStyle+' · '+looks[look]}</span>
            {model?.core&&!switching&&<button className="sg-source" aria-label="查看重建明细" onClick={()=>openRebuild('stats')}>
              {grades[model.core.quality]}重建<ChevronRight/>
            </button>}
          </div>
          <h2 title={title}>{title}</h2>
          <p>{photo?[location&&titleOf(photo),photo.time.value?.slice(0,10),scene==='atlas'?(settings.personal&&route?'到访连线':'装饰路线'):multi&&settings.personal?'相邻照片':'',status?.stage==='refining'?'预览 · 正在精修':model&&model.count.toLocaleString('zh-CN')+' 个高斯'].filter(Boolean).join(' · ')||'本地照片':sampleCaptions[n]}</p>
        </div>
        <div className="sg-nav">
          {place?.coordinate&&photo?.visitId&&nav('回到拍摄地点',()=>onMap(photo.visitId!),<MapPin/>)}
          {total>1&&<>{nav('上一幕',()=>move(-1),<ArrowLeft/>,total<2)}
          <button className="sg-play" aria-label={playing?'暂停轮播':'自动轮播'} onClick={()=>setPlaying(!playing)} disabled={total<2}>
            {playing?<Pause fill="currentColor"/>:<Play fill="currentColor"/>}
          </button>
          {nav('下一幕',()=>move(1),<ArrowRight/>,total<2)}</>}
        </div>
        {total>1&&<div className="sg-track" style={{'--count':Math.min(60,total)} as React.CSSProperties}>
          {total<=60?Array.from({length:total},(_,i)=><button key={i} aria-label={'第 '+(i+1)+' 幕'} aria-current={n===i} onClick={()=>choose(i,demo)}/>)
            :<input type="range" aria-label="选择场景" min="1" max={total} value={n+1} onChange={e=>choose(+e.target.value-1,demo)}/>}
        </div>}
      </footer>}
      {!panel&&switching&&<div className="sg-progress" role="status"><LoaderCircle className="spin"/>正在生成{selectedStyle}…</div>}
      {!panel&&!switching&&(phase||importing||notice||error&&model)&&<div role="status" className="sg-notice">{phase||(importing?'处理中…':error||notice)}</div>}
      </div>
      <aside className="sg-rail" aria-label="3D 编辑">
        <button className="sg-rebuild" aria-label="立体建模" onClick={()=>openRebuild('quality')}>
          <ScanLine/><span>{reconstruction?'多帧建模':'3D 重建'}</span>
          <small>{status?.stats?grades[status.stats.quality]:'设置'}</small><ChevronRight/>
        </button>
        {!reconstruction?<div className="sg-style-list">
          <button className="sg-more" aria-label="选择造型" onClick={()=>open('presets')}>
            <Shapes/><span>选择造型</span><small>12</small><ChevronRight/>
          </button>
          {panel!=='presets'&&<div className="sg-scroll">
            {demo&&<p>{photos.length?'选择造型，应用到第一张照片。':'选择造型后，导入照片即可开始。'}</p>}
            <StylePicker current={demo?undefined:scene} choose={chooseStyle}/>
            <small className="sg-credit">造型缩略图使用示例照片</small>
          </div>}
        </div>:<div className="sg-multiview">
          <p>当前正在查看多帧场景。返回单图即可使用照片造型。</p>
          <div className="sg-actions">{(Object.keys(reconstruction.clouds) as Background[]).map(mode=>
            <button key={mode} aria-pressed={reconstruction.mode===mode} onClick={()=>capture.display(mode)}>{backgrounds[mode]}</button>)}</div>
        </div>}
      </aside>
    </div>
    {panel&&<div className="sg-shade" onClick={e=>{if(e.target===e.currentTarget&&!busy)dismiss();}}>
      <section key={panel} ref={sheet} className={'sg-panel '+panel} aria-labelledby="sg-panel-title">
        <header><h2 id="sg-panel-title">{panel==='adjust'?selectedStyle+' · 调整':panelTitles[panel]}</h2>
          {nav('关闭面板',dismiss,<X/>)}</header>
        {panel==='rebuild'&&photo&&!capture.progress&&<nav aria-label="建模设置">
          <button onClick={()=>goTo('quality')}>精度</button>
          <button onClick={()=>goTo('camera')} disabled={status?.stage!=='ready'}>视角</button>
          <button onClick={()=>goTo('backs')}>背面</button>
          <button onClick={()=>goTo('capture')}>多帧</button>
          <button onClick={()=>goTo('stats')} disabled={!status?.stats}>记录</button>
        </nav>}
        <div className="sg-body">
        {panel==='rebuild'&&<>
          {capture.progress?<div className="sg-actions"><span role="status">{capture.progress}</span>
            <button onClick={capture.cancel}>取消建模</button></div>:<>
            {demo&&!reconstruction&&<>
              <h3>单图重建</h3>
              <p>示例浮岛是现成模型。选择自己的照片，即可调整重建精度、视角和背面。</p>
              <div className="sg-actions">
                <button className="sg-apply" onClick={()=>photos.length?choose(0,false):picker.current?.click()}>
                  <ImagePlus/>{photos.length?'我的照片':'导入照片'}
                </button>
              </div>
            </>}
            {photo&&<>
              <h3 id="sg-quality" tabIndex={-1}><Cpu/>重建精度</h3>
              <ComputePicker mode={compute} onChange={setCompute} disabled={busy||status?.stage!=='ready'}/>
              <p>选择精度后开始重建，{scene==='space'&&!solid?'切回单图重建。':'保留当前照片造型。'}轻量节省内存，标准适合大多数照片。精细会多次估深，耗时更长，效果因照片而异。</p>
              <div className="sg-actions">{(['lite','normal','fine'] as const).map(quality=>
                <button key={quality} disabled={status?.stage!=='ready'||busy} aria-pressed={quality===status?.stats?.quality}
                  onClick={()=>{setBack('solid');selectScene(scene);spatial.rebuild(photo.assetId,quality,compute)}}>
                    {grades[quality]}重建</button>)}</div>
              {status?.stage!=='ready'&&<button className="sg-text" onClick={()=>open('queue')}>
                {stages[status?.stage??'queued']} · 查看建模队列<ChevronRight/>
              </button>}
              {status?.stage==='ready'&&<Inspection key={photo.assetId} solid={solid} calibrated={scene!=='space'||solid}
                disabled={busy||switching} calibration={calibration??{}}
                apply={value=>{setAdjustments(v=>({...v,[photo.assetId]:value}));selectScene(scene);}}
                inspect={a=>{setMotion('still');setPlaying(false);setComparing(false);stage.current?.inspect(a);dismiss();}}/>}
              <h3 id="sg-backs" tabIndex={-1}>空间背面</h3>
              <p>{scene!=='space'?'选择下方模式将切换回空间。':''}单图重建根据照片推断背面。其他模式使用早期版本的空间效果，不支持焦距校正和取景。</p>
              <div className="sg-actions">{(Object.keys(backs) as Back[]).map(mode=>
                <button key={mode} aria-pressed={scene==='space'&&back===mode}
                  onClick={()=>{setBack(mode);selectScene('space')}}>{backs[mode]}</button>)}</div>
            </>}
            {reconstruction&&<>
              <h3>{reconstruction.count} 帧 · {Math.round(reconstruction.support*100)}% 的观测高斯有多帧深度支持</h3>
              {reconstruction.support<.3&&<p>重叠偏低，可能有空洞和重影。</p>}
              <div className="sg-actions">{(Object.keys(reconstruction.clouds) as Background[]).map(mode=>
                <button key={mode} aria-pressed={reconstruction.mode===mode} onClick={()=>capture.display(mode)}>{backgrounds[mode]}</button>)}</div>
              {reconstruction.clouds.theatre&&<p>舞台会压缩纵深。曲面背景保留观测点位置，补入柔化的远景。</p>}
            </>}
            <h3 id="sg-capture" tabIndex={-1}>多帧高斯融合</h3>
            <p>需要含相机位姿与对齐深度的 .tsmv 采集包，支持 2–80 帧。先试试合成灯塔，关闭前可导出 PLY。</p>
            <label>轻量建模 · 减少高斯数量<input type="checkbox" checked={capture.draft} onChange={e=>capture.setDraft(e.target.checked)}/></label>
            <label>精修颜色 · 用时更长<input type="checkbox" checked={capture.refine} onChange={e=>capture.setRefine(e.target.checked)}/></label>
            <div className="sg-actions">
              <button onClick={()=>pack.current?.click()}>导入多帧</button>
              <button onClick={()=>void capture.load('harbor')}>灯塔 · 18 帧</button>
              {reconstruction&&<button onClick={()=>void capture.load(reconstruction.source)}>重新建模</button>}
            </div>
            {capture.issue&&<p role="alert">{capture.issue}</p>}
            {status?.stats&&photo&&<Diagnostics status={status} stage={stage.current} calibration={calibration} model={model}/>}
          </>}
        </>}
        {panel==='adjust'&&photo&&<>
          <div className="sg-framing" style={{aspectRatio:photo?photo.width/photo.height:1,
            width:'min(100%, '+(23*(photo?photo.width/photo.height:1))+'dvh)'}}>
            {original&&<img src={original} alt="调整取景的原图"/>}
            <i style={{width:(1-draft.crop)*100+'%',height:(1-draft.crop)*100+'%',
              top:draft.crop*(draft.focusY+1)*50+'%',left:draft.crop*(draft.focusX+1)*50+'%'}}/>
          </div>
          <p>框内为建模范围。提高裁去比例后，即可移动取景框。</p>
          {([['intensity',preset?effects[preset]:'',0,100],['crop','裁去比例',0,60],
            ['focusX','左右取景',-100,100],['focusY','上下取景',-100,100]] as const).map(([name,title,min,max])=>title&&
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
          <p>{demo?(photos.length?'选中造型将切换至相册中的第一张照片。':'选择造型，再导入一张自己的照片。'):'点击造型应用到当前照片。以下缩略图均为示例。'}</p>
          <StylePicker current={demo?undefined:scene} choose={chooseStyle} expanded/>
        </>}
        {panel==='grid'&&<>
          <button className="sg-text" onClick={()=>picker.current?.click()}><ImagePlus/>导入照片</button>
          <div className="sg-actions"><button onClick={()=>openRebuild('capture')}><PanelsTopLeft/>导入多帧采集包</button></div>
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
          <h3>{title}</h3><p>{selectedStyle} · {looks[look]} · {model?model.count.toLocaleString('zh-CN')+' 个高斯':'正在建模'}</p>
          {model?.core&&!model.parts&&<p>当前造型含 {model.core.observed.toLocaleString('zh-CN')} 个原片映射点与 {model.core.inferred.toLocaleString('zh-CN')} 个推断补全点。</p>}
          {model?.parts&&<p>PLY 仅包含实体与推断表面，排除环境天空和原片贴图。共 {model.environmentStart?.toLocaleString('zh-CN')} 个高斯。</p>}
          {(reconstruction?reconstruction.mode!=='observed':photo&&(scene!=='space'||back!=='original'))&&<p>含推测或装饰性补全，不代表实际背面。</p>}
          {settings.personal&&extra&&<p>{scene==='atlas'?'导出内容包含到访点的相对位置。':'导出内容包含相邻照片的局部画面。'}</p>}
          {!exportReady?<p role="status">{loadError||status?.error||'建模完成后即可导出。'}</p>:saving?<div className="sg-actions"><span role="status">{saving}</span><button onClick={()=>abort.current?.abort()}>取消导出</button></div>:<>
            <label>图片与视频画幅 <select aria-label="空间导出画幅" value={format} onChange={e=>setFormat(e.target.value)}>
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
        </div>
      </section>
    </div>}
  </dialog>;
}
