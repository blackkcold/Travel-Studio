import {env,InferenceSession,Tensor} from 'onnxruntime-web/wasm';

const MODEL='https://huggingface.co/voyagerfromeast/skyseg/resolve/d76f97cf68f049654f087d78d071dfd7505b2561/skyseg_fp16.onnx';
const HASH='74d87f4a69378a610a6be662f859c38cfbdfdd75ff74bbfc54842965ed6fc9f7';
const SIZE=320, FEATURES=SIZE*SIZE;
env.wasm.numThreads=1;
// Pin and bundle this runtime's WASM asset with Vite; photo pixels never go onto the network.
env.wasm.wasmPaths={wasm:new URL('../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm',import.meta.url).href};
let session:Promise<InferenceSession>|undefined;
function openModel(){
  if(!session)session=(async()=>{
    const res=await fetch(MODEL,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(180_000)});
    if(!res.ok)throw new Error('无法下载本地抠图模型。');
    const data=await res.arrayBuffer();
    if(data.byteLength!==88_084_505)throw new Error('抠图模型文件不完整。');
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),n=>n.toString(16).padStart(2,'0')).join('');
    if(hash!==HASH)throw new Error('抠图模型校验失败。');
    return InferenceSession.create(data,{executionProviders:['wasm'],graphOptimizationLevel:'all'});
  })().catch(error=>{session=undefined;throw error;});
  return session;
}

let queue=Promise.resolve();
globalThis.addEventListener('message',(event:MessageEvent<{id:number,rgba:ArrayBuffer}>)=>{
  const {id,rgba}=event.data;
  queue=queue.then(async()=>{
    try{
      const model=await openModel();
      postMessage({id,stage:'identifying'});
      const pixels=new Uint8ClampedArray(rgba),data=new Float32Array(FEATURES*3);
      const mean=[.485,.456,.406],sd=[.229,.224,.225];
      for(let c=0;c<3;c++)for(let i=0;i<FEATURES;i++)data[c*FEATURES+i]=(pixels[4*i+c]/255-mean[c])/sd[c];
      const input=new Tensor('float32',data,[1,3,SIZE,SIZE]);
      const result=await model.run({[model.inputNames[0]]:input},[model.outputNames[0]]);
      const sky=result[model.outputNames[0]], [height,width]=sky.dims.slice(-2);
      const raw=sky.data;
      if(raw.length!==width*height||!width||!height||sky.type!=='float32')throw new Error('抠图模型未返回有效蒙版。');
      const alpha=new Uint8Array(width*height);
      let lo=Infinity,hi=-Infinity;
      for(const value of raw as Float32Array){lo=Math.min(lo,value);hi=Math.max(hi,value);}
      if(!Number.isFinite(hi)||hi-lo<.04)throw new Error('这张照片没有可区分的前景和天空。');
      for(let i=0;i<alpha.length;i++){
        const s=(Number(raw[i])-lo)/(hi-lo);
        // Preserve low-confidence objects; use a soft band around the upstream sky threshold.
        alpha[i]=Math.round(255*Math.max(0,Math.min(1,1-(s-.13)/.19)));
      }
      postMessage({id,width,height,alpha:alpha.buffer},{transfer:[alpha.buffer]});
    }catch(e){postMessage({id,error:e instanceof Error?e.message:'前景识别失败。'});}
  });
});

