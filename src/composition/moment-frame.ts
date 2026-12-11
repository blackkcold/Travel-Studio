/** Artwork geometry and rendering shared by the preview and the downloadable PNG. */
export type MomentShape = 'portrait' | 'landscape';
export interface MomentCrop {x:number; y:number; zoom:number}
export interface MomentBox {x:number; y:number; w:number; h:number}
export interface MomentOptions {
  shape:MomentShape; title:string; before:string; after:string; reveal:number;
  crops:[MomentCrop,MomentCrop]; location?:string; includeMap:boolean;
}
export const centerMomentCrop = ():MomentCrop => ({x:0,y:0,zoom:1});
const limit=(x:number,lo:number,hi:number)=>Number.isFinite(x)?Math.max(lo,Math.min(hi,x)):lo;
export function momentLayout(shape:MomentShape){
  return shape==='portrait'
    ? {w:1080,h:1920, photo:{x:64,y:188,w:952,h:1120}, folio:{x:64,y:1350,w:952,h:430}, split:false}
    : {w:1920,h:1080, photo:{x:64,y:178,w:1270,h:774}, folio:{x:1366,y:178,w:490,h:774}, split:true};
}
export function momentCover(source:{width:number;height:number}, b:MomentBox, crop:MomentCrop):MomentBox {
  if(!(source.width>0&&source.height>0&&b.w>0&&b.h>0))throw new Error('照片尺寸无效。');
  const scale=Math.max(b.w/source.width,b.h/source.height)*limit(crop.zoom,1,3);
  const w=Math.max(b.w,source.width*scale),h=Math.max(b.h,source.height*scale);
  return {x:b.x-(w-b.w)*(limit(crop.x,-1,1)+1)/2,y:b.y-(h-b.h)*(limit(crop.y,-1,1)+1)/2,w,h};
}
export function momentSeam(b:MomentBox, reveal:number){return b.x+b.w*limit(reveal,0,100)/100;}
type Drawable = CanvasImageSource & {width:number;height:number};
export function paintMomentCard(canvas:HTMLCanvasElement, options:MomentOptions, images:[Drawable|undefined,Drawable|undefined], map?:Drawable, preview=false){
  const l=momentLayout(options.shape),{photo:p,folio:m}=l;
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('浏览器无法创建相框画布。');
  ctx.setTransform(canvas.width/l.w,0,0,canvas.height/l.h,0,0);
  const ink='#263d39', paper='#f7f1e5', muted='#42594f', copper='#a94d38';
  const text=(value:string,x:number,y:number,size:number,color=ink,max?:number,font='Inter, "Noto Sans SC", sans-serif')=>{
    ctx.fillStyle=color;ctx.font=`500 ${size}px ${font}`;
    if(max===undefined)ctx.fillText(value,x,y);else ctx.fillText(value,x,y,max);
  };
  const rect=(b:MomentBox,color:string)=>{ctx.fillStyle=color;ctx.fillRect(b.x,b.y,b.w,b.h);};
  rect({x:0,y:0,w:l.w,h:l.h},paper);
  text('T R A V E L   S T U D I O   /   F I E L D   N O T E',64,57,23,muted);
  text(options.title.trim()||'同一个地方，两次见面',64,131,l.split?62:57,ink,l.w-128,'"Noto Serif SC", Georgia, serif');
  rect({x:64,y:151,w:l.w-128,h:2},'#a4a192');
  rect(p,'#e1dfd0');
  const seam=momentSeam(p,options.reveal);
  const regions:[MomentBox,MomentBox]=[{...p,w:seam-p.x},{...p,x:seam,w:p.x+p.w-seam}];
  regions.forEach((region,i)=>{
    if(!region.w)return;
    ctx.save();ctx.beginPath();ctx.rect(region.x,region.y,region.w,region.h);ctx.clip();
    const img=images[i];
    if(img){const d=momentCover(img,p,options.crops[i]);ctx.drawImage(img,d.x,d.y,d.w,d.h);}
    else {rect(p,i?'#d0d6ce':'#dcd3bf');text(i?'02':'01',region.x+25,p.y+65,40,muted);}
    ctx.restore();
  });
  if(seam>p.x&&seam<p.x+p.w){
    rect({x:seam-1,y:p.y,w:2,h:p.h},paper);
    if(preview){ctx.beginPath();ctx.arc(seam,p.y+p.h/2,20,0,Math.PI*2);ctx.fillStyle=paper;ctx.fill();}
  }
  const label=(value:string,b:MomentBox,right=false)=>{
    if(b.w<140)return;
    ctx.font='500 30px Inter, "Noto Sans SC", sans-serif';
    const w=Math.min(b.w-24,ctx.measureText(value).width+38);
    if(w<80)return;
    const x=right?b.x+b.w-w-12:b.x+12;rect({x,y:p.y+p.h-65,w,h:50},'rgba(25,39,37,.86)');
    text(value,x+15,p.y+p.h-31,30,'#fff9ed',w-30);
  };
  label(options.before||'01 · 较早',regions[0]);
  label(options.after||'02 · 较晚',regions[1],true);
  rect(m,'#e9e3d3');
  const h=map?(l.split?m.h-210:m.h-110):0;
  if(map){
    const d={x:m.x,y:m.y,w:m.w,h};const img=momentCover(map,d,centerMomentCrop());
    ctx.save();ctx.beginPath();ctx.rect(d.x,d.y,d.w,d.h);ctx.clip();ctx.drawImage(map,img.x,img.y,img.w,img.h);ctx.restore();
    ctx.beginPath();ctx.arc(d.x+d.w/2,d.y+d.h/2,13,0,Math.PI*2);ctx.fillStyle=copper;ctx.fill();ctx.strokeStyle=paper;ctx.lineWidth=4;ctx.stroke();
  }
  const start=m.y+h;
  text(map?'SAME PLACE / 地点索引':'SAME PLACE / 重访档案',m.x+25,start+(map?35:72),map?22:29,muted,m.w-50);
  text(options.location?.trim()||(map?'使用旅行地图取景':'未附地点'),m.x+25,start+(map?75:143),map?34:50,ink,m.w-50,'"Noto Serif SC", Georgia, serif');
  if(!map){
    rect({x:m.x+25,y:start+174,w:m.w-50,h:2},'#a4a192');
    text('01   '+(options.before||'较早'),m.x+25,start+223,30,muted,m.w-50);
    text('02   '+(options.after||'较晚'),m.x+25,start+275,30,muted,m.w-50);
  }
  text(map?'OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors':'02 EXPOSURES  /  01 PLACE',64,l.h-49,23,muted,l.w-128);
}
