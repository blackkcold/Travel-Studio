// Run in a built desktop package with the verified UINT8 graph.
// The native bridge is simulated. WASM executes the actual DA2 Small model.
import {chromium} from 'playwright';
import {createTravelServer} from '../server/serve.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
const directory=resolve(process.env.DIST??'dist');
const file=fs.readdirSync(directory+'/assets').find(x=>/^depth\.worker-.*\.js$/.test(x));
assert(file);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,
  args:['--disable-dev-shm-usage','--disable-gpu','--disable-features=WebGPU']});
const server=createTravelServer({directory});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
try{
  const url='http://127.0.0.1:'+server.address().port;
  const page=await browser.newPage({serviceWorkers:'block'});
  const external=[];
  await page.route('**/*',r=>{
    if(r.request().url().startsWith(url+'/'))return r.continue();
    external.push(new URL(r.request().url()).origin);return r.abort();
  });
  await page.goto(url+'/models/NOTICE.txt');
  const result=await page.evaluate(async file=>{
    const worker=new Worker('/assets/'+file,{type:'module'});
    const canvas=new OffscreenCanvas(850,550),ctx=canvas.getContext('2d');
    for(let y=0;y<550;y+=10)for(let x=0;x<850;x+=10){
      ctx.fillStyle='rgb('+[(x*13+y)%255,(y*7+x)%255,Math.floor(x*.27)].join(',')+')';
      ctx.fillRect(x,y,10,10);
    }
    const run=async(id,compute,quality='lite')=>{
      const bitmap=await createImageBitmap(canvas),attempts=[];
      return new Promise((ok,no)=>{
        const timer=setTimeout(()=>no(new Error('Worker timeout')),210000);
        worker.onmessage=({data})=>{
          if(data.nativeInput){
            const {width,height,options}=data.nativeInput;
            const fail=id===1&&attempts.length>0;
            const mismatch=id===3&&options.shape==='dynamic';
            attempts.push({width,height,...options});
            const raw=Float32Array.from({length:width*height},(_,i)=>((i%width)>>4)%2+(i%width)/500);
            worker.postMessage({id:data.id,token:data.token,
              nativeError:mismatch?'shape-unsupported':fail?'native-timeout':undefined,
              nativeResult:fail||mismatch?null:{raw,backend:'Android ORT',shape:options.shape,
                provider:'ORT',policy:'cpu',initMs:5,inferMs:4,fallback:compute==='npu'?'provider-unavailable':undefined}});
          }
          if(data.error){clearTimeout(timer);no(new Error(data.error))}
          if(data.stats){
            clearTimeout(timer);
            ok({id,attempts,stats:data.stats,valid:data.depth.every(d=>d>=0&&d<=1)&&data.depth.length===data.width*data.height});
          }
        };
        worker.onerror=e=>no(new Error(e.message));
        worker.postMessage({id,bitmap,native:true,compute,quality},[bitmap]);
      });
    };
    try{
      return [
        await run(1,'native'),await run(2,'native'),await run(3,'npu'),
        await run(4,'cpu','fine'),await run(5,'auto'),
      ];
    }finally{worker.terminate()}
  },file);
  const report={file,browser:browser.version(),mode:'native mock with real WASM fallback',external,result};
  console.log(JSON.stringify(report,null,2));
  assert.deepEqual(external,[]);
  assert(result.every(r=>r.valid));
  assert.deepEqual(result.map(r=>r.attempts.length),[2,2,2,0,2]);
  assert.match(result[0].stats.backend,/Android ORT.*WASM/);
  assert.deepEqual(result[0].stats.calls.map(c=>c.native),['ok','failed']);
  assert.equal(result[0].stats.calls[1].reason,'native-timeout');
  assert.equal(result[1].stats.backend,'Android ORT');
  assert(!result[1].stats.fallback&&!result[1].stats.trial);
  assert.deepEqual(result[2].attempts.map(a=>a.shape),['dynamic','square']);
  assert(result[2].attempts.every(a=>a.mode==='npu'));
  assert.equal(result[2].stats.calls[1].policy,'cpu');
  assert.equal(result[2].stats.calls[1].reason,'provider-unavailable');
  assert.equal(result[3].stats.compute,'cpu');
  assert(result[3].stats.calls.every(c=>c.provider==='WASM'&&c.modelHash?.length===64));
  // The striped synthetic image can trip the orientation guard. Verify
  // every full-frame dispatch, plus an explicit reason for a rejected pass.
  const fullCalls=result[3].stats.calls.filter(c=>c.part==='full');
  assert.deepEqual(fullCalls.map(c=>c.mode),['dynamic518','square518','dynamic742']);
  for(const c of fullCalls){
    assert(c.inferMs>0);
    if(!result[3].stats.passes.includes(c.mode))assert(result[3].stats.fallback.includes('远近关系不一致，跳过 '+c.mode));
  }
  assert(result[3].stats.passes.includes('dynamic742'));
  assert.equal(result[4].stats.backend,'Android ORT');
}finally{
  await browser.close();server.closeAllConnections();server.close();
}
