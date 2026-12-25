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
export function momentLayout(shape:MomentShape, includeMap=true, contentHeight?:number){
  const portrait=shape==='portrait',w=portrait?1080:1920,h=contentHeight??(portrait?1920:1080);
  const strip=includeMap?420:0;
  const photo={x:0,y:0,w:w-(portrait?0:strip),h:h-(portrait?strip:0)};
  const folio=portrait?{x:0,y:h-strip+8,w,h:Math.max(0,strip-8)}:{x:w-strip+8,y:0,w:Math.max(0,strip-8),h};
  return {w,h,photo,folio,split:!portrait};
}
/** Two separately framed shots. Hold the central composition while passing through it. */
export function sequenceLayout(shape:MomentShape,progress:number,includeMap:boolean,contentHeight?:number){
  const {w,h,split}=momentLayout(shape,true,contentHeight), length=split?w:h;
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
const DEFAULT_MAP_CREDITS=['OpenFreeMap · https://openfreemap.org/','© OpenMapTiles · https://openmaptiles.org/','© OpenStreetMap contributors · https://www.openstreetmap.org/copyright'];
/** Measure every line; preserve all characters, including an overlong URL or source name. */
export function wrapMomentCredits(text:string,width:number,measure:(text:string)=>number):string[]{
  const lines:string[]=[];let line='';
  for(const word of text.trim().split(/\s+/u).filter(Boolean)){
    const next=line?line+' '+word:word;
    if(measure(next)<=width){line=next;continue;}
    if(line){lines.push(line);line='';}
    for(const char of Array.from(word)){
      if(line&&measure(line+char)>width){lines.push(line);line='';}
      line+=char;
    }
  }
  if(line)lines.push(line);
  return lines;
}
export function momentCreditLayout(ctx:CanvasRenderingContext2D,shape:MomentShape,confirmed:boolean,credits:readonly string[],maxHeight=Infinity){
  const {w}=momentLayout(shape),pad=32;
  // In the 390px mobile layout these nominal sizes yield approximately 12 CSS px.
  const target=shape==='portrait'?56:74;
  // Printed links do not need the protocol to remain readable. Keep each
  // complete source name and each host/path; place URLs on separate rows.
  const labels=confirmed?[]:['地图参考'],urls:string[]=[];
  for(const credit of credits){
    const parts=credit.split(' · ');
    const url=parts[parts.length-1];
    if(/^https:\/\//u.test(url)){
      labels.push(parts.slice(0,-1).join(' · '));
      urls.push(url.replace(/^https:\/\//u,'').replace(/\/$/u,''));
    }else labels.push(credit);
  }
  const groupLines=(groups:string[],measure:(text:string)=>number)=>{
    const lines:string[]=[];let line='';
    for(const group of groups){
      const next=line?line+' · '+group:group;
      if(measure(next)<=w-pad*2){line=next;continue;}
      if(line)lines.push(line);
      if(measure(group)<=w-pad*2)line=group;
      else{const wrapped=wrapMomentCredits(group,w-pad*2,measure);lines.push(...wrapped.slice(0,-1));line=wrapped.at(-1)??'';}
    }
    if(line)lines.push(line);
    return lines;
  };
  ctx.save();
  let fontSize=target,lines:string[]=[],lineHeight=0,height=0;
  do{
    ctx.font='600 '+fontSize+'px Inter, "Noto Sans SC", sans-serif';
    const measure=(value:string)=>ctx.measureText(value).width;
    lines=[...groupLines(labels,measure),...groupLines(urls,measure)];
    lineHeight=Math.ceil(fontSize*1.22);height=lines.length*lineHeight+pad;
    if(height<=maxHeight||fontSize<=32)break;
    fontSize-=2;
  }while(true);
  ctx.restore();
  return {lines,fontSize,lineHeight,pad,height};
}
export function paintMomentCard(canvas:HTMLCanvasElement, options:MomentOptions, images:[Drawable|undefined,Drawable|undefined], map?:Drawable,credits:readonly string[]=DEFAULT_MAP_CREDITS){
  const sequence=options.mode==='sequence', shown=!!map&&options.includeMap;
  const full=momentLayout(options.shape,shown);
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('浏览器无法创建相框画布。');
  ctx.setTransform(canvas.width/full.w,0,0,canvas.height/full.h,0,0);
  ctx.fillStyle='#111416';ctx.fillRect(0,0,full.w,full.h);
  const originalMap=sequence?sequenceLayout(options.shape,options.progress,shown).map:full.folio;
  const visibleMap=shown&&originalMap.w>0&&originalMap.h>0;
  const credit=visibleMap?momentCreditLayout(ctx,options.shape,!!options.confirmedMap,credits,full.h*.38):undefined;
  // Reserve a separate footer inside the original export dimensions. Photos and map
  // retain their crop rules and never sit behind the attribution.
  const contentHeight=full.h-(credit?.height??0);
  const l=momentLayout(options.shape,shown,contentHeight),{photo:p}=l;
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
  const timeline=sequenceLayout(options.shape,options.progress,shown,contentHeight);
  const seam=momentSeam(p,options.reveal);
  const regions=sequence?timeline.shots:[{...p,w:seam},{...p,x:seam,w:p.w-seam}];
  const mapBox=sequence?timeline.map:l.folio;
  const hasLegend=!!(options.title.trim()||options.location?.trim());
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
    const bottom=l.h-44,loc=options.location?.trim()??'';
    caption(options.title,38,bottom-(loc?50:0),47,l.w-76);
    caption(loc,38,bottom,33,l.w-76);

  }
  if(credit){
    ctx.save();ctx.fillStyle='#152227';ctx.fillRect(0,contentHeight,full.w,credit.height);
    ctx.fillStyle='#fff';ctx.font='600 '+credit.fontSize+'px Inter, "Noto Sans SC", sans-serif';ctx.textBaseline='middle';ctx.textAlign='left';
    credit.lines.forEach((line,index)=>ctx.fillText(line,credit.pad,contentHeight+credit.pad/2+(index+.5)*credit.lineHeight));
    ctx.restore();
  }
  return {contentHeight,credit};
}
