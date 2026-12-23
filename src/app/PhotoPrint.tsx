import {useEffect, useRef, useState, type PointerEvent} from 'react';
import {DEFAULT_CAMERA, type Coordinate} from '../domain';
import {renderMapFrame,type MapFrame} from '../map';
import {horizonWithPoint,levelPrintHorizon,revealPrintHorizon,printHorizonReveal,paintPhotoPrint,paintPrintFilm,printFilmCardScale,printGeometry,printThemes,printVideoSpec,photoMatte,type PhotoMatte,PRINT_FILM_MS,PRINT_FILM_HOLD_MS,type PrintOptions,type PrintShape,type PrintTone,type PrintVideoFps,type PrintVideoResolution,type PrintVideoSpec} from '../composition';
import {Button,Field,Modal,Parameter,Select,Switch} from '../ui';
import {saveBlob,useProject,useServices} from './context';
import './PhotoPrint.css';

const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
function acquireFrame(canvas:HTMLCanvasElement){
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('PNG 编码失败。')),'image/png'));
}
function videoTypes(){
  if(typeof MediaRecorder==='undefined'||!HTMLCanvasElement.prototype.captureStream)return [];
  return ['video/mp4;codecs=avc1.42001E','video/webm;codecs=vp8','video/webm;codecs=vp9'].filter(t=>MediaRecorder.isTypeSupported(t));
}
function recordPrint(canvas:HTMLCanvasElement, photoPrint:HTMLCanvasElement, format:string, spec:PrintVideoSpec, signal:AbortSignal){
  return new Promise<Blob>((resolve,reject)=>{
    const stream=canvas.captureStream(spec.fps);
    let recorder:MediaRecorder;
    try {recorder=new MediaRecorder(stream,{mimeType:format,videoBitsPerSecond:spec.bitrate});}
    catch(e){stream.getTracks().forEach(track=>track.stop());reject(e);return;}
    const chunks:Blob[]=[];let tick=0,timeout=0;
    const cleanup=()=>{cancelAnimationFrame(tick);clearTimeout(timeout);signal.removeEventListener('abort',abort);stream.getTracks().forEach(track=>track.stop());};
    const fail=(e:unknown)=>{cleanup();reject(e);};
    const abort=()=>{if(recorder.state!=='inactive')recorder.stop();fail(new DOMException('已取消','AbortError'));};
    recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
    recorder.onerror=()=>fail(new Error('此浏览器无法编码打印视频。'));
    recorder.onstop=()=>{cleanup();if(signal.aborted||!chunks.length){reject(new Error('视频未生成。'));return;}resolve(new Blob(chunks,{type:recorder.mimeType}));};
    if(signal.aborted){abort();return;}
    signal.addEventListener('abort',abort,{once:true});
    paintPrintFilm(canvas,photoPrint,0);
    try{recorder.start();}catch(e){fail(e);return;}
    const start=performance.now();
    const frame=(t:number)=>{const elapsed=t-start;paintPrintFilm(canvas,photoPrint,elapsed);if(elapsed>=PRINT_FILM_MS){if(recorder.state!=='inactive')recorder.stop();}else tick=requestAnimationFrame(frame);};
    tick=requestAnimationFrame(frame);
    timeout=window.setTimeout(()=>{if(recorder.state!=='inactive')recorder.stop();fail(new Error('动画渲染超时，请保持此标签页在前台重试。'));},PRINT_FILM_MS+6500);
  });
}

async function encodePrint(canvas:HTMLCanvasElement, card:HTMLCanvasElement, spec:PrintVideoSpec, signal:AbortSignal, progress:(value:number)=>void):Promise<Blob|undefined>{
  if(typeof VideoEncoder==='undefined')return undefined;
  const {BufferTarget,CanvasSource,Mp4OutputFormat,WebMOutputFormat,Output,canEncodeVideo}=await import('mediabunny');
  const {fps,bitrate,frames}=spec;
  for(const codec of ['avc','vp9','vp8'] as const){
    signal.throwIfAborted();
    if(!await canEncodeVideo(codec,{width:canvas.width,height:canvas.height,bitrate,frameRate:fps}))continue;
    const target=new BufferTarget(), format=codec==='avc'?new Mp4OutputFormat({fastStart:'in-memory'}):new WebMOutputFormat();
    const output=new Output({target,format});
    try{
      const source=new CanvasSource(canvas,{codec,bitrate,keyFrameInterval:1,latencyMode:'quality'});
      output.addVideoTrack(source,{frameRate:fps});await output.start();
      let rendered=-1;
      for(let i=0;i<frames;i++){
        signal.throwIfAborted();
        const elapsed=Math.min(i/fps*1000,PRINT_FILM_HOLD_MS);
        if(elapsed!==rendered){paintPrintFilm(canvas,card,elapsed);rendered=elapsed;}
        await source.add(i/fps,1/fps);
        if(i%12===0){progress(i/frames);await new Promise(resolve=>setTimeout(resolve,0));}
      }
      source.close();await output.finalize();
      if(target.buffer?.byteLength)return new Blob([target.buffer],{type:codec==='avc'?'video/mp4':'video/webm'});
    }catch(e){await output.cancel().catch(()=>undefined);if(signal.aborted)throw e;}
  }
}

export function PhotoPrint({onClose,onImport}:{onClose:()=>void;onImport:()=>void}){
  const {storage}=useServices(),project=useProject(), photos=project.library.photos;
  const [photoId,setPhotoId]=useState(photos.at(-1)?.id??'');
  const [photo,setPhoto]=useState<{id:string; image:ImageBitmap}>();
  const [options,setOptions]=useState<PrintOptions>({title:'',subtitle:'',date:'',weather:'',tone:'gold',shape:'portrait',bearing:45,zoom:12,opacity:.84,feather:8,mode:'foreground',foregroundHeight:.54,horizon:levelPrintHorizon(),pin:true,cone:true,attribution:[]});
  const [lat,setLat]=useState(''),[lon,setLon]=useState(''),[mask,setMask]=useState(false),[paper,setPaper]=useState(true);
  const latN=Number(lat),lonN=Number(lon);
  const hasLocation=!!lat.trim()&&!!lon.trim()&&Number.isFinite(latN)&&Number.isFinite(lonN)&&Math.abs(latN)<=85&&Math.abs(lonN)<=180;
  const [matte,setMatte]=useState<{id:string;value:PhotoMatte}>();
  const [matteStatus,setMatteStatus]=useState(''),[matteError,setMatteError]=useState(''),[matteRetry,setMatteRetry]=useState(0);
  const worker=useRef<Worker|null>(null), requestId=useRef(0);
  useEffect(()=>()=>{worker.current?.terminate();worker.current=null;},[]);
  useEffect(()=>{
    if(!photo||!hasLocation||options.mode!=='foreground'||matte?.id===photo.id)return;
    const id=++requestId.current;
    setMatteError('');setMatteStatus('正在准备本地抠图模型，首次需要下载约 88 MB…');
    const failed=(message:string)=>{setMatteStatus('');setMatteError(message);};
    let service:Worker;
    try {service=worker.current??=new Worker(new URL('./foreground.worker.ts',import.meta.url),{type:'module'});}
    catch {failed('此浏览器无法启动自动抠图。');return;}
    const timer=setTimeout(()=>failed('自动抠图超时，可重试或使用手动天际线。'),210_000);
    const receive=(event:MessageEvent<{id:number;stage?:string;error?:string;width:number;height:number;alpha:ArrayBuffer}>)=>{
      const result=event.data;if(result.id!==id)return;
      if(result.stage){setMatteStatus('正在本机识别建筑、山体和天空…');return;}
      clearTimeout(timer);
      if(result.error){failed(result.error);return;}
      try {setMatte({id:photo.id,value:photoMatte(new Uint8Array(result.alpha),result.width,result.height)});setMatteStatus('前景已独立，可调整主体占比。');}
      catch(e){failed((e as Error).message);}
    };
    const crash=()=>{worker.current?.terminate();worker.current=null;clearTimeout(timer);failed('设备无法完成自动抠图，请重试或用手动天际线。');};
    service.addEventListener('message',receive);service.addEventListener('error',crash);
    const thumbnail=document.createElement('canvas');thumbnail.width=thumbnail.height=320;
    const ctx=thumbnail.getContext('2d',{willReadFrequently:true})!;
    ctx.drawImage(photo.image,0,0,320,320);const rgba=ctx.getImageData(0,0,320,320).data.buffer;
    service.postMessage({id,rgba},[rgba]);thumbnail.width=thumbnail.height=1;
    return()=>{clearTimeout(timer);service.removeEventListener('message',receive);service.removeEventListener('error',crash);};
  },[photo,hasLocation,options.mode,matte?.id,matteRetry]);
  const [map,setMap]=useState<{key:string;frame:MapFrame}>(),[error,setError]=useState(''),[status,setStatus]=useState(''),[retry,setRetry]=useState(0);
  const [recording,setRecording]=useState(false),[film,setFilm]=useState(false);
  const [resolution,setResolution]=useState<PrintVideoResolution>('720');
  const [fps,setFps]=useState<PrintVideoFps>(30);
  const incoming=useRef<number|null>(null);
  const importPhoto=()=>{incoming.current=photos.length;onImport();};
  useEffect(()=>{if(incoming.current!==null&&photos.length>incoming.current){incoming.current=null;setPhotoId(photos.at(-1)!.id);}},[photos]);
  const canvas=useRef<HTMLCanvasElement>(null),filmCanvas=useRef<HTMLCanvasElement>(null),movieTask=useRef<AbortController|null>(null);
  const selected=photos.find(p=>p.id===photoId);
  const place=project.library.places.find(p=>p.status==='confirmed'&&p.id===selected?.placeId);
  const name=place&& !/^[-\d.,\s]+$/.test(place.name)?place.name:'';
  const coordinate=place?.coordinate;
  const date=selected?.time.value?.slice(0,10)??'';
  const assetId=selected?.assetId;
  useEffect(()=>{
    let cancelled=false, bitmap:ImageBitmap|undefined;
    setPhoto(undefined);setError('');setMatteStatus('');setMatteError('');
    setLat(coordinate?String(coordinate[1]):'');setLon(coordinate?String(coordinate[0]):'');
    setOptions(o=>({...o,title:name,date,subtitle:'',weather:'',horizon:levelPrintHorizon()}));setFilm(false);setMask(false);
    if(assetId)void storage.assets.getAsset(assetId).then(async blob=>{
      if(!blob)throw new Error('无法读取原图，请重新导入。');
      if(cancelled)return;
      bitmap=await createImageBitmap(blob,{imageOrientation:'from-image'});
      if(cancelled)bitmap.close();else setPhoto({id:photoId,image:bitmap});
    }).catch(e=>{if(!cancelled)setError(e.message);});
    return()=>{cancelled=true;bitmap?.close();};
  },[assetId,coordinate?.[0],coordinate?.[1],date,name,photoId,storage]);
  useEffect(()=>()=>movieTask.current?.abort(),[]);
  const {shape,tone,zoom}=options,g=printGeometry(shape);
  // One format drives map framing, paper composition, the stage preview and the encoded canvas.
  const orientation=shape, video=printVideoSpec(orientation,resolution,fps);
  const movieAvailable=typeof VideoEncoder!=='undefined'||(video.canUseRecorder&&videoTypes().length>0);
  const mapKey=hasLocation?JSON.stringify([lonN,latN,tone,shape,zoom]):'';
  useEffect(()=>{
    const abort=new AbortController();let active:MapFrame|undefined;
    setMap(undefined);setStatus('');if(!mapKey||!photo)return;
    setError('');setStatus('正在加载真实地图…');
    const timer=setTimeout(()=>{
      const theme=printThemes[tone];
      void renderMapFrame({camera:{...DEFAULT_CAMERA,center:[lonN,latN],zoom,terrain:tone==='alpine',exaggeration:1.02},
        logicalWidth:g.w,logicalHeight:g.h,pixelRatio:2,style:{...theme,id:'photo-print',route:theme.accent,relief:tone==='alpine',photoOverlay:true},showRoute:false,showArrows:false,
        signal:abort.signal,timeoutMs:35_000}).then(frame=>{
        if(abort.signal.aborted){frame.dispose();return;}
        active=frame;setMap({key:mapKey,frame});setStatus('真实地图已加载');
      }).catch(e=>{if(!abort.signal.aborted){setStatus('');setError(e.message??'未能加载地图。');}});
    },300);
    return()=>{clearTimeout(timer);abort.abort();active?.dispose();};
  },[mapKey,photo,tone,zoom,lonN,latN,g.w,g.h,retry]);
  const activeMatte=photo&&matte?.id===photo.id?matte.value:undefined;
  const frame=map?.key===mapKey?map.frame:undefined;
  const printable=!!frame&&!!photo&&!recording&&(options.mode!=='foreground'||!!activeMatte);
  const withMetadata:PrintOptions={...options,center:hasLocation?[lonN,latN] as Coordinate:undefined,attribution:frame?.receipt.printAttribution??[]};
  const printText=[options.title,options.subtitle,options.date,options.weather,...withMetadata.attribution??[],'Travel Studio 0123456789'].join(' ');
  const [fontsReady,setFontsReady]=useState('');
  useEffect(()=>{
    if(!photo||!document.fonts)return;
    let current=true;
    void Promise.all([500,700].map(w=>document.fonts.load(w+' 14px "Noto Sans SC"',printText)))
      .then(()=>{if(current)setFontsReady(printText);})
      .catch(()=>{if(current)setError('相纸字体未能加载，请重新打开相纸。');});
    return ()=>{current=false;};
  },[photo,printText]);
  const canExport=printable&&(!document.fonts||fontsReady===printText);
  const draw=(destination:HTMLCanvasElement,scale:number,withPaper=paper)=>{
    if(!photo)return;
    destination.width=Math.round((withPaper?g.width:g.w)*scale);
    destination.height=Math.round((withPaper?g.height:g.h+g.footer)*scale);
    paintPhotoPrint(destination,photo.image,[photo.image.width,photo.image.height],frame?.canvas,withMetadata,withPaper,activeMatte);
  };
  useEffect(()=>{if(canvas.current&&photo&&(!film||mask)){
    draw(canvas.current,.75);
    if(mask&&options.mode==='sky'){
      const context=canvas.current.getContext('2d')!;
      context.save();context.translate(paper?g.x:0,paper?g.y:0);
      context.beginPath();options.horizon.forEach(([x,y],i)=>i?context.lineTo(x*g.w,y*g.h):context.moveTo(x*g.w,y*g.h));
      context.setLineDash([10,7]);context.strokeStyle='#fff';context.lineWidth=3;context.stroke();
      context.strokeStyle='#263543';context.lineWidth=1;context.stroke();context.restore();
    }
  }});
  useEffect(()=>{
    if(!film||recording||!filmCanvas.current||!canExport)return;
    const output=filmCanvas.current, card=document.createElement('canvas');draw(card,1,true);
    output.width=orientation==='portrait'?450:800;output.height=orientation==='portrait'?800:450;
    if(matchMedia('(prefers-reduced-motion: reduce)').matches){paintPrintFilm(output,card,PRINT_FILM_MS);return;}
    let id=0;const start=performance.now();
    const step=(time:number)=>{const elapsed=time-start;paintPrintFilm(output,card,elapsed%(PRINT_FILM_MS+650));id=requestAnimationFrame(step);};
    id=requestAnimationFrame(step);return()=>cancelAnimationFrame(id);
  });
  const setFormat=(value:PrintShape)=>setOptions(o=>o.shape===value?o:{...o,shape:value,horizon:levelPrintHorizon()});
  const set=<K extends keyof PrintOptions>(key:K,value:PrintOptions[K])=>setOptions(o=>({...o,[key]:value}));
  const horizonClick=(e:PointerEvent<HTMLCanvasElement>)=>{
    if(!mask||options.mode!=='sky')return;
    const rect=e.currentTarget.getBoundingClientRect();
    const x=(e.clientX-rect.left)/rect.width*(paper?g.width:g.w)-(paper?g.x:0);
    const y=(e.clientY-rect.top)/rect.height*(paper?g.height:g.h+g.footer)-(paper?g.y:0);
    if(x<0||y<0||x>g.w||y>g.h)return;
    set('horizon',horizonWithPoint(options.horizon,x/g.w,y/g.h));
  };
  const fileTitle=options.title.trim()||'travel-print';
  const exportPhoto=async()=>{if(!canExport)return;try{const out=document.createElement('canvas');draw(out,2);saveBlob(await acquireFrame(out),`${fileTitle}-photo-map.png`);}catch(e){setError((e as Error).message);}};
  const exportMovie=async()=>{
    if(!movieAvailable||!canExport||movieTask.current)return;
    const formats=video.canUseRecorder?videoTypes():[];
    const abort=new AbortController();movieTask.current=abort;setRecording(true);setMask(false);setFilm(true);setError('');
    const descriptor=`${video.width}×${video.height} / ${video.fps} fps`;
    setStatus(`正在准备 ${descriptor}…`);
    const out=document.createElement('canvas'),card=document.createElement('canvas');
    try{
      out.width=video.width;out.height=video.height;
      draw(card,printFilmCardScale(video),true);
      const preview=filmCanvas.current;
      if(preview){preview.width=orientation==='portrait'?450:800;preview.height=orientation==='portrait'?800:450;paintPrintFilm(preview,card,PRINT_FILM_HOLD_MS);}
      let blob=await encodePrint(out,card,video,abort.signal,value=>setStatus(`正在逐帧编码 ${descriptor} · ${Math.round(value*100)}%`)),lastError:unknown;
      let recorded=false;
      if(!blob&&formats.length)setStatus('正在实时录制，请保持标签页在前台…');
      for(const format of blob?[]:formats){
        try{blob=await recordPrint(out,card,format,video,abort.signal);recorded=true;break;}
        catch(e){lastError=e;if(abort.signal.aborted)throw e;}
      }
      if(!blob)throw lastError??new Error(`此浏览器无法按 ${descriptor} 编码；没有自动降级。请换支持该规格的浏览器，或手动选其他规格。`);
      if(!abort.signal.aborted){saveBlob(blob,`${fileTitle}-${orientation}-${resolution}p${fps}${recorded?'-realtime':''}.${blob.type.startsWith('video/mp4')?'mp4':'webm'}`);setStatus(recorded?'视频已生成（实时录制，帧率取决于设备）。':`视频已生成 · ${descriptor}`);}
    }catch(e){if(!abort.signal.aborted){setStatus('');setError((e as Error).message);}}
    finally{out.width=out.height=card.width=card.height=1;if(movieTask.current===abort){movieTask.current=null;if(!abort.signal.aborted)setRecording(false);}}
  };
  return <Modal title="地图相纸" wide onClose={onClose}>
    <div className="photo-print">
      <div className="photo-print-preview">
        {photo ? <>
          <canvas ref={canvas} hidden={film&&!mask} aria-label="地图相纸预览" onPointerDown={horizonClick} className={mask?'photo-print-mask':''}/>
          <canvas ref={filmCanvas} hidden={!film||mask||(!canExport&&!recording)} aria-label="相纸翻面动画"/>
          {film&&!mask&&!canExport&&!recording&&<div className="photo-print-empty" aria-live="polite">{error?'新方向的地图还没有载入。':`正在为${orientation==='portrait'?'竖屏':'横屏'}重新取景…`}</div>}
        </>:<div className="photo-print-empty"><strong>把真实地图印进照片</strong><p>选一张旅行照片，保留前景，把所在地点的路网或地形叠进天空。</p><Button variant="primary" onClick={importPhoto}>添加照片</Button></div>}
      </div>
      <section className="photo-print-controls" aria-label="相纸设置">
        <fieldset disabled={recording}>
          <div className="photo-print-row"><Select label="旅行照片" value={photoId} onChange={setPhotoId} options={[{value:'',label:'请选择照片'},...photos.map(p=>({value:p.id,label:p.name}))]}/><Button onClick={importPhoto}>导入照片</Button></div>
          <div className="two-columns"><Field label="地名"><input value={options.title} maxLength={65} onChange={e=>set('title',e.target.value)}/></Field><Field label="地点副标题"><input value={options.subtitle} maxLength={80} onChange={e=>set('subtitle',e.target.value)}/></Field></div>
          <div className="two-columns"><Field label="纬度"><input inputMode="decimal" placeholder="例如 31.2304" value={lat} onChange={e=>setLat(e.target.value)}/></Field><Field label="经度"><input inputMode="decimal" placeholder="例如 121.4737" value={lon} onChange={e=>setLon(e.target.value)}/></Field></div>
          {photo&&!hasLocation&&<p className="help-text">没有有效定位。请填写 WGS84 经纬度，或在行程中给照片确认地点。</p>}
          <div className="two-columns"><Select<PrintTone> label="地图风格" value={tone} onChange={v=>set('tone',v)} options={[{value:'gold',label:'暖金夜城'},{value:'ice',label:'冷白城市'},{value:'alpine',label:'蓝灰地形'}]}/><Select<PrintShape> label="相纸版式" value={shape} onChange={setFormat} options={[{value:'portrait',label:'竖幅相纸'},{value:'landscape',label:'横幅相纸'}]}/></div>
          <div className="two-columns"><Field label="日期"><input type="date" value={options.date} onChange={e=>set('date',e.target.value)}/></Field><Field label="天气（可选）"><input placeholder="例如 7°C · 晴" value={options.weather} maxLength={42} onChange={e=>set('weather',e.target.value)}/></Field></div>
          <Parameter label="地图缩放" value={zoom} onChange={v=>set('zoom',clamp(v,8,16))} min={8} max={16} step={.25}/>
          <Parameter label={options.mode==='foreground'?'地图图层透明度':'叠加透明度'} value={Math.round(options.opacity*100)} onChange={v=>set('opacity',v/100)} min={8} max={100} unit="%"/>
          <div className="two-columns"><Select label="叠加范围" value={options.mode} onChange={v=>{set('mode',v);setMask(false);}} options={[{value:'foreground',label:'前景抠图，地图在后'},{value:'sky',label:'手动天际线'},{value:'all',label:'整张照片'}]}/><Button aria-pressed={mask} disabled={!photo||options.mode!=='sky'} onClick={()=>{setFilm(false);setMask(!mask);}}>{mask?'完成描边':'描出天际线'}</Button></div>
          {mask&&<><p className="help-text">按建筑/山脊边缘点选。地图留在线上方；左右边缘也可以点。</p><Button onClick={()=>set('horizon',levelPrintHorizon())}>重置边界</Button></>}
          {options.mode==='foreground'&&<Parameter label="前景主体占比" value={Math.round((options.foregroundHeight??.54)*100)} onChange={v=>set('foregroundHeight',v/100)} min={28} max={80} unit="%"/>}
          {options.mode==='foreground'&&hasLocation&&photo&&matteStatus&&<p aria-live="polite" className="help-text">{matteStatus}</p>}
          {options.mode==='foreground'&&hasLocation&&photo&&matteError&&<p className="photo-print-error" role="alert">{matteError} <button type="button" onClick={()=>setMatteRetry(n=>n+1)}>重试识别</button> <button type="button" onClick={()=>set('mode','sky')}>手动天际线</button></p>}
          {options.mode==='sky'&&<Parameter label="地图覆盖高度" value={printHorizonReveal(options.horizon)} onChange={v=>set('horizon',revealPrintHorizon(options.horizon,v))} min={0} max={100} unit="%"/>}
          {options.mode==='sky'&&<Parameter label="边缘羽化" value={options.feather} onChange={v=>set('feather',v)} min={0} max={50} unit=" px"/>}
          <div className="two-columns"><Switch label="定位红点" checked={options.pin} onChange={v=>set('pin',v)}/><Switch label="拍摄方向扇形" checked={options.cone} onChange={v=>set('cone',v)} disabled={!options.pin}/></div>
          {options.pin&&options.cone&&<Parameter label="手动拍摄方向" value={options.bearing} onChange={v=>set('bearing',v)} min={0} max={359} unit="°"/>}
          <Switch label="PNG 保留相纸白边" checked={paper} onChange={setPaper}/>
          <div className="photo-print-video-options">
            <Select<PrintShape> label="视频方向" value={orientation} onChange={setFormat} options={[{value:'portrait',label:'竖屏 9:16'},{value:'landscape',label:'横屏 16:9'}]}/>
            <Select<PrintVideoResolution> label="视频分辨率" value={resolution} onChange={setResolution} options={[{value:'720',label:'720p'},{value:'1080',label:'1080p'},{value:'2160',label:'4K UHD'}]}/>
            <Select label="视频帧率" value={String(fps) as '30'|'60'} onChange={v=>setFps(v==='60'?60:30)} options={[{value:'30',label:'30 fps'},{value:'60',label:'60 fps'}]}/>
          </div>
          <p className="help-text">视频输出 {video.width} × {video.height} · {fps} fps。视频与相纸使用同一方向及原生版式。{!movieAvailable?'当前浏览器不支持选定规格。':''}</p>
        </fieldset>
        <div className="photo-print-actions"><Button disabled={!canExport} onClick={()=>{setMask(false);setFilm(!film);}}>{film?'回到相纸':'预览出纸动画'}</Button><Button variant="primary" disabled={!canExport} onClick={()=>void exportPhoto()}>导出 PNG</Button><Button disabled={!canExport||!movieAvailable} onClick={()=>void exportMovie()}>导出相纸视频</Button>{recording&&<Button onClick={()=>{movieTask.current?.abort();setRecording(false);setStatus('已取消视频导出');}}>取消导出</Button>}</div>
        {status&&<p role="status" className="help-text">{status}</p>}{error&&<p role="alert" className="photo-print-error">{error} {hasLocation&&photo&&!frame&&<button type="button" onClick={()=>setRetry(n=>n+1)}>重试地图</button>}</p>}
      </section>
    </div>
  </Modal>;
}
