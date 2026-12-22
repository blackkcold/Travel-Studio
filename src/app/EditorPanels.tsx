import { useEffect, useMemo, useRef, useState } from 'react';
import { useProject, useServices } from './context';
import { solveLayout, isNodeVisible } from '../composition';
import { Eye, EyeOff, RotateCcw, Move, Sparkles, Grid2X2, Compass, ChevronRight } from 'lucide-react';
import type { ArtworkDocument, ElementVisibility, SceneNode, Transform } from '../domain';
import { STYLES, TEMPLATES, resolveStyle, getDesignManifest, templateSize, type TemplateDefinition, type ArtStyle, type ArtPalette } from '../design-packages';
import { Button, Field, Parameter, Segmented, Select, Switch, PresetCard, Badge, DirectControls, IconButton } from '../ui';

const visibilityGroups:Array<{label:string;items:Array<[keyof ElementVisibility,string]>}>=[
  {label:'照片与地图',items:[['map','真实地图'],['photos','全部照片']]},
  {label:'路线与站点',items:[['route','行程连线'],['arrows','方向箭头'],['numbers','地点编号'],['names','地点名称'],['legend','行程图例']]},
  {label:'旅行信息',items:[['title','标题'],['date','旅行日期'],['coordinates','经纬度'],['message','寄语']]},
  {label:'纸张与装饰',items:[['texture','纸张纹理'],['border','细边框'],['stamp','纪念印章'],['compass','指北针'],['holes','旅签孔眼'],['string','旅签红绳'],['shadow','展示阴影']]},
];
export function ElementPanel({art,onVisibility,onSelect,onNodeVisibility}:{art:ArtworkDocument;onVisibility:(key:keyof ElementVisibility,value:boolean)=>void;onSelect:(id:string)=>void;onNodeVisibility:(id:string,value:boolean)=>void}){return <div className="element-panel">{visibilityGroups.map(g=><details className="element-group" key={g.label} open={g.label!=='纸张与装饰'}><summary>{g.label}<ChevronRight size={14}/></summary>{g.items.map(([key,label])=><Switch key={key} label={label} checked={art.visibility[key]} onChange={value=>onVisibility(key,value)}/>)}</details>)}<p className="help-text">隐藏保留内容与调整。地图隐藏时，其路线与地理注释一起隐藏。使用中的来源署名始终保留。</p><details className="element-group"><summary>逐个元素<ChevronRight size={14}/></summary>{art.nodes.filter(n=>['photo','text','map','decoration'].includes(n.kind)).map(n=><div key={n.id} className="layer-row"><button className="text-button" onClick={()=>onSelect(n.id)}>{n.kind==='photo'?'照片':n.role==='title'?'标题':n.role==='map'?'地图':n.role}</button><IconButton label={`${n.visible?'隐藏':'显示'} ${n.role}`} onClick={()=>onNodeVisibility(n.id,!n.visible)}>{n.visible?<Eye size={14}/>:<EyeOff size={14}/>}</IconButton></div>)}</details></div>;}
export function LayoutAssistant({art,onChange,onReflow,onReset,snap,onSnap}:{art:ArtworkDocument;onChange:(patch:Partial<ArtworkDocument['layout']>)=>void;onReflow:()=>void;onReset:()=>void;snap:boolean;onSnap:(b:boolean)=>void}){return <div className="layout-assistant"><Segmented label="排版模式" value={art.layout.mode} onChange={mode=>onChange({mode})} options={[{value:'auto',label:'自动'},{value:'assisted',label:'辅助'},{value:'free',label:'自由'}]}/><p className="help-text">{art.layout.mode==='auto'?'内容变化会自动排版。拖动后转为辅助模式。':art.layout.mode==='assisted'?'保留手动位置、尺寸与裁切，只整理可调整的元素。':'保留全部显式位置。需要整理时再主动重排。'}</p><Parameter label="地图占比" value={art.layout.mapRatio} min={.25} max={.8} step={.05} onChange={mapRatio=>onChange({mapRatio})}/><Parameter label="内容留白" value={art.layout.gap} min={8} max={44} onChange={gap=>onChange({gap})}/><Parameter label="照片容量" value={art.layout.photoCapacity} min={1} max={20} onChange={photoCapacity=>onChange({photoCapacity})}/>{art.frozenPhotoBindings.length>art.layout.photoCapacity&&<p className="notice">本版使用 {art.layout.photoCapacity} 张，另有 {art.frozenPhotoBindings.length-art.layout.photoCapacity} 张未排入。增加容量或换用更大画布。</p>}<Switch label="对齐吸附" checked={snap} onChange={onSnap}/><div className="stack"><Button icon={<Grid2X2 size={15}/>} onClick={onReflow}>整理未锁定元素</Button><Button variant="quiet" icon={<RotateCcw size={15}/>} onClick={onReset}>全部恢复自动</Button></div></div>;}
// Use small local thumbnails only. Editing or previewing a preset never decodes every original.
function useThumbnails(art: ArtworkDocument) {
  const {storage}=useServices();
  const [urls,setURLs]=useState(new Map<string,string>());
  const sources=JSON.stringify(art.frozenPhotoBindings.slice(0,20).map(p=>[p.photoId,p.thumbnailAssetId]));
  useEffect(()=>{
    let cancelled=false;
    const next=new Map<string,string>();
    const entries:[string,string|null][]=JSON.parse(sources);
    setURLs(new Map());
    void Promise.all(entries.map(async ([id,key])=>{
      const blob=key&&await storage.assets.getAsset(key).catch(()=>undefined);
      if(!cancelled&&blob)next.set(id,URL.createObjectURL(blob));
    })).then(()=>{if(!cancelled)setURLs(next);});
    return ()=>{cancelled=true;next.forEach(url=>URL.revokeObjectURL(url));};
  },[storage,sources]);
  return urls;
}

function MiniTemplate({art,template,urls,onClick}:{art:ArtworkDocument;template:TemplateDefinition;urls:Map<string,string>;onClick:()=>void}){
  const {id,ratio,version,shape}=template;
  const {width,height}=templateSize(id,version);
  const {palette}=resolveStyle(art);
  const layout=useMemo(()=>{
    const sample={...art,templateId:id,templateVersion:version,embeddedTemplate:getDesignManifest('template',id,version),
      artboard:{...art.artboard,width,height,physicalWidthMm:150,physicalHeightMm:150*ratio[1]/ratio[0]}};
    try{
      const {nodes,conflicts}=solveLayout(sample);
      const next={...sample,nodes};
      return {nodes:nodes.filter(n=>['text','map','photo'].includes(n.kind)&&isNodeVisible(n,next)).sort((a,b)=>a.zIndex-b.zIndex),needsReview:!!conflicts.length};
    }catch{
      // A single incompatible layout must not prevent browsing other presets.
      return {nodes:[],needsReview:true};
    }
  },[art,id,version,width,height,ratio]);
  return <PresetCard active={art.templateId===id} title={template.name}
    subtitle={`${ratio.join(':')} · ${layout.needsReview?'需调整':template.variant===1?'经典':'延展'}`} onClick={onClick}>
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={template.description}>
      <rect width={width} height={height} rx={shape==='ticket'?45:8} fill={palette.paper}/>
      {layout.nodes.map(node=>{
        const {x,y,width:w,height:h,rotation}=node.transform;
        if(!(w>0&&h>0))return null;
        const url=node.photoId&&urls.get(node.photoId);
        return <g key={node.id} transform={`translate(${x} ${y}) rotate(${rotation})`}>
          {node.kind==='map'?<svg width={w} height={h} viewBox="0 0 100 80" preserveAspectRatio="none">
            <rect width="100" height="80" fill={palette.land}/>
            <path d="M0 26Q17 52 51 29T100 8V0H0Z" fill={palette.park}/>
            <path d="M-5 74Q28 19 61 41T106 29" stroke={palette.water} strokeWidth="12" fill="none"/>
            <path d="M8 55 27 25 56 35 91 12" stroke={palette.accent} strokeWidth="2" fill="none"/>
          </svg>:node.kind==='photo'?<>
            <rect width={w} height={h} fill={palette.park}/>
            {url&&<image href={url} width={w} height={h} preserveAspectRatio="xMidYMid slice"/>}
          </>:<rect width={w*(node.role==='title'?.46:.72)} y={h*.2} height={h*.48} fill={palette.ink} opacity={node.role==='title'?.9:.5}/>}
        </g>;
      })}
    </svg>
  </PresetCard>;
}
export function TemplateLibrary({art,onChange}:{art:ArtworkDocument;onChange:(id:string)=>void}){
  const urls=useThumbnails(art);
  return <div className="template-library">
    <p className="help-text">{TEMPLATES.length} 种版式 · 按当前内容预排。{art.visibility.map?'地图区域为示意。':''}</p>
    <div className="preset-grid">{TEMPLATES.map(t=><MiniTemplate key={t.id} art={art} template={t} urls={urls} onClick={()=>onChange(t.id)}/>)}</div>
  </div>;
}

function StyleSwatch({style,palette,photo}:{style:ArtStyle;palette:ArtPalette;photo?:Blob}){
  const services=useServices(),ref=useRef<HTMLCanvasElement>(null);
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    setReady(false);
    if(!photo)return;
    const controller=new AbortController();
    void services.processPhoto(photo,{mode:'local',intensity:.65},style.id,240,controller.signal).then(frame=>{
      try{
        const canvas=ref.current,context=canvas?.getContext('2d');
        if(!canvas||!context||controller.signal.aborted)return;
        canvas.width=frame.width;canvas.height=frame.height;
        context.drawImage(frame,0,0);
        setReady(true);
      }finally{frame.width=frame.height=0;}
    }).catch(()=>{/* Keep the palette visible when a thumbnail cannot be decoded. */});
    return()=>controller.abort();
  },[services,style.id,photo]);
  return <div className="style-swatch" aria-hidden="true" style={{background:palette.paper,color:palette.ink}}>
    {!ready&&<><svg viewBox="0 0 140 72">
      <path d="M-10 64Q25 5 62 38T153 4L155 82H0Z" fill={palette.park}/>
      <path d="M0 70Q44 18 78 40T145 20" fill="none" stroke={palette.water} strokeWidth="14"/>
      <path d="M22 58 51 21 85 36 118 9" fill="none" stroke={palette.road} strokeWidth={style.roadWidth*2}/>
    </svg><span style={{fontFamily:style.font}}>旅</span></>}
    <canvas ref={ref} hidden={!ready}/>
    <div className="swatch-strip">{[palette.paper,palette.park,palette.water,palette.accent].map((color,i)=><i key={i} style={{background:color}}/>)}</div>
  </div>;
}
export function StyleLibrary({art,onChange,onPalette}:{art:ArtworkDocument;onChange:(id:string)=>void;onPalette:(id:string)=>void}){
  const selected=resolveStyle(art),{storage}=useServices();
  const photos=art.frozenPhotoBindings.filter(p=>p.thumbnailAssetId);
  const [index,setIndex]=useState(0),[photo,setPhoto]=useState<Blob>();
  const source=photos[index]??photos[0],id=source?.thumbnailAssetId;
  useEffect(()=>{
    let cancelled=false;
    setPhoto(undefined);
    if(id)void storage.assets.getAsset(id).then(blob=>{if(!cancelled)setPhoto(blob);}).catch(()=>{});
    return()=>{cancelled=true;};
  },[id,storage]);
  return <div>
    {source&&<div className="swatch-heading">
      <span title={source.name}>照片试色 · {source.name}</span>
      {photos.length>1&&<Button variant="quiet" onClick={()=>setIndex((index+1)%photos.length)}>换一张</Button>}
    </div>}
    <div className="preset-grid style-grid">{STYLES.map(s=>
      <PresetCard key={s.id} active={art.styleId===s.id} title={s.name} subtitle={s.english} onClick={()=>onChange(s.id)}>
        <StyleSwatch style={s} palette={art.styleId===s.id?selected.palette:s.palettes[0]} photo={photo}/>
      </PresetCard>)}
    </div>
    <h3 className="subheading">配色</h3>
    <div className="palette-options">{selected.palettes.map(p=>
      <button key={p.id} className={art.paletteId===p.id?'active':''} onClick={()=>onPalette(p.id)} aria-pressed={art.paletteId===p.id}>
        <span>{[p.paper,p.park,p.water,p.accent].map((c,i)=><i key={i} style={{background:c}}/>)}</span>{p.name}
      </button>)}
    </div>
    <p className="help-text">{photo?'试色使用默认强度。':''}切换风格保留原图、裁切与位置。</p>
  </div>;
}
export function TextEditor({label,value,onChange,multiline=false}:{label:string;value:string;onChange:(v:string)=>void;multiline?:boolean}){const[draft,setDraft]=useState(value);useEffect(()=>setDraft(value),[value]);return <Field label={label}>{multiline?<textarea rows={3} value={draft} onChange={e=>setDraft(e.target.value)} onBlur={()=>{if(draft!==value)onChange(draft);}}/>:<input value={draft} onChange={e=>setDraft(e.target.value)} onBlur={()=>{if(draft!==value)onChange(draft);}} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)e.currentTarget.blur();}}/>}</Field>;}
export function PhotoPanel({node,onUpdate,onAI}:{node:SceneNode;onUpdate:(patch:Partial<SceneNode>)=>void;onAI:()=>void}){const project=useProject(),derived=project.assets.filter(asset=>asset.kind==='derived'&&asset.sourceAssetId===node.assetId);const edit=node.photoEdit??{mode:'local',exposure:0,contrast:1,saturation:1,intensity:.65,crop:{x:.5,y:.5,zoom:1,rotation:0}};const crop=node.crop??edit.crop;return <div className="photo-panel"><h3 className="subheading">照片表现</h3><Segmented label="照片处理" value={edit.mode==='ai'?'ai':edit.mode} onChange={mode=>onUpdate({photoEdit:{...edit,mode}})} options={[{value:'original',label:'原图'},{value:'local',label:'本地艺术'},...(edit.derivedAssetId?[{value:'ai' as const,label:'AI 衍生'}]:[])]}/><Parameter label="效果强度" value={edit.intensity} min={0} max={1} step={.05} onChange={intensity=>onUpdate({photoEdit:{...edit,intensity}})}/><Parameter label="曝光" value={edit.exposure} min={-2} max={2} step={.1} onChange={exposure=>onUpdate({photoEdit:{...edit,exposure}})}/><Parameter label="对比度" value={edit.contrast} min={0} max={2} step={.05} onChange={contrast=>onUpdate({photoEdit:{...edit,contrast}})}/><Parameter label="饱和度" value={edit.saturation} min={0} max={2} step={.05} onChange={saturation=>onUpdate({photoEdit:{...edit,saturation}})}/><details><summary>调整内部裁切</summary><Parameter label="裁切水平焦点" value={crop.x} min={0} max={1} step={.02} onChange={x=>onUpdate({crop:{...crop,x},constraint:{...node.constraint,crop:'fixed'}})}/><Parameter label="裁切垂直焦点" value={crop.y} min={0} max={1} step={.02} onChange={y=>onUpdate({crop:{...crop,y},constraint:{...node.constraint,crop:'fixed'}})}/><Parameter label="照片缩放" value={crop.zoom} min={1} max={4} step={.05} onChange={zoom=>onUpdate({crop:{...crop,zoom},constraint:{...node.constraint,crop:'fixed'}})}/><Parameter label="照片旋转" value={crop.rotation} min={-180} max={180} step={1} unit="°" onChange={rotation=>onUpdate({crop:{...crop,rotation},constraint:{...node.constraint,crop:'fixed'}})}/></details>{derived.length>0&&<Select label="已保存的 AI 衍生版本" value={edit.derivedAssetId??''} onChange={derivedAssetId=>{if(derivedAssetId)onUpdate({photoEdit:{...edit,mode:'ai',derivedAssetId}});}} options={[{value:'',label:'选择独立衍生图…'},...derived.map((asset,index)=>({value:asset.id,label:`版本 ${index+1} · ${asset.derivation?.model??'已保存图片'}`}))]}/>}<Button variant="quiet" icon={<Sparkles size={15}/>} onClick={onAI}>可选 AI 艺术化</Button><p className="help-text">本地调整不会上传照片。AI 需要单独授权当前照片与用途。</p></div>;}
export function ObjectInspector({art,node,onUpdate,onReset,onFrame,onAI,onSwap}:{art:ArtworkDocument;node?:SceneNode;onUpdate:(patch:Partial<SceneNode>)=>void;onReset:()=>void;onFrame:()=>void;onAI:()=>void;onSwap:(otherId:string)=>void}){
  if(!node)return <div className="inspector-empty"><Move size={30}/><h3>让细节恰到好处</h3><p>在作品上选择照片、地图或文字，调整它的位置、大小与表现。</p><small>方向键微调 · Shift 加速<br/>Shift 点选多个元素</small></div>;
  const setTransform=(key:keyof Transform,value:number)=>{if(!Number.isFinite(value))return;onUpdate({transform:{...node.transform,[key]:value},constraint:{...node.constraint,...(['width','height'].includes(key)?{size:'fixed' as const}:{position:'pinned' as const})}});};
  return <div className="object-inspector"><div className="section-heading"><h3>{node.kind==='photo'?'照片':node.kind==='map'?'地图':node.kind==='text'?'文字':'装饰'}</h3><Badge>{node.constraint.position==='pinned'?'位置已固定':'自动位置'}</Badge></div><DirectControls><div className="two-columns">{(['x','y','width','height','rotation'] as const).map((key,i)=><Field key={key} label={['横向位置','纵向位置','宽度','高度','旋转角度'][i]}><input type="number" aria-label={`元素${key}`} value={Math.round(node.transform[key])} onChange={e=>setTransform(key,Number(e.target.value))}/></Field>)}</div></DirectControls><Switch label="固定位置" checked={node.constraint.position==='pinned'} onChange={pinned=>onUpdate({constraint:{...node.constraint,position:pinned?'pinned':'auto'}})}/><Switch label="固定尺寸" checked={node.constraint.size==='fixed'} onChange={fixed=>onUpdate({constraint:{...node.constraint,size:fixed?'fixed':'auto'}})}/>{node.kind==='photo'&&<Switch label="固定裁切" checked={node.constraint.crop==='fixed'} onChange={fixed=>onUpdate({constraint:{...node.constraint,crop:fixed?'fixed':'auto'}})}/>}<Button variant="quiet" icon={<RotateCcw size={14}/>} onClick={onReset}>此元素恢复自动</Button>
    {node.kind==='map'&&<><Button variant="primary" icon={<Compass size={16}/>} onClick={onFrame}>调整地图取景</Button><p className="help-text">移动地图框只改变版式。取景操作单独改变作品相机。</p></>}
    {node.kind==='text'&&<><TextEditor label="文字内容" multiline value={node.text??''} onChange={text=>onUpdate({text,userOverrides:{...node.userOverrides,text}})}/><Parameter label="字号" value={node.fontSize??16} min={9} max={90} onChange={fontSize=>onUpdate({fontSize,userOverrides:{...node.userOverrides,fontSize}})}/><Field label="文字颜色"><input type="color" value={node.color??'#374a43'} onChange={e=>onUpdate({color:e.target.value,userOverrides:{...node.userOverrides,color:e.target.value}})}/></Field></>}
    {node.kind==='photo'&&<><PhotoPanel node={node} onUpdate={onUpdate} onAI={onAI}/>{art.nodes.filter(n=>n.kind==='photo'&&n.id!==node.id).length>0&&<Select label="与另一照片交换素材" value="" onChange={onSwap} options={[{value:'',label:'选择照片槽位…'},...art.nodes.filter(n=>n.kind==='photo'&&n.id!==node.id).map((n,i)=>({value:n.id,label:`照片 ${i+1} · ${art.frozenPhotoBindings.find(b=>b.photoId===n.photoId)?.name??n.photoId}`}))]}/>}</>}</div>;
}
export function RouteSettings({art,onVisibility,onKind}:{art:ArtworkDocument;onVisibility:(key:keyof ElementVisibility,value:boolean)=>void;onKind:(kind:'itinerary'|'geodesic')=>void}){return <div><Select label="路线表达" value={art.journey.route.kind==='geodesic'?'geodesic':'itinerary'} onChange={onKind} options={[{value:'itinerary',label:'按到访顺序连线 · 行程示意'},{value:'geodesic',label:'大圆连线 · 行程示意'}]}/><Switch label="显示行程连线" checked={art.visibility.route} onChange={b=>onVisibility('route',b)}/><Switch label="显示方向箭头" checked={art.visibility.arrows} onChange={b=>onVisibility('arrows',b)}/><p className="help-text">示意线表达访问顺序，不代表真实行驶道路。隐藏连线不会删除行程序列。</p></div>;}
