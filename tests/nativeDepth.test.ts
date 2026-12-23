import {afterEach,describe,expect,it,vi} from 'vitest';
import {forwardNative,hasNativeDepth,nativeDepth,requestNative} from '../src/app/spatial/nativeDepth';

const rgba=new Uint8ClampedArray([1,2,3,255,4,5,6,255,7,8,9,255,10,11,12,255]);
function host(extra:Record<string,unknown>={},url='https://appassets.androidplatform.net'){
  const w={location:new URL(url),...extra};
  vi.stubGlobal('window',Object.assign(w,{top:w}));
}
function answer(msg:string,backend='LiteRT',bad=false){
  const {kind,id}=JSON.parse(msg);
  const depth=new Float32Array(518*518);
  depth.set([1,2]);depth.set([3,bad?NaN:4],518);
  return JSON.stringify({kind,id,backend,depth:Buffer.from(depth.buffer).toString('base64')});
}
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
describe('native depth isolation, codec and fallback',()=>{
  it('only uses a local top-level bridge; no remote or invalid input',async()=>{
    const postMessage=vi.fn();
    host({TravelDepthNative:{postMessage}},'https://example.org');
    expect(hasNativeDepth()).toBe(false);
    host({TravelDepthNative:{postMessage}});
    expect(hasNativeDepth()).toBe(true);
    expect(await nativeDepth(rgba,1,2)).toBeUndefined();
    expect(await nativeDepth(rgba,519,2)).toBeUndefined();
    expect(postMessage).not.toHaveBeenCalled();
  });
  it('replicates right/bottom padding, strips alpha, matches token and crops output',async()=>{
    let request='';
    const port={onmessage:null as null|((e:{data:string})=>void),postMessage(msg:string){
      request=msg;
      port.onmessage!({data:answer(JSON.stringify({kind:'travel-depth-v1',id:-1}))});
      port.onmessage!({data:answer(msg)});
    }};
    host({TravelDepthNative:port});
    const r=await nativeDepth(rgba,2,2);
    expect(JSON.parse(request)).toMatchObject({width:2,height:2});
    const packed=Buffer.from(JSON.parse(request).rgb,'base64');
    expect([...packed.subarray(0,9)]).toEqual([1,2,3,4,5,6,4,5,6]);
    expect([...packed.subarray(-3)]).toEqual([10,11,12]);
    expect(r?.raw).toEqual(new Float32Array([1,2,3,4]));
    expect(port.onmessage).toBe(null);
  });
  it('accepts Apple replies and rejects truncated or non-finite responses',async()=>{
    for(const variant of ['ok','invalid','broken']){
      const postMessage=async(msg:string)=>variant==='broken'?'?':answer(msg,'Core ML',variant==='invalid');
      host({webkit:{messageHandlers:{travelDepth:{postMessage}}}},'http://127.0.0.1:41731/test/index.html');
      const r=await nativeDepth(rgba,2,2);
      if(variant==='ok')expect(r?.backend).toBe('Core ML');else expect(r).toBeUndefined();
    }
  });
  it('registers and removes Windows listener, returns transferred depth',async()=>{
    let cb:((e:{data:string})=>void)|undefined;
    const removeEventListener=vi.fn();
    const webview={postMessage:(msg:string)=>cb!({data:answer(msg,'Windows ML')}),
      addEventListener:(_:string,fn:typeof cb)=>{cb=fn;},removeEventListener};
    host({chrome:{webview},__travelDepthV1:true},'https://travel-studio.local');
    const postMessage=vi.fn();
    await forwardNative({postMessage} as unknown as Worker,{id:8,token:7,nativeInput:{rgba,width:2,height:2}});
    expect(postMessage.mock.calls[0][0]).toMatchObject({id:8,token:7,nativeResult:{backend:'Windows ML'}});
    expect(removeEventListener).toHaveBeenCalledOnce();
  });
  it('bounds requests and handles cancellation',async()=>{
    vi.useFakeTimers();
    const port={postMessage:vi.fn(),onmessage:null};
    host({TravelDepthNative:port});
    const req=nativeDepth(rgba,2,2);
    expect(await nativeDepth(rgba,2,2)).toBeUndefined();
    await vi.advanceTimersByTimeAsync(16_000);
    expect(await req).toBeUndefined();
    const cancel=new AbortController(),cancelled=nativeDepth(rgba,2,2,cancel.signal);
    cancel.abort();
    await expect(cancelled).rejects.toMatchObject({name:'AbortError'});
    expect(port.onmessage).toBe(null);
  });
  it('leaves the worker input intact for fallback',async()=>{
    const events=new EventTarget();
    vi.stubGlobal('addEventListener',events.addEventListener.bind(events));
    vi.stubGlobal('removeEventListener',events.removeEventListener.bind(events));
    vi.stubGlobal('postMessage',(msg:{id:number;token:number},options:StructuredSerializeOptions)=>{
      const {id,token}=structuredClone(msg,options);
      events.dispatchEvent(new MessageEvent('message',{data:{id,token,nativeResult:null}}));
    });
    expect(await requestNative(1,rgba,2,2)).toBeUndefined();
    expect(rgba.byteLength).toBe(16);
  });
});

describe('native graph and device diagnostics',()=>{
  const send=async(mode:'npu'|'gpu'|'native'='npu',shape:'dynamic'|'square'='square')=>{
    const postMessage=vi.fn();
    await forwardNative({postMessage} as unknown as Worker,{id:9,token:42,
      nativeInput:{rgba,width:2,height:2,options:{mode,shape}}});
    return postMessage.mock.calls[0][0];
  };
  it('does not run a fixed Core ML graph in place of a non-square dynamic graph',async()=>{
    const postMessage=vi.fn(async(msg:string)=>JSON.stringify({...JSON.parse(answer(msg,'Core ML')),
      shape:'square',provider:'CoreML',policy:'cpu-and-ane'}));
    host({webkit:{messageHandlers:{travelDepth:{postMessage}}}},'http://127.0.0.1:41731/fixture/index.html');
    expect(await send('npu','dynamic')).toMatchObject({nativeError:'shape-unsupported',nativeResult:null});
    expect(postMessage).not.toHaveBeenCalled();
    expect((await send()).nativeResult).toMatchObject({shape:'square',policy:'cpu-and-ane'});
    expect(JSON.parse(postMessage.mock.calls[0][0])).toMatchObject({mode:'npu',shape:'square',width:2,height:2});
  });
  it('only relays bounded, allowlisted host diagnostics and tracks the actual provider fallback',async()=>{
    const port={onmessage:null as null|((e:{data:string})=>void),postMessage(msg:string){
      const r={...JSON.parse(answer(msg,'Android ORT')),provider:'NNAPI',policy:'nnapi',shape:'square',
        initMs:204.6,inferMs:49,modelHash:'f'.repeat(64),fallback:'runtime-unavailable',serial:'sensitive'};
      port.onmessage!({data:JSON.stringify(r)});
    }};
    host({TravelDepthNative:port});
    const r=(await send()).nativeResult;
    expect(r).toMatchObject({provider:'NNAPI',policy:'nnapi',shape:'square',initMs:205,inferMs:49,
      modelHash:'f'.repeat(64),fallback:'runtime-unavailable'});
    expect(r).not.toHaveProperty('serial');
  });
  it('rejects stale graph labels and unexpected providers, without penalizing shape skips',async()=>{
    let shape='dynamic',provider='UNKNOWN';
    const port={onmessage:null as null|((e:{data:string})=>void),postMessage(msg:string){
      port.onmessage!({data:JSON.stringify({...JSON.parse(answer(msg)),shape,provider,policy:'gpu',
        modelHash:'x'.repeat(64),initMs:-12,inferMs:5e6,fallback:'secret'})});
    }};
    host({TravelDepthNative:port});
    for(let i=0;i<3;i++)expect((await send('gpu')).nativeError).toBe('shape-unsupported');
    shape='square';
    expect((await send('gpu')).nativeError).toBe('invalid-reply');
    provider='LiteRT';
    const reply=await send('gpu');
    expect(reply.nativeResult).toEqual({backend:'LiteRT',shape,provider,policy:'gpu',raw:new Float32Array([1,2,3,4])});
  });
  it('uses a longer cold deadline, bounds warm latency and recovers after isolated backoff',async()=>{
    vi.useFakeTimers();
    let success=false;
    const port={onmessage:null as null|((e:{data:string})=>void),postMessage:vi.fn((msg:string)=>{
      if(success)port.onmessage!({data:JSON.stringify({...JSON.parse(answer(msg)),shape:'square',
        provider:'LiteRT',policy:'gpu'})});
    })};
    host({TravelDepthNative:port});
    const first=send('gpu');
    await vi.advanceTimersByTimeAsync(16_000);
    expect(port.onmessage).not.toBeNull();
    await vi.advanceTimersByTimeAsync(29_001);
    expect((await first).nativeError).toBe('native-timeout');
    success=true;
    expect((await send('gpu')).nativeResult.policy).toBe('gpu');
    success=false;
    const second=send('gpu');
    await vi.advanceTimersByTimeAsync(15_001);
    expect((await second).nativeError).toBe('native-timeout');
    const third=send('gpu');
    await vi.advanceTimersByTimeAsync(45_001);
    expect((await third).nativeError).toBe('native-timeout');
    success=true;
    expect((await send('gpu')).nativeError).toBe('native-cooldown');
    expect((await send('native')).nativeResult.provider).toBe('LiteRT');
    await vi.advanceTimersByTimeAsync(5001);
    expect((await send('gpu')).nativeResult.provider).toBe('LiteRT');
    expect(port.postMessage).toHaveBeenCalledTimes(6);
  });
});
