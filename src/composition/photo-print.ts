import {foregroundPlacement,type PhotoMatte} from './photo-foreground';
export type PrintPoint = [number, number];
export type PrintTone = 'gold' | 'ice' | 'alpine';
export type PrintShape = 'portrait' | 'landscape';
export type PrintVideoResolution = '720' | '1080' | '2160';
export type PrintVideoFps = 30 | 60;

export const DEFAULT_MAP_REVEAL = 56;
export function levelPrintHorizon(percent = DEFAULT_MAP_REVEAL): PrintPoint[] {
  const fraction = percent / 100;
  return [[0,fraction],[1,fraction]];
}
export function revealPrintHorizon(points: PrintPoint[], percent: number): PrintPoint[] {
  // Move the whole traced skyline without flattening its shape.
  const edges = [points[0][1],points.at(-1)![1]];
  const offset = percent / 100 - (edges[0]+edges[1])/2;
  return points.map(([x,y])=>[x,Math.min(1,Math.max(0,y+offset))]);
}
export function printHorizonReveal(points: PrintPoint[]): number {
  return Math.round(50*(points[0][1]+points.at(-1)![1]));
}

export function printVideoSpec(orientation: PrintShape, resolution: PrintVideoResolution, fps: PrintVideoFps) {
  const short = Number(resolution), long = short * 16 / 9;
  const width=orientation==='portrait'?short:long, height=orientation==='portrait'?long:short;
  const bitrate = (resolution==='2160'?24_000_000:resolution==='1080'?9_000_000:4_000_000) * (fps===60?1.25:1);
  return {orientation,resolution,width,height,fps,bitrate,frames:Math.round(PRINT_FILM_MS*fps/1000),canUseRecorder:resolution!=='2160'&&fps===30};
}
export type PrintVideoSpec = ReturnType<typeof printVideoSpec>;

export interface PrintOptions {
  title: string; subtitle: string; date: string; weather: string;
  center?: PrintPoint; tone: PrintTone; shape: PrintShape;
  bearing: number; zoom: number; opacity: number; feather: number;
  mode: 'foreground' | 'sky' | 'all'; foregroundHeight?:number; horizon: PrintPoint[]; pin: boolean; cone: boolean;
  attribution: string[];
}

export const printThemes = {
  gold: {land:'rgba(0,0,0,0)', water:'#6d9ab0',park:'rgba(0,0,0,0)',building:'rgba(0,0,0,0)', road:'#ecc689',roadCase:'rgba(0,0,0,0)',label:'#fff1cd',accent:'#f65660',roadWidth:.67},
  ice: {land:'rgba(0,0,0,0)',water:'#80b0c6',park:'rgba(0,0,0,0)',building:'rgba(0,0,0,0)',road:'#e5faff',roadCase:'rgba(0,0,0,0)',label:'#f4fcff',accent:'#ff5260',roadWidth:.7},
  alpine: {land:'#607586',water:'#7893ae',park:'rgba(45,58,82,.18)',building:'rgba(0,0,0,0)',road:'#c9dbe8',roadCase:'rgba(0,0,0,0)',label:'#edf7ff',accent:'#ff5260',roadWidth:.48},
} satisfies Record<PrintTone, Record<string, string | number>>;

export function printGeometry(shape: PrintShape) {
  return shape==='portrait' ? {width:900,height:1320,x:44,y:44,w:812,h:1090,footer:63} : {width:1200,height:1020,x:44,y:44,w:1112,h:753,footer:63};
}

export function horizonWithPoint(points: PrintPoint[], x: number, y: number): PrintPoint[] {
  const clamp=(n:number)=>Math.min(1,Math.max(0,n));
  x=clamp(x); y=clamp(y);
  const updated=points.filter(([px])=>px!==0&&px!==1? Math.abs(px-x)>.024:true).map(([px,py]):PrintPoint=>[px,Math.abs(px-x)<.024?y:py]);
  if(x>=.024&&x<=.976)updated.push([x,y]);
  return updated.sort((a,b)=>a[0]-b[0]);
}

export function scaleBar(latitude: number, zoom: number, target = 155) {
  const metresPerPixel=40075016.686*Math.cos(latitude*Math.PI/180)/(512*2**zoom);
  const targetMetres=target*metresPerPixel;
  const magnitude=10**Math.floor(Math.log10(targetMetres));
  const metres=([5,2,1].find(m=>m*magnitude<=targetMetres)??1)*magnitude;
  return {pixels:metres/metresPerPixel, metres, text:metres>=1000?`${metres/1000} km`:`${metres} m`};
}

function fill(ctx:CanvasRenderingContext2D,color:string,x:number,y:number,w:number,h:number) {
  ctx.fillStyle=color;ctx.fillRect(x,y,w,h);
}
const printFamily='"Noto Sans SC", "Noto Sans", sans-serif';
function caption(ctx:CanvasRenderingContext2D,value:string,x:number,y:number,size:number,max:number,font=printFamily,weight='500') {
  if(!value)return;
  ctx.font=`${weight} ${size}px ${font}`;
  const maxChars=Array.from(value); let text=value;
  while(maxChars.length>0&&ctx.measureText(text).width>max){maxChars.pop();text=maxChars.join('')+'…';}
  ctx.fillText(text,x,y);
}
export function paintPhotoPrint(output:HTMLCanvasElement, photo:CanvasImageSource, photoSize:PrintPoint, map:HTMLCanvasElement|undefined, options:PrintOptions, withPaper=true, matte?:PhotoMatte) {
  const g=printGeometry(options.shape), ctx=output.getContext('2d');
  if(!ctx)throw new Error('此设备无法生成相纸。');
  const {x,y,w,h,footer}=g, t=printThemes[options.tone];
  ctx.setTransform(output.width/(withPaper?g.width:w),0,0,output.height/(withPaper?g.height:h+footer),0,0);
  if(withPaper)fill(ctx,'#f8f5ed',0,0,g.width,g.height);
  ctx.save();ctx.translate(withPaper?x:0,withPaper?y:0);
  const cover=Math.max(w/photoSize[0],h/photoSize[1]);const pw=photoSize[0]*cover, ph=photoSize[1]*cover;
  ctx.save();ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();
  if(options.mode==='foreground'&&matte&&map){
    // Back to front: map, isolated subject, then the unchanged postcard graphics.
    fill(ctx,options.tone==='gold'?'#2d2520':options.tone==='ice'?'#324957':'#607586',0,0,w,h);
    ctx.globalAlpha=options.opacity;ctx.drawImage(map,0,0,w,h);ctx.globalAlpha=1;
    const layer=document.createElement('canvas');
    layer.width=Math.ceil(w*ctx.getTransform().a);layer.height=Math.ceil(h*ctx.getTransform().d);
    const lc=layer.getContext('2d')!;
    lc.scale(layer.width/w,layer.height/h);
    const rect=foregroundPlacement(photoSize[0],photoSize[1],w,h,options.foregroundHeight??.52,matte.bounds);
    lc.imageSmoothingQuality='high';lc.drawImage(photo,rect.x,rect.y,rect.width,rect.height);
    lc.globalCompositeOperation='destination-in';lc.drawImage(matte.mask,rect.x,rect.y,rect.width,rect.height);
    ctx.drawImage(layer,0,0,w,h);
    layer.width=layer.height=1;
  }else{
    ctx.drawImage(photo,(w-pw)/2,(h-ph)/2,pw,ph);
  }
  if(map&&options.mode!=='foreground'){
    const layer=document.createElement('canvas');layer.width=output.width;layer.height=Math.ceil(layer.width*h/w);
    const lc=layer.getContext('2d')!;lc.scale(layer.width/w,layer.height/h);
    lc.drawImage(map,0,0,w,h);
    if(options.mode==='sky'){
      lc.globalCompositeOperation='destination-in';
      lc.fillStyle='#fff'; if(options.feather)lc.filter=`blur(${options.feather*layer.width/w}px)`;
      lc.beginPath();lc.moveTo(-w,-h);lc.lineTo(w*2,-h);lc.lineTo(w*2,h*options.horizon.at(-1)![1]);
      for(const [px,py] of [...options.horizon].reverse())lc.lineTo(px*w,py*h);
      lc.lineTo(-w,h*options.horizon[0][1]);lc.closePath();lc.fill();
    }
    ctx.save();
    if(options.mode==='sky'){
      const cut=Math.min(h,Math.max(...options.horizon.map(([,y])=>y))*h+options.feather*4+1);
      ctx.beginPath();ctx.rect(0,0,w,cut);ctx.clip();
    }
    ctx.globalAlpha=options.opacity;ctx.drawImage(layer,0,0,w,h);
    ctx.restore();layer.width=layer.height=1;
  }
  let shade=ctx.createLinearGradient(0,0,0,h);shade.addColorStop(0,'#070c14a3');shade.addColorStop(.23,'#070c1400');shade.addColorStop(.74,'#070c1400');shade.addColorStop(1,'#070c148c');ctx.fillStyle=shade;ctx.fillRect(0,0,w,h);
  ctx.fillStyle='#fff';caption(ctx,options.title||'Travel Print',33,83,61,w-68,printFamily,'italic 700');caption(ctx,options.subtitle,35,114,21,w-70,printFamily,'700');
  if(map&&options.center){
    const cx=w/2,cy=h/2;
    if(options.pin){
      if(options.cone){const end= Math.max(w,h)*.17,theta=(options.bearing-90)*Math.PI/180;
        const fan=ctx.createRadialGradient(cx,cy,0,cx,cy,end);fan.addColorStop(0,t.accent);fan.addColorStop(1,t.accent+'00');ctx.fillStyle=fan;ctx.beginPath();ctx.moveTo(cx,cy);ctx.arc(cx,cy,end,theta-.42,theta+.42);ctx.closePath();ctx.fill();}
      ctx.beginPath();ctx.arc(cx,cy,8,0,Math.PI*2);ctx.fillStyle=t.accent;ctx.fill();ctx.lineWidth=3;ctx.strokeStyle='#fff';ctx.stroke();
    }
    const sy=h-92,sx=88,range=scaleBar(options.center[1],options.zoom);
    ctx.fillStyle='#fff';caption(ctx,'N',39,sy-22,16,25);ctx.beginPath();ctx.moveTo(45,sy-17);ctx.lineTo(35,sy+24);ctx.lineTo(45,sy+16);ctx.lineTo(55,sy+24);ctx.closePath();ctx.fill();
    fill(ctx,'#fff',sx,sy+9,range.pixels,5);fill(ctx,'#24282e',sx+range.pixels*.25,sy+10,range.pixels*.25,3);
    ctx.fillStyle='#fff';caption(ctx,'0',sx,sy+4,14,30);caption(ctx,range.text,sx+range.pixels-12,sy+4,14,78);
  }
  ctx.restore();
  fill(ctx,'#161918',0,h,w,footer);
  ctx.fillStyle='#f8f4e8';caption(ctx,options.title||'Travel Print',22,h+24,20,w*.5,printFamily,'700');
  const signed=(n:number,p:string,m:string)=>`${Math.abs(n).toFixed(4)}° ${n<0?m:p}`;
  const coordinates=options.center?`${signed(options.center[1],'N','S')}  ${signed(options.center[0],'E','W')}`:'';
  ctx.fillStyle='#ddd9cb';caption(ctx,[coordinates,options.date,options.weather].filter(Boolean).join('  ·  '),22,h+46,13,w*.53,printFamily);
  ctx.textAlign='right';ctx.fillStyle='#e1ddcf';
  const credits=options.attribution.join(' · '), max=w*.45;
  ctx.font='500 11px '+printFamily;
  const lines:string[]=[];let current='';
  for(const word of credits.split(/\s+/)){
    if(current&&ctx.measureText(current+' '+word).width>max){lines.push(current);current=word;}else current=current?current+' '+word:word;
  }
  if(current)lines.push(current);
  const creditSize=Math.min(11,44/Math.max(1,lines.length));
  lines.forEach((line,i)=>caption(ctx,line,w-18,h+Math.min(42,15+creditSize)+(i-(lines.length-1)/2)*creditSize,creditSize,max));
  ctx.textAlign='left';
  ctx.restore();
}

const ease=(x:number)=>{x=Math.min(1,Math.max(0,x));return x*x*(3-2*x);};
export const PRINT_FILM_MS=5700;
export const PRINT_FILM_HOLD_MS=3500;

export function printFilmLayout(width:number,height:number,cardWidth:number,cardHeight:number) {
  const wide=width>height, unit=Math.min(width,height);
  if(wide!==(cardWidth>cardHeight))throw new Error('视频与相纸的方向必须一致。');
  // The reference's upright sheet uses most of the area above the slot,
  // with a small, intentional top margin rather than a large blank panel.
  const card=Math.min(width*(wide?.83:.78),height*(wide?.70:.64)*cardWidth/cardHeight);
  return {wide,unit,card,slotY:height*(wide?.825:.801),panelWidth:Math.min(width,unit*1.47)};
}

export function printFilmCardScale(video:Pick<PrintVideoSpec,'width'|'height'|'orientation'>):number {
  const g=printGeometry(video.orientation);
  return Math.max(1,printFilmLayout(video.width,video.height,g.width,g.height).card/g.width);
}

export function paintPrintFilm(canvas:HTMLCanvasElement, print:HTMLCanvasElement, elapsed:number) {
  const c=canvas.getContext('2d');if(!c)return;
  const {width:w,height:h}=canvas, p=elapsed/1000;
  const {unit,card:size,slotY:ySlot,panelWidth}=printFilmLayout(w,h,print.width,print.height);
  const ch=size*print.height/print.width, reveal=ease(p/1.65), turn=ease((p-1.9)/.85)*Math.PI;
  const cardY=ySlot-ch*reveal-h*.037*reveal-Math.sin(ease((p-1.5)/2)*Math.PI)*h*.045;
  const sx=Math.cos(turn), cy=cardY+ch/2;
  fill(c,'#f4f2ee',0,0,w,h);
  c.save();c.beginPath();c.rect(0,0,w,ySlot);c.clip();c.translate(w/2,cy);c.rotate((p>2.6?-.034:0)*ease((p-2.6)/.5));c.scale(Math.max(.015,Math.abs(sx)),1);
  // Feather the silhouette in small alpha layers instead of blurring a 4K canvas every frame.
  c.fillStyle='#29251e10';
  for(let i=7;i>0;i--){
    const spread=unit*.0014*i;
    c.beginPath();c.roundRect(-size/2+unit*.01-spread,-ch/2+unit*.018-spread,size+spread*2,ch+spread*2,spread+unit*.003);c.fill();
  }
  if(sx<0)c.drawImage(print,-size/2,-ch/2,size,ch);
  else{
    fill(c,'#262428',-size/2,-ch/2,size,ch);
    const sheen=c.createLinearGradient(-size/2,0,size/2,0);sheen.addColorStop(0,'#ffffff00');sheen.addColorStop(.58,'#ffffff22');sheen.addColorStop(1,'#ffffff00');
    c.fillStyle=sheen;c.fillRect(-size/2,-ch/2,size,ch);
    fill(c,'#414249',-size/2,-ch/2,size,ch*.047);fill(c,'#414249',-size/2,ch*.40,size,ch*.10);
    c.fillStyle='#eeeae0';caption(c,'TRAVEL STUDIO   ·   KEEP FLAT',-size*.45,-ch*.465,size*.025,size*.9,printFamily,'700');
    caption(c,'TRAVEL STUDIO',-size*.45,ch*.465,size*.065,size*.9,printFamily,'italic 700');
  }
  c.restore();
  const surface=c.createLinearGradient(0,ySlot,0,h);surface.addColorStop(0,'#647b4f');surface.addColorStop(1,'#465c37');
  c.fillStyle=surface;c.fillRect(0,ySlot,w,h-ySlot);
  const px=(w-panelWidth)/2;
  fill(c,'#cfcec6',px+panelWidth*.08,ySlot+h*.028,panelWidth*.84,h*.030);
  fill(c,'#242423',px+panelWidth*.105,ySlot+h*.035,panelWidth*.79,h*.016);
  for(const [x,r,color] of [[.09,.051,'#e0e2d9'],[.91,.035,'#f07356']] as const){c.beginPath();c.arc(px+panelWidth*x,h*.94,unit*r,0,Math.PI*2);c.fillStyle=color;c.fill();}
  c.fillStyle='#f7f1db';c.textAlign='center';caption(c,'Travel Studio',w*.5,h*.95,unit*.056,panelWidth*.51,printFamily,'italic 700');c.textAlign='left';
}
