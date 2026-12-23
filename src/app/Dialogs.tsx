import { useEffect, useRef, useState } from 'react';
import { Download, Upload, MapPin, Check, FolderOpen, FileArchive, Plus, ShieldCheck, ExternalLink, Sparkles, Share2 } from 'lucide-react';
import type { ArtworkDocument, Coordinate, ProjectDocument, SceneNode } from '../domain';
import type { PlaceCandidate, AIResult } from '../providers';
import type { ExportReceipt, ExportSpec } from '../export';
import { exportArtwork, exportDimensions } from '../export';
import { isCoordinate } from '../geo';
import type { ImportedProject, ProjectSummary } from '../storage';
import { Button, Field, Modal, Parameter, SearchBox, Segmented, Select, Switch, TaskFeedback, Badge, SourcedField, Tooltip } from '../ui';
import { useServices, useProject, saveBlob, useAssetURL } from './context';

/** Public static hosting does not provide the local AI gateway. */
const IS_GITHUB_PAGES = import.meta.env.VITE_STATIC_HOSTING === 'github-pages';

export interface PlaceInput { name:string;coordinate:Coordinate;date:string;time:string;source:string;sourceId?:string;precision:'exact'|'street'|'city'|'region'|'unknown';originalInput:string }
export function PlaceDetail({initial,onClose,onConfirm,photoId,title='添加一站'}:{initial?:Partial<PlaceInput>;photoId?:string;onClose:()=>void;onConfirm:(p:PlaceInput)=>void;title?:string}){
  const services=useServices();const[aiOpen,setAIOpen]=useState(false);const[query,setQuery]=useState(''),[results,setResults]=useState<PlaceCandidate[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[searched,setSearched]=useState(false);
  const[value,setValue]=useState<PlaceInput>({name:'',date:'',time:'',source:'user',precision:'exact',originalInput:'',...initial,coordinate:initial?.coordinate??[NaN,NaN]});
  const controller=useRef<AbortController|undefined>(undefined),generation=useRef(0);
  useEffect(()=>()=>controller.current?.abort(),[]);
  const search=async()=>{controller.current?.abort();const n=++generation.current;const abort=new AbortController();controller.current=abort;setError('');setBusy(true);setSearched(false);const raw=query.trim().split(/[，,\s]+/).map(Number);if(raw.length===2&&isCoordinate(raw)){setValue({...value,coordinate:raw as Coordinate,name:query,originalInput:query,source:'user'});setResults([]);setBusy(false);return;}try{const candidates=await services.geo.search(query,{signal:abort.signal});if(generation.current===n){setResults(candidates);setSearched(true);}}catch(e){if(!abort.signal.aborted)setError(e instanceof Error?e.message:'搜索失败');}finally{if(generation.current===n)setBusy(false);}};
  const choose=(p:PlaceCandidate)=>setValue({...value,name:p.name,coordinate:p.coordinate,source:p.providerId,sourceId:p.sourceId,precision:p.precision,originalInput:p.originalInput});
  return <Modal title={title} onClose={onClose} wide><div className="place-dialog"><SearchBox value={query} onChange={setQuery} onSearch={search} busy={busy}/>{error&&<p role="alert" className="notice error">{error}</p>}{searched&&!results.length&&<p className="notice">没有匹配地点。可减少关键词、尝试当地名称，或在下方填写经纬度。</p>}{results.length>0&&<div className="search-results">{results.map(p=><button key={p.id} className={value.sourceId===p.sourceId?'selected':''} onClick={()=>choose(p)}><MapPin size={18}/><span><strong>{p.name}</strong><small>{p.displayName}</small><small>{p.coordinate[1].toFixed(5)}, {p.coordinate[0].toFixed(5)} · {p.precision==='exact'?'地点级':p.precision==='city'?'城市级':p.precision}</small>{p.submittedQuery&&p.submittedQuery!==p.originalInput&&<small>搜索分词：{p.submittedQuery}</small>}</span>{value.sourceId===p.sourceId&&<Check size={17}/>}</button>)}</div>}
    {photoId&&<div className="optional-location"><Button variant="quiet" icon={<Sparkles size={15}/>} onClick={()=>setAIOpen(!aiOpen)}>可选 AI 地标候选</Button>{aiOpen&&<AILocationPanel photoId={photoId} onCandidates={candidates=>{setResults(candidates);setSearched(true);}}/>}</div>}
    <div className="form-section"><Field label="地点名称"><input value={value.name} onChange={e=>setValue({...value,name:e.target.value})} placeholder="给这一站起个名字"/></Field><div className="two-columns"><Field label="经度（WGS84）"><input type="number" step="any" value={Number.isFinite(value.coordinate[0])?value.coordinate[0]:''} onChange={e=>setValue({...value,coordinate:[e.target.value===''?NaN:Number(e.target.value),value.coordinate[1]],source:'user'})}/></Field><Field label="纬度（WGS84）"><input type="number" step="any" value={Number.isFinite(value.coordinate[1])?value.coordinate[1]:''} onChange={e=>setValue({...value,coordinate:[value.coordinate[0],e.target.value===''?NaN:Number(e.target.value)],source:'user'})}/></Field></div><div className="two-columns"><Field label="到访日期（可选）"><input type="date" value={value.date} onChange={e=>setValue({...value,date:e.target.value})}/></Field><Field label="当地时间（可选）"><input type="time" value={value.time} onChange={e=>setValue({...value,time:e.target.value})}/></Field></div><SourcedField label="位置依据" value={value.source==='user'?'手动确认':value.source} source={value.precision==='unknown'?'精度未确认':value.precision==='city'?'城市级位置':value.precision==='exact'?'地点级位置':value.precision}/><p className="help-text">请核对地点后加入。没有填写的日期和时间会保持未知，不使用今天或上传时间。</p></div><div className="modal-actions"><Button onClick={onClose}>取消</Button><Button variant="primary" disabled={!value.name.trim()||!isCoordinate(value.coordinate)} onClick={()=>onConfirm(value)}>确认地点与到访</Button></div></div></Modal>;
}
export function ExportDialog({art,getSnapshot,onClose}:{art:ArtworkDocument;getSnapshot:()=>ProjectDocument;onClose:()=>void}){
  const services=useServices(),preview=useAssetURL(art.previewAssetId);
  const [spec,changeSpec]=useState<ExportSpec>({format:'png',longEdge:2048,quality:.94,transparent:true,intent:'presentation',ppi:300,widthMm:art.artboard.physicalWidthMm,heightMm:art.artboard.physicalHeightMm,bleedMm:3,background:'#ece8e0'});
  const [phase,setPhase]=useState(''),[error,setError]=useState('');
  const [result,setResult]=useState<{blob:Blob;receipt:ExportReceipt;filename:string}>();
  const [url,setUrl]=useState<string>();
  const handle=useRef<{cancel:()=>void}|undefined>(undefined);
  useEffect(()=>()=>handle.current?.cancel(),[]);
  useEffect(()=>{
    if(!result){setUrl(undefined);return;}
    const u=URL.createObjectURL(result.blob);
    setUrl(u);
    return()=>URL.revokeObjectURL(u);
  },[result]);
  // A receipt and download always belong to the exact settings that generated them.
  const setSpec=(next:ExportSpec)=>{setResult(undefined);setError('');changeSpec(next);};
  let dimensions='',invalid='';
  try{
    const d=exportDimensions(art,spec);
    dimensions=`${d.width} × ${d.height} px`;
  }catch(e){invalid=e instanceof Error?e.message:'请检查导出尺寸。';}
  const run=async()=>{
    setError('');setResult(undefined);setPhase('冻结当前作品');
    let release=()=>{};
    try{
      const snapshot=getSnapshot(),assets=snapshot.assets.map(a=>a.id);
      release=services.leases.acquire(assets);
      const task=services.scheduler.submit({
        key:`export:${art.id}`,label:'导出作品',
        target:{projectId:snapshot.id,artworkId:art.id,inputHash:`${snapshot.revision}:${JSON.stringify(spec)}`,selectionRevision:art.journey.selectionRevision,layoutRevision:art.layout.layoutRevision},
        timeoutMs:240_000,
        run:ctx=>exportArtwork(snapshot,art.id,spec,services.rendering,ctx.signal,s=>{ctx.onStage?.(s);setPhase(s);})
      });
      handle.current=task;setResult(await task.promise);
    }catch(e){setError(e instanceof Error?e.message:'导出失败');}
    finally{release();setPhase('');handle.current=undefined;}
  };
  const share=async()=>{
    if(!result)return;
    const file=new File([result.blob],result.filename,{type:result.blob.type});
    try{
      if(navigator.canShare?.({files:[file]}))await navigator.share({files:[file],title:art.metadata.title});
      else saveBlob(result.blob,result.filename);
    }catch(e){if((e as Error).name!=='AbortError')setError('分享不可用，请下载图片。');}
  };
  return <Modal title="把这段旅程带走" onClose={()=>{handle.current?.cancel();onClose();}} wide>
    <div className="export-dialog">
      <div className="export-settings">
        <fieldset disabled={!!phase}>
          <Segmented label="输出用途" value={spec.intent} onChange={intent=>setSpec({...spec,intent,transparent:intent==='presentation'&&spec.format!=='jpeg'})} options={[{value:'presentation',label:'展示分享'},{value:'flat-print',label:'平面印刷'}]}/>
          <Select label="图片格式" value={spec.format} onChange={format=>setSpec({...spec,format,transparent:format!=='jpeg'&&spec.transparent})} options={[{value:'png',label:'PNG · 无损 / 透明'},{value:'jpeg',label:'JPEG · 小体积'},{value:'webp',label:'WebP · 高效 / 透明'}]}/>
          {spec.intent==='presentation'?
            <Select label="输出长边" value={String(spec.longEdge)} onChange={n=>setSpec({...spec,longEdge:Number(n)})} options={[{value:'1920',label:'1920 px · 高清'},{value:'2048',label:'2048 px · 2K'},{value:'4096',label:'4096 px · 4K'}]}/>:
            <>
              <Field label="卡面宽度（毫米）"><input type="number" min="10" max="1000" value={spec.widthMm||''} onChange={e=>{const widthMm=Number(e.target.value);setSpec({...spec,widthMm,heightMm:Math.round(widthMm*art.artboard.height/art.artboard.width*100)/100});}}/></Field>
              <div className="two-columns">
                <Field label="分辨率（PPI）"><input type="number" min="72" max="600" value={spec.ppi||''} onChange={e=>setSpec({...spec,ppi:Number(e.target.value)})}/></Field>
                <Field label="四边出血（毫米）"><input type="number" min="0" max="20" value={spec.bleedMm} onChange={e=>setSpec({...spec,bleedMm:Number(e.target.value)})}/></Field>
              </div>
              <p className="help-text">卡面 {spec.widthMm} × {spec.heightMm.toFixed(1)} mm，sRGB 栅格图。关闭外部阴影与绳结，边缘延伸至出血。</p>
            </>
          }
          {spec.format!=='png'&&<Parameter label="图片质量" value={Math.round(spec.quality*100)} min={1} max={100} unit="%" onChange={n=>setSpec({...spec,quality:n/100})}/>}
          {spec.intent==='presentation'&&<>
            <Switch label="透明展示背景" checked={spec.transparent} disabled={spec.format==='jpeg'} onChange={transparent=>setSpec({...spec,transparent})}/>
            {!spec.transparent&&<Field label="展示底色"><input type="color" value={spec.background} onChange={e=>setSpec({...spec,background:e.target.value})}/></Field>}
          </>}
          {art.mapSnapshotAssetId&&<Switch label="明确使用已保存地图快照" checked={!!spec.allowSavedMap} onChange={allowSavedMap=>setSpec({...spec,allowSavedMap})}/>}
        </fieldset>
        <div className="export-dimensions" aria-live="polite"><strong className={invalid?'invalid':''}>{invalid||dimensions}</strong>{!invalid&&<small>沿用当前取景与裁切 · 保留来源署名</small>}</div>
        <Button variant="primary" icon={<Download size={17}/>} busy={!!phase} disabled={!!invalid} onClick={run}>生成图片</Button>
        {phase&&<TaskFeedback stage={phase} onCancel={()=>handle.current?.cancel()}/>}
        {error&&<TaskFeedback error={error}/>}
      </div>
      <div className="export-preview" aria-live="polite">
        {result&&url?<><img src={url} alt="刚刚生成的实际导出文件"/>
          <div className="export-result"><Badge tone="success">已核验 {result.receipt.width} × {result.receipt.height}</Badge><span>{(result.blob.size/1024/1024).toFixed(2)} MB</span></div>
          <div className="export-download">
            <Button variant="primary" icon={<Download size={16}/>} onClick={()=>saveBlob(result.blob,result.filename)}>下载图片</Button>
            {typeof navigator.share==='function'&&<Button icon={<Share2 size={16}/>} onClick={share}>分享</Button>}
            <Button variant="quiet" onClick={()=>saveBlob(new Blob([JSON.stringify(result.receipt,null,2)],{type:'application/json'}),'travel-studio-export-receipt.json')}>渲染回执</Button>
          </div></>:preview?<><img className="working-preview" src={preview} alt="最近保存的作品预览"/><small>最近保存的预览 · 生成后显示实际文件</small></>:
          <div className="export-empty"><h3>{art.metadata.title||'作品预览'}</h3><p>生成后可预览、下载实际文件。</p></div>}
      </div>
    </div>
  </Modal>;
}
interface RecoveryView { message:string; original:Blob; filename:string; previews:Blob[]; localDocument?:boolean }
function ReadonlyRecovery({value,onBack}:{value:RecoveryView;onBack:()=>void}){
  const[urls,setURLs]=useState<string[]>([]);
  useEffect(()=>{const next=value.previews.filter(blob=>['image/png','image/jpeg','image/webp'].includes(blob.type)).slice(0,12).map(blob=>URL.createObjectURL(blob));setURLs(next);return()=>next.forEach(url=>URL.revokeObjectURL(url));},[value]);
  return <section role="region" aria-label="项目只读恢复" className="stack"><Badge tone="warning">只读恢复</Badge><p role="alert" className="notice">{value.message}</p><p className="help-text">此状态只支持查看已保存预览和下载原始资料。关闭后返回原来的工作台。</p>{urls.length?urls.map((url,index)=><img key={url} src={url} alt={`只读保存预览 ${index+1}`} style={{width:'100%',maxHeight:320,objectFit:'contain',borderRadius:12}}/>):<p className="help-text">没有可读取的保存预览。原始资料仍可下载并交给兼容版本处理。</p>}{value.localDocument&&<p className="notice">本机原始文档 JSON 不包含照片二进制；照片与历史资源继续保留在本机。请保留浏览器数据。</p>}<Button variant="primary" icon={<Download size={16}/>} onClick={()=>saveBlob(value.original,value.filename)}>{value.localDocument?'下载本机原始文档':'下载原始项目文件'}</Button><Button onClick={onBack}>返回项目列表</Button></section>;
}
export function ProjectDialog({art,onClose,onOpen,onNew}:{art?:ArtworkDocument;onClose:()=>void;onOpen:(project:ProjectDocument)=>void;onNew:()=>void}){
  const services=useServices(),project=useProject(),[list,setList]=useState<ProjectSummary[]>([]),[busy,setBusy]=useState(''),[error,setError]=useState(''),[recovery,setRecovery]=useState<RecoveryView>(),input=useRef<HTMLInputElement>(null);
  useEffect(()=>{void services.storage.projects.listProjects().then(setList).catch(error=>setError((error as Error).message));},[services]);
  const save=async(lean:boolean)=>{setBusy('正在打包资料与资源');setError('');try{await services.flush();const blob=await services.exportProjectPackage(services.document.document,services.storage.assets,lean&&art?{artworkId:art.id}:{});saveBlob(blob,`${project.name}${lean?'-当前作品':''}.travelstudio`);}catch(e){setError((e as Error).message);}finally{setBusy('');}};
  const open=async(file:File)=>{
    setBusy('核验文件、资源完整性与项目结构');setError('');let imported:ImportedProject|undefined;
    try{imported=await services.importProjectPackage(file);services.restoreDesigns(imported.project);const restored=await services.persistImportedPackage(imported,services.storage);onOpen(restored);}
    catch(e){const message=e instanceof Error?e.message:String(e);if(services.isProjectRecoveryError(e))setRecovery({message,original:e.original,filename:file.name,previews:e.previews});else if(imported){const ids=new Set(imported.project.artworks.map(art=>art.previewAssetId));setRecovery({message,original:file,filename:file.name,previews:imported.assets.filter(asset=>ids.has(asset.manifest.id)).map(asset=>asset.blob)});}else setError(message);}
    finally{setBusy('');if(input.current)input.current.value='';}
  };
  const openLocal=async(id:string)=>{
    setBusy('读取本机项目');setError('');
    try{await services.flush();const doc=await services.storage.projects.loadProject(id);if(doc){services.restoreDesigns(doc);onOpen(doc);}}
    catch(e){try{const raw=await services.storage.projects.loadRawProject(id);if(!raw)throw e;const value=raw as Record<string,unknown>,artworks=Array.isArray(value.artworks)?value.artworks:[],ids=artworks.flatMap(art=>art&&typeof art==='object'&&typeof art.previewAssetId==='string'&&/^[a-f0-9]{64}$/.test(art.previewAssetId)?[art.previewAssetId as string]:[]);const previews=(await Promise.all([...new Set(ids)].map(id=>services.storage.assets.getAsset(id)))).filter((blob):blob is Blob=>!!blob);setRecovery({message:e instanceof Error?e.message:String(e),original:new Blob([JSON.stringify(raw,null,2)],{type:'application/json'}),filename:`${typeof value.name==='string'?value.name:'本机项目'}-recovery.json`,previews,localDocument:true});}catch(readError){setError(readError instanceof Error?readError.message:String(readError));}}
    finally{setBusy('');}
  };
  return <Modal title="旅行项目" onClose={onClose}>{recovery?<ReadonlyRecovery value={recovery} onBack={()=>setRecovery(undefined)}/>:<>{services.startupRecovery&&<p className="notice">{services.startupRecovery.message}</p>}<div className="project-actions"><Button icon={<Plus size={16}/>} onClick={onNew}>新建项目</Button><Button icon={<FolderOpen size={16}/>} onClick={()=>input.current?.click()}>打开项目文件</Button><input ref={input} type="file" accept=".travelstudio" hidden onChange={e=>{const f=e.target.files?.[0];if(f)void open(f);}}/></div><div className="project-save"><h3>让记忆可以继续编辑</h3><p>项目文件包含原始照片和精确位置。公开分享请优先使用导出图片。</p><Button icon={<FileArchive size={16}/>} onClick={()=>save(false)} disabled={!!busy}>保存完整项目包</Button><Button variant="quiet" onClick={()=>save(true)} disabled={!!busy||!art}>仅打包当前作品与关联资料</Button></div>{busy&&<TaskFeedback stage={busy}/>} {error&&<TaskFeedback error={error}/>}<h3 className="subheading">保存在这台设备</h3><div className="project-list">{list.map(p=><button key={p.id} data-testid={`project-${p.id}`} onClick={()=>void openLocal(p.id)} disabled={!!busy}><span><strong>{p.name}</strong><small>{p.recoveryOnly?'仅恢复':`${p.artworks} 件作品`} · {Number.isFinite(Date.parse(p.updatedAt))?new Date(p.updatedAt).toLocaleString():'时间未记录'}</small></span><FolderOpen size={18}/></button>)}</div><p className="help-text">浏览器自动保存用于恢复；下载项目包，才能独立保管和转移到其他设备。</p></>}</Modal>;
}
export function SettingsDialog({onClose,onExtension,auto,onAuto,onRebuild,onDiagnostics}:{
  onClose:()=>void;onExtension:(manifest:unknown)=>void;auto:boolean;onAuto:(v:boolean)=>void;
  onRebuild:()=>void;onDiagnostics:()=>void;
}){
  const [tab,setTab]=useState(0);
  const count=useProject().library.photos.length;
  const services=useServices(),ui=services.useUI(),[error,setError]=useState(''),[ai,setAI]=useState<{enabled:boolean;providerId?:string;model?:string}>(),input=useRef<HTMLInputElement>(null);
  useEffect(()=>{if(tab!==3||IS_GITHUB_PAGES)return;void fetch('/api/ai/status').then(r=>r.ok?r.json():undefined).then(setAI).catch(()=>undefined);},[tab]);
  return <Modal title="偏好与扩展" onClose={onClose}>
    <nav className="studio-setting-tabs" aria-label="设置分类">
      {['外观与交互','3D 重建','服务与隐私','扩展与 AI'].map((label,i)=>
        <button key={label} onClick={()=>setTab(i)} aria-pressed={i===tab}>{label}</button>)}
    </nav>
    <div className="studio-setting-body">
      {tab===0&&<>
        <Select label="界面材质" value={ui.workspace.reducedEffects} onChange={reducedEffects=>ui.setWorkspace({reducedEffects})} options={[{value:'standard',label:'标准 · 柔和透明与模糊'},{value:'light',label:'轻量 · 减少背景采样'},{value:'opaque',label:'减少透明度 · 高对比表面'}]}/>
        <Switch label="首页自动轮播" checked={auto} onChange={onAuto}/>
        <p>系统开启减少动态效果时，首页默认静止。手动选择造型也会暂停轮播。</p>
        <div className="settings-section"><h3>本机状态</h3>
          <p>检查项目保存、存储与任务状态。</p>
          <Button onClick={onDiagnostics}>查看诊断</Button>
        </div>
      </>}
      {tab===1&&<div className="settings-section">
        <h3>画质与计算设备</h3>
        <p>在空间相册里为当前照片选择画质、调整焦距，或查看实际推理后端。电脑和手机可用的选项取决于设备与浏览器。</p>
        <p>首次建模需要约 27 MB 的深度模型，可在建模面板导入本地模型。背面根据可见内容推测。</p>
        <Button variant="primary" onClick={onRebuild}>{count?'打开建模设置':'用示例打开建模设置'}</Button>
      </div>}
      {tab===2&&<div className="settings-section"><h3>服务与隐私</h3><p>照片、位置关系和作品保存在本机。地图和搜索请求会发送当前范围与关键词；照片不会自动上传。</p>{Object.values(services.policies).map(p=><div className="provider-row" key={p.id}><span><strong>{p.label}</strong><small>{p.notes}</small></span><a href={p.policyURL} target="_blank" rel="noreferrer" aria-label={`查看 ${p.label} 政策`}><ExternalLink size={15}/></a></div>)}<p className="help-text">公共服务没有可用性保证。默认不批量预取地图，不自动补全搜索。</p></div>}
      {tab===3&&<><div className="settings-section"><h3>声明式扩展</h3><p>安装经过校验的风格、模板或地图数据清单。扩展不会执行项目内脚本。</p><Button icon={<Upload size={16}/>} onClick={()=>input.current?.click()}>导入扩展 JSON</Button><input ref={input} type="file" accept="application/json,.json" hidden onChange={async e=>{const f=e.target.files?.[0];if(!f)return;try{if(f.size>1_000_000)throw new Error('清单超过 1 MB。');onExtension(JSON.parse(await f.text()));}catch(err){setError((err as Error).message);}e.target.value='';}}/>{services.extensions.list().map(e=><div className="provider-row" key={`${e.manifest.id}@${e.manifest.version}`}><span><strong>{e.manifest.name}</strong><small>{e.manifest.version} · {e.state}</small></span><Badge>{e.manifest.kind}</Badge></div>)}</div><div className="settings-section"><h3>可选 AI</h3><p>{ai?.enabled?`已配置 ${ai.providerId} / ${ai.model}。每次新照片与用途仍需要授权。`:IS_GITHUB_PAGES?'GitHub Pages 静态版不提供 AI 网关。照片本地处理、真实地图、导出和项目保存均可直接使用。':'尚未配置本地 AI 网关。照片本地处理、真实地图、导出和项目保存均可直接使用。'}</p></div>
        {error&&<TaskFeedback error={error}/>}</>}
    </div>
  </Modal>;
}
export function AIConsentDialog({node,art,onClose,onResult}:{node:SceneNode;art:ArtworkDocument;onClose:()=>void;onResult:(result:AIResult,prompt:string)=>void|Promise<void>}){
  const services=useServices(),src=useAssetURL(node.assetId),[status,setStatus]=useState<{enabled:boolean;providerId:string;model:string}>(),[prompt,setPrompt]=useState(`将照片转化为 ${art.styleId} 艺术风格，保留主体、建筑与人物身份，不新增地理内容。`),[agree,setAgree]=useState(false),[phase,setPhase]=useState(''),[error,setError]=useState(''),handle=useRef<{cancel:()=>void}|undefined>(undefined);
  useEffect(()=>{if(IS_GITHUB_PAGES)return;void fetch('/api/ai/status').then(r=>r.ok?r.json():undefined).then(setStatus).catch(()=>undefined);return()=>handle.current?.cancel();},[]);
  const run=async()=>{if(!status?.enabled||!node.assetId)return;const sourceId=node.assetId,projectId=services.document.document.id;setPhase('准备已授权照片');setError('');const release=services.leases.acquire([sourceId]);try{
    const task=services.scheduler.submit({key:`ai:${projectId}:${art.id}:${node.id}`,label:'授权照片艺术化',target:{projectId,artworkId:art.id,targetNodeId:node.id,inputHash:sourceId,selectionRevision:art.journey.selectionRevision,layoutRevision:art.layout.layoutRevision},timeoutMs:150_000,run:async ctx=>{
      const blob=await services.storage.assets.getAsset(sourceId);if(!blob)throw new Error('原始照片缺失。');
      const canvas=await services.processPhoto(blob,{mode:'original'},'modern',1536,ctx.signal);
      let proxy:Blob;try{proxy=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('无法生成脱敏代理图。')),'image/png'));}finally{canvas.width=0;canvas.height=0;}
      return services.requestAIImage({providerId:status.providerId,purpose:'stylize',inputHash:sourceId,image:proxy,prompt,model:status.model},{providerId:status.providerId,purpose:'stylize',assetHashes:[sourceId],grantedAt:new Date().toISOString()},{...ctx,onStage:stage=>{ctx.onStage?.(stage);setPhase(stage);}});
    }});handle.current=task;const result=await task.promise;await onResult(result,prompt);onClose();
  }catch(e){setError((e as Error).message);}finally{release();setPhase('');handle.current=undefined;}};
  return <Modal title="授权当前照片的 AI 艺术化" onClose={()=>{handle.current?.cancel();onClose();}}><div className="ai-preview">{src&&<img src={src} alt="将发送的选定照片"/>}</div><p>仅向 <strong>{status?.providerId??'尚未配置的服务'}</strong> 发送这张照片的 1536 像素代理图及下方要求。代理图不携带原始 EXIF。新图片会作为独立衍生资源保存。</p><Field label="艺术化要求"><textarea value={prompt} rows={3} maxLength={3000} onChange={e=>setPrompt(e.target.value)}/></Field><Switch label="同意发送此照片用于艺术化" checked={agree} onChange={setAgree}/>{!status?.enabled&&<p className="notice">{IS_GITHUB_PAGES?'GitHub Pages 静态版不含 AI 网关；需要 AI 功能请使用本地安装版。':'请按部署文档在本机配置 AI 网关，基础功能无需此项。'}</p>}<Button variant="primary" busy={!!phase} disabled={!agree||!status?.enabled} icon={<Sparkles size={16}/>} onClick={run}>生成独立衍生图</Button>{phase&&<TaskFeedback stage={phase} onCancel={()=>handle.current?.cancel()}/>} {error&&<TaskFeedback error={error}/>}</Modal>;
}
function AILocationPanel({photoId,onCandidates}:{photoId:string;onCandidates:(candidates:PlaceCandidate[])=>void}){
  const services=useServices(),project=useProject(),photo=project.library.photos.find(item=>item.id===photoId),src=useAssetURL(photo?.thumbnailAssetId??photo?.assetId);
  const[status,setStatus]=useState<{enabled:boolean;providerId:string;visionModel?:string;purposes:string[]}>(),[agree,setAgree]=useState(false),[phase,setPhase]=useState(''),[error,setError]=useState(''),handle=useRef<{cancel:()=>void}|undefined>(undefined);
  useEffect(()=>{if(IS_GITHUB_PAGES)return;void fetch('/api/ai/status').then(r=>r.ok?r.json():undefined).then(setStatus).catch(()=>undefined);return()=>handle.current?.cancel();},[]);
  const enabled=status?.enabled&&status.purposes?.includes('locate');
  const run=async()=>{if(!photo||!enabled||!agree)return;const sourceId=photo.assetId,projectId=project.id;const release=services.leases.acquire([sourceId]);setError('');setPhase('准备已授权定位照片');try{
    const task=services.scheduler.submit({key:`locate:${projectId}:${photoId}`,label:'授权照片地点候选',target:{projectId,inputHash:sourceId,targetNodeId:photoId},timeoutMs:150_000,run:async ctx=>{
      const original=await services.storage.assets.getAsset(sourceId);if(!original)throw new Error('照片资源缺失。');
      const canvas=await services.processPhoto(original,{mode:'original'},'modern',1536,ctx.signal);let proxy:Blob;try{proxy=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('无法生成脱敏代理图。')),'image/png'));}finally{canvas.width=0;canvas.height=0;}
      return services.requestAILocation({providerId:status!.providerId,purpose:'locate',inputHash:sourceId,image:proxy,prompt:'识别照片里可见的真实地标，最多提供三个待确认候选。如果无法判断，请返回空候选。',model:status!.visionModel},{providerId:status!.providerId,purpose:'locate',assetHashes:[sourceId],grantedAt:new Date().toISOString()},{...ctx,onStage:stage=>{ctx.onStage?.(stage);setPhase(stage);}});
    }});handle.current=task;const result=await task.promise;
    if(services.document.document.id===projectId&&services.document.document.library.photos.find(item=>item.id===photoId)?.assetId===sourceId)onCandidates(result.candidates);
  }catch(e){setError((e as Error).message);}finally{release();setPhase('');handle.current=undefined;}};
  return <section className="ai-location-panel">{src&&<img src={src} alt="用于地点候选的选定照片"/>}<p>仅向 {status?.providerId??'尚未配置的服务'} 发送这张照片的无 EXIF 代理图，用于提供待确认的地点候选。你仍需选择并核对位置。</p><Switch label="同意发送此照片用于地点候选" checked={agree} onChange={setAgree}/><Tooltip text="地点候选需要单独的视觉模型配置，艺术化授权不用于定位。"><Button disabled={!enabled||!agree} busy={!!phase} onClick={run}>获取待确认候选</Button></Tooltip>{!enabled&&<p className="help-text">{IS_GITHUB_PAGES?'GitHub Pages 静态版不含 AI 定位网关；可继续地址搜索或地图落点。':'尚未配置定位模型，可继续使用地址搜索或地图落点。'}</p>}{phase&&<TaskFeedback stage={phase} onCancel={()=>handle.current?.cancel()}/>} {error&&<TaskFeedback error={error}/>}</section>;
}
export function Diagnostics({onClose}:{onClose:()=>void}){const services=useServices(),[events,setEvents]=useState(services.scheduler.list());useEffect(()=>services.scheduler.subscribe(()=>setEvents(services.scheduler.list())),[services]);return <Modal title="任务与诊断" onClose={onClose}><p className="help-text">只记录任务、阶段和耗时；不展示密钥、照片内容或搜索原文。</p><div className="diagnostic-list">{events.length?events.slice().reverse().map(e=><div key={e.id}><strong>{e.label}</strong><Badge tone={e.state==='failed'?'warning':e.state==='succeeded'?'success':'neutral'}>{e.state}</Badge><small>{e.stage}{e.finishedAt&&e.startedAt?` · ${((e.finishedAt-e.startedAt)/1000).toFixed(1)} s`:''}</small>{e.error&&<p>{e.error}</p>}{['queued','running'].includes(e.state)&&<Button variant="quiet" onClick={()=>services.scheduler.cancel(e.id)}>取消任务</Button>}</div>):<p>暂无后台任务。</p>}</div></Modal>;}
