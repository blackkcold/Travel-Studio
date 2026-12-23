import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Minus, Navigation, Compass, MapPin, Mountain, Images, Sun, Moon, RefreshCw } from 'lucide-react';
import type { CameraSpec, JourneySnapshot, Coordinate, TravelLibrary } from '../domain';
import type { MapController, MapSelectEvent, MapSourceAdapter } from '../map';
import { mapRecipe } from '../design-packages';
import { IconButton, Segmented, Surface } from '../ui';
import { useServices, useAssetURL } from './context';

/** An abstract cover for an empty project. Never substitutes for a map or enters an export. */
const MountainCover = memo(function MountainCover() {
  const rows = useMemo(() => Array.from({length: 105}, (_, row) => {
    const y = row / 104;
    const coords = Array.from({length: 221}, (_, col) => {
      const x = col / 220;
      function peak(cx: number, cy: number, w: number, h: number) {
        const r = Math.hypot((x - cx) / w, (y - cy) / h);
        return Math.pow(Math.max(0, 1 - r), 1.62);
      }
      const ridge = peak(.46, .44, .34, .54) + peak(.67, .29, .29, .39) * .59
        + peak(.25, .52, .21, .48) * .42 + peak(.65, .65, .33, .4) * .32;
      const rock = (Math.sin(x*49+y*15) * 10 + Math.cos(x*78-y*11) * 4 + Math.sin(x*148+y*75) * 3
        + 2*Math.cos(x*435-y*96)) * Math.sqrt(ridge);
      return [(410 + (x-y)*385).toFixed(1), (138 + (x+y)*177 - 239*ridge + rock).toFixed(1)].join(',');
    });
    return {line:'M' + coords.join(' '), y};
  }), []);
  return <svg className="mountain-cover" viewBox="0 0 820 530" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="summit-lines" x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="#ffe9aa"/><stop offset=".44" stopColor="#bdab80"/><stop offset="1" stopColor="#41617e"/>
      </linearGradient>
      <radialGradient id="summit-halo"><stop stopColor="#e9c482" stopOpacity=".31"/><stop offset="1" stopColor="#e9c482" stopOpacity="0"/></radialGradient>
    </defs>
    <g fill="#ffefc8">
      {Array.from({length:103},(_,i)=><circle key={i} cx={410+Math.cos(i*1.6)*Math.sqrt(i)*36} cy={205+Math.sin(i*3.73)*Math.sqrt(i)*19} r={.48+i%5*.19} opacity={.18+(i%7)/11}/>)}
      <circle cx="528" cy="91" r="82" fill="url(#summit-halo)"/><circle cx="528" cy="91" r="16"/>
    </g>
    {rows.map(({line,y},i)=><path key={i} d={line} fill="none" stroke="url(#summit-lines)" strokeWidth={i%8===0?1.55:.92} opacity={.93-.32*y}/>)}
    {[0,1,2,3,4].map(i=><path key={i} d="M25 315 410 492 795 315" transform={`translate(0 ${i*5})`} fill="none" stroke="#789cc1" opacity={.28-i*.045}/>)}
  </svg>;
});

function UnlocatedPhoto({photo,onLocate}:{photo:TravelLibrary['photos'][number];onLocate:()=>void}){
  const src=useAssetURL(photo.proxyAssetId??photo.thumbnailAssetId);
  return <button className="unlocated-photo" onClick={onLocate}>
    {src&&<img alt="" src={src}/>}
    <span><small>{photo.name}</small><strong><MapPin size={15}/>为照片补充地点</strong></span>
  </button>;
}

interface PhotoMarker {
  id:string; assetId?:string; name:string; photoIds:string[];
  x:number; y:number; ax:number; ay:number; coordinate:Coordinate;
}
function MapPhoto({marker, onClick}:{marker: PhotoMarker; onClick:()=>void}){
  const {assetId, name, x, y, ax, ay, photoIds} = marker;
  const url=useAssetURL(assetId);
  return <div className="map-photo-position">
    <svg className="map-photo-leader" aria-hidden="true"><path d={`M${ax} ${ay} L${x+50} ${y+42}`}/></svg>
    <button className="map-photo" style={{left:x,top:y}} onClick={onClick} aria-label={`查看 ${name}，${photoIds.length} 张照片`}>
      {url?<img src={url} alt={name}/>:<MapPin/>}<span>{photoIds.length>1?`${photoIds.length} 张`:name}</span>
    </button>
  </div>;
}

function markers(map:MapController, host:HTMLElement, library: TravelLibrary) {
  const visible = map.getVisiblePhotos();
  if (!visible.length) return [];
  const groups=new Map<string,typeof visible>();
  for (const point of visible) {
    const key=point.coordinate.map(n=>n.toFixed(5)).join(',');
    const items=groups.get(key)??[];
    items.push(point);groups.set(key,items);
  }
  const result: PhotoMarker[]=[];
  for (const group of groups.values()) {
    const point = group[0];
    // Prefer the nearest free corner. Never push an overlapping card beyond the viewport.
    for (const [dx,dy] of [[-50,-105],[-50,20],[18,-42],[-118,-42],[18,-105],[-118,20]]) {
      const x=Math.max(8, Math.min(host.clientWidth-112,point.x+dx));
      const y=Math.max(94, Math.min(host.clientHeight-158,point.y+dy));
      if (result.some(m=>Math.abs(x-m.x)<110&&Math.abs(y-m.y)<94)) continue;
      const photo=library.photos.find(item=>item.id===point.photoId);
      result.push({id:point.photoId,assetId:photo?.thumbnailAssetId??photo?.assetId,name:point.name??'照片',
        photoIds:group.map(p=>p.photoId),x,y,ax:point.x,ay:point.y,coordinate:point.coordinate});
      break;
    }
    if(result.length===8)break;
  }
  return result;
}

export function Atlas({camera,onCamera,journey,library,onSelect,onController,styleId='modern',paletteId='sage',styleVersion,embeddedStyle,source,className='',frameMode=false}:{camera:CameraSpec;onCamera:(camera:CameraSpec)=>void;journey?:JourneySnapshot;library:TravelLibrary;onSelect:(event:MapSelectEvent)=>void;onController?:(c:MapController|undefined)=>void;styleId?:string;paletteId?:string;styleVersion?:string;embeddedStyle?:Record<string,unknown>;source?:MapSourceAdapter;className?:string;frameMode?:boolean}){
  const services=useServices(), ref=useRef<HTMLDivElement>(null), controller=useRef<MapController|undefined>(undefined);
  const callbacks=useRef({onCamera,onSelect,onController,library});
  callbacks.current={onCamera,onSelect,onController,library};
  const [error,setError]=useState(''),[ready,setReady]=useState(false),[attempt,setAttempt]=useState(0);
  const [exploring,setExploring]=useState(false);
  const [cards,setCards]=useState<PhotoMarker[]>([]),[showPhotos,setShowPhotos]=useState(true),[night,setNight]=useState(true);
  const points=useMemo(()=>{
    const places=new Map(library.places.map(p=>[p.id,p]));
    return library.photos.flatMap(photo=>{
      const place=photo.placeId?places.get(photo.placeId):undefined;
      return place?.coordinate&&place.status==='confirmed'?[{photoId:photo.id,coordinate:place.coordinate,name:place.name}]:[];
    });
  },[library.photos,library.places]);
  // The atlas can be viewed by day or at night. Artwork framing always uses the authored palette.
  const style=useMemo(()=>{
    const recipe=mapRecipe(styleId,paletteId,styleVersion,embeddedStyle);
    if (frameMode||!night) return recipe;
    return {...recipe,land:'#1e2e40',water:'#0a1420',park:'#253f44',building:'#43566a',
      road:'#506478',roadCase:'#253448',label:'#d3dce4',route:'#a46b29',relief:true};
  },[frameMode,night,styleId,paletteId,styleVersion,JSON.stringify(embeddedStyle)]);
  // Do not contact map providers while the user is only viewing local,
  // unlocated images. Opening the map or adding a confirmed place opts in.
  const needsMap=frameMode||exploring||!!points.length||library.visits.some(v=>!!v.placeId);
  const appliedStyle=useRef(style), deferredMap=useRef(false);
  useEffect(()=>{
    const host=ref.current;
    if(!host||!needsMap){deferredMap.current=!needsMap;setReady(false);setError('');setCards([]);return;}
    let handle:MapController|undefined, timer:number|undefined;
    setReady(false);setError('');setCards([]);
    try{
      handle=services.createMapController(host,{camera,journey,source,style,photoPoints:points,
        onCameraChange:c=>callbacks.current.onCamera(c),onSelect:e=>callbacks.current.onSelect(e),
        onReady:()=>setReady(true),onError:e=>setError(e.message)});
      appliedStyle.current=style;
      controller.current=handle;
      callbacks.current.onController?.(handle);
      // An import can finish before the deferred controller exists.
      if(deferredMap.current&&!frameMode&&points.length)handle.fitCoordinates(points.map(p=>p.coordinate));
      deferredMap.current=false;
      if(!frameMode)handle.onRender(()=>{
        if(timer!==undefined||!callbacks.current.library.photos.length)return;
        timer=window.setTimeout(()=>{
          timer=undefined;
          if(handle)setCards(markers(handle,host,callbacks.current.library));
        },85);
      });
    }catch(e){setError(e instanceof Error?e.message:'地图初始化失败');}
    return()=>{clearTimeout(timer);handle?.dispose();controller.current=undefined;callbacks.current.onController?.(undefined);};
  },[attempt,services,JSON.stringify(source),frameMode,needsMap]);
  useEffect(()=>{controller.current?.setJourney(journey);},[journey]);
  useEffect(()=>{controller.current?.setPhotos(points);if(!points.length)setCards([]);},[points]);
  useEffect(()=>{if(controller.current&&appliedStyle.current!==style){controller.current.setStyle(style);appliedStyle.current=style;}},[style]);
  useEffect(()=>{const c=controller.current;if(!c)return;const current=c.getCamera();if(JSON.stringify(current)!==JSON.stringify(camera))c.setCamera(camera);},[camera]);
  const dimension=(three:boolean)=>{const next={...camera,pitch:three?55:0,terrain:three};controller.current?.setCamera(next,true);onCamera(next);};
  const empty=!frameMode&&!library.photos.length&&!library.visits.length;
  const cover=empty&&!exploring;
  const unlocated=!frameMode&&!points.length&&(!needsMap||error)&&!library.visits.some(v=>v.placeId)
    ?library.photos.find(photo=>!photo.placeId):undefined;
  const explore=()=>setExploring(true);
  return <div className={`atlas ${className} ${!frameMode&&night?'night-map':''} ${empty?'empty-atlas':''} ${cover?'cover-atlas':''}`}>
    <div ref={ref} className="map-engine" data-testid="real-map" onPointerDownCapture={explore} onWheelCapture={explore} onKeyDownCapture={explore}/>
    {cover&&<MountainCover/>}
    {unlocated&&showPhotos&&<UnlocatedPhoto photo={unlocated}
      onLocate={()=>onSelect({kind:'photo',photoIds:[unlocated.id],coordinate:camera.center})}/>}
    {!frameMode&&showPhotos&&cards.map(c=><MapPhoto key={c.id} marker={c} onClick={()=>onSelect({kind:c.photoIds.length>1?'cluster':'photo',photoIds:c.photoIds,coordinate:c.coordinate})}/>)}
    <div className="map-navigation" onClickCapture={explore}><Surface level="light" className="map-controls">
      {empty&&exploring&&<IconButton label="返回欢迎页" onClick={()=>setExploring(false)}><Mountain size={17}/></IconButton>}
      <Segmented label="地图维度" value={camera.terrain?'3d':'2d'} onChange={v=>dimension(v==='3d')} options={[{value:'2d',label:'2D'},{value:'3d',label:'3D'}]}/>
      {!frameMode&&<IconButton label={night?'切换至日间地图':'切换至夜间地图'} onClick={()=>setNight(v=>!v)}>{night?<Sun size={17}/>:<Moon size={17}/>}</IconButton>}
      {!frameMode&&(!!points.length||!!unlocated)&&<IconButton label="显示照片缩略图" aria-pressed={showPhotos} className={showPhotos?'selected':''} onClick={()=>setShowPhotos(v=>!v)}><Images size={17}/></IconButton>}
      <div className="control-divider"/>
      <IconButton label="放大地图" onClick={()=>controller.current?.zoomBy(1)}><Plus size={18}/></IconButton>
      <IconButton label="缩小地图" onClick={()=>controller.current?.zoomBy(-1)}><Minus size={18}/></IconButton>
      <IconButton label="地图朝北" onClick={()=>{const c={...camera,bearing:0};onCamera(c);controller.current?.setCamera(c,true);}}><Compass size={18} style={{transform:`rotate(${-camera.bearing}deg)`}}/></IconButton>
      <IconButton label="适配所选地点" disabled={!journey?.resolvedVisits.some(v=>v.coordinate)} onClick={()=>controller.current?.fitCoordinates(journey?.resolvedVisits.flatMap(v=>v.coordinate?[v.coordinate]:[])??[])}><Navigation size={17}/></IconButton>
    </Surface></div>
    {!needsMap?null:error?<div className="map-error" role="status" title={error}>
      <span>地图未完整载入</span><button aria-label="重新加载" onClick={()=>setAttempt(n=>n+1)}><RefreshCw size={13}/>重试</button>
    </div>:!ready?<div className="map-loading" role="status">正在载入地图…</div>:
    <div className="map-caption">{camera.terrain?<><Mountain size={13}/> 地形 {camera.exaggeration.toFixed(1)}× · 建筑含估计高度</>:'点选地图添加到访'}{journey?.route.segments.length?' · 行程示意':''}</div>}
  </div>;
}
