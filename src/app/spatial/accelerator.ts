import * as ort from 'onnxruntime-web/wasm';
import { gpuDepthPack, type Precision } from './depthPacks';
import { depthOutput } from './depthPixels';
import { openSession, validInput, type Engine, type Shape } from './depthRuntime';

export { isGpuDepthSize, saveGpuDepth } from './depthPacks';
export type ComputeMode = 'auto' | 'cpu' | 'gpu' | 'native' | 'npu';
export type Acceleration = {
  backend: 'wasm' | 'webgpu';
  precision: 'uint8' | Precision;
  threads: number;
  fallback?: string;
  trial?: {
    cpuMs:number; gpuMs:number; mae:number;
    cpuFirstMs:number; gpuFirstMs:number; cpuWarmMs:number[]; gpuWarmMs:number[];
    gpuInitMs:number; accepted:boolean; precision:Precision;
  };
};
export type Accelerator = Engine & { readonly info: Acceleration };

// Keep at least one logical processor free for painting, cap working-set growth.
export function depthThreads(isolated: boolean, cores: number, memoryGiB?: number) {
  if (!isolated || !Number.isFinite(cores) || cores < 3 || (memoryGiB ?? 8) <= 2) return 1;
  return cores >= 6 && (memoryGiB ?? 8) > 4 ? 4 : 2;
}

type Reply = { error?: string; raw?: Float32Array; threads?: number };
// Parent serializes requests. Never transfer the caller's input – the same buffer
// must still be usable after device loss, nested worker failure or a timeout.
async function isolatedEngine(bytes: ArrayBuffer, gpu: boolean, threads: number): Promise<Engine> {
  const worker = gpu
    ? new Worker(new URL('./gpuDepth.worker.ts', import.meta.url), { type: 'module' })
    : new Worker(new URL('./threadedDepth.worker.ts', import.meta.url), { type: 'module' });
  const call = (message: object, transfer: Transferable[]) => new Promise<Reply>((resolve, reject) => {
    const fail = (error: Error) => { clearTimeout(timer); worker.terminate(); reject(error); };
    const timer = setTimeout(() => fail(Error('设备响应超时')), 40_000);
    worker.onerror = event => { event.preventDefault(); fail(Error('无法启动加速线程')); };
    worker.onmessageerror = () => fail(Error('加速线程通信失败'));
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      clearTimeout(timer);
      if (data?.error) fail(Error(data.error));
      else resolve(data);
    };
    try { worker.postMessage(message, transfer); }
    catch { fail(Error('加速线程不可用')); }
  });
  const reply = await call({ bytes, threads }, [bytes]);
  if (reply?.threads !== threads) {
    worker.terminate();
    throw Error('运行时线程配置不可用');
  }
  return {
    async infer(pixels, shape) {
      const copy = pixels.slice();
      const result = await call({ pixels: copy, shape }, [copy.buffer]);
      if (!(result?.raw instanceof Float32Array)) throw Error('加速线程返回结果无效');
      return result.raw;
    },
    async release() { worker.terminate(); },
  };
}

async function singleThread(bytes: ArrayBuffer) {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = {
    wasm: new URL('../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', import.meta.url).href,
  };
  return openSession(ort, bytes, false);
}

type Device = Navigator & { deviceMemory?: number };

export function evaluateTrial(a: Float32Array, b: Float32Array, cpuMs: number, gpuMs: number) {
  if (a.length !== b.length || !a.length) throw Error('深度对照尺寸不一致');
  let sum = 0, severe = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = Math.abs(a[i] - b[i]);
    sum += diff;
    if (diff > .15) severe++;
  }
  const mae = sum / a.length;
  const comparable = mae <= .05 && severe <= a.length * .01;
  return { mae, comparable, accept: comparable && gpuMs > 0 && gpuMs <= .85 * cpuMs };
}

/** Receives the already verified CPU model from loadDepthModel or install.
 * Optional accelerators use disposable workers. ORT cannot change thread counts
 * after initialization and a failed backend may leave its WASM heap unusable. */
export async function createAccelerator(bytes: ArrayBuffer, local: URL, preference:ComputeMode='auto'): Promise<Accelerator> {
  const device = globalThis.navigator as Device | undefined;
  const isolated = globalThis.crossOriginIsolated === true && typeof SharedArrayBuffer !== 'undefined';
  let threads = depthThreads(isolated, device?.hardwareConcurrency ?? 1, device?.deviceMemory);
  let info: Acceleration = { backend: 'wasm', threads, precision: 'uint8' };
  let engine: Engine | undefined;
  let closed = false, checkGPU = preference!=='cpu' && !!device?.gpu && typeof Worker !== 'undefined';

  async function cpu(reason?: string) {
    if (threads > 1) {
      try { engine = await isolatedEngine(bytes.slice(0), false, threads); }
      catch { threads = 1; reason = '多线程初始化失败'; }
    }
    if (threads === 1) engine = await singleThread(bytes);
    info = { backend: 'wasm', precision: 'uint8', threads, fallback: reason, trial: info.trial };
  }
  await cpu(preference==='gpu'&&!checkGPU ? '无可用 WebGPU 接口' : undefined);

  async function run(pixels: Float32Array, shape: Shape) {
    try {
      const raw = await engine!.infer(pixels, shape);
      if (raw.length !== shape.rows * shape.stride || !raw.every(Number.isFinite)) throw Error('深度图损坏');
      if (info.backend === 'webgpu') depthOutput(raw, shape); // Flat GPU output must also trigger a CPU retry.
      return raw;
    } catch (error) {
      const gpu = info.backend === 'webgpu';
      if (!gpu && threads === 1) throw error;
      await engine!.release();
      if (!gpu) threads = 1;
      await cpu(gpu ? 'WebGPU 推理失败，已切回 CPU' : '多线程推理失败，已切回单线程');
      return run(pixels, shape);
    }
  }

  async function trial(pixels: Float32Array, shape: Shape, reference: Float32Array, cpuFirstMs: number) {
    const adapter = await device!.gpu!.requestAdapter();
    if (!adapter || adapter.info?.isFallbackAdapter || ('isFallbackAdapter' in adapter && adapter.isFallbackAdapter)) {
      if(preference==='gpu') info.fallback='无可用硬件 WebGPU 适配器';
      return reference;
    }
    const pack = await gpuDepthPack(local, adapter.features.has('shader-f16'));
    if (!pack) {
      if(preference==='gpu') info.fallback='未找到匹配设备的本地 GPU 模型';
      return reference;
    }
    const baseline = depthOutput(reference, shape);
    // Use the same image and number of warm runs on each backend. The
    // initial measurements include kernel specialisation and stay separate.
    const cpuWarmMs:number[]=[];
    for(let i=0;i<2;i++){
      const t=performance.now();
      await run(pixels,shape);
      cpuWarmMs.push(performance.now()-t);
    }
    const cpuMs=(cpuWarmMs[0]+cpuWarmMs[1])/2;
    // Release the CPU session before compiling a floating-point model on a phone.
    await engine!.release();
    engine = undefined;
    let reason = 'WebGPU 自检失败，已切回 CPU';
    try {
      const init=performance.now();
      engine = await isolatedEngine(pack.bytes, true, 1);
      const gpuInitMs=performance.now()-init;
      const samples:number[]=[];
      let raw=reference,mae=0,comparable=true;
      for (let i=0;i<3;i++) {
        const t=performance.now();
        raw=await engine.infer(pixels,shape);
        samples.push(performance.now()-t);
        const check=evaluateTrial(baseline,depthOutput(raw,shape),cpuMs,samples[i]);
        mae=Math.max(mae,check.mae);
        comparable=comparable&&check.comparable;
      }
      const [gpuFirstMs,...gpuWarmMs]=samples;
      const gpuMs=(gpuWarmMs[0]+gpuWarmMs[1])/2;
      // Explicit GPU requests may be slower. They never bypass validation.
      const accepted=comparable && gpuMs>0 && (preference==='gpu'||gpuMs<=.85*cpuMs);
      info.trial={cpuMs,gpuMs,mae,cpuFirstMs,gpuFirstMs,cpuWarmMs,gpuWarmMs,gpuInitMs,accepted,precision:pack.precision};
      if (accepted) {
        info = { backend: 'webgpu', precision: pack.precision, threads: 1, trial: info.trial };
        return raw;
      }
      reason = comparable ? 'WebGPU 速度收益不足' : 'WebGPU 深度偏差过大';
    } catch { /* Restore the CPU and use the valid first prediction below. */ }
    await engine?.release();
    await cpu(reason);
    return reference;
  }

  return {
    get info() { return { ...info }; },
    async infer(pixels, shape) {
      if (closed) throw Error('推理会话已释放。');
      if (!validInput(pixels, shape)) throw Error('深度输入尺寸错误。');
      const t = performance.now();
      const raw = await run(pixels, shape);
      if (!checkGPU) return raw;
      checkGPU = false;
      try { return await trial(pixels, shape, raw, performance.now() - t); }
      catch (error) {
        if (!engine) throw error;
        info.fallback = 'GPU 模型或设备不可用';
        return raw;
      }
    },
    async release() {
      if (!closed) { closed = true; await engine?.release(); engine = undefined; }
    },
  };
}
