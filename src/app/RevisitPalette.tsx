import {useEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {PhotoRecord,ProjectDocument} from '../domain';
import {Button,Modal,Select,Switch} from '../ui';
import {saveBlob,useServices} from './context';
import {colorsFromBitmap,formatRevisitTime,paintRevisit,photoCredit,revisitGroups,type RevisitPrint} from './revisit-palette';
import './RevisitPalette.css';

type Loaded={id:string;bitmap:ImageBitmap;colors:string[];credit:string};
function useRevisitPhoto(project:ProjectDocument, photo?:PhotoRecord) {
  const {storage}=useServices();const [state,setState]=useState<{loaded?:Loaded;error?:string}>({});
  useEffect(()=>{
    let disposed=false;let bitmap:ImageBitmap|undefined;
    setState({});
    if(photo)void(async()=>{
      try{
        const blob=await storage.assets.getAsset(photo.assetId);
        if(!blob)throw new Error('原始照片不可用。');
        const ratio=Math.min(1,2200/Math.max(photo.width,photo.height));
        const opts:ImageBitmapOptions=ratio<1?{resizeWidth:Math.max(1,Math.round(photo.width*ratio)),resizeHeight:Math.max(1,Math.round(photo.height*ratio)),resizeQuality:'high'}:{};
        bitmap=await createImageBitmap(blob,opts);
        if(disposed){bitmap.close();return;}
        setState({loaded:{id:photo.id,bitmap,colors:colorsFromBitmap(bitmap),credit:photoCredit(project,photo)}});
      }catch(e){if(!disposed)setState({error:(e as Error).message});}
    })();
    return()=>{disposed=true;bitmap?.close();};
  },[photo?.id,photo?.assetId,storage,project.id]); // project title/edit changes must not re-decode originals
  return state.loaded?.id===photo?.id?state:{error:state.error};
}
export function RevisitPalette({project,onClose}:{project:ProjectDocument;onClose:()=>void}){
  const groups=useMemo(()=>revisitGroups(project),[project]);
  const [place,setPlace]=useState(groups[0]?.placeId??'');
  const group=groups.find(p=>p.placeId===place)??groups[0];
  const [a,setA]=useState(''),[b,setB]=useState('');
  const visitA=group?.visits.find(v=>v.visit.id===a)??group?.visits[0];
  const visitB=group?.visits.find(v=>v.visit.id===b&&v.visit.id!==visitA?.visit.id)??group?.visits.find(v=>v.visit.id!==visitA?.visit.id);
  const [p1,setP1]=useState(''),[p2,setP2]=useState('');
  const photo1=visitA?.photos.find(p=>p.id===p1)??visitA?.photos[0],photo2=visitB?.photos.find(p=>p.id===p2)??visitB?.photos[0];
  const first=useRevisitPhoto(project,photo1),second=useRevisitPhoto(project,photo2);
  const [overrides,setOverrides]=useState<Record<string,string[]>>({});
  const [showPlace,setShowPlace]=useState(true),[showTime,setShowTime]=useState(true);
  const [ready,setReady]=useState(false),[drawError,setDrawError]=useState(''),[saving,setSaving]=useState(false);
  const canvas=useRef<HTMLCanvasElement>(null);
  const colors=(loaded:Loaded)=>overrides[loaded.id]??loaded.colors;
  const loadedA=first.loaded,loadedB=second.loaded;
  const print=useMemo<RevisitPrint|undefined>(()=>{
    if(!group||!visitA||!visitB||!loadedA||!loadedB)return;
    return {placeName:group.name,showPlace,showTime,rows:[
      {bitmap:loadedA.bitmap,colors:colors(loadedA),credit:loadedA.credit,timeLabel:formatRevisitTime(visitA.visit.time,visitB.visit.time)},
      {bitmap:loadedB.bitmap,colors:colors(loadedB),credit:loadedB.credit,timeLabel:formatRevisitTime(visitB.visit.time,visitA.visit.time)},
    ]};
  },[group,visitA,visitB,loadedA,loadedB,overrides,showPlace,showTime]);
  useEffect(()=>{
    let disposed=false;setReady(false);setDrawError('');
    if(print&&canvas.current)void(async()=>{
      try{
        await document.fonts.load('700 58px "Noto Sans SC"',print.showPlace?print.placeName:'同地重游');
        await document.fonts.load('400 20px "Noto Sans SC"','时间待确认'+print.rows.map(r=>r.timeLabel+r.credit).join(''));
        if(disposed||!canvas.current)return;
        paintRevisit(canvas.current,print);setReady(true);
      }catch(e){if(!disposed)setDrawError((e as Error).message);}
    })();
    return()=>{disposed=true;};
  },[print]);
  const change=(loaded:Loaded,index:number,value:string)=>setOverrides(old=>({...old,[loaded.id]:(old[loaded.id]??loaded.colors).map((color,i)=>i===index?value:color)}));
  const reset=(loaded:Loaded)=>setOverrides(old=>{const next={...old};delete next[loaded.id];return next;});
  const visitLabel=(entry:NonNullable<typeof visitA>)=>`${formatRevisitTime(entry.visit.time)} · ${entry.photos.length} 张 · ${entry.photos[0].name}`;
  const exportPNG=async()=>{
    if(!print||!ready||saving)return;
    setSaving(true);
    try{
      const output=document.createElement('canvas');paintRevisit(output,print,1.5);
      const blob=await new Promise<Blob>((resolve,reject)=>output.toBlob(b=>b?resolve(b):reject(new Error('PNG 编码失败。')),'image/png'));
      const decoded=await createImageBitmap(blob);
      try{if(decoded.width!==1800||decoded.height!==2400)throw new Error('输出尺寸校验失败。');}finally{decoded.close();}
      saveBlob(blob,'revisit-chromatic-notes.png');output.width=0;output.height=0;
    }catch(e){setDrawError((e as Error).message);}finally{setSaving(false);}
  };
  const controls=(label:string,entries:NonNullable<typeof group>['visits'],entry:NonNullable<typeof visitA>,onVisit:(id:string)=>void,photo:PhotoRecord,onPhoto:(id:string)=>void,loaded?:Loaded)=><section className="revisit-controls-row">
    <strong>{label}</strong>
    <Select label={`${label} · 到访`} value={entry.visit.id} options={entries.map(v=>({value:v.visit.id,label:visitLabel(v)}))} onChange={onVisit}/>
    <Select label={`${label} · 照片`} value={photo.id} options={entry.photos.map(p=>({value:p.id,label:p.name}))} onChange={onPhoto}/>
    {loaded&&<div className="revisit-swatches"><div>{colors(loaded).map((color,i)=><label key={i}><input type="color" aria-label={`${label} · 色块 ${i+1}`} value={color} onChange={e=>change(loaded,i,e.target.value)}/><span>{color.toUpperCase()}</span></label>)}</div><Button variant="quiet" onClick={()=>reset(loaded)}>重新取色</Button></div>}
  </section>;
  return createPortal(<Modal title="重游色谱" onClose={onClose} wide>
    {!group?<div className="revisit-empty"><h3>同一地点，至少两次有照片的到访</h3><p>在旅行地图导入或定位照片，保留各次到访。只有已确认属于同一个地点的独立到访才会出现，不会按地名或日期自行合并。</p><Button onClick={onClose}>返回行程</Button></div>:
    <div className="revisit-layout">
      <section className="revisit-preview" aria-label="重游色谱作品">
        <canvas ref={canvas} hidden={!ready} aria-label="重游色谱预览"/>
        {!ready&&<p role={first.error||second.error||drawError?'alert':'status'}>{first.error||second.error||drawError||'正在读取两张独立到访的原图…'}</p>}
        <small>原图完整保留 · 1800 × 2400 PNG · 仅在本机绘制</small>
      </section>
      <section className="revisit-settings">
        <p>同一地点的两次到访，以独立照片与取色记录比较光线。A/B 为比较顺序，不代表时间先后。可以单独调整色块，不修改原图、EXIF 或到访身份。</p>
        <Select label="重游地点" value={group.placeId} onChange={id=>{setPlace(id);setA('');setB('');setP1('');setP2('');}} options={groups.map(g=>({value:g.placeId,label:g.name}))}/>
        {visitA&&photo1&&controls('到访 A',group.visits,visitA,id=>{setA(id);setP1('');},photo1,setP1,loadedA)}
        {visitB&&photo2&&controls('到访 B',group.visits.filter(v=>v.visit.id!==visitA?.visit.id),visitB,id=>{setB(id);setP2('');},photo2,setP2,loadedB)}
        <Switch label="显示地点名称" checked={showPlace} onChange={setShowPlace}/>
        <Switch label="显示到访时间" checked={showTime} onChange={setShowTime}/>
        <small>关闭标签不会画出相应地点和时间；图片自身和必要来源署名可能仍透露地点和时间，署名不可隐藏。色谱调整仅保留在本次编辑。</small>
        {drawError&&ready&&<p role="alert">{drawError}</p>}
      </section>
    </div>}
    {group&&<div className="revisit-export-bar"><small>1800 × 2400 · 不含原图 EXIF</small><Button variant="primary" busy={saving} disabled={!ready} onClick={exportPNG}>导出 PNG</Button></div>}
  </Modal>,document.body);
}
