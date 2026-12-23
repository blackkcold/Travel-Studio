/**
 * Optional, offline host bridge. The WebView owns the model and its hash.
 * Only the 518² colour samples cross this boundary, never a file or its metadata.
 * An absent, slow or malformed response is a normal fallback to the web runtime.
 */
const SIDE=518, plane=SIDE*SIDE, kind='travel-depth-v1', deadline=15_000, coldDeadline=45_000;
const backends=new Set(['Core ML','Windows ML','LiteRT','Android ORT','LiteRT GPU','LiteRT CPU']);
export type NativeOptions={mode?:'auto'|'cpu'|'gpu'|'npu'|'native';shape?:'dynamic'|'square'};
export type NativeResult={raw:Float32Array;backend:string;shape?:NativeOptions['shape'];provider?:string;
  modelHash?:string;policy?:string;initMs?:number;inferMs?:number;fallback?:string};
const modes=new Set(['auto','cpu','gpu','npu','native']);
const providers=new Set(['ORT','NNAPI','QNN','NeuroPilot','LiteRT','CoreML','WindowsML']);
const policies=new Set(['cpu','gpu','npu','all','prefer-npu','prefer-gpu','nnapi','cpu-and-gpu','cpu-and-ane']);
const failures=new Set(['native-error','invalid-reply','native-busy','unsupported-device','shape-unsupported',
  'runtime-unavailable','provider-unavailable','compile-failed','inference-failed','model-missing',
  'registration-failed','policy-failed','nnapi-failed','lite-failed','native-timeout','native-cooldown','not-available']);
type State={warm:boolean;failures:number;retryAfter:number};
const health=new WeakMap<object, Map<string,State>>();
type Outcome={result?:NativeResult;error?:string};
let lastFailure:string|undefined;
export const getNativeFailure=()=>lastFailure;

type Listener=(e:MessageEvent)=>void;
type Android={postMessage:(msg:string)=>void;onmessage:Listener|null};
type Apple={postMessage:(msg:string)=>Promise<string>};
type Windows={postMessage:(msg:string)=>void;addEventListener:(type:'message',cb:Listener)=>void;removeEventListener:(type:'message',cb:Listener)=>void};
type Host=Window&{
  TravelDepthNative?:Android;webkit?:{messageHandlers?:{travelDepth?:Apple}};
  chrome?:{webview?:Windows};__travelDepthV1?:boolean
};

function port() {
  if(typeof window==='undefined'||window.top!==window)return;
  const w=window as Host, {origin}=w.location;
  if(origin==='https://appassets.androidplatform.net'&&w.TravelDepthNative?.postMessage)
    return {android:w.TravelDepthNative};
  if(origin==='http://127.0.0.1:41731'&&w.webkit?.messageHandlers?.travelDepth?.postMessage)
    return {apple:w.webkit.messageHandlers.travelDepth};
  if(origin==='https://travel-studio.local'&&w.__travelDepthV1===true&&w.chrome?.webview?.postMessage)
    return {windows:w.chrome.webview};
}
export function hasNativeDepth(){return Boolean(port());}

function valid(pixels:Uint8ClampedArray,w:number,h:number) {
  return Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&w<=SIDE&&h<=SIDE&&
    pixels instanceof Uint8ClampedArray&&pixels.length===4*w*h;
}

function encode(rgba:Uint8ClampedArray,w:number,h:number) {
  const packed=new Uint8Array(plane*3);
  for(let j=0,y=0;y<SIDE;y++){
    const row=Math.min(h-1,y)*w;
    for(let x=0;x<SIDE;x++){
      const p=(row+Math.min(w-1,x))*4;
      packed[j++]=rgba[p];packed[j++]=rgba[p+1];packed[j++]=rgba[p+2];
    }
  }
  let text='';
  for(let i=0;i<packed.length;i+=8192)text+=String.fromCharCode(...packed.subarray(i,i+8192));
  return btoa(text);
}
function decode(depth:string,backend:string,w:number,h:number):NativeResult|undefined{
  if(!backends.has(backend)||typeof depth!=='string'||depth.length!==4*Math.ceil(plane*4/3))return;
  const data=atob(depth);
  if(data.length!==plane*4)return;
  const bytes=new Uint8Array(data.length);
  for(let i=0;i<bytes.length;i++)bytes[i]=data.charCodeAt(i);
  const floats=new DataView(bytes.buffer),raw=new Float32Array(w*h);
  let lo=Infinity,hi=-Infinity;
  for(let y=0;y<SIDE;y++)for(let x=0;x<SIDE;x++){
    const value=floats.getFloat32(4*(y*SIDE+x),true);
    if(!Number.isFinite(value))return;
    if(y<h&&x<w){raw[y*w+x]=value;lo=Math.min(lo,value);hi=Math.max(hi,value);}
  }
  if(hi-lo<1e-5||!Number.isFinite(hi-lo))return;
  return {backend,raw};
}
let serial=0, pending=false;
async function dispatch(rgba:Uint8ClampedArray,width:number,height:number,signal?:AbortSignal,options?:NativeOptions):Promise<Outcome>{
  signal?.throwIfAborted();
  const p=port();
  const mode=options?.mode??'auto';
  // Legacy callers use the old square wire format. Worker calls specify how to build the graph.
  const shape=options?.shape??'square';
  if(!p||!valid(rgba,width,height)||!modes.has(mode)||(shape!=='square'&&shape!=='dynamic'))return {error:'not-available'};
  if(pending)return {error:'native-busy'};
  if(!p.android&&shape==='dynamic'&&(width<=504||height<=504))return {error:'shape-unsupported'};
  const channel=p.android??p.apple??p.windows!;
  let cache=health.get(channel);
  if(!cache){cache=new Map();health.set(channel,cache);}
  const key=mode+'/'+shape;
  const state=cache.get(key)??{warm:false,failures:0,retryAfter:0};
  if(state.retryAfter>Date.now())return {error:'native-cooldown'};
  const id=++serial,payload=JSON.stringify({kind,id,width,height,mode,shape,rgb:encode(rgba,width,height)});
  pending=true;
  try{
    return await new Promise<Outcome>((resolve,reject)=>{
      let finished=false;
      const done=(out:Outcome,aborted=false)=>{
        if(finished)return;
        finished=true;
        clearTimeout(timer);signal?.removeEventListener('abort',cancel);
        if(p.android?.onmessage===listener)p.android.onmessage=null;
        p.windows?.removeEventListener('message',listener);
        if(aborted){reject(signal?.reason);return}
        if(out.result)cache.set(key,{warm:true,failures:0,retryAfter:0});
        else if(out.error!=='shape-unsupported'&&out.error!=='native-busy'){
          const n=Math.min(6,state.failures+1);
          cache.set(key,{warm:false,failures:n,retryAfter:n<2?0:Date.now()+Math.min(60_000,5000*2**(n-2))});
        }
        resolve(out);
      };
      const cancel=()=>done({},true);
      const receive=(value:unknown)=>{
        if(finished)return;
        if(typeof value!=='string'||value.length>1_450_000){done({error:'invalid-reply'});return}
        if(value==='!'){done({error:'native-error'});return}
        try{
          const r=JSON.parse(value);
          if(r?.kind!==kind||r.id!==id)return;
          if(failures.has(r.error)){done({error:r.error});return}
          if(options&&(r.shape!==shape||!providers.has(r.provider)||!policies.has(r.policy))){
            done({error:r.shape!==shape?'shape-unsupported':'invalid-reply'});return;
          }
          const result=decode(r.depth,r.backend,width,height);
          if(!result){done({error:'invalid-reply'});return}
          if(options){
            result.shape=shape;
            result.provider=r.provider;
            result.policy=r.policy;
            if(typeof r.modelHash==='string'&&/^[0-9a-f]{64}$/.test(r.modelHash))result.modelHash=r.modelHash;
            if(failures.has(r.fallback))result.fallback=r.fallback;
            for(const k of ['initMs','inferMs'] as const)
              if(Number.isFinite(r[k])&&r[k]>=0&&r[k]<=coldDeadline)result[k]=Math.round(r[k]);
          }
          done({result});
        }catch{done({error:'invalid-reply'})}
      };
      const listener:Listener=e=>receive(e.data);
      const timer=setTimeout(()=>done({error:'native-timeout'}),options&&!state.warm?coldDeadline:deadline);
      signal?.addEventListener('abort',cancel,{once:true});
      try{
        if(p.apple)void p.apple.postMessage(payload).then(receive,()=>done({error:'native-error'}));
        else if(p.android){p.android.onmessage=listener;p.android.postMessage(payload);}
        else if(p.windows){p.windows.addEventListener('message',listener);p.windows.postMessage(payload);}
        else done({error:'not-available'});
      }catch{done({error:'native-error'})}
    });
  }finally{pending=false;}
}
export async function nativeDepth(rgba:Uint8ClampedArray,width:number,height:number,signal?:AbortSignal,options?:NativeOptions):Promise<NativeResult|undefined>{
  return (await dispatch(rgba,width,height,signal,options)).result;
}

// The token disambiguates successive regions inside one job.
export type NativeJob={id:number;token?:number;nativeInput:{rgba:Uint8ClampedArray;width:number;height:number;options?:NativeOptions}};
export async function forwardNative(worker:Worker,msg:NativeJob,signal?:AbortSignal) {
  const {id,token,nativeInput:{rgba,width,height,options}}=msg;
  const out:Outcome=await dispatch(rgba,width,height,signal,options).catch(()=>({error:'native-error'}));
  if(!signal?.aborted)worker.postMessage({id,token,nativeResult:out.result??null,nativeError:out.error},
    out.result?[out.result.raw.buffer as ArrayBuffer]:[]);
}
export function requestNative(id:number,rgba:Uint8ClampedArray,width:number,height:number,options?:NativeOptions):Promise<NativeResult|undefined> {
  lastFailure=undefined;
  if(!valid(rgba,width,height)){lastFailure='shape-unsupported';return Promise.resolve(undefined)}
  const token=++serial,copy=rgba.slice();
  return new Promise(resolve=>{
    const finish=(v?:NativeResult,error?:string)=>{
      clearTimeout(timer);globalThis.removeEventListener('message',listener);
      lastFailure=v?undefined:(error&&failures.has(error)?error:'native-error');
      resolve(v);
    };
    const listener=({data}:MessageEvent)=>{
      if(data?.id!==id||data.token!==token||!('nativeResult' in data))return;
      const r=data.nativeResult;
      finish(r?.raw instanceof Float32Array&&r.raw.length===width*height&&backends.has(r.backend)?r:undefined,data.nativeError);
    };
    const timer=setTimeout(()=>finish(undefined,'native-timeout'),(options?coldDeadline:deadline)+2000);
    globalThis.addEventListener('message',listener);
    try{globalThis.postMessage({id,token,nativeInput:{rgba:copy,width,height,options}},{transfer:[copy.buffer]});}
    catch{finish();}
  });
}
