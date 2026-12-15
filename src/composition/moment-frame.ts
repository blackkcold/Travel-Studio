/** Artwork geometry and rendering shared by the preview and the downloadable PNG. */
export type MomentShape = 'portrait' | 'landscape';
export interface MomentCrop {x:number; y:number; zoom:number}
export interface MomentBox {x:number; y:number; w:number; h:number}
export type MomentMode = 'sequence'|'wipe';
export interface MomentOptions {
  mode:MomentMode; progress:number; confirmedMap?:boolean;
  shape:MomentShape; title:string; before:string; after:string; reveal:number;
  crops:[MomentCrop,MomentCrop]; location?:string; includeMap:boolean;
}
export const centerMomentCrop = ():MomentCrop => ({x:0,y:0,zoom:1});
const limit=(x:number,lo:number,hi:number)=>Number.isFinite(x)?Math.max(lo,Math.min(hi,x)):lo;
export function momentLayout(shape:MomentShape, includeMap=true){
  const portrait=shape==='portrait',w=portrait?1080:1920,h=portrait?1920:1080;
  const strip=includeMap?420:0;
  const photo={x:0,y:0,w:w-(portrait?0:strip),h:h-(portrait?strip:0)};
  const folio=portrait?{x:0,y:h-strip+8,w,h:Math.max(0,strip-8)}:{x:w-strip+8,y:0,w:Math.max(0,strip-8),h};
  return {w,h,photo,folio,split:!portrait};
}
/** Two separately framed shots. Hold the central composition while passing through it. */
export function sequenceLayout(shape:MomentShape,progress:number,includeMap:boolean){
  const {w,h,split}=momentLayout(shape), length=split?w:h;
  const t=limit(progress,0,100)/100;
  const ease=(v:number)=>v*v*(3-2*v);
  const midpoint=split ? .59 : .46;
  const first=t<.42?1-(1-midpoint)*ease(t/.42):t>.58?midpoint*(1-ease((t-.58)/.42)):midpoint;
  const aperture=Math.min(1,first/.18,(1-first)/.18);
  const separator=Math.round(aperture*12);
  const width=includeMap?Math.round((split?390:320)*aperture):0;
  const a=Math.round((length-separator-width)*first),b=a+separator+width;
  const box=(start:number,size:number)=>split?{x:start,y:0,w:size,h}:{x:0,y:start,w,h:size};
  return {shots:[box(0,a),box(b,length-b)] as const, map:box(a+separator/2,width)};
}
export function momentCover(source:{width:number;height:number}, b:MomentBox, crop:MomentCrop):MomentBox {
  if(!(source.width>0&&source.height>0&&b.w>0&&b.h>0))throw new Error('照片尺寸无效。');
  const scale=Math.max(b.w/source.width,b.h/source.height)*limit(crop.zoom,1,3);
  const w=Math.max(b.w,source.width*scale),h=Math.max(b.h,source.height*scale);
  return {x:b.x-(w-b.w)*(limit(crop.x,-1,1)+1)/2,y:b.y-(h-b.h)*(limit(crop.y,-1,1)+1)/2,w,h};
}
export function momentSeam(b:MomentBox, reveal:number){return b.x+b.w*limit(reveal,0,100)/100;}
type Drawable = CanvasImageSource & {width:number;height:number};
export function paintMomentCard(canvas:HTMLCanvasElement, options:MomentOptions, images:[Drawable|undefined,Drawable|undefined], map?:Drawable){
  const sequence=options.mode==='sequence', shown=!!map&&options.includeMap;
  const l=momentLayout(options.shape,shown),{photo:p}=l;
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('浏览器无法创建相框画布。');
  ctx.setTransform(canvas.width/l.w,0,0,canvas.height/l.h,0,0);
  ctx.fillStyle='#111416';ctx.fillRect(0,0,l.w,l.h);
  const clip=(b:MomentBox)=>{ctx.save();ctx.beginPath();ctx.rect(b.x,b.y,b.w,b.h);ctx.clip();};
  const caption=(value:string,x:number,y:number,size:number,width:number)=>{
    if(!value.trim()||width<100)return;
    ctx.save();ctx.font='500 '+size+'px Inter, "Noto Sans SC", sans-serif';
    ctx.shadowColor='rgba(0,0,0,.85)';ctx.shadowBlur=6;ctx.fillStyle='#fff';
    let line=value.trim();
    while(Array.from(line).length>1&&ctx.measureText(line).width>width)line=Array.from(line).slice(0,-1).join('');
    if(line!==value.trim())line=Array.from(line).slice(0,-1).join('')+'…';
    ctx.fillText(line,x,y,width);ctx.restore();
  };
  const timeline=sequenceLayout(options.shape,options.progress,shown);
  const seam=momentSeam(p,options.reveal);
  const regions=sequence?timeline.shots:[{...p,w:seam},{...p,x:seam,w:p.w-seam}];
  const mapBox=sequence?timeline.map:l.folio;
  const visibleMap=shown&&mapBox.w>0&&mapBox.h>0;
  const hasLegend=!!(options.title.trim()||options.location?.trim()||visibleMap);
  regions.forEach((region,i)=>{
    if(!region.w||!region.h)return;
    clip(region);
    const img=images[i];
    if(img){
      const d=momentCover(img,sequence?region:p,options.crops[i]);
      ctx.drawImage(img,d.x,d.y,d.w,d.h);
    }else{
      ctx.fillStyle=i?'#1f2d37':'#344754';ctx.fillRect(region.x,region.y,region.w,region.h);
      caption(i?'02   较晚照片':'01   较早照片',region.x+40,region.y+region.h/2,44,region.w-80);
    }
    const label=i?options.after:options.before;
    if(label.trim()&&region.h>=140&&region.w>=240){
      const grad=ctx.createLinearGradient(0,region.y,0,region.y+155);
      grad.addColorStop(0,'rgba(0,0,0,.55)');grad.addColorStop(1,'rgba(0,0,0,0)');
      ctx.fillStyle=grad;ctx.fillRect(region.x,region.y,region.w,155);
      caption(label,region.x+38,region.y+70,36,region.w-76);
    }
    ctx.restore();
  });
  if(!sequence&&seam>0&&seam<p.w){
    ctx.fillStyle='#fff';ctx.fillRect(seam-1,0,2,p.h);
  }
  if(map&&visibleMap){
    clip(mapBox);
    const d=momentCover(map,mapBox,centerMomentCrop());ctx.drawImage(map,d.x,d.y,d.w,d.h);
    if(options.confirmedMap&&Math.min(mapBox.w,mapBox.h)>60){
      ctx.beginPath();ctx.arc(mapBox.x+mapBox.w/2,mapBox.y+mapBox.h/2,11,0,Math.PI*2);
      ctx.fillStyle='#d55529';ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=4;ctx.stroke();
    }
    ctx.restore();
  }
  if(hasLegend){
    const grad=ctx.createLinearGradient(0,l.h-235,0,l.h);
    grad.addColorStop(0,'rgba(0,0,0,0)');grad.addColorStop(1,'rgba(0,0,0,.78)');
    ctx.fillStyle=grad;ctx.fillRect(0,l.h-235,l.w,235);
    const bottom=l.h-(visibleMap?76:44),loc=options.location?.trim()??'';
    caption(options.title,38,bottom-(loc?50:0),47,l.w-76);
    caption(loc,38,bottom,33,l.w-76);
    if(visibleMap)caption((options.confirmedMap?'':'地图参考 · ')+'OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors',38,l.h-25,23,l.w-76);
  }
}
