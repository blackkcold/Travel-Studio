/** A color specimen describes observed colors of one photograph, not a place's objective color. */
export type RGB = readonly [number, number, number];
export type SpecimenOrientation = 'portrait' | 'landscape';
export interface Swatch { rgb: RGB; x: number; y: number }
export interface PixelImage { data: Uint8ClampedArray; width: number; height: number }
export const specimenSize = (orientation: SpecimenOrientation) => orientation === 'portrait'
  ? {width: 1800, height: 2250} : {width: 2400, height: 1500};
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const hexColor = (rgb: RGB) => '#' + rgb.map(c => Math.round(c).toString(16).padStart(2, '0')).join('').toUpperCase();
const distance = (a: RGB, b: RGB) => ((a[0] - b[0]) ** 2 * .3 + (a[1] - b[1]) ** 2 * .59 + (a[2] - b[2]) ** 2 * .11);
const brightness = (a: RGB) => a[0] * .2126 + a[1] * .7152 + a[2] * .0722;
export function containRect(w: number, h: number, x: number, y: number, width: number, height: number) {
  const scale = Math.min(width / w, height / h), rw = w * scale, rh = h * scale;
  return {x: x + (width - rw) / 2, y: y + (height - rh) / 2, width: rw, height: rh};
}
export function sampleColor(image: PixelImage, x: number, y: number): Swatch | undefined {
  if (!image.width || !image.height || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) return;
  const cx = Math.round(x * (image.width - 1)), cy = Math.round(y * (image.height - 1));
  // 3×3 average: less susceptible to single-pixel noise; fully/mostly transparent pixels excluded.
  let r = 0, g = 0, b = 0, count = 0;
  for (let yy = Math.max(0, cy - 1); yy <= Math.min(image.height - 1, cy + 1); yy++) {
    for (let xx = Math.max(0, cx - 1); xx <= Math.min(image.width - 1, cx + 1); xx++) {
      const i = (yy * image.width + xx) * 4;
      if (image.data[i+3] < 192) continue;
      r += image.data[i]; g += image.data[i+1]; b += image.data[i+2]; count++;
    }
  }
  if (!count) return;
  return {rgb: [Math.round(r/count), Math.round(g/count), Math.round(b/count)], x, y};
}
/** Stable bounded histogram: choose prevalent colors and then visually distinct candidates.
 * Return real representative sample points, never fabricated colors or percentages. */
export function extractSpecimen(image: PixelImage, count = 5): Swatch[] {
  const bins = new Map<number, {count: number; r: number; g: number; b: number; members: number[]}>();
  for (let i=0; i<image.data.length; i+=4) {
    if (image.data[i+3] < 192) continue;
    const r=image.data[i], g=image.data[i+1], b=image.data[i+2], key=(r>>5)*64+(g>>5)*8+(b>>5);
    let bin=bins.get(key);
    if (!bin) { bin={count:0,r:0,g:0,b:0,members:[]}; bins.set(key,bin); }
    bin.count++; bin.r+=r; bin.g+=g; bin.b+=b; bin.members.push(i);
  }
  const total = Array.from(bins.values()).reduce((sum, bin) => sum+bin.count,0);
  const candidates = Array.from(bins.values()).filter(bin=>bin.count>=Math.max(1, total*.0025)).map(bin=>{
    const center:RGB=[bin.r/bin.count,bin.g/bin.count,bin.b/bin.count];
    let representative:Swatch|undefined, best=Infinity;
    for(const i of bin.members) {
      const pixel=i/4, x=(pixel%image.width)/Math.max(1,image.width-1), y=Math.floor(pixel/image.width)/Math.max(1,image.height-1);
      const swatch=sampleColor(image,x,y);
      if(!swatch)continue;
      const d=distance(center,swatch.rgb);
      if(d<best){representative=swatch;best=d;}
      if(d===0)break;
    }
    return {count:bin.count, swatch:representative!};
  }).filter(c=>c.swatch).sort((a,b)=>b.count-a.count);
  if(!candidates.length)return [];
  const selected=[candidates.shift()!.swatch];
  while(selected.length<count && candidates.length){
    let best=-1, score=-1;
    for(let i=0;i<candidates.length;i++){
      const c=candidates[i], d=Math.min(...selected.map(s=>distance(s.rgb,c.swatch.rgb)));
      if(d<12**2)continue;
      const rank=d*Math.sqrt(c.count/total);
      if(rank>score){score=rank;best=i;}
    }
    if(best<0)break;
    selected.push(candidates.splice(best,1)[0].swatch);
  }
  return selected.sort((a,b)=>brightness(a.rgb)-brightness(b.rgb));
}

export interface SpecimenOptions {title:string; date:string; orientation:SpecimenOrientation; swatches:Swatch[]; }
export function specimenGeometry(orientation: SpecimenOrientation) {
  if(orientation==='portrait')return {
    ...specimenSize(orientation), photo:{x:100,y:330,width:1600,height:1190},
    palette:{x:100,y:1620,width:1600,height:330}, heading:{x:100,y:135}, footer:{x:100,y:2110},
  };
  return {...specimenSize(orientation), photo:{x:100,y:270,width:1490,height:1080},
    palette:{x:1690,y:270,width:610,height:1080}, heading:{x:100,y:120}, footer:{x:100,y:1435}};
}
function fitText(ctx:CanvasRenderingContext2D,text:string,max:number,size:number,weight=400){
  for(let s=size;s>=20;s-=2){ctx.font=weight+' '+s+'px "Noto Sans SC", sans-serif';if(ctx.measureText(text).width<=max)return text;}
  let result=Array.from(text);while(result.length&&ctx.measureText(result.join('')+'…').width>max)result.pop();
  return result.join('')+'…';
}
/** Same drawing owner for the canvas preview and exported PNG; no image metadata copied. */
export function paintSpecimen(canvas:HTMLCanvasElement,source:CanvasImageSource&{width:number;height:number},options:SpecimenOptions){
  const g=specimenGeometry(options.orientation);canvas.width=g.width;canvas.height=g.height;
  const ctx=canvas.getContext('2d')!;
  ctx.fillStyle='#F4F1E9';ctx.fillRect(0,0,g.width,g.height);
  ctx.fillStyle='#22231F';ctx.textBaseline='alphabetic';
  ctx.font='500 32px "Noto Sans SC", sans-serif';ctx.fillText('色彩标本  /  COLOUR SPECIMEN',g.heading.x,g.heading.y);
  ctx.fillStyle='#242522';
  const title=fitText(ctx,options.title.trim()||'未命名的风景',g.width-200,options.orientation==='portrait'?106:90,700);
  ctx.fillText(title,g.heading.x,g.heading.y+(options.orientation==='portrait'?122:92));
  ctx.strokeStyle='#B8B6AB';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(g.photo.x,g.photo.y-32);ctx.lineTo(g.width-100,g.photo.y-32);ctx.stroke();
  const rect=containRect(source.width,source.height,g.photo.x,g.photo.y,g.photo.width,g.photo.height);
  ctx.drawImage(source,rect.x,rect.y,rect.width,rect.height);
  const swatches=options.swatches.slice(0,5), n=swatches.length;
  if(options.orientation==='portrait'){
    const gap=18,w=(g.palette.width-gap*(n-1))/Math.max(1,n);
    swatches.forEach((s,i)=>{
      const x=g.palette.x+i*(w+gap);
      ctx.fillStyle=hexColor(s.rgb);ctx.fillRect(x,g.palette.y,w,g.palette.height-78);
      ctx.fillStyle='#22231F';ctx.font='500 36px "Noto Sans SC", sans-serif';ctx.fillText(String(i+1).padStart(2,'0'),x,g.palette.y+g.palette.height-36);
      ctx.font='400 34px "Noto Sans SC", sans-serif';ctx.fillText(hexColor(s.rgb),x,g.palette.y+g.palette.height);
    });
  }else{
    const section=rect.height>=700?rect:g.palette;
    const gap=18,h=(section.height-gap*(n-1))/Math.max(1,n);
    swatches.forEach((s,i)=>{
      const y=section.y+i*(h+gap);
      ctx.fillStyle=hexColor(s.rgb);ctx.fillRect(g.palette.x,y,g.palette.width*.62,h);
      ctx.fillStyle='#22231F';ctx.font='500 36px "Noto Sans SC", sans-serif';ctx.fillText(String(i+1).padStart(2,'0'),g.palette.x+g.palette.width*.66,y+h*.47);
      ctx.font='400 34px "Noto Sans SC", sans-serif';ctx.fillText(hexColor(s.rgb),g.palette.x+g.palette.width*.66,y+h*.47+47);
    });
  }
  ctx.strokeStyle='#B8B6AB';ctx.beginPath();ctx.moveTo(g.footer.x,g.footer.y-55);ctx.lineTo(g.width-100,g.footer.y-55);ctx.stroke();
  ctx.fillStyle='#55564F';
  const footer=options.date.trim()||'原片采色 · 日期未记录';
  ctx.fillText(fitText(ctx,footer,g.width*.54,32),g.footer.x,g.footer.y);
  ctx.textAlign='right';ctx.font='400 29px "Noto Sans SC", sans-serif';ctx.fillText('OBSERVED COLOURS  /  sRGB',g.width-100,g.footer.y);
}
