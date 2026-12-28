import {useEffect,useRef,useState} from 'react';
import {Download,ImagePlus,RotateCcw,Palette} from 'lucide-react';
import {containRect,extractSpecimen,hexColor,paintSpecimen,sampleColor,specimenGeometry,type PixelImage,type SpecimenOptions,type SpecimenOrientation,type Swatch} from '../composition';
import {Button,Field,Modal,Parameter,Segmented} from '../ui';
import {saveBlob,useProject,useServices} from './context';
import './ColorSpecimen.css';

const draftKey=(project:string,photo:string)=>'travel-studio.specimen:'+project+':'+photo;
function recover(key:string):SpecimenOptions|undefined{
  try{
    const value=JSON.parse(localStorage.getItem(key)??'null');
    if(!value||typeof value.title!=='string'||value.title.length>60||typeof value.date!=='string'||value.date.length>48||!['portrait','landscape'].includes(value.orientation)||!Array.isArray(value.swatches)||value.swatches.length<1||value.swatches.length>5)return;
    if(!value.swatches.every((s:Swatch)=>Array.isArray(s?.rgb)&&s.rgb.length===3&&s.rgb.every(v=>Number.isInteger(v)&&v>=0&&v<=255)&&Number.isFinite(s.x)&&s.x>=0&&s.x<=1&&Number.isFinite(s.y)&&s.y>=0&&s.y<=1))return;
    return value as SpecimenOptions;
  }catch{return;}
}
export function ColorSpecimen({onClose,onImport,importNotice}:{onClose:()=>void;onImport:()=>void;importNotice?:string}){
  const project=useProject(),{storage}=useServices(),photos=project.library.photos;
  const [photoId,setPhotoId]=useState(photos.at(-1)?.id??'');
  const [asset,setAsset]=useState<{id:string;bitmap:ImageBitmap;pixels:PixelImage;auto:Swatch[];options:SpecimenOptions}>();
  const [options,setOptions]=useState<SpecimenOptions>();
  const [active,setActive]=useState(0),[x,setX]=useState(50),[y,setY]=useState(50),[error,setError]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false);
  const canvas=useRef<HTMLCanvasElement>(null),incoming=useRef<number|undefined>(undefined);
  const selected=photos.find(p=>p.id===photoId),assetId=selected?.assetId, place=project.library.places.find(p=>p.id===selected?.placeId&&p.status==='confirmed');
  const title=place&&!/^[-\d.,\s]+$/.test(place.name)?place.name.slice(0,60):'';
  const date=selected?.time.value?.slice(0,10)??'';
  const importPhoto=()=>{incoming.current=photos.length;onImport();};
  useEffect(()=>{if(incoming.current!==undefined&&photos.length>incoming.current){incoming.current=undefined;setPhotoId(photos.at(-1)!.id);}else if(!photos.some(p=>p.id===photoId))setPhotoId(photos.at(-1)?.id??'');},[photos,photoId]);
  useEffect(()=>{
    let cancelled=false,bitmap:ImageBitmap|undefined;
    setAsset(undefined);setOptions(undefined);setError('');setStatus('');setActive(0);setBusy(!!assetId);
    if(assetId)void (async()=>{
      const blob=await storage.assets.getAsset(assetId);
      if(!blob)throw new Error('原图不可用，请重新导入。');
      if(cancelled)return;
      bitmap=await createImageBitmap(blob,{imageOrientation:'from-image'});
      if(cancelled){bitmap.close();return;}
      const sample=document.createElement('canvas'),scale=Math.min(1,256/Math.max(bitmap.width,bitmap.height));
      sample.width=Math.max(1,Math.round(bitmap.width*scale));sample.height=Math.max(1,Math.round(bitmap.height*scale));
      const ctx=sample.getContext('2d',{willReadFrequently:true})!;
      ctx.drawImage(bitmap,0,0,sample.width,sample.height);
      const pixels=ctx.getImageData(0,0,sample.width,sample.height),auto=extractSpecimen(pixels);
      if(!auto.length)throw new Error('照片没有可采样的实色像素。');
      const opts=recover(draftKey(project.id,photoId))??{title,date,orientation:'portrait' as const,swatches:auto};
      if(!cancelled){setAsset({id:photoId,bitmap,pixels,auto,options:opts});setOptions(opts);setX(Math.round(opts.swatches[0].x*100));setY(Math.round(opts.swatches[0].y*100));setBusy(false);}
    })().catch(e=>{if(!cancelled){setError(e.message??String(e));setBusy(false);}});
    return()=>{cancelled=true;bitmap?.close();};
  },[assetId,photoId,project.id,storage,title,date]);
  const ready=asset?.id===photoId&&!!options;
  const geometry=options&&specimenGeometry(options.orientation);
  const pic=geometry&&asset&&containRect(asset.bitmap.width,asset.bitmap.height,geometry.photo.x,geometry.photo.y,geometry.photo.width,geometry.photo.height);
  const point=options?.swatches[active];
  // Explicitly load the actual text's glyphs before drawing to canvas.
  useEffect(()=>{
    if(!ready||!asset||!options)return;
    let current=true;
    const render=async()=>{
      const text=options.title+options.date+'色彩标本未命名的风景原片采色日期未记录 COLOUR SPECIMEN OBSERVED COLOURS sRGB #ABCDEF0123456789';
      await Promise.all([400,500,700].map(w=>document.fonts.load(w+' 32px "Noto Sans SC"',text)));
      if(current&&canvas.current)paintSpecimen(canvas.current,asset.bitmap,options);
    };void render().catch(e=>{if(current)setError(e.message);});
    return()=>{current=false;};
  },[ready,asset,options]);
  const update=(next:Partial<SpecimenOptions>)=>{setOptions(o=>o?{...o,...next}:o);setStatus('');};
  const select=(i:number)=>{if(!options)return;setActive(i);setX(Math.round(options.swatches[i].x*100));setY(Math.round(options.swatches[i].y*100));};
  const replace=(xx:number,yy:number)=>{
    if(!asset||!options)return;
    const sample=sampleColor(asset.pixels,xx,yy);
    if(!sample){setStatus('该点透明或不可采样，请选择照片内另一处。');return;}
    setX(Math.round(xx*100));setY(Math.round(yy*100));update({swatches:options.swatches.map((s,i)=>i===active?sample:s)});
  };
  const reset=()=>{if(!asset)return;setActive(0);setX(Math.round(asset.auto[0].x*100));setY(Math.round(asset.auto[0].y*100));update({swatches:asset.auto});};
  const save=()=>{if(!ready||!options)return;try{localStorage.setItem(draftKey(project.id,photoId),JSON.stringify(options));setStatus('草稿已保存到当前浏览器；项目包不包含本工具草稿。');}catch{setStatus('浏览器存储不可用，草稿未保存。');}};
  const clearDraft=()=>{try{localStorage.removeItem(draftKey(project.id,photoId));setStatus('已清除本机保存的草稿；当前编辑仍保留。');}catch{setStatus('未能清除本机草稿。');}};
  const exportImage=async()=>{
    if(!ready||!options||!asset)return;
    setBusy(true);setError('');setStatus('');
    try{
      const text=options.title+options.date+'色彩标本未命名的风景原片采色日期未记录 COLOUR SPECIMEN OBSERVED COLOURS sRGB #ABCDEF0123456789';
      await Promise.all([400,500,700].map(w=>document.fonts.load(w+' 32px "Noto Sans SC"',text)));
      const out=document.createElement('canvas');paintSpecimen(out,asset.bitmap,options);
      const blob=await new Promise<Blob>((resolve,reject)=>out.toBlob(b=>b?resolve(b):reject(new Error('PNG 编码失败。')),'image/png'));
      const decoded=await createImageBitmap(blob);
      try{if(decoded.width!==out.width||decoded.height!==out.height)throw new Error('导出尺寸不符。');}finally{decoded.close();}
      saveBlob(blob,(options.title.trim()||'色彩标本')+'.png');setStatus('已生成 PNG（不包含原片 EXIF）。');
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  };
  return <Modal title="色彩标本" wide onClose={onClose}>
    <div className="specimen-shell">
      <div className="specimen-intro"><Palette size={22}/><div><strong>把旅途的颜色留下来。</strong><p>从照片提取最多五种真实色彩，选择色块后点按画面即可重新取色。不会推测地点或上传照片。支持静态 JPEG、PNG、WebP。</p></div></div>
      <div className="specimen-picker"><Field label="照片"><select aria-label="标本照片" value={photoId} disabled={busy||!photos.length} onChange={e=>setPhotoId(e.target.value)}>{!photos.length&&<option value="">尚无照片</option>}{photos.map(p=><option value={p.id} key={p.id}>{p.name||p.id}</option>)}</select></Field><Button onClick={importPhoto} icon={<ImagePlus size={16}/>} disabled={busy}>导入照片</Button></div>
      {importNotice&&<p role="status" className="notice specimen-import-notice">{importNotice}</p>}
      {error&&<p role="alert" className="specimen-error">{error}</p>}
      {!ready?<div className="specimen-empty"><Palette size={38}/><strong>{busy?'正在本机读取照片…':'先选择一张照片'}</strong><p>原片不会发生变化。有无定位都可以创作。</p></div>:<div className="specimen-workbench">
        <section className="specimen-preview"><div className="specimen-canvas-wrap"><canvas aria-label="色彩标本预览" ref={canvas} role="img" onClick={e=>{
          if(!options||!asset||busy)return;
          const r=e.currentTarget.getBoundingClientRect(),g=specimenGeometry(options.orientation);
          const pic=containRect(asset.bitmap.width,asset.bitmap.height,g.photo.x,g.photo.y,g.photo.width,g.photo.height);
          const xx=((e.clientX-r.left)/r.width*g.width-pic.x)/pic.width,yy=((e.clientY-r.top)/r.height*g.height-pic.y)/pic.height;
          if(xx>=0&&xx<=1&&yy>=0&&yy<=1)replace(xx,yy);
        }}/>{geometry&&pic&&point&&<i className="specimen-point" aria-hidden="true" style={{left:((pic.x+point.x*pic.width)/geometry.width*100)+'%',top:((pic.y+point.y*pic.height)/geometry.height*100)+'%',background:hexColor(point.rgb)}}/>}</div><small>点按照片取色 · 原片完整保留</small></section>
        <section className="specimen-controls">
          <div className="specimen-section"><span className="specimen-index">01 / 版式</span>
            <Segmented<SpecimenOrientation> label="版式方向" value={options!.orientation} onChange={orientation=>update({orientation})} options={[{value:'portrait',label:'竖幅 4:5'},{value:'landscape',label:'横幅 8:5'}]}/>
            <Field label="标本标题"><input value={options!.title} maxLength={60} onChange={e=>update({title:e.target.value})} placeholder="为这一幕命名"/></Field>
            <Field label="标本日期（可选）"><input value={options!.date} maxLength={48} onChange={e=>update({date:e.target.value})} placeholder="如 2026.12.25"/></Field>
          </div>
          <div className="specimen-section"><span className="specimen-index">02 / 取色</span>
            <div className="specimen-swatches">{options!.swatches.map((s,i)=><button key={i} aria-pressed={active===i} aria-label={'色块 '+(i+1)+' '+hexColor(s.rgb)} onClick={()=>select(i)}><i style={{background:hexColor(s.rgb)}}/><small>{hexColor(s.rgb)}</small></button>)}</div>
            <p>第 {active+1} 色 · 可在照片上点取，也可用下方坐标键盘操作。</p>
            <Parameter label="横向位置" min={0} max={100} value={x} onChange={setX} unit="%"/>
            <Parameter label="纵向位置" min={0} max={100} value={y} onChange={setY} unit="%"/>
            <div className="specimen-row"><Button onClick={()=>replace(x/100,y/100)} disabled={busy}>取当前点</Button><Button variant="quiet" icon={<RotateCcw size={14}/>} onClick={reset} disabled={busy}>自动取色</Button></div>
          </div>
          <div className="specimen-section specimen-actions"><span className="specimen-index">03 / 收藏</span><Button onClick={save} disabled={busy}>在本机保存草稿</Button><Button variant="quiet" onClick={clearDraft} disabled={busy}>清除已保存草稿</Button><Button variant="primary" icon={<Download size={17}/>} onClick={()=>void exportImage()} disabled={busy}>导出 PNG</Button><small>{options!.orientation==='portrait'?'1800 × 2250':'2400 × 1500'} · 无原片位置元数据</small></div>
        </section>
      </div>}
      {status&&<p role="status" className="specimen-status">{status}</p>}
    </div>
  </Modal>;
}
