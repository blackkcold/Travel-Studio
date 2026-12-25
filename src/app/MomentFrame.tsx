import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { DEFAULT_CAMERA } from '../domain';
import { centerMomentCrop, momentLayout, paintMomentCard, type MomentCrop, type MomentOptions, type MomentMode, type MomentShape } from '../composition';
import { Button, Field, Modal, Parameter, Segmented } from '../ui';
import { saveBlob, useProject, useServices } from './context';
import './MomentFrame.css';

type InputPhoto = {id:string; file?:File};
const defaultOptions=():MomentOptions=>({mode:'sequence',progress:50,shape:'portrait',title:'',before:'',after:'',reveal:50,crops:[centerMomentCrop(),centerMomentCrop()],location:'',includeMap:false});
function restore(key:string):{options:MomentOptions;ids:[string,string]}{
  const defaults={options:defaultOptions(),ids:['',''] as [string,string]};
  try{
    const parsed=JSON.parse(localStorage.getItem(key)??'null');
    if(!parsed||parsed.v!==1)return defaults;
    const p=parsed.options, valid=(n:unknown,min:number,max:number,v:number)=>typeof n==='number'&&Number.isFinite(n)?Math.min(max,Math.max(min,n)):v;
    const t=(name:string)=>typeof p?.[name]==='string'?p[name].slice(0,72):'';
    const crop=(i:number):MomentCrop=>({x:valid(p?.crops?.[i]?.x,-1,1,0),y:valid(p?.crops?.[i]?.y,-1,1,0),zoom:valid(p?.crops?.[i]?.zoom,1,3,1)});
    return {options:{...defaults.options,mode:p?.mode==='wipe'?'wipe':'sequence',progress:valid(p?.progress,0,100,50),shape:p?.shape==='landscape'?'landscape':'portrait',title:t('title'),before:t('before'),after:t('after'),location:t('location'),reveal:valid(p?.reveal,0,100,50),crops:[crop(0),crop(1)]},ids:[typeof parsed.ids?.[0]==='string'?parsed.ids[0]:'',typeof parsed.ids?.[1]==='string'?parsed.ids[1]:'']};
  }catch{return defaults;}
}
function useMomentImage(input:InputPhoto,storage:ReturnType<typeof useServices>['storage'],assetId:string|undefined,onError:(msg:string)=>void){
  const [loaded,setLoaded]=useState<{input:InputPhoto;bitmap:ImageBitmap}>();
  useEffect(()=>{
    let keep=true, bitmap:ImageBitmap|undefined;
    if(!input.file&&!assetId)return;
    void (async()=>{
      try{
        const blob=input.file??await storage.assets.getAsset(assetId!);
        if(!blob)throw new Error('找不到照片原图，请重新选择。');
        if(blob.size>40*1024*1024)throw new Error('单张照片最大 40 MB。');
        if(!/^image\/(png|jpeg|webp)$/.test(blob.type))throw new Error('请选择 JPEG、PNG 或 WebP 照片。');
        bitmap=await createImageBitmap(blob,{imageOrientation:'from-image'});
        if(!keep){bitmap.close();return;}
        setLoaded({input,bitmap});
      }catch(e){if(keep)onError(e instanceof Error&&e.message?e.message:'照片无法读取，请换一张。');}
    })();
    return ()=>{keep=false;bitmap?.close();};
  },[input,assetId,storage,onError]);
  return loaded?.input===input?loaded.bitmap:undefined;
}

export function MomentFrame({onClose}:{onClose:()=>void}){
  const services=useServices(),project=useProject(),photos=project.library.photos;
  const key='travel-studio.moment-frame.'+project.id;
  const [saved]=useState(()=>restore(key)),[options,setOptions]=useState(saved.options);
  const [inputs,setInputs]=useState<[InputPhoto,InputPhoto]>([{id:saved.ids[0]},{id:saved.ids[1]}]);
  const [editing,setEditing]=useState('a'),[error,setError]=useState(''),[mapError,setMapError]=useState(''),[loadingMap,setLoadingMap]=useState(false),[exporting,setExporting]=useState(false);
  const [map,setMap]=useState<{canvas:HTMLCanvasElement;credits:string[]}>(),[automaticLocation,setAutomaticLocation]=useState('');
  const canvas=useRef<HTMLCanvasElement>(null),mapJob=useRef<AbortController|null>(null),drag=useRef<number|null>(null);
  const first=photos.find(p=>p.id===inputs[0].id),second=photos.find(p=>p.id===inputs[1].id);
  const earlier=useMomentImage(inputs[0],services.storage,first?.assetId,setError),later=useMomentImage(inputs[1],services.storage,second?.assetId,setError);
  const ready=!!earlier&&!!later, showMap=options.includeMap&&!!map;
  const sequence=options.mode==='sequence',l=momentLayout(options.shape,showMap);
  const [contentHeight,setContentHeight]=useState(l.h);
  const dragLayout=momentLayout(options.shape,showMap,Math.min(l.h,contentHeight));
  const [playing,setPlaying]=useState(false);
  const [confirmedMap,setConfirmedMap]=useState(false);
  const frame=useRef(0),resumeAt=useRef(0);
  const togglePlay=()=>{
    if(playing){resumeAt.current=options.progress;setPlaying(false);}
    else{setPlaying(true);}
  };
  useEffect(()=>{
    if(!playing)return;
    let start:number|undefined;
    const offset=resumeAt.current;
    resumeAt.current=0;
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const play=(at:number)=>{
      start??=at;
      const raw=Math.min(100,offset+(at-start)/54);
      const progress=reduced?(raw<33?0:raw<67?50:100):Math.min(100,Math.round(raw*10)/10);
      setOptions(o=>o.progress===progress?o:{...o,progress});
      if(progress<100)frame.current=requestAnimationFrame(play);else setPlaying(false);
    };
    frame.current=requestAnimationFrame(play);
    return ()=>cancelAnimationFrame(frame.current);
  },[playing]);
  const artwork={...options,confirmedMap,location:options.location?.trim()||(showMap?automaticLocation:'')};
  useEffect(()=>{if(playing)return;try{localStorage.setItem(key,JSON.stringify({v:1,options:{...options,includeMap:false},ids:inputs.map(i=>i.id)}));}catch{}},[key,inputs,options,playing]);
  useEffect(()=>()=>mapJob.current?.abort(),[]);
  useEffect(()=>{
    if(!canvas.current)return;
    const element=canvas.current;
    const repaint=()=>{const rendered=paintMomentCard(element,artwork,[earlier,later],showMap?map?.canvas:undefined,map?.credits);setContentHeight(rendered.contentHeight);};
    let cancelled=false;
    repaint();
    void document.fonts?.ready.then(()=>{if(!cancelled)repaint();});
    return ()=>{cancelled=true;};
  },[options,earlier,later,map,showMap,automaticLocation,confirmedMap]);
  const patch=(next:Partial<MomentOptions>)=>setOptions(o=>({...o,...next}));
  const clearMap=()=>{resumeAt.current=0;setPlaying(false);setConfirmedMap(false);const pending=mapJob.current;mapJob.current=null;pending?.abort();setMap(undefined);setAutomaticLocation('');setLoadingMap(false);setMapError('');patch({includeMap:false});};
  const select=(i:number,input:InputPhoto)=>{
    if(!input.file&&!inputs[i].file&&input.id===inputs[i].id)return;
    clearMap();
    setError('');setInputs(([a,b])=>i===0?[input,b]:[a,input]);
    setOptions(o=>({...o,crops:i===0?[centerMomentCrop(),o.crops[1]]:[o.crops[0],centerMomentCrop()]}));
  };
  const updateCrop=(next:Partial<MomentCrop>)=>setOptions(o=>({...o,crops:editing==='a'?[{...o.crops[0],...next},o.crops[1]]:[o.crops[0],{...o.crops[1],...next}]}));
  const crop=options.crops[editing==='a'?0:1];
  const reveal=(e:PointerEvent<HTMLDivElement>)=>{
    const b=e.currentTarget.getBoundingClientRect();
    patch({reveal:Math.max(0,Math.min(100,Math.round((e.clientX-b.left)/b.width*100)))});
  };
  const setShape=(shape:MomentShape)=>{if(shape!==options.shape){clearMap();patch({shape});}};
  const addMap=async()=>{
    mapJob.current?.abort();const ctl=new AbortController();mapJob.current=ctl;
    setLoadingMap(true);setMapError('');
    const shape=options.shape;
    const camera=services.useUI.getState().workspace.atlasCamera;
    const confirmed=first?.placeId&&first.placeId===second?.placeId?project.library.places.find(p=>p.id===first.placeId&&p.status==='confirmed'):undefined;
    try{
      const frame=await services.renderMapFrame({camera:{...DEFAULT_CAMERA,center:confirmed?.coordinate??camera.center,zoom:confirmed?.coordinate?14:Math.max(11,Math.min(15,camera.zoom))},logicalWidth:l.split?412:1080,logicalHeight:l.split?1080:412,showRoute:false,signal:ctl.signal,timeoutMs:30_000});
      try{
        if(ctl.signal.aborted||mapJob.current!==ctl)return;
        const still=document.createElement('canvas');still.width=frame.canvas.width;still.height=frame.canvas.height;
        const ctx=still.getContext('2d');if(!ctx)throw new Error('无法保留地图画面。');
        ctx.drawImage(frame.canvas,0,0);setMap({canvas:still,credits:[...frame.receipt.printAttribution]});
        setConfirmedMap(!!confirmed);setAutomaticLocation(confirmed?.name??'');
        setOptions(o=>o.shape===shape?{...o,includeMap:true}:o);
      }finally{frame.dispose();}
    }catch{if(!ctl.signal.aborted&&mapJob.current===ctl){setMap(undefined);setAutomaticLocation('');patch({includeMap:false});setMapError('地图暂时没有加载成功。照片还在，可以重试或直接导出无地图版本。');}}
    finally{if(mapJob.current===ctl){mapJob.current=null;setLoadingMap(false);}}
  };
  const download=async()=>{
    if(!earlier||!later||exporting)return;setPlaying(false);setExporting(true);setError('');
    try{
      await document.fonts?.ready;
      const output=canvas.current;if(!output)throw new Error('画面还没准备好，请重试。');
      paintMomentCard(output,artwork,[earlier,later],showMap?map?.canvas:undefined,map?.credits);
      const blob=await new Promise<Blob>((resolve,reject)=>output.toBlob(b=>b?resolve(b):reject(new Error('PNG 生成失败，请重试。')),'image/png'));
      saveBlob(blob,(options.title.trim()||'同址双时刻')+'.png');
    }catch(e){setError(e instanceof Error?e.message:'PNG 生成失败。');}
    finally{setExporting(false);}
  };
  const reset=()=>{clearMap();setError('');setEditing('a');setInputs([{id:''},{id:''}]);setOptions(defaultOptions());};
  const locked=exporting;
  return <Modal title="同址双时刻" wide onClose={onClose}><div className="moment-editor">
    <section className="moment-stage" aria-label="相框预览">
      <fieldset disabled={locked} className="moment-mode">
        <Segmented<MomentMode> label="呈现方式" value={options.mode} onChange={mode=>{resumeAt.current=0;setPlaying(false);patch({mode});}} options={[{value:'sequence',label:'双镜序列'},{value:'wipe',label:'擦拭对比'}]}/>
      </fieldset>
      <div className={`moment-paper ${options.shape}`} style={{aspectRatio:l.w+'/'+l.h}}>
        <canvas ref={canvas} width={l.w} height={l.h} aria-label="同址双时刻相框预览"/>
        {ready&&!sequence&&!locked&&<div className="moment-drag" style={{left:100*dragLayout.photo.x/l.w+'%',top:100*dragLayout.photo.y/l.h+'%',width:100*dragLayout.photo.w/l.w+'%',height:100*dragLayout.photo.h/l.h+'%'}}
          aria-hidden="true" onPointerDown={e=>{if(drag.current!==null||e.button!==0)return;drag.current=e.pointerId;e.currentTarget.setPointerCapture(e.pointerId);reveal(e);}}
          onPointerMove={e=>{if(drag.current===e.pointerId)reveal(e);}} onLostPointerCapture={()=>{drag.current=null;}}>{options.reveal>0&&options.reveal<100&&<span className="moment-grip" style={{left:options.reveal+'%'}}/>}</div>}
      </div>
      <div className="moment-reveal">{sequence?<><Parameter label="序列进度" step={.1} min={0} max={100} value={options.progress} onChange={progress=>{if(!locked){resumeAt.current=0;setPlaying(false);patch({progress});}}} unit="%"/>
        <div className="moment-actions">
          <Button disabled={!ready||locked} onClick={togglePlay}>{playing?'暂停序列':'播放序列'}</Button>
          <Button variant="quiet" disabled={locked} onClick={()=>{setPlaying(false);patch({progress:50});}}>回到双镜</Button>
        </div></>:<Parameter label="擦拭两次时刻" min={0} max={100} value={options.reveal} onChange={n=>!locked&&patch({reveal:n})} unit="%"/>}</div>
      <p className="moment-caption">{!ready?'选择同一地点的两张照片。':sequence?'适合不同机位。拖动查看两次取景，回到双镜可并置导出。':'适合同一机位。拖动分界线，或用滑块和方向键比较。'}</p>
    </section>
    <section className="moment-controls" aria-label="相框设置">
      <p className="moment-intro">站在同一个地方，看看什么变了。照片只在本机处理。</p>
      <fieldset disabled={locked} className="moment-sources"><legend>01 / 照片</legend>{([0,1] as const).map(i=><div className="moment-source" key={i}>
        <Field label={i===0?'较早照片':'较晚照片'}><select value={photos.some(p=>p.id===inputs[i].id)?inputs[i].id:''} onChange={e=>select(i,{id:e.target.value})}><option value="">从项目选照片</option>{photos.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <label className="moment-file-choice"><span>{inputs[i].file?.name??'或选择本地文件'}</span><input type="file" aria-label={i===0?'选择较早照片文件':'选择较晚照片文件'} accept="image/jpeg,image/png,image/webp" onChange={e=>{const f=e.target.files?.[0];if(f)select(i,{id:'',file:f});e.currentTarget.value='';}}/></label>
      </div>)}</fieldset>
      <fieldset disabled={locked}><legend>02 / {sequence?'分别取景':'对齐同一个地标'}</legend>
        <Segmented label="正在调整的照片" value={editing} onChange={setEditing} options={[{value:'a',label:'较早一张'},{value:'b',label:'较晚一张'}]}/>
        <div className="moment-crops">
          <Parameter label="缩放" min={1} max={3} step={.05} value={crop.zoom} onChange={zoom=>updateCrop({zoom})}/>
          <Parameter label="横向偏移" min={-1} max={1} step={.02} value={crop.x} onChange={x=>updateCrop({x})}/>
          <Parameter label="纵向偏移" min={-1} max={1} step={.02} value={crop.y} onChange={y=>updateCrop({y})}/>
        </div>
        <Button variant="quiet" onClick={()=>updateCrop(centerMomentCrop())}>重置本张</Button>
      </fieldset>
      <fieldset disabled={locked}><legend>03 / 装帧与地点</legend>
        <Segmented<MomentShape> label="相框版式" value={options.shape} onChange={setShape} options={[{value:'portrait',label:'竖幅 9:16'},{value:'landscape',label:'横幅 16:9'}]}/>
        <Field label="作品标题"><input maxLength={52} value={options.title} onChange={e=>patch({title:e.target.value})} placeholder="留空不显示"/></Field>
        <div className="moment-metadata">
          <Field label="较早时刻"><input maxLength={28} value={options.before} onChange={e=>patch({before:e.target.value})} placeholder="例如：清晨"/></Field>
          <Field label="较晚时刻"><input maxLength={28} value={options.after} onChange={e=>patch({after:e.target.value})} placeholder="例如：入夜"/></Field>
        </div>
        <Field label="地点文字（可留空）"><input maxLength={42} placeholder={showMap?automaticLocation:undefined} value={options.location} onChange={e=>patch({location:e.target.value})}/></Field>
        <div className="moment-actions"><Button busy={loadingMap} onClick={showMap?clearMap:()=>void addMap()}>{showMap?'移除地图':'加入当前位置地图'}</Button><small>{showMap?'真实地图已加载':'会请求地图服务，不发送照片。'}</small></div>
        {showMap&&<p className="moment-caption">{confirmedMap?'标记为共同确认的地点，不代表拍摄机位。':'地图参考：旅行地图当前取景，不代表照片位置。'}{sequence?'地图仅在双镜之间显示。':''}</p>}
        {mapError&&<p role="alert" className="moment-error">{mapError}</p>}
      </fieldset>
      {error&&<p role="alert" className="moment-error">{error}</p>}
      <div className="moment-actions moment-export"><Button variant="primary" busy={exporting} disabled={!ready} onClick={()=>void download()}>导出对照 PNG</Button><Button variant="quiet" disabled={locked} onClick={reset}>清空此相框</Button></div>
      <p className="moment-caption">{l.w} × {l.h} · PNG 保留{sequence?'当前画面':'当前分界'}；本地文件不写入项目。</p>
    </section>
  </div></Modal>;
}

