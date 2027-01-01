import { useId, useMemo, useState } from 'react';
import { ArrowRight, SlidersHorizontal, MapPin, Plus, LocateFixed, Palette } from 'lucide-react';
import type { Coordinate, JourneySnapshot, ProjectDocument, SelectionRecipe, VisitOrder, SelectionRef } from '../domain';
import { evaluateSelection, toggleSelection, toggleVisitSelection, visitSelectionState, selectionKey, formatTimeEvidence, moveVisit } from '../journey';
import { Badge, Button, Checkbox, Field, IconButton, Panel, PhotoCard, ReorderList, Segmented, Select, Switch, VirtualList, Popover } from '../ui';
import { useAssetURL } from './context';
import { RevisitPalette } from './RevisitPalette';

export function SelectionRules({recipe,onChange,center}:{recipe:SelectionRecipe;onChange:(r:SelectionRecipe)=>void;center:Coordinate}){
  const date=recipe.predicates.find(p=>p.type==='date'),radius=recipe.predicates.find(p=>p.type==='radius');
  const update=(type:'date'|'radius',value:typeof recipe.predicates[number]|undefined)=>onChange({...recipe,predicates:[...recipe.predicates.filter(p=>p.type!==type),...(value?[value]:[])]});
  return <div className="selection-rules"><div className="section-heading"><h3>自动组合</h3><Badge>固定参考，不链式扩展</Badge></div>
    <Switch label="邻近日期" checked={!!date} onChange={yes=>update('date',yes?{type:'date',anchor:'',daysBefore:1,daysAfter:1}:undefined)}/>
    {date&&<div className="inset-fields"><Field label="参考日期"><input type="date" value={date.anchor} onChange={e=>update('date',{...date,anchor:e.target.value})}/></Field><div className="two-columns"><Field label="前几天"><input type="number" min="0" max="365" value={date.daysBefore} onChange={e=>update('date',{...date,daysBefore:Math.max(0,Number(e.target.value))})}/></Field><Field label="后几天"><input type="number" min="0" max="365" value={date.daysAfter} onChange={e=>update('date',{...date,daysAfter:Math.max(0,Number(e.target.value))})}/></Field></div></div>}
    <Switch label="邻近地点" checked={!!radius} onChange={yes=>update('radius',yes?{type:'radius',center:[...center],radiusKm:3}:undefined)}/>
    {radius&&<div className="inset-fields"><Field label="范围（公里）"><input type="number" min="0.1" max="20000" step="0.5" value={radius.radiusKm} onChange={e=>update('radius',{...radius,radiusKm:Math.max(.1,Number(e.target.value))})}/></Field><small>参考 {radius.center[1].toFixed(4)}, {radius.center[0].toFixed(4)}</small><Button variant="quiet" icon={<LocateFixed size={14}/>} onClick={()=>update('radius',{...radius,center:[...center]})}>以当前地图中心为参考</Button></div>}
    {recipe.predicates.length>1&&<Select label="条件组合" value={recipe.combine} onChange={combine=>onChange({...recipe,combine})} options={[{value:'all',label:'同时满足（AND）'},{value:'any',label:'满足任一（OR）'}]}/>}
    <p className="help-text">手动加入和排除会保留。列表搜索只改变可见内容。</p>
    {(recipe.manualInclude.length>0||recipe.manualExclude.length>0)&&<Button variant="quiet" onClick={()=>onChange({...recipe,manualInclude:[],manualExclude:[]})}>清除手动例外</Button>}
  </div>;
}
function CandidateRow({photo,checked,reason,place,onChange,onLocate}:{photo:ProjectDocument['library']['photos'][number];checked:boolean;reason:string;place?:string;onChange:(b:boolean)=>void;onLocate:()=>void}){
  const src=useAssetURL(photo.thumbnailAssetId??photo.assetId),id=useId();
  return <div className="candidate-row">
    <Checkbox id={id} checked={checked} aria-label={`选择照片 ${photo.name}`} onChange={e=>onChange(e.target.checked)}/>
    <PhotoCard src={src} name={photo.name} onClick={onLocate}/>
    <label htmlFor={id} className="candidate-copy">
      <strong title={photo.name}>{photo.name}</strong>
      <small>{formatTimeEvidence(photo.time)}</small>
      <span title={place}>{place||'待定位'} · {reason}</span>
    </label>
    <IconButton label={`编辑照片地点 ${photo.name}`} onClick={onLocate}><MapPin size={15}/></IconButton>
  </div>;
}
export function CandidateList({project,recipe,onChange,onLocate}:{project:ProjectDocument;recipe:SelectionRecipe;onChange:(r:SelectionRecipe)=>void;onLocate:(photoId:string)=>void}){
  const [search,setSearch]=useState(''),[filter,setFilter]=useState<'all'|'pending'|'selected'>('all');
  const {library}=project,query=search.trim().toLowerCase();
  const result=useMemo(()=>evaluateSelection(library,recipe),[library,recipe]);
  const places=useMemo(()=>new Map(library.places.map(place=>[place.id,place.name])),[library.places]);
  const selected=new Set(result.selectedPhotoIds);
  const photos=library.photos.filter(p=>{
    if(filter==='pending'&&p.placeId||filter==='selected'&&!selected.has(p.id))return false;
    return !query||[p.name,places.get(p.placeId??''),p.time.value].some(text=>text?.toLowerCase().includes(query));
  });
  const all=photos.length>0&&photos.every(p=>selected.has(p.id));
  const labels={automatic:'自动入选',manual:'手动加入',excluded:'手动排除','not-selected':'未选'};
  function toggleVisible(){
    // Replace only visible photo exceptions in one pass. Preserve visits and hidden rows.
    const ids=new Set(photos.map(p=>p.id));
    const outside=(ref:SelectionRef)=>ref.kind!=='photo'||!ids.has(ref.id);
    const refs=photos.map(p=>({kind:'photo' as const,id:p.id}));
    onChange({...recipe,manualInclude:[...recipe.manualInclude.filter(outside),...(all?[]:refs)],manualExclude:[...recipe.manualExclude.filter(outside),...(all?refs:[])]});
  }
  return <div className="candidate-list">
    <input type="search" className="list-search" placeholder="筛选照片名称、地点或日期" aria-label="筛选照片名称" value={search} onChange={e=>setSearch(e.target.value)}/>
    <Segmented label="筛选范围" value={filter} onChange={setFilter} options={[{value:'all',label:'全部'},{value:'pending',label:'待定位'},{value:'selected',label:'已选'}]}/>
    <div className="list-actions">
      <small role="status">可见 {photos.length} · 全部已选 {result.counts.photos}</small>
      <Button variant="quiet" disabled={!photos.length} onClick={toggleVisible}>{all?'取消可见':'选中可见'}</Button>
    </div>
    <VirtualList key={filter+query} items={photos} height={320} rowHeight={86} render={photo=>
      <CandidateRow key={photo.id} photo={photo} place={places.get(photo.placeId??'')} checked={selected.has(photo.id)}
        reason={labels[result.reasons[selectionKey({kind:'photo',id:photo.id})]]}
        onChange={checked=>onChange(toggleSelection(recipe,{kind:'photo',id:photo.id},checked))} onLocate={()=>onLocate(photo.id)}/>}/>
    {!photos.length&&<p className="empty-copy">{library.photos.length?'没有匹配的照片。请调整筛选范围或搜索词。':'添加照片后，可在这里逐张选择。没有 GPS 的照片也可以先创作。'}</p>}
  </div>;
}
export function VisitOrderEditor({journey,order,onOrder,onFocus,onEdit,project,recipe,onRecipe}:{journey:JourneySnapshot;order:Partial<VisitOrder>;onOrder:(v:Partial<VisitOrder>)=>void;onFocus:(id:string)=>void;onEdit:(id:string)=>void;project:ProjectDocument;recipe:SelectionRecipe;onRecipe:(r:SelectionRecipe)=>void}){
  const ordered=journey.order.orderedVisitIds.map(id=>journey.resolvedVisits.find(v=>v.id===id)!).filter(Boolean),pending=journey.order.unresolvedVisitIds.map(id=>journey.resolvedVisits.find(v=>v.id===id)!).filter(Boolean);
  return <div className="visit-order"><Select label="到访顺序" value={journey.order.mode} onChange={mode=>onOrder({...order,mode})} options={[{value:'manual',label:'自定义旅程'},{value:'time',label:'按时间记录'}]}/>{journey.order.mode==='time'&&<Select label="时间依据" value={journey.order.timeBasis} onChange={timeBasis=>onOrder({...order,timeBasis})} options={[{value:'recorded-local',label:'本地拍摄记录顺序'},{value:'instant',label:'已确认绝对时间（UTC）'}]}/>}
    <ReorderList items={ordered} onMove={(id,index)=>onOrder(moveVisit(journey.order,id,index))} render={(visit,index)=>{const source=project.library.visits.find(v=>v.id===visit.id);const state=source?visitSelectionState(source,journey.selectedPhotoIds,journey.explicitVisitIds):'all';return <><span className="visit-number">{index+1}</span><div className="visit-copy"><button className="text-button" title={visit.coordinate?'在地图中查看':'补充地点'} onClick={()=>visit.coordinate?onFocus(visit.id):onEdit(visit.id)}>{visit.name}</button><small>{formatTimeEvidence(visit.time)}</small><button className="inline-action" onClick={()=>onEdit(visit.id)}>编辑到访{visit.photoIds.length?` · ${visit.photoIds.length} 张`:''}</button></div>{source&&<Checkbox checked={state==='all'} indeterminate={state==='some'} aria-label={`选中到访 ${visit.name}`} onChange={e=>onRecipe(toggleVisitSelection(recipe,source,e.target.checked))}/>}</>;}}/>
    {pending.length>0&&<div className="pending-visits"><div className="section-heading"><h3>待排序</h3><Badge tone="warning">{pending.length}</Badge></div>{pending.map(v=><div className="pending-row" key={v.id}><span>{v.name}<small>{formatTimeEvidence(v.time)}</small></span><Button variant="quiet" onClick={()=>onOrder(moveVisit(journey.order,v.id,journey.order.orderedVisitIds.length))}>手动排入</Button></div>)}<p className="help-text">仅日期、未知时间或未确认时区不会被补成午夜。</p></div>}
    {!ordered.length&&!pending.length&&<div className="empty-itinerary"><MapPin size={28}/><h3>旅途还在前方</h3><p>添加照片或地点，开始记录你的第一站。</p></div>}
    {journey.route.gaps.some(g=>g.reason!=='unresolved-time')&&<p className="notice">部分到访尚未定位，路线在此断开；请补充位置后连接。</p>}
  </div>;
}
export function JourneyPanel({project,journey,recipe,onRecipe,order,onOrder,center,onFocus,onEdit,onLocate,onCreate,onAddPlace,onManageVisits,session,onApply,onCancel}:{project:ProjectDocument;journey:JourneySnapshot;recipe:SelectionRecipe;onRecipe:(r:SelectionRecipe)=>void;order:Partial<VisitOrder>;onOrder:(o:Partial<VisitOrder>)=>void;center:Coordinate;onFocus:(id:string)=>void;onEdit:(id:string)=>void;onLocate:(id:string)=>void;onCreate:()=>void;onAddPlace:()=>void;onManageVisits:()=>void;session:boolean;onApply:()=>void;onCancel:()=>void}){
  const[tab,setTab]=useState<'journey'|'photos'>('journey'),[rules,setRules]=useState(false),[revisit,setRevisit]=useState(false),result=evaluateSelection(project.library,recipe);
  return <Panel title="我的行程" eyebrow="A COLLECTION OF PLACES" className="journey-panel"><div className="journey-stats"><div><strong>{result.counts.visits}</strong><span>次到访</span></div><div><strong>{result.counts.places}</strong><span>个地点</span></div><div><strong>{result.counts.photos}</strong><span>张照片</span></div></div><div className="journey-actions"><Segmented label="行程内容" value={tab} onChange={setTab} options={[{value:'journey',label:'行程序列'},{value:'photos',label:'全部照片'}]}/><IconButton label="自动选择规则" aria-expanded={rules} className={rules?'selected':''} onClick={()=>setRules(!rules)}><SlidersHorizontal size={17}/></IconButton></div>
    {rules&&<Popover title="自动选择规则" onClose={()=>setRules(false)}><SelectionRules recipe={recipe} onChange={onRecipe} center={center}/></Popover>}
    {recipe.predicates.length>0&&<div className="rule-summary">自动 {result.counts.automatic} · 加入 {result.counts.included} · 排除 {result.counts.excluded}{recipe.predicates.filter(p=>p.type==='date').map(p=><small key={p.type}>{p.anchor||'请选择参考日'} 前 {p.daysBefore} / 后 {p.daysAfter} 天</small>)}{recipe.predicates.filter(p=>p.type==='radius').map(p=><small key={p.type}>距参考点 {p.radiusKm} km · {recipe.combine==='all'?'同时满足':'满足任一'}</small>)}</div>}
    {tab==='journey'?<VisitOrderEditor {...{journey,order,onOrder,onFocus,onEdit,project,recipe,onRecipe}}/>:<CandidateList project={project} recipe={recipe} onChange={onRecipe} onLocate={onLocate}/>}
    <Button className="revisit-entry" icon={<Palette size={16}/>} onClick={()=>setRevisit(true)}>重游色谱 <small>同地两次到访</small></Button>
    {revisit&&<RevisitPalette key={project.id} project={project} onClose={()=>setRevisit(false)}/>}
    <div className="journey-footer"><Button variant="quiet" icon={<Plus size={15}/>} onClick={onAddPlace}>添加一站</Button><Button variant="quiet" disabled={!project.library.visits.length} onClick={onManageVisits}>管理到访记录</Button>{session?<div className="two-columns"><Button onClick={onCancel}>取消选取</Button><Button variant="primary" onClick={onApply}>应用到作品</Button></div>:<Button variant="primary" icon={<ArrowRight size={16}/>} onClick={onCreate} disabled={!result.counts.photos&&!result.counts.visits}>创作这段旅程</Button>}</div>
  </Panel>;
}
