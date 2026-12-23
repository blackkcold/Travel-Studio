/** M01 composition root: the only place that wires concrete storage and service adapters. */
import { DocumentStore, createEmptyProject, restoreWorkspace, type WorkspaceState } from '../domain';
import { spatialCache, createMemoryStore, createBrowserStore, exportProjectPackage, importProjectPackage, persistImportedPackage, recoverLatestProject, ProjectRecoveryError } from '../storage';
import { importPhoto, processPhoto } from '../photo';
import { PhotonProvider, PROVIDER_POLICIES, requestAIImage, requestAILocation } from '../providers';
import { createMapController, renderMapFrame } from '../map';
import { TaskScheduler, ResourceLeases } from '../runtime';
import { ExtensionRegistry } from '../plugins';
import { create } from 'zustand';
import { installDesignManifest, resolveStyle, resolveTemplate } from '../design-packages';
import type { ProjectDocument } from '../domain';
import { SpatialQueue } from './spatial/queue';
import { createSnapshotPersistence } from './snapshots';

export interface UIState {
  workspace: WorkspaceState; saveState: 'saved' | 'saving' | 'error'; savedRevision: number; saveError?: string;
  setWorkspace(patch: Partial<WorkspaceState>): void;
  setSaveState(state: 'saved' | 'saving' | 'error', revision?: number, error?: string): void;
}
export async function bootstrap() {
  const storage = await createBrowserStore();
  const extensions=new ExtensionRegistry();
  function restoreDesigns(doc:ProjectDocument){for(const art of doc.artworks){for(const manifest of [art.embeddedStyle,art.embeddedTemplate]){if(!manifest)continue;installDesignManifest(manifest);const entry=extensions.register(manifest);extensions.activate(entry.manifest.id,entry.manifest.version);extensions.retain(entry.manifest.id,entry.manifest.version,art.id);}resolveStyle(art);resolveTemplate(art);}}
  // A newly saved blank project may have a later timestamp than an imported
  // archive. Keep the active ID per tab, without rewriting project metadata.
  const activeKey = 'travel-studio.active-project';
  let activeId: string | undefined;
  try { activeId = sessionStorage.getItem(activeKey) ?? undefined; } catch { /* Storage can be restricted. */ }
  const recovered=await recoverLatestProject(storage,{validate:restoreDesigns, preferredId:activeId});
  const project = recovered.project ?? createEmptyProject();
  const startupRecovery=recovered.recovery;
  const document = new DocumentStore(project);
  const rememberProject = () => {
    const id = document.document.id;
    if (id === activeId) return;
    activeId = id;
    try { sessionStorage.setItem(activeKey, id); } catch { /* Reopen by last edit time if unavailable. */ }
  };
  rememberProject();
  document.subscribe(rememberProject);
  const savedWorkspace=await storage.projects.loadWorkspace(project.id)??(startupRecovery?.sourceProjectId?await storage.projects.loadWorkspace(startupRecovery.sourceProjectId):undefined);
  const workspace = restoreWorkspace(project, savedWorkspace);
  // Empty home has no persisted project ID yet. Keep presentation settings
  // device-local even across a reload before the first file is imported.
  const materialKey='travel-studio.interface-material';
  try{
    const saved=localStorage.getItem(materialKey);
    if(saved==='light'||saved==='opaque'||saved==='standard')workspace.reducedEffects=saved;
  }catch{/* use the project preference */}
  const useUI = create<UIState>((set,get)=>({workspace,saveState:'saved',savedRevision:project.revision,
    setWorkspace(patch){
      if(patch.reducedEffects&&(!patch.projectId||patch.projectId===get().workspace.projectId)){
        try{localStorage.setItem(materialKey,patch.reducedEffects);}catch{/* store in project only */}
      }
      const next={...get().workspace,...patch};set({workspace:next});void storage.projects.saveWorkspace(next).catch(()=>undefined);},
    setSaveState(saveState,savedRevision,error){set({saveState,...(savedRevision!==undefined?{savedRevision}:{}),saveError:error});},
  }));
  let timer:ReturnType<typeof setTimeout>;let queue=Promise.resolve();
  document.subscribe(()=>{clearTimeout(timer);useUI.getState().setSaveState('saving');timer=setTimeout(()=>{const snapshot=document.document;queue=queue.then(async()=>{try{await storage.projects.saveProject(snapshot);if(document.document.revision===snapshot.revision)useUI.getState().setSaveState('saved',snapshot.revision);}catch(error){useUI.getState().setSaveState('error',undefined,error instanceof Error?error.message:'自动保存失败');}});},350);});
  const beforeUnload=(e:BeforeUnloadEvent)=>{if(useUI.getState().saveState!=='saved'){e.preventDefault();}};window.addEventListener('beforeunload',beforeUnload);
  const geo=new PhotonProvider();
  const snapshots=createSnapshotPersistence(document,storage.assets);
  const spatial=new SpatialQueue(storage.assets,spatialCache());
  spatial.sync(project.library.photos);
  document.subscribe(()=>spatial.sync(document.document.library.photos));
  const services={spatial,document,useUI,storage,geo,startupRecovery,policies:PROVIDER_POLICIES,createMapController,renderMapFrame,importPhoto,processPhoto,exportProjectPackage,importProjectPackage,persistImportedPackage,requestAIImage,requestAILocation,
    isProjectRecoveryError:(value:unknown):value is ProjectRecoveryError=>value instanceof ProjectRecoveryError,
    scheduler:new TaskScheduler(),leases:new ResourceLeases(),extensions,restoreDesigns,
    snapshots,rendering:{getAsset:storage.assets.getAsset,renderMap:renderMapFrame,processPhoto,onMapFrame:async(...args:Parameters<typeof snapshots.onMapFrame>)=>{try{await snapshots.onMapFrame(...args);}catch(error){useUI.getState().setSaveState('error',undefined,error instanceof Error?error.message:'保存地图快照失败');}}},
    async flush(){clearTimeout(timer);await queue;await storage.projects.saveProject(document.document);useUI.getState().setSaveState('saved',document.document.revision);},
  };
  return services;
}
export type AppServices = Awaited<ReturnType<typeof bootstrap>>;

/** A sample gets its own in-memory document, files and queue. Only the disposable
 * depth cache is shared. A demo never becomes a visit, undo entry or export. */
export async function sampleServices(parent:AppServices, signal:AbortSignal):Promise<AppServices>{
  const response=await fetch('./showcase/photo.webp',{signal});
  if(!response.ok)throw Error('示例图片加载失败，请重试或导入自己的照片。');
  const file=new File([await response.blob()],'雪山木屋 · 示例.webp',{type:'image/webp',lastModified:0});
  const storage=createMemoryStore();
  const {photo,assets}=await parent.importPhoto(file,storage.assets,signal);
  signal.throwIfAborted();
  const sample=createEmptyProject('雪山木屋 · 示例');
  sample.assets=assets;
  sample.library.photos.push(photo);
  const document=new DocumentStore(sample);
  const spatial=new SpatialQueue(storage.assets,spatialCache());
  spatial.sync([photo]);
  signal.addEventListener('abort',()=>{spatial.sync([]);storage.close();},{once:true});
  return {...parent,storage,document,spatial};
}
