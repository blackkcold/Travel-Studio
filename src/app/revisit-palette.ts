import type { PhotoRecord, ProjectDocument, VisitRecord, TimeEvidence } from '../domain';
import {formatTimeEvidence,recordedDate} from '../journey';

export interface RevisitGroup {
  placeId: string;
  name: string;
  visits: Array<{ visit: VisitRecord; photos: PhotoRecord[] }>;
}
/** Only explicit identities, not equal names, dates or inferred GPS proximity. */
export function revisitGroups(project: ProjectDocument): RevisitGroup[] {
  const photos = new Map(project.library.photos.map(photo => [photo.id, photo]));
  return project.library.places.flatMap(place => {
    if (place.status !== 'confirmed') return [];
    const visits = project.library.visits.filter(v => v.placeId === place.id).sort((a,b) => a.stableIndex-b.stableIndex || a.id.localeCompare(b.id)).flatMap(visit => {
      const members = [...new Set(visit.photoIds)].flatMap(id => {
        const photo = photos.get(id);
        return photo && photo.visitId === visit.id && photo.placeId === place.id ? [photo] : [];
      });
      return members.length ? [{visit, photos:members}] : [];
    });
    return visits.length >= 2 ? [{placeId:place.id,name:place.name,visits}] : [];
  });
}
export type RGB = [number, number, number];
const hex = (rgb:RGB) => '#'+rgb.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
/** Bounded histogram and greedy separation. Four representative colors, not a measured materials chart. */
export function samplePalette(data: Uint8ClampedArray, count = 4): string[] {
  const bins = new Map<number,{sum:RGB;count:number}>();
  for (let i=0;i+3<data.length;i+=4) {
    if(data[i+3]<192)continue;
    const key=((data[i]>>4)<<8)|((data[i+1]>>4)<<4)|(data[i+2]>>4);
    const bin = bins.get(key) ?? {sum:[0,0,0],count:0};
    bin.sum[0]+=data[i];bin.sum[1]+=data[i+1];bin.sum[2]+=data[i+2];bin.count++;
    bins.set(key,bin);
  }
  const candidates=[...bins.values()].map(b=>({rgb:b.sum.map(v=>Math.round(v/b.count)) as RGB,count:b.count})).sort((a,b)=>b.count-a.count||hex(a.rgb).localeCompare(hex(b.rgb)));
  const limit=Math.max(1,Math.min(4,Math.floor(count)));
  const chosen:RGB[]=[];
  for(const entry of candidates) {
    if(chosen.every(c=>c.reduce((n,v,i)=>n+(v-entry.rgb[i])**2,0)>=32**2))chosen.push(entry.rgb);
    if(chosen.length===limit)break;
  }
  return chosen.slice(0,limit).map(hex);
}
export function colorsFromBitmap(bitmap:ImageBitmap): string[] {
  const scale=Math.min(1,96/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw new Error('无法创建取色画布。');
  ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  const result=samplePalette(ctx.getImageData(0,0,canvas.width,canvas.height).data);
  canvas.width=0;canvas.height=0;
  if(!result.length)throw new Error('照片没有可取色的不透明像素。');
  return result;
}
export function photoCredit(project:ProjectDocument, photo:PhotoRecord): string {
  const asset=project.assets.find(a=>a.id===photo.assetId);
  const credit=asset?.attributionId?project.provenance.find(c=>c.id===asset.attributionId):undefined;
  if(asset?.attributionId&&!credit) throw new Error('照片的来源署名缺失，不可导出。');
  if(!credit)return '';
  return [credit.label,credit.license,credit.url].filter(Boolean).join(' · ');
}
/** A/B are selected comparison slots, not asserted chronological order. */
export function formatRevisitTime(time:TimeEvidence, other?:TimeEvidence):string {
  if(time.precision!=='date'||!time.value)return formatTimeEvidence(time);
  const sameDay=other&&recordedDate(time)===recordedDate(other);
  return `${time.value} · 仅日期${sameDay?' · 当日先后未知':''}`;
}
export interface RevisitPrintRow {
  bitmap:ImageBitmap; colors:readonly string[]; timeLabel:string; credit:string;
}
export interface RevisitPrint {placeName:string; showPlace:boolean; showTime:boolean; rows:readonly [RevisitPrintRow, RevisitPrintRow]}
const FONT='"Noto Sans SC", "Noto Sans", sans-serif';
function fit(ctx:CanvasRenderingContext2D, value:string,x:number,y:number,width:number,size:number,weight=400) {
  const font=(s:number)=>`${weight} ${s}px ${FONT}`;
  ctx.font=font(size);while(ctx.measureText(value).width>width&&size>16)ctx.font=font(--size);
  if(ctx.measureText(value).width>width) {
    let shortened=value;while(shortened.length&&ctx.measureText(shortened+'…').width>width)shortened=shortened.slice(0,-1);
    value=shortened+'…';
  }
  ctx.fillText(value,x,y);
}
/** Keep the intact attribution. Prefer whole label/URL boundaries and avoid single-character orphans. */
export function wrapCredit(text:string,width:number,measure:(value:string)=>number):string[] {
  if(measure(text)<=width)return [text];
  const urlBoundary=text.lastIndexOf(' · https://')>=0?text.lastIndexOf(' · https://'):text.lastIndexOf(' · http://');
  if(urlBoundary>=0){
    const prefix=text.slice(0,urlBoundary),url=text.slice(urlBoundary+3);
    if(measure(prefix)<=width&&measure(url)<=width)return [prefix,url];
  }
  const out:string[]=[];let pending=text;
  while(measure(pending)>width){
    const chars=Array.from(pending);
    let cap=1;
    while(cap<chars.length&&measure(chars.slice(0,cap+1).join(''))<=width)cap++;
    const lower=Math.max(1,Math.floor(cap*0.55));
    let split=cap;
    for(let i=cap;i>=lower;i--){
      if(/[\s·/\-?&=#]/u.test(chars[i-1])){split=i;break;}
    }
    // If no complete token fits and only a tiny tail would remain, balance the two lines.
    if(chars.length-split<Math.max(4,Math.floor(cap*0.15)))split=Math.ceil(chars.length/2);
    out.push(chars.slice(0,split).join(''));pending=chars.slice(split).join('');
  }
  if(pending)out.push(pending);
  return out;
}
/** Single source for preview and native export; photo subjects are never cropped. */
export function paintRevisit(canvas:HTMLCanvasElement, print:RevisitPrint, scale=1) {
  canvas.width=Math.round(1200*scale);canvas.height=Math.round(1600*scale);
  const ctx=canvas.getContext('2d');
  if(!ctx)throw new Error('无法创建导出画布。');
  ctx.scale(scale,scale);
  ctx.fillStyle='#f4f0e7';ctx.fillRect(0,0,1200,1600);
  ctx.textBaseline='top';
  ctx.fillStyle='#1f2c2d';fit(ctx,'REVISIT / CHROMATIC FIELD NOTES',54,38,1092,25,700);
  fit(ctx,print.showPlace?print.placeName:'同地重游',54,76,1092,58,700);
  ctx.fillStyle='#53605e';fit(ctx,'TWO VISITS · TWO PALETTES',56,149,1090,20,500);
  print.rows.forEach((row,index)=>{
    const y=202+index*651;
    ctx.fillStyle='#c8c7bb';ctx.fillRect(54,y,1092,2);
    ctx.fillStyle='#1f2c2d';fit(ctx,'0'+(index+1)+'  /  FIELD STUDY',54,y+18,470,24,700);
    if(print.showTime){ctx.fillStyle='#53605e';fit(ctx,row.timeLabel,540,y+19,606,25);}
    const photoX=54,photoY=y+62,photoW=759,photoH=530;
    ctx.fillStyle='#dad9ce';ctx.fillRect(photoX,photoY,photoW,photoH);
    const s=Math.min(photoW/row.bitmap.width,photoH/row.bitmap.height),w=row.bitmap.width*s,h=row.bitmap.height*s;
    ctx.drawImage(row.bitmap,photoX+(photoW-w)/2,photoY+(photoH-h)/2,w,h);
    const x=837,sw=309,gap=12,slot=(photoH-gap*(row.colors.length-1))/row.colors.length;
    row.colors.forEach((color,i)=>{
      const sy=photoY+i*(slot+gap);
      ctx.fillStyle=color;ctx.fillRect(x,sy,sw,slot-34);
      ctx.fillStyle='#1f2c2d';fit(ctx,color.toUpperCase(),x+2,sy+slot-28,sw-4,25,500);
    });
  });
  const credit=print.rows.map((row,index)=>row.credit?`0${index+1} · ${row.credit}`:'').filter(Boolean);
  ctx.fillStyle='#53605e';ctx.font=`400 18px ${FONT}`;
  const creditLines=credit.flatMap(row=>wrapCredit(row,1092,value=>ctx.measureText(value).width));
  // Never truncate required credit. Protect the last 103 pixels for its lines.
  if(creditLines.length>4)throw new Error('照片来源署名过长，当前版面无法完整显示。');
  creditLines.forEach((line,i)=>{ctx.fillText(line,54,1492+i*20);});
  ctx.fillStyle='#53605e';fit(ctx,'TRAVEL STUDIO · LOCAL PHOTO STUDY',54,1579,1092,16,500);
}
