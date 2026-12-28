import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Orbit, ImagePlus, Map, Sparkles, Undo2, Redo2, Download, Settings2, FolderOpen, ChevronDown, Plus, Minus, Layers3, Palette, LayoutTemplate, SlidersHorizontal, ScanLine, Route, Menu, X, CircleHelp, Check, Copy, ListFilter, ArrowRight, MapPin, Activity } from 'lucide-react';
import { applyVisitCommand, remapVisitOrder, remapVisitSelection, clone, createArtwork, createEmptyProject, restoreWorkspace, emptyJourney, newId, type ArtworkDocument, type CameraSpec, type Coordinate, type ElementVisibility, type ProjectDocument, type SceneNode, type SelectionRecipe, type Transform, type VisitManagementCommand, type VisitOrder } from '../domain';
import { buildRoute, evaluateSelection, freezeJourney, libraryFingerprint, parseTimeEvidence, refreshArtworkJourney, toggleSelection } from '../journey';
import { minimalBounds } from '../geo';
import { applyLayoutProposal, solveLayout } from '../composition';
import { getStyle, getTemplate, recommendTemplate, templateSize, STYLES, installDesignManifest, getDesignManifest, resolveStyle } from '../design-packages';
import type { MapController, MapSelectEvent } from '../map';
import { mapSourceFromManifest } from '../map';
import { Button, Field, IconButton, Modal, Panel, Segmented, Surface, Toolbar, Badge, TaskFeedback } from '../ui';
import { Atlas } from './Atlas';
import { PhotoGroupDialog } from './PhotoGroupDialog';
import { MapFrameEditor } from './MapFrameEditor';
import { ArtworkCanvas } from './ArtworkCanvas';
import { JourneyPanel } from './JourneyPanel';
import { VisitManager } from './VisitManager';
import { ElementPanel, LayoutAssistant, TemplateLibrary, StyleLibrary, ObjectInspector, TextEditor, RouteSettings } from './EditorPanels';
import { PlaceDetail, ExportDialog, ProjectDialog, SettingsDialog, AIConsentDialog, Diagnostics, type PlaceInput } from './Dialogs';
import { ServicesContext, useServices, useProject } from './context';

import { StudioHome, StudioLogo, autoRotation, saveRotation } from './StudioHome';
import { sampleServices, type AppServices } from './bootstrap';
import type { Scene } from '../core3d';
import { SpatialButton } from './spatial/SpatialButton';
const SpatialGallery=lazy(()=>import('./spatial/SpatialGallery'));
const ColorSpecimen=lazy(async()=>({default:(await import('./ColorSpecimen')).ColorSpecimen}));
const PhotoPrint=lazy(async()=>({default:(await import('./PhotoPrint')).PhotoPrint}));

type EditorTab='elements'|'layout'|'templates'|'styles'|'object'|'text'|'route';
interface SelectionSession {targetId:string;source:ArtworkDocument}
interface SelectionHistory {recipe:SelectionRecipe;order:Partial<VisitOrder>;source?:ArtworkDocument}
interface VisitUIHistory {projectId:string;before:SelectionHistory;after:SelectionHistory;selectionDepth:number;undoDepth?:number}
const tabDefinitions:Array<{id:EditorTab;name:string;icon:typeof Layers3}>=[{id:'elements',name:'元素',icon:Layers3},{id:'templates',name:'版式',icon:LayoutTemplate},{id:'styles',name:'风格',icon:Palette},{id:'layout',name:'排版',icon:SlidersHorizontal},{id:'object',name:'对象',icon:ScanLine},{id:'text',name:'文字',icon:Sparkles},{id:'route',name:'路线',icon:Route}];

export function ProjectActions({onProject,onUndo,onRedo,canUndo,canRedo,name,saved,onDiagnostics}:{onProject:()=>void;onUndo:()=>void;onRedo:()=>void;canUndo:boolean;canRedo:boolean;name:string;saved:string;onDiagnostics:()=>void}){return <div className="project-actions-header"><button className="project-picker" onClick={onProject}><span>{name}</span><ChevronDown size={13}/></button><span className={`save-state ${saved.includes('失败')?'failed':''}`}><i/>{saved}</span><span className="header-divider"/><IconButton label="撤销" onClick={onUndo} disabled={!canUndo}><Undo2 size={17}/></IconButton><IconButton label="重做" onClick={onRedo} disabled={!canRedo}><Redo2 size={17}/></IconButton><IconButton label="任务诊断" onClick={onDiagnostics}><Activity size={16}/></IconButton></div>;}
export function ImportStrip({photos,pending,phase,onAdd,onLocate,onCancel}:{photos:number;pending:number;phase:string;onAdd:()=>void;onLocate:()=>void;onCancel:()=>void}){return <div className="import-strip"><Button variant="quiet" icon={<ImagePlus size={15}/>} onClick={onAdd}>照片 {photos}</Button>{pending>0&&<button className="pending-chip" onClick={onLocate}>{pending} 张待定位</button>}{phase&&<TaskFeedback stage={phase} onCancel={onCancel}/>}</div>;}
export function WorkspaceShell({children,mode,effects}:{children:React.ReactNode;mode:string;effects:string}){return <main className={`workspace mode-${mode} effects-${effects}`}>{children}</main>;}

const isSmall = () => matchMedia('(max-width:800px)').matches;
function showJourneyByDefault(project: ProjectDocument) {
  const { photos, visits } = project.library;
  return !isSmall() && (photos.length > 0 || visits.length > 0 || project.artworks.length > 0);
}

export function App(){
  const services=useServices(),project=useProject(),ui=services.useUI(),{workspace}=ui;
  const [home,setHome]=useState(()=>{
    try{
      const last=sessionStorage.getItem('travel-studio.screen:'+project.id);
      if(last)return last==='home';
    }catch{/* choose the project default */}
    return workspace.mode!=='artwork'&&!project.library.visits.length;
  });
  useEffect(()=>{
    try{sessionStorage.setItem('travel-studio.screen:'+project.id,home?'home':'workspace');}catch{/* private window */}
  },[project.id,home]);
  const [scene,setScene]=useState<Scene>('orbit');
  const chosen=useRef<Scene|undefined>(undefined);
  const [auto,setAuto]=useState(autoRotation);
  const setStyle=useCallback((id:Scene,manual:boolean)=>{chosen.current=manual?id:undefined;setScene(id);},[]);
  const [entry,setEntry]=useState<{initialScene?:Scene;initialPhoto?:string;initialPanel?:'rebuild'}>({});
  const [sample,setSample]=useState<AppServices>();
  const sampleTask=useRef<AbortController|undefined>(undefined);
  const [loadingSample,setLoadingSample]=useState(false);
  const dropTarget=useRef<Scene|undefined>(undefined);
  const lastPhoto=useRef<string|undefined>(undefined);
  const lastStyle=useRef<Scene|undefined>(undefined);
  const rememberView=useCallback((style:Scene,id:string)=>{
    lastPhoto.current=id;lastStyle.current=style;
  },[]);
  const initialArt=project.artworks.find(a=>a.id===workspace.activeArtworkId);
  const[recipe,setRecipe]=useState<SelectionRecipe>(()=>clone(initialArt?.journey.recipe??emptyJourney().recipe)),[order,setOrder]=useState<Partial<VisitOrder>>(()=>clone(initialArt?.journey.order??{mode:'manual',timeBasis:'recorded-local'})),[selectionRevision,setSelectionRevision]=useState(1);
  const[session,setSession]=useState<SelectionSession>(),[tab,setTab]=useState<EditorTab>('styles'),[selectedId,setSelectedId]=useState<string>(),[leftOpen,setLeftOpen]=useState(()=>showJourneyByDefault(project)),[rightOpen,setRightOpen]=useState(()=>!isSmall()),[snap,setSnap]=useState(true);
  const[photoGroup,setPhotoGroup]=useState<string[]>();
  const[modal,setModal]=useState<'project'|'settings'|'export'|'diagnostics'|'ai'|'visits'|'photo-print'|'color-specimen'|'spatial'|undefined>(),[place,setPlace]=useState<{initial?:Partial<PlaceInput>;visitId?:string;photoId?:string}>(),[frameCamera,setFrameCamera]=useState<CameraSpec>(),[phase,setPhase]=useState(''),[notice,setNotice]=useState(''),[conflict,setConflict]=useState<{art:ArtworkDocument;messages:string[]}>(),[isDragOver,setDragOver]=useState(false);
  const fileInput=useRef<HTMLInputElement>(null),atlas=useRef<MapController|undefined>(undefined),importHandle=useRef<{cancel:()=>void}|undefined>(undefined),selectionPast=useRef<SelectionHistory[]>([]),selectionFuture=useRef<SelectionHistory[]>([]),noticeTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const visitUIHistory=useRef(new globalThis.Map<string,VisitUIHistory>()),visitCommandCount=useRef(0);
  const toggleLeft=()=>{setLeftOpen(!leftOpen);if(isSmall())setRightOpen(false);};
  const toggleRight=()=>{setRightOpen(!rightOpen);if(isSmall())setLeftOpen(false);};
  const showRight=()=>{setRightOpen(true);if(isSmall())setLeftOpen(false);};
  const baseArt=project.artworks.find(a=>a.id===workspace.activeArtworkId),liveJourney=useMemo(()=>freezeJourney(project,recipe,order,selectionRevision),[project,recipe,order,selectionRevision]);
  const sourceLibraryHash=useMemo(()=>libraryFingerprint(project.library),[project.library]);
  const draft=useMemo(()=>{if(!session)return{art:baseArt,messages:[] as string[]};const updated=refreshArtworkJourney(project,session.source,recipe,order);updated.journey.selectionRevision=selectionRevision;const proposal=solveLayout(updated);if(proposal.conflicts.length)return{art:session.source,messages:proposal.conflicts.map(c=>c.message)};return{art:applyLayoutProposal(updated,proposal),messages:[] as string[]};},[session,baseArt,project,recipe,order,selectionRevision]);
  const art=draft.art,selectedNode=art?.nodes.find(n=>n.id===selectedId);
  const displayJourney=workspace.mode==='artwork'&&art?art.journey:liveJourney;
  const showNotice=useCallback((message:string)=>{setNotice(message);clearTimeout(noticeTimer.current);noticeTimer.current=setTimeout(()=>setNotice(''),6500);},[]);
  useEffect(()=>{if(services.startupRecovery){showNotice(services.startupRecovery.message);setModal('project');}},[services,showNotice]);
  const recordSelection=()=>{selectionPast.current.push({recipe:clone(recipe),order:clone(order),source:session?clone(session.source):undefined});if(selectionPast.current.length>100){selectionPast.current.shift();for(const history of visitUIHistory.current.values()){history.selectionDepth=Math.max(0,history.selectionDepth-1);if(history.undoDepth!==undefined)history.undoDepth=Math.max(0,history.undoDepth-1);}}selectionFuture.current=[];services.document.discardRedo();};
  const changeRecipe=(next:SelectionRecipe)=>{recordSelection();setRecipe(next);setSelectionRevision(r=>r+1);};
  const changeOrder=(next:Partial<VisitOrder>)=>{recordSelection();setOrder(next);setSelectionRevision(r=>r+1);};
  const restoreVisitSelection=(state:SelectionHistory)=>{setRecipe(clone(state.recipe));setOrder(clone(state.order));if(session&&state.source)setSession({...session,source:clone(state.source)});setSelectionRevision(r=>r+1);};
  const undo=()=>{const command=visitUIHistory.current.get(services.document.undoLabel??''),managed=command?.projectId===project.id?command:undefined;if(selectionPast.current.length&&(session||workspace.mode==='atlas')&&!(managed&&selectionPast.current.length<=managed.selectionDepth)){const prior=selectionPast.current.pop()!;selectionFuture.current.push({recipe:clone(recipe),order:clone(order),source:session?.source});setRecipe(prior.recipe);setOrder(prior.order);if(session&&prior.source)setSession({...session,source:prior.source});setSelectionRevision(r=>r+1);}else{services.document.undo();if(managed){managed.undoDepth=selectionPast.current.length;restoreVisitSelection(managed.before);}}setConflict(undefined);};
  const redo=()=>{const command=visitUIHistory.current.get(services.document.redoLabel??''),managed=command?.projectId===project.id?command:undefined;if(selectionFuture.current.length&&(session||workspace.mode==='atlas')&&!(managed&&selectionPast.current.length===(managed.undoDepth??managed.selectionDepth))){const next=selectionFuture.current.pop()!;selectionPast.current.push({recipe:clone(recipe),order:clone(order),source:session?.source});setRecipe(next.recipe);setOrder(next.order);if(session&&next.source)setSession({...session,source:next.source});setSelectionRevision(r=>r+1);}else{services.document.redo();if(managed){managed.selectionDepth=selectionPast.current.length;restoreVisitSelection(managed.after);}}setConflict(undefined);};
  const manageVisits=(command:VisitManagementCommand,expectedRevision:number)=>{const current=services.document.document;if(current.id!==project.id)throw new Error('当前项目已切换，请重新打开到访管理。');const result=applyVisitCommand(current.library,command),nextRecipe=remapVisitSelection(recipe,result),nextOrder=remapVisitOrder(liveJourney.order,result);const nextJourney=freezeJourney({...current,library:result.library},nextRecipe,nextOrder);const before:SelectionHistory={recipe:clone(recipe),order:clone(order),source:session?clone(session.source):undefined},after:SelectionHistory={recipe:clone(nextRecipe),order:clone(nextJourney.order),source:session?clone(session.source):undefined};const label=`${command.kind==='merge'?'合并':command.kind==='split'?'拆分':'修正时间的'}到访 · ${++visitCommandCount.current}`;services.document.transact(label,draft=>{draft.library=result.library;},expectedRevision);visitUIHistory.current.set(label,{projectId:current.id,before,after,selectionDepth:selectionPast.current.length});if(visitUIHistory.current.size>100)visitUIHistory.current.delete(visitUIHistory.current.keys().next().value!);selectionFuture.current=[];restoreVisitSelection(after);setConflict(undefined);showNotice('到访资料已更新，可撤销。已有作品保留原快照，需主动预览更新后应用。');};
  useEffect(()=>{const handler=(e:KeyboardEvent)=>{if(modal==='spatial'||modal==='color-specimen'||home)return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!['INPUT','TEXTAREA'].includes((e.target as HTMLElement)?.tagName)){e.preventDefault();if(e.shiftKey)redo();else undo();}if((e.ctrlKey||e.metaKey)&&e.key==='s'){e.preventDefault();void services.flush().then(()=>showNotice('当前项目已保存在本机。')).catch(e=>showNotice(e.message));}};window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler);});
  const putArt=(next:ArtworkDocument,label:string)=>{next.updatedAt=new Date().toISOString();if(session){recordSelection();setSession({...session,source:next});}else services.document.transact(label,p=>{const i=p.artworks.findIndex(a=>a.id===next.id);if(i<0)throw new Error('目标作品已关闭。');p.artworks[i]=next;});};
  const updateArt=(label:string,mutate:(a:ArtworkDocument)=>void,reflow=true)=>{if(!art)return;try{const next=clone(art);mutate(next);if(reflow){const proposal=solveLayout(next);if(proposal.conflicts.length){setConflict({art:next,messages:proposal.conflicts.map(c=>c.message)});return;}putArt(applyLayoutProposal(next,proposal),label);}else putArt(next,label);setConflict(undefined);}catch(e){showNotice((e as Error).message);}};
  const applySession=()=>{if(!session||!art)return;if(draft.messages.length){showNotice(draft.messages.join(' '));return;}services.document.transact('应用行程选择',p=>{const i=p.artworks.findIndex(a=>a.id===session.targetId);p.artworks[i]=clone(art);});setSession(undefined);selectionPast.current=[];selectionFuture.current=[];showNotice('当前行程已应用到这件作品。');};
  const cancelSession=()=>{if(baseArt){setRecipe(clone(baseArt.journey.recipe));setOrder(clone(baseArt.journey.order));}setSession(undefined);selectionPast.current=[];selectionFuture.current=[];setConflict(undefined);setSelectionRevision(r=>r+1);};
  const startSession=()=>{if(!art)return;setRecipe(clone(art.journey.recipe));setOrder(clone(art.journey.order));setSession({targetId:art.id,source:clone(art)});selectionPast.current=[];selectionFuture.current=[];setSelectionRevision(r=>r+1);setLeftOpen(true);};
  const create=()=>{const selection=evaluateSelection(project.library,recipe);if(!selection.counts.photos&&!selection.counts.visits){setPlace({});return;}try{const templateId=recommendTemplate(selection.counts.photos,selection.counts.visits,selection.counts.places),title=liveJourney.resolvedVisits[0]?.name??'我的旅行';let next=createArtwork(liveJourney,title,{templateId});next=refreshArtworkJourney(project,next,recipe,order);next.artboard={...next.artboard,...templateSize(templateId),physicalWidthMm:150,physicalHeightMm:150*getTemplate(templateId).ratio[1]/getTemplate(templateId).ratio[0]};const valid=next.journey.resolvedVisits.flatMap(v=>v.coordinate&&v.status==='confirmed'?[v.coordinate]:[]);next.visibility.map=valid.length>0;next.canonicalCamera=clone(workspace.atlasCamera);if(valid.length){const bounds=minimalBounds(valid);if(bounds){const [[west,south],[east,north]]=bounds;next.canonicalCamera.center=[((west+east)/2+540)%360-180,(south+north)/2];const span=Math.max(east-west,(north-south)*1.5,.008);next.canonicalCamera.zoom=Math.max(2,Math.min(14,Math.log2(360/span)-1.5));}}next.embeddedStyle=getDesignManifest('style',next.styleId,next.styleVersion);next.embeddedTemplate=getDesignManifest('template',next.templateId,next.templateVersion);next=applyLayoutProposal(next,solveLayout(next));services.document.transact('创作旅行作品',p=>p.artworks.push(next));ui.setWorkspace({activeArtworkId:next.id,mode:'artwork',canvasViewport:{zoom:1,x:0,y:0}});setSession(undefined);setSelectedId(undefined);selectionPast.current=[];showRight();}catch(e){showNotice((e as Error).message);}};
  const openArtwork=(id:string)=>{if(session)cancelSession();const a=project.artworks.find(a=>a.id===id);if(!a)return;ui.setWorkspace({activeArtworkId:id,mode:'artwork'});setRecipe(clone(a.journey.recipe));setOrder(clone(a.journey.order));setSelectedId(undefined);setConflict(undefined);selectionPast.current=[];};
  const importFiles=async(files:FileList|File[],target?:Scene)=>{
    if(importHandle.current||!files.length)return;
    if(files.length>50){showNotice('每批最多导入 50 张照片，请分批选择。');return;}const projectId=project.id;setPhase('读取本地照片');try{const task=services.scheduler.submit({key:`import:${projectId}`,label:'本地照片导入',target:{projectId,inputHash:Array.from(files).map(f=>`${f.name}:${f.size}:${f.lastModified}`).join('|')},timeoutMs:240_000,run:async ctx=>{const all=[];for(let i=0;i<files.length;i++){const stage=`处理照片 ${i+1} / ${files.length}`;ctx.onStage?.(stage);setPhase(stage);try{all.push({ok:true as const,result:await services.importPhoto(files[i],services.storage.assets,ctx.signal)});}catch(e){if(ctx.signal.aborted)throw e;all.push({ok:false as const,name:files[i].name,error:(e as Error).message});}}return all;}});importHandle.current=task;const results=await task.promise;if(services.document.document.id!==projectId)return;let added=0,duplicate=0,firstAdded:string|undefined;let nextRecipe=clone(recipe);services.document.transact('导入本地照片',p=>{for(const item of results){if(!item.ok)continue;const r=item.result;if(p.library.photos.some(x=>x.id===r.photo.id)){duplicate++;continue;}const photo=clone(r.photo);firstAdded??=photo.id;for(const asset of r.assets)if(!p.assets.some(a=>a.id===asset.id))p.assets.push(asset);let placeId:string|undefined;if(r.coordinate){const known=p.library.places.find(pl=>pl.coordinate&&Math.abs(pl.coordinate[0]-r.coordinate![0])<.00002&&Math.abs(pl.coordinate[1]-r.coordinate![1])<.00002);placeId=known?.id??newId('place');if(!known)p.library.places.push({id:placeId,name:`${r.coordinate[1].toFixed(4)}, ${r.coordinate[0].toFixed(4)}`,coordinate:r.coordinate,originalCoordinate:r.coordinate,crs:'WGS84',source:'photo-gps',precision:'exact',status:'confirmed'});}const visitId=newId('visit');photo.placeId=placeId;photo.visitId=visitId;p.library.photos.push(photo);p.library.visits.push({id:visitId,placeId,photoIds:[photo.id],time:clone(photo.time),stableIndex:p.library.visits.length,createdAt:new Date().toISOString()});nextRecipe=toggleSelection(nextRecipe,{kind:'photo',id:photo.id},true);added++;}});changeRecipe(nextRecipe);const failed=results.filter(r=>!r.ok);showNotice(`已导入 ${added} 张${duplicate?`，跳过 ${duplicate} 张重复照片`:''}${failed.length?`。${failed.map(r=>!r.ok?`${r.name}：${r.error}`:'').join('；')}`:'。原图保存在本机。'}`);const coords=services.document.document.library.places.flatMap(p=>p.coordinate?[p.coordinate]:[]);if(coords.length&&!home)atlas.current?.fitCoordinates(coords);setLeftOpen(true);
      const first=firstAdded??results.find(r=>r.ok)?.result.photo.id;
      if(first&&target){
        lastPhoto.current=first;
        openSpatial({initialScene:target,initialPhoto:first});
      }}catch(e){showNotice((e as Error).message);}finally{setPhase('');importHandle.current=undefined;if(fileInput.current)fileInput.current.value='';}};
  const stopSample=()=>{
    sampleTask.current?.abort();
    sampleTask.current=undefined;
    setLoadingSample(false);
    setSample(undefined);
  };
  useEffect(()=>()=>sampleTask.current?.abort(),[]);
  const openSpatial=(options:typeof entry={})=>{
    stopSample();chosen.current=undefined;setEntry(options);setModal('spatial');
  };
  const demo=async(panel?:'rebuild')=>{
    if(phase||sampleTask.current)return;
    const task=new AbortController();
    sampleTask.current=task;
    setLoadingSample(true);
    const initialScene=panel?'space':scene;
    try{
      const example=await sampleServices(services,task.signal);
      if(task.signal.aborted)return;
      setEntry({initialScene,initialPanel:panel});setSample(example);setNotice('');setModal('spatial');
    }catch(error){
      if(!task.signal.aborted){showNotice((error as Error).message);stopSample();}
    }finally{if(sampleTask.current===task)setLoadingSample(false);}
  };
  const goMap=()=>{stopSample();setHome(false);ui.setWorkspace({mode:'atlas'});};
  const resume=()=>openSpatial({initialScene:chosen.current??lastStyle.current,initialPhoto:lastPhoto.current});
  const confirmPlace=(value:PlaceInput)=>{
    try {
      const photoId=place?.photoId,photo=project.library.photos.find(item=>item.id===photoId);
      const visitId=place?.visitId??photo?.visitId,existingVisit=project.library.visits.find(visit=>visit.id===visitId);
      // Compare the visible form with its initial values. A location-only change must
      // retain offset, subseconds, raw EXIF and any independently corrected visit time.
      const timeWasEdited=value.date!==(place?.initial?.date??'')||value.time!==(place?.initial?.time??'');
      const clock=value.time?(value.time.length===5?`${value.time}:00`:value.time):'';
      const time=parseTimeEvidence(value.date?`${value.date}${clock?`T${clock}`:''}`:undefined,undefined,'user');
      let newVisitId='';
      services.document.transact(existingVisit?'修改到访记录':'添加确认地点',draft=>{
        let location=draft.library.places.find(item=>item.id===existingVisit?.placeId);
        if(location){
          location.history=[...(location.history??[]),{at:new Date().toISOString(),coordinate:location.coordinate,name:location.name,source:location.source}];
          Object.assign(location,{name:value.name,coordinate:value.coordinate,source:value.source,sourceId:value.sourceId,precision:value.precision,status:'confirmed'});
        }else{
          location=draft.library.places.find(item=>item.name===value.name&&item.coordinate?.every((number,index)=>Math.abs(number-value.coordinate[index])<.000001));
          if(!location){location={id:newId('place'),name:value.name,coordinate:value.coordinate,originalCoordinate:value.coordinate,crs:'WGS84',source:value.source,sourceId:value.sourceId,precision:value.precision,status:'confirmed',originalInput:value.originalInput,resolvedAt:new Date().toISOString()};draft.library.places.push(location);}
        }
        const visit=draft.library.visits.find(item=>item.id===visitId);
        if(visit){
          visit.placeId=location.id;
          for(const id of visit.photoIds){const member=draft.library.photos.find(item=>item.id===id);if(member)member.placeId=location.id;}
          newVisitId=visit.id;
          if(timeWasEdited)draft.library=applyVisitCommand(draft.library,{kind:'time',visitId:visit.id,time}).library;
        }else{
          newVisitId=newId('visit');draft.library.visits.push({id:newVisitId,placeId:location.id,photoIds:[],time,stableIndex:Math.max(-1,...draft.library.visits.map(item=>item.stableIndex))+1,createdAt:new Date().toISOString()});
        }
      });
      if(!photoId&&!existingVisit)changeRecipe(toggleSelection(recipe,{kind:'explicit-visit',id:newVisitId},true));
      setLeftOpen(true);setPlace(undefined);ui.setWorkspace({atlasCamera:{...workspace.atlasCamera,center:value.coordinate,zoom:Math.max(13,workspace.atlasCamera.zoom)}});
      showNotice(existingVisit?'到访资料已更新；已有作品保持冻结，需主动刷新。':'已加入行程。');
    }catch(error){showNotice((error as Error).message);}
  };
  const editVisit=(id:string)=>{const v=project.library.visits.find(v=>v.id===id),p=project.library.places.find(p=>p.id===v?.placeId);setPlace({visitId:id,initial:{name:p?.name??v?.label??'',coordinate:p?.coordinate,date:v?.time.value?.slice(0,10)??'',time:v?.time.value?.includes('T')?v.time.value.slice(11,16):'',source:p?.source??'user',precision:p?.precision??'exact'}});};
  const locatePhoto=(id:string)=>{const p=project.library.photos.find(p=>p.id===id),place=project.library.places.find(pl=>pl.id===p?.placeId);setPlace({photoId:id,initial:{name:place?.name??'',coordinate:place?.coordinate,date:p?.time.value?.slice(0,10)??'',time:p?.time.value?.includes('T')?p.time.value.slice(11,16):''}});};
  const onMapSelect=(e:MapSelectEvent)=>{if(e.kind==='cluster'&&e.photoIds?.length){setPhotoGroup(e.photoIds);return;}if(e.kind==='photo'&&e.photoIds?.[0])locatePhoto(e.photoIds[0]);else if(e.kind==='visit'&&e.visitId)editVisit(e.visitId);else if(e.kind==='coordinate')setPlace({initial:{coordinate:e.coordinate}});};
  const focusVisit=(id:string)=>{const v=displayJourney.resolvedVisits.find(v=>v.id===id);if(v?.coordinate){ui.setWorkspace({atlasCamera:{...workspace.atlasCamera,center:v.coordinate,zoom:Math.max(workspace.atlasCamera.zoom,13)}});if(workspace.mode==='artwork')showNotice('地点已在旅行地图中定位；作品取景保持不变。');}};
  const changeVisibility=(key:keyof ElementVisibility,value:boolean)=>updateArt(`切换${key}`,a=>{a.visibility[key]=value;});
  const transformNodes=(transforms:Record<string,Transform>)=>updateArt('调整作品元素',a=>{a.layout.mode='assisted';for(const[id,t]of Object.entries(transforms)){const n=a.nodes.find(n=>n.id===id);if(!n)continue;const resized=n.transform.width!==t.width||n.transform.height!==t.height;n.transform=t;n.constraint.position='pinned';if(resized)n.constraint.size='fixed';}});
  const updateNode=(patch:Partial<SceneNode>)=>updateArt('调整对象属性',a=>{const n=a.nodes.find(n=>n.id===selectedId);if(n)Object.assign(n,patch);if(patch.transform)a.layout.mode='assisted';},!patch.photoEdit&&!patch.crop);
  const resetLayout=(all=true)=>updateArt(all?'全部恢复自动':'元素恢复自动',a=>{for(const n of a.nodes)if(all||n.id===selectedId)n.constraint={position:'auto',size:'auto',crop:'auto'};if(all)a.layout.mode='auto';});
  const applyTemplate=(id:string)=>updateArt('更换版式',a=>{a.templateId=id;const t=getTemplate(id),size=templateSize(id);a.artboard={...a.artboard,...size,physicalWidthMm:150,physicalHeightMm:150*t.ratio[1]/t.ratio[0]};a.templateVersion=t.version;a.embeddedTemplate=getDesignManifest('template',id,t.version);});
  const openProject=async(next:ProjectDocument)=>{try{
    await services.flush();services.restoreDesigns(next);const savedWorkspace=await services.storage.projects.loadWorkspace(next.id);
    const nextWorkspace = {...restoreWorkspace(next,savedWorkspace),reducedEffects:workspace.reducedEffects};
    stopSample();lastPhoto.current=undefined;lastStyle.current=undefined;setHome(!next.library.visits.length&&!next.library.photos.length&&!next.artworks.length);services.document.replace(next);ui.setWorkspace(nextWorkspace);const active=next.artworks.find(item=>item.id===nextWorkspace.activeArtworkId);
    // A restored project must not inherit collapsed panels from the empty welcome screen.
    setLeftOpen(showJourneyByDefault(next));
    setTab('styles');
    setRightOpen(!isSmall());
    setRecipe(clone(active?.journey.recipe??emptyJourney().recipe));setOrder(clone(active?.journey.order??{mode:'manual',timeBasis:'recorded-local'}));setSession(undefined);setModal(undefined);setSelectedId(undefined);setConflict(undefined);selectionPast.current=[];selectionFuture.current=[];
  }catch(error){showNotice((error as Error).message);}};
  const handleExtension=(data:unknown)=>{try{
    const e=services.extensions.register(data);services.extensions.activate(e.manifest.id,e.manifest.version);
    if(e.manifest.kind==='map-provider'&&art){const source=mapSourceFromManifest(e.manifest);updateArt('切换作品地图来源',a=>{a.mapSource=source as unknown as Record<string,unknown>;},false);}
    else if(e.manifest.kind==='style'||e.manifest.kind==='template'){
      installDesignManifest(data);
      if(art&&e.manifest.kind==='style')updateArt('应用已验证的风格扩展',a=>{const style=getStyle(e.manifest.id,undefined,e.manifest.version);a.styleId=style.id;a.styleVersion=style.version;a.paletteId=style.palettes[0].id;a.embeddedStyle=getDesignManifest('style',style.id,style.version);});
      if(art&&e.manifest.kind==='template')updateArt('应用已验证的模板扩展',a=>{const template=getTemplate(e.manifest.id,e.manifest.version);a.templateId=template.id;a.templateVersion=template.version;a.embeddedTemplate=getDesignManifest('template',template.id,template.version);a.artboard={...a.artboard,...templateSize(template.id,template.version),physicalWidthMm:150,physicalHeightMm:150*template.ratio[1]/template.ratio[0]};});
    }
    if(art)services.extensions.retain(e.manifest.id,e.manifest.version,art.id);showNotice(`扩展「${e.manifest.name}」已载入${art?'并应用到当前作品':''}。`);
  }catch(e){showNotice((e as Error).message);}};
  const pending=project.library.photos.filter(p=>!p.placeId).length;
  return <WorkspaceShell mode={workspace.mode} effects={workspace.reducedEffects}>
    <div className="workspace-dropzone" onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();setDragOver(true);}}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setDragOver(false);}} onDrop={e=>{e.preventDefault();setDragOver(false);if(e.dataTransfer.files.length&&!modal&&!loadingSample)void importFiles(e.dataTransfer.files,home?chosen.current??'space':undefined);}}>
      <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" multiple hidden onChange={e=>{
        const target=dropTarget.current;dropTarget.current=undefined;
        if(e.target.files?.length)void importFiles(Array.from(e.target.files),target);
        e.target.value='';
      }} data-testid="photo-input"/>
      {home?<StudioHome photos={project.library.photos.length} busy={!!phase||loadingSample} covered={!!modal} artwork={!!art}
        onOpen={tool=>{stopSample();if(tool==='spatial')resume();else setModal(tool);}}
        onAtlas={goMap} onArtwork={()=>{stopSample();setHome(false);ui.setWorkspace({mode:'artwork'});}}
        auto={auto} scene={scene} onScene={setStyle} onContinue={resume}
        onUpload={()=>{dropTarget.current=chosen.current??'space';fileInput.current?.click();}} onDemo={()=>void demo()}/>:<>
      {workspace.mode==='atlas'?<Atlas camera={workspace.atlasCamera} onCamera={atlasCamera=>ui.setWorkspace({atlasCamera})} journey={liveJourney} library={project.library} onSelect={onMapSelect} onController={c=>{atlas.current=c;}}/>:art?<ArtworkCanvas artwork={art} selectedId={selectedId} onSelect={id=>{setSelectedId(id);if(id){setTab('object');showRight();}}} onTransform={transformNodes} zoom={workspace.canvasViewport.zoom} pan={{x:workspace.canvasViewport.x,y:workspace.canvasViewport.y}} onPan={pan=>ui.setWorkspace({canvasViewport:{...workspace.canvasViewport,...pan}})} onZoom={zoom=>ui.setWorkspace({canvasViewport:{...workspace.canvasViewport,zoom}})} snap={snap}/>:<div className="empty-workspace"><h2>选择一段旅程，开始创作</h2><Button variant="primary" onClick={()=>ui.setWorkspace({mode:'atlas'})}>回到旅行地图</Button></div>}
      <Surface as="header" level="light" className="topbar"><button className="brand" aria-label="回到首页" title="回到首页" onClick={()=>{dropTarget.current=undefined;setHome(true);}}><StudioLogo/></button><ProjectActions name={project.name} saved={ui.saveState==='saved'?'已保存在本机':ui.saveState==='saving'?'正在保存…':'保存失败'} onProject={()=>setModal('project')} onUndo={undo} onRedo={redo} canUndo={services.document.canUndo||selectionPast.current.length>0} canRedo={services.document.canRedo||selectionFuture.current.length>0} onDiagnostics={()=>setModal('diagnostics')}/><Segmented label="工作状态" value={workspace.mode} onChange={mode=>{if(mode==='artwork'&&!art){create();return;}ui.setWorkspace({mode});}} options={[{value:'atlas',label:<><Map size={15}/>旅行地图</>},{value:'artwork',label:<><Sparkles size={15}/>作品创作</>}]}/><div className="top-actions"><SpatialButton open={resume}/><Button className="import-button" aria-label="添加照片" icon={<ImagePlus size={16}/>} onClick={()=>fileInput.current?.click()}>添加照片</Button><IconButton label="偏好设置" onClick={()=>setModal('settings')}><Settings2 size={18}/></IconButton><Button variant="primary" icon={<Download size={16}/>} onClick={()=>setModal('export')} disabled={!art||draft.messages.length>0||!!conflict}>导出</Button></div></Surface>
      <div className="panel-toggles"><IconButton label="显示或隐藏行程" className={leftOpen?'selected':''} onClick={toggleLeft}><ListFilter size={18}/></IconButton>{workspace.mode==='artwork'&&<IconButton label="显示或隐藏属性" className={rightOpen?'selected':''} onClick={toggleRight}><SlidersHorizontal size={18}/></IconButton>}<span className="compact-tools"><IconButton label="撤销" onClick={undo} disabled={!services.document.canUndo&&!selectionPast.current.length}><Undo2 size={17}/></IconButton><IconButton label="重做" onClick={redo} disabled={!services.document.canRedo&&!selectionFuture.current.length}><Redo2 size={17}/></IconButton><IconButton label="偏好设置" onClick={()=>setModal('settings')}><Settings2 size={17}/></IconButton></span></div>
      {leftOpen&&(workspace.mode==='atlas'||session)?<JourneyPanel project={project} journey={liveJourney} recipe={recipe} onRecipe={changeRecipe} order={order} onOrder={changeOrder} center={workspace.atlasCamera.center} onFocus={focusVisit} onEdit={editVisit} onLocate={locatePhoto} onCreate={create} onAddPlace={()=>setPlace({})} onManageVisits={()=>setModal('visits')} session={!!session} onApply={applySession} onCancel={cancelSession}/>:leftOpen&&art?<Panel title="这段旅程" eyebrow="THE PLACES WE KEEP" className="journey-panel"><div className="artwork-journey-summary"><strong>{art.journey.selectedVisitIds.length}<small>次到访</small></strong><strong>{art.frozenPhotoBindings.length}<small>张照片</small></strong></div><ol className="frozen-journey">{[...art.journey.order.orderedVisitIds,...art.journey.order.unresolvedVisitIds].map((id,i)=>{const v=art.journey.resolvedVisits.find(v=>v.id===id);return v?<li key={id}><span>{i+1}</span><div><strong>{v.name}</strong><small>{v.time.value??'时间未记录'}</small></div></li>:null;})}</ol><p className="help-text">作品保存独立的行程与资料快照。地图浏览和资料库变化不会改动它。</p><Button icon={<ListFilter size={15}/>} onClick={startSession}>重新选取与排序</Button>{!!art.journey.sourceLibraryHash&&art.journey.sourceLibraryHash!==sourceLibraryHash&&<Button variant="quiet" onClick={()=>{startSession();showNotice('已打开更新预览。确认后应用，也可取消。');}}>按保存规则预览更新</Button>}<ImportStrip photos={project.library.photos.length} pending={pending} phase={phase} onAdd={()=>fileInput.current?.click()} onLocate={()=>{const p=project.library.photos.find(p=>!p.placeId);if(p)locatePhoto(p.id);}} onCancel={()=>importHandle.current?.cancel()}/></Panel>:null}
      {workspace.mode==='atlas'&&!project.library.photos.length&&!project.library.visits.length&&<Surface className="welcome-card"><span className="eyebrow">TRAVEL MAP</span><h1>去过的地方，<br/>值得好好收藏。</h1><p>按拍摄地点整理照片，串联旅行路线。<br/>没有定位信息，也可以手动添加地点。</p><div><Button variant="primary" icon={<ImagePlus size={17}/>} onClick={()=>fileInput.current?.click()}>从照片开始</Button><Button icon={<MapPin size={16}/>} onClick={()=>setPlace({})}>添加地点</Button></div><small><span className="status-dot"/>照片保留在本机 · 首次建模下载约 27 MB</small><button className="sample-launch" onClick={()=>openSpatial()}><Orbit size={16}/>预览 3D 浮岛 <ArrowRight size={14}/></button></Surface>}
      {workspace.mode==='artwork'&&art&&rightOpen&&<Panel title={tabDefinitions.find(t=>t.id===tab)?.name??'作品'} eyebrow="MAKE IT YOURS" className="editor-panel" onClose={()=>setRightOpen(false)}><div className="editor-tabs">{tabDefinitions.map(t=><IconButton key={t.id} label={t.name} className={tab===t.id?'selected':''} onClick={()=>setTab(t.id)}><t.icon size={17}/></IconButton>)}</div>
        {tab==='elements'&&<ElementPanel art={art} onVisibility={changeVisibility} onSelect={id=>{setSelectedId(id);setTab('object');}} onNodeVisibility={(id,value)=>updateArt('切换元素显隐',a=>{const n=a.nodes.find(n=>n.id===id);if(n){n.visible=value;n.userOverrides={...n.userOverrides,visible:value};}})}/>}
        {tab==='templates'&&<TemplateLibrary art={art} onChange={applyTemplate}/>}
        {tab==='styles'&&<StyleLibrary art={art} onChange={id=>updateArt('更换艺术风格',a=>{const s=getStyle(id);a.styleId=id;a.styleVersion=s.version;a.paletteId=s.palettes[0].id;a.embeddedStyle=getDesignManifest('style',s.id,s.version);})} onPalette={id=>updateArt('切换配色',a=>{a.paletteId=id;})}/>}
        {tab==='layout'&&<LayoutAssistant art={art} snap={snap} onSnap={setSnap} onChange={patch=>updateArt('调整排版',a=>{a.layout={...a.layout,...patch};})} onReflow={()=>updateArt('整理未锁定元素',a=>{if(a.layout.mode==='free')a.layout.mode='assisted';})} onReset={()=>resetLayout()}/>}
        {tab==='object'&&<ObjectInspector art={art} node={selectedNode} onUpdate={updateNode} onReset={()=>resetLayout(false)} onFrame={()=>setFrameCamera(clone(art.canonicalCamera))} onAI={()=>setModal('ai')} onSwap={id=>updateArt('交换照片素材',a=>{const first=a.nodes.find(n=>n.id===selectedId),second=a.nodes.find(n=>n.id===id);if(!first||!second)return;const props={assetId:first.assetId,photoId:first.photoId,photoEdit:first.photoEdit,crop:first.crop};Object.assign(first,{assetId:second.assetId,photoId:second.photoId,photoEdit:second.photoEdit,crop:second.crop});Object.assign(second,props);},false)}/>}
        {tab==='text'&&<div className="metadata-editor"><TextEditor label="作品标题" value={art.metadata.title} onChange={title=>updateArt('修改标题',a=>{a.metadata.title=title;a.name=title;})}/><Field label="旅行日期"><input type="date" value={art.metadata.date} onChange={e=>updateArt('修改旅行日期',a=>{a.metadata.date=e.target.value;})}/></Field><TextEditor label="给这段旅程的一句话" multiline value={art.metadata.message} onChange={message=>updateArt('修改寄语',a=>{a.metadata.message=message;})}/><p className="help-text">日期留空不会使用今天。寄语仅属于这件作品，不改动原始照片。</p></div>}
        {tab==='route'&&<RouteSettings art={art} onVisibility={changeVisibility} onKind={kind=>updateArt('更换路线表达',a=>{a.journey.route=buildRoute(a.journey.resolvedVisits,a.journey.order,kind);},false)}/>}
      </Panel>}
      <Toolbar className="bottom-toolbar"><Button variant="quiet" aria-label="色彩标本" icon={<Palette size={16}/>} onClick={()=>setModal('color-specimen')}>色彩标本</Button><Button variant="quiet" aria-label="地图相纸" icon={<ImagePlus size={16}/>} onClick={()=>setModal('photo-print')}>地图相纸</Button><IconButton label="项目与作品" onClick={()=>setModal('project')}><FolderOpen size={18}/></IconButton><span className="toolbar-divider"/>{workspace.mode==='atlas'?<><Button variant="quiet" icon={<MapPin size={16}/>} onClick={()=>setPlace({})}>添加地点</Button><Button variant="quiet" icon={<ListFilter size={16}/>} onClick={toggleLeft}>选取与连线</Button><Button variant="primary" icon={<Sparkles size={16}/>} onClick={create}>开始创作</Button></>:<><Button variant="quiet" icon={<LayoutTemplate size={16}/>} onClick={()=>{setTab('templates');showRight();}}>版式</Button><Button variant="quiet" icon={<Palette size={16}/>} onClick={()=>{setTab('styles');showRight();}}>风格</Button><Button variant="quiet" icon={<SlidersHorizontal size={16}/>} onClick={()=>{setTab('layout');showRight();}}>排版</Button><span className="toolbar-divider"/><IconButton label="缩小画布" onClick={()=>ui.setWorkspace({canvasViewport:{...workspace.canvasViewport,zoom:Math.max(.4,workspace.canvasViewport.zoom-.1)}})}><Minus size={15}/></IconButton><button className="zoom-value" onClick={()=>ui.setWorkspace({canvasViewport:{zoom:1,x:0,y:0}})}>{Math.round(workspace.canvasViewport.zoom*100)}%</button><IconButton label="放大画布" onClick={()=>ui.setWorkspace({canvasViewport:{...workspace.canvasViewport,zoom:Math.min(2.5,workspace.canvasViewport.zoom+.1)}})}><Plus size={15}/></IconButton></>}</Toolbar>
      {project.artworks.length>0&&<div className="artwork-shelf"><span>作品集</span>{project.artworks.map((a,i)=><button key={a.id} className={a.id===workspace.activeArtworkId?'active':''} onClick={()=>openArtwork(a.id)} title={a.metadata.title}><span style={{background:resolveStyle(a).palette.paper,color:resolveStyle(a).palette.ink}}>{String(i+1).padStart(2,'0')}</span>{a.metadata.title.slice(0,12)}</button>)}{art&&<IconButton label="复制当前作品" onClick={()=>{const next=services.snapshots.rebindCopiedMapSnapshot(art,{...clone(art),id:newId('artwork'),name:art.name+' · 副本'});services.document.transact('复制作品',p=>p.artworks.push(next));ui.setWorkspace({activeArtworkId:next.id});}}><Copy size={15}/></IconButton>}</div>}
      </>}
      {loadingSample&&<div className="global-task"><TaskFeedback stage="打开雪山木屋示例" onCancel={stopSample}/></div>}
      {phase&&<div className="global-task"><TaskFeedback stage={phase} onCancel={()=>importHandle.current?.cancel()}/></div>}
      {modal!=='color-specimen'&&(notice||ui.saveError)&&<div className="toast" role="status">{ui.saveError??notice}<IconButton label="关闭提示" onClick={()=>setNotice('')}><X size={15}/></IconButton></div>}
      {!home&&(conflict||draft.messages.length>0)&&<Surface className="conflict-panel"><h3>当前排版无法同时满足这些要求</h3><p>{(conflict?.messages??draft.messages).join(' ')}</p><small>上一版有效作品已保留。</small><div>{conflict&&<><Button onClick={()=>setConflict(undefined)}>取消更改</Button><Button variant="primary" onClick={()=>{const next=clone(conflict.art);for(const n of next.nodes)n.constraint={position:'auto',size:'auto',crop:n.constraint.crop};next.layout.mode='auto';const proposed=solveLayout(next);if(proposed.conflicts.length){showNotice(proposed.conflicts.map(c=>c.message).join(' '));return;}putArt(applyLayoutProposal(next,proposed),'释放布局锁定并应用');setConflict(undefined);}}>释放位置与尺寸锁定后应用</Button></>}</div></Surface>}
      {isDragOver&&<div className="drop-overlay"><ImagePlus size={44}/><h2>把旅途放进来</h2><p>松开导入 JPEG / PNG / WebP · 原图仅保存在本机</p></div>}
    </div>
    {photoGroup&&<PhotoGroupDialog photoIds={photoGroup} selectedPhotoIds={liveJourney.selectedPhotoIds} onToggle={(id,checked)=>changeRecipe(toggleSelection(recipe,{kind:'photo',id},checked))} onLocate={id=>{setPhotoGroup(undefined);locatePhoto(id);}} onClose={()=>setPhotoGroup(undefined)}/>}
    {place&&<PlaceDetail photoId={place.photoId} initial={place.initial} title={place.photoId?'为照片确认地点':place.visitId?'编辑到访与时间':'添加一站'} onClose={()=>setPlace(undefined)} onConfirm={confirmPlace}/>}
    {modal==='project'&&<ProjectDialog art={art} onClose={()=>setModal(undefined)} onOpen={openProject} onNew={()=>openProject(createEmptyProject(`旅行项目 ${project.artworks.length+1}`))}/>}
    {modal==='settings'&&<SettingsDialog auto={auto} onAuto={value=>{setAuto(value);saveRotation(value);}} onDiagnostics={()=>setModal('diagnostics')}
      onRebuild={()=>{if(project.library.photos.length)openSpatial({initialPanel:'rebuild',initialPhoto:lastPhoto.current});else{setModal(undefined);void demo('rebuild');}}} onClose={()=>setModal(undefined)} onExtension={handleExtension}/>}
    {modal==='diagnostics'&&<Diagnostics onClose={()=>setModal(undefined)}/>}
    {modal==='visits'&&<VisitManager project={project} recipe={recipe} order={liveJourney.order} onClose={()=>setModal(undefined)} onApply={manageVisits}/>}
    {modal==='export'&&art&&<ExportDialog art={art} getSnapshot={()=>{if(draft.messages.length||conflict)throw new Error('请先解决当前排版冲突。');if(session)applySession();return services.document.document;}} onClose={()=>setModal(undefined)}/>}
    {modal==='ai'&&art&&selectedNode?.kind==='photo'&&<AIConsentDialog art={art} node={selectedNode} onClose={()=>setModal(undefined)} onResult={async(result,prompt)=>{
      const target=art.id,nodeId=selectedNode.id,targetProject=project.id,sourceId=result.inputHash;
      const signature=(a:ArtworkDocument,n:SceneNode)=>JSON.stringify([a.id,n.id,n.assetId,n.photoEdit,n.crop,a.styleId,a.styleVersion,a.layout.layoutRevision,a.journey.selectionRevision]);
      const expected=signature(art,selectedNode);
      const asset=await services.storage.assets.putAsset(result.blob,{kind:'derived',sourceAssetId:sourceId,name:'AI 艺术衍生图',derivation:{kind:'ai-stylize',providerId:result.providerId,model:result.model,inputHash:sourceId,prompt,generatedAt:result.generatedAt,consentPurpose:'stylize'}});
      if(services.document.document.id!==targetProject)return;
      let applied=false;services.document.transact('保存 AI 衍生图',p=>{if(!p.assets.some(a=>a.id===asset.id))p.assets.push(asset);const a=p.artworks.find(a=>a.id===target),n=a?.nodes.find(n=>n.id===nodeId);if(a)a.derivedAssetIds=[...new Set([...(a.derivedAssetIds??[]),asset.id])];if(a&&n&&signature(a,n)===expected){n.photoEdit={mode:'ai',exposure:0,contrast:1,saturation:1,intensity:1,crop:n.crop??{x:.5,y:.5,zoom:1,rotation:0},...n.photoEdit,derivedAssetId:asset.id};n.photoEdit.mode='ai';applied=true;}});
      showNotice(applied?'AI 衍生图已独立保存，原图保持不变。':'作品在生成期间已变化。结果保留在照片的衍生版本中，可自行选用。');
    }}/>}
    {modal==='spatial'&&<ServicesContext.Provider value={sample??services}><Suspense fallback={<Modal title="空间相册" onClose={()=>{stopSample();setModal(undefined);}}><p role="status">正在打开空间相册…</p></Modal>}><SpatialGallery onViewing={sample?undefined:rememberView} key={sample?'sample':'project'} {...entry} onClose={()=>{stopSample();setModal(undefined);}} onImport={(files,style)=>importFiles(files,sample?style:undefined)} phase={phase} notice={notice} onMap={id=>{
      stopSample();setHome(false);
      const placeId=project.library.visits.find(v=>v.id===id)?.placeId;
      const center=project.library.places.find(p=>p.id===placeId)?.coordinate;
      setModal(undefined);
      if(isSmall())setLeftOpen(false);
      ui.setWorkspace({mode:'atlas',...(center?{atlasCamera:{...workspace.atlasCamera,center,zoom:Math.max(workspace.atlasCamera.zoom,13)}}:{})});
    }}/></Suspense></ServicesContext.Provider>}
    {modal==='color-specimen'&&<Suspense fallback={<Modal title="色彩标本" onClose={()=>setModal(undefined)}><p role="status">正在打开编辑器…</p></Modal>}><ColorSpecimen importNotice={ui.saveError??notice} onClose={()=>setModal(undefined)} onImport={()=>{dropTarget.current=undefined;fileInput.current?.click();}}/></Suspense>}
    {modal==='photo-print'&&<Suspense fallback={<Modal title="地图相纸" onClose={()=>setModal(undefined)}><p role="status">正在打开相纸编辑器…</p></Modal>}><PhotoPrint onClose={()=>setModal(undefined)} onImport={()=>{dropTarget.current=undefined;fileInput.current?.click();}}/></Suspense>}
    {frameCamera&&art&&<Modal title="调整作品地图取景" wide onClose={()=>setFrameCamera(undefined)}><MapFrameEditor art={art} camera={frameCamera} onCamera={setFrameCamera} library={project.library}/><div className="two-columns"><Field label="地形夸张倍率"><input type="number" min=".5" max="3" step=".1" value={frameCamera.exaggeration} onChange={e=>setFrameCamera({...frameCamera,exaggeration:Number(e.target.value)})}/></Field><Field label="地形来源"><select value={frameCamera.terrainProvider} onChange={e=>setFrameCamera({...frameCamera,terrainProvider:e.target.value as CameraSpec['terrainProvider']})}><option value="mapterhorn">Mapterhorn · Terrarium</option><option value="aws">AWS Terrain · Terrarium</option></select></Field></div><p className="help-text">在地图上拖动、缩放；按住右键旋转。完成时仅保存这件作品的取景，旅行地图视角保持独立。</p><div className="modal-actions"><Button onClick={()=>setFrameCamera(undefined)}>取消取景</Button><Button variant="primary" onClick={()=>{updateArt('保存作品地图取景',a=>{a.canonicalCamera=clone(frameCamera);},false);setFrameCamera(undefined);}}>应用取景</Button></div></Modal>}
  </WorkspaceShell>;
}
