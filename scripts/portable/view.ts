import exifr from 'exifr';
import { inspectImageHeader, PHOTO_LIMITS } from '../../src/photo';
import { createStage, type Stage } from '../../src/app/spatial/stage';
import { writeGaussianPly } from '../../src/app/spatial/gaussianPly';
import type { GaussianCloud } from '../../src/app/spatial/types';

const get = <T extends HTMLElement = HTMLElement>(id:string) => document.getElementById(id) as T;
const status = (message:string) => { get('status').textContent = message; };
const issue = (error:unknown) => status(error instanceof Error ? error.message : '操作失败，请再试一次。');
const canvas = document.querySelector('canvas')!;
const photo = get<HTMLImageElement>('photo'), file = get<HTMLInputElement>('file');
const quality = get<HTMLSelectElement>('quality');
if (matchMedia('(pointer: coarse)').matches || navigator.hardwareConcurrency < 4) quality.value='lite';

function bytes(id:string) {
  const encoded = get(id).textContent!;
  const fast = (Uint8Array as {fromBase64?:(v:string)=>Uint8Array<ArrayBuffer>}).fromBase64;
  if (fast) return fast(encoded);
  const result = new Uint8Array(encoded.length / 4 * 3 - (encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0));
  for (let p=0,i=0;p<encoded.length;p+=65536) {
    const chunk = atob(encoded.slice(p,p+65536));
    for (let j=0;j<chunk.length;j++) result[i++]=chunk.charCodeAt(j);
  }
  return result;
}
const workerURL = (id:string) => URL.createObjectURL(new Blob([get(id).textContent!],{type:'text/javascript'}));
const inferURL = workerURL('worker'), liftURL = workerURL('lift');
let stage:Stage|undefined, cloud:GaussianCloud|undefined, current:File|undefined, running:AbortController|undefined;
function run(url:string, job:object, transfer:Transferable[], signal:AbortSignal) {
  return new Promise<any>((resolve,reject)=>{
    const worker = new Worker(url);
    const stop = () => { worker.terminate(); clearTimeout(timer); signal.removeEventListener('abort',cancel); };
    const cancel = () => { stop(); reject(new Error('已取消。')); };
    const fail = (s:string) => { stop(); reject(new Error(s)); };
    const timer = setTimeout(()=>fail('计算超时，请尝试轻量重建。'),quality.value==='fine'?450000:180000);
    signal.addEventListener('abort',cancel,{once:true});
    worker.onerror = e => fail(e.message||'无法启动本地线程，请使用新版浏览器打开 HTML。');
    worker.onmessageerror = () => fail('无法读取建模结果。');
    worker.onmessage = ({data}) => {
      if (data.progress) return status(data.progress);
      if (data.error) return fail(data.error);
      stop(); resolve(data);
    };
    try { worker.postMessage(job,transfer); } catch(e) { stop(); reject(e); }
  });
}

function controls(busy:boolean) {
  get('stop').hidden = !busy;
  get('choose').hidden = busy;
  quality.disabled = busy;
  get('again').hidden = busy || !current;
  get('tools').hidden = busy || !cloud;
  get('intro').hidden = busy || !!cloud;
  canvas.hidden = !cloud;
}
async function build(input:File) {
  if (running) return;
  const controller = running = new AbortController();
  const {signal} = controller;
  const start = performance.now();
  let bitmap:ImageBitmap|undefined;
  controls(true);
  try {
    if (!input.size || input.size>PHOTO_LIMITS.maxBytes) throw Error('请使用不超过 100 MiB 的照片。');
    inspectImageHeader(new Uint8Array(await input.slice(0,1048576).arrayBuffer()));
    current=input;
    cloud=undefined;
    canvas.hidden=true;
    photo.src=URL.createObjectURL(input);
    photo.hidden=false;
    status('正在读取照片和本地模型');
    const meta = await exifr.parse(input,{pick:['FocalLengthIn35mmFormat']}).catch(()=>undefined);
    bitmap=await createImageBitmap(input,{imageOrientation:'from-image'});
    signal.throwIfAborted();
    const model=bytes('model').buffer, wasm=bytes('wasm');
    const result=await run(inferURL,{bitmap,model,wasm,quality:quality.value,focal:meta?.FocalLengthIn35mmFormat},
      [bitmap,model,wasm.buffer],signal);
    bitmap = result.bitmap as ImageBitmap;
    signal.throwIfAborted();
    status('正在构建高斯表面和背面');
    const {field}=result;
    const finished=await run(liftURL,{bitmap,field,scene:'space',options:{back:'solid',crop:0,focusX:0,focusY:0}},
      [bitmap,field.depth.buffer],signal);
    cloud=finished.cloud;
    stage??=createStage(canvas,status,()=>{});
    stage.set(cloud!);
    const {accepted,requested,passes,fallback}=field.stats;
    const duration=((performance.now()-start)/1000).toFixed(1);
    status(cloud!.count.toLocaleString('zh-CN')+' 个高斯 · 全图 '+passes.length+' 路 · 精修 '+accepted+'/'+requested+' · '+duration+' 秒'+(fallback?' · '+fallback:''));
  } catch(e) {
    if (signal.aborted) status('已取消，可重新建模。');
    else issue(e);
  } finally {
    bitmap?.close();
    URL.revokeObjectURL(photo.src);
    photo.hidden=true;
    running=undefined;
    controls(false);
  }
}
function save(blob:Blob,suffix:string) {
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download=(current?.name.replace(/\.[^.]+$/,'')||'Travel-Studio')+'-3D.'+suffix;
  document.body.append(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
get('choose').onclick=()=>file.click();
file.onchange=()=>{ const f=file.files?.[0]; file.value=''; if(f) void build(f); };
get('stop').onclick=()=>running?.abort();
get('again').onclick=()=>{if(current) void build(current);};
get('home').onclick=()=>stage?.reset();
get('left').onclick=()=>stage?.orbit(-Math.PI/4,0);
get('right').onclick=()=>stage?.orbit(Math.PI/4,0);
get('credits').onclick=()=>document.querySelector('dialog')!.showModal();
get('ply').onclick=()=>{ try{ if(cloud)save(writeGaussianPly(cloud),'ply'); }catch(e){issue(e);} };
get('png').onclick=()=>{
  if(!stage||!cloud?.camera)return status('保存画面需要 WebGL 2。');
  const {width,height}=cloud.camera, scale=2048/Math.max(width,height);
  const shot=stage.beginExport();
  try{
    shot.render(Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale)))
      .toBlob(blob=>blob?save(blob,'png'):status('无法保存此画面。'),'image/png');
  }catch(e){issue(e);}
  finally{shot.finish();}
};
