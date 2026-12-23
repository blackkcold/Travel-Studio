import { afterEach, expect, it, vi } from 'vitest';
import { createAccelerator } from '../src/app/spatial/accelerator';
import { gpuDepthPack } from '../src/app/spatial/depthPacks';
import { openSession, type Engine } from '../src/app/spatial/depthRuntime';

vi.mock('../src/app/spatial/depthPacks', async importOriginal => ({
  ...await importOriginal<typeof import('../src/app/spatial/depthPacks')>(),
  gpuDepthPack: vi.fn(),
}));
vi.mock('../src/app/spatial/depthRuntime', async importOriginal => ({
  ...await importOriginal<typeof import('../src/app/spatial/depthRuntime')>(),
  openSession: vi.fn(),
}));

const local = new URL('https://example.test/models/base.onnx');
const shape = { width:14, height:14, rows:14, stride:14 };
const input = new Float32Array(14 * 14 * 3).fill(1);
const map = Float32Array.from({ length:14 * 14 }, (_, i) => i);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

// Test routing and recovery independently of the presence of a physical GPU.
function simulate(project: (sample: number) => Float32Array | undefined) {
  let clock = 0, count = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  const device = { gpu:{ requestAdapter:async () => ({ features:new Set(['shader-f16']) }) } };
  vi.stubGlobal('navigator', device);
  vi.stubGlobal('crossOriginIsolated', false);
  const cpu: Engine = {
    release: vi.fn(async () => undefined),
    infer: vi.fn(async pixels => {
      expect(pixels.length).toBe(input.length);
      clock += 500;
      return map.slice();
    }),
  };
  vi.mocked(openSession).mockResolvedValue(cpu);
  vi.mocked(gpuDepthPack).mockResolvedValue({ bytes:new ArrayBuffer(2), precision:'fp16' });
  vi.stubGlobal('Worker', class {
    onmessage?: (event: {data:object}) => void;
    terminate() {}
    postMessage(data: {threads?:number;pixels?:Float32Array}, transfer: Transferable[]) {
      const request = structuredClone(data, { transfer });
      clock += 25;
      if (request.threads) this.onmessage?.({ data:{ threads:request.threads } });
      else {
        const raw = project(++count);
        this.onmessage?.({ data: raw ? {raw} : {error:'Device lost'} });
      }
    }
  });
  return cpu;
}

it('rejects an inverted estimate, retains the CPU reference and does not probe repeatedly', async () => {
  simulate(() => map.slice().reverse());
  const engine = await createAccelerator(new ArrayBuffer(1), local);
  try {
    expect(await engine.infer(input, shape)).toEqual(map);
    expect(engine.info.backend).toBe('wasm');
    expect(engine.info.fallback).toContain('偏差');
    expect(await engine.infer(input, shape)).toEqual(map);
    expect(gpuDepthPack).toHaveBeenCalledOnce();
  } finally { await engine.release(); }
});

it.each(['lost', 'flat', 'nonfinite'])('retries the same input on CPU after a %s device result', async scenario => {
  const cpu = simulate(i => {
    if (i <= 3) return map.slice();
    if (scenario === 'lost') return;
    return map.slice().fill(scenario === 'flat' ? 1 : NaN);
  });
  const engine = await createAccelerator(new ArrayBuffer(1), local);
  const pixels = input.slice();
  try {
    await engine.infer(pixels, shape);
    expect(engine.info).toMatchObject({ backend:'webgpu', precision:'fp16', trial:{ cpuMs:500, gpuMs:25, mae:0 } });
    expect(await engine.infer(pixels, shape)).toEqual(map);
    expect(engine.info.backend).toBe('wasm');
    expect(cpu.infer).toHaveBeenCalledTimes(4); // First, two warm parity samples, and the recovery request.
    expect(pixels).toEqual(input);
  } finally { await engine.release(); }
});

it('compares cold and warm samples separately and validates every warm frame',async()=>{
  simulate(i=>i===2?map.slice().reverse():map.slice());
  const engine=await createAccelerator(new ArrayBuffer(1),local,'gpu');
  try {
    expect(await engine.infer(input,shape)).toEqual(map);
    expect(engine.info.backend).toBe('wasm');
    expect(engine.info.trial).toMatchObject({
      cpuFirstMs:500,gpuFirstMs:25,cpuWarmMs:[500,500],gpuWarmMs:[25,25],accepted:false,
    });
  }finally{await engine.release()}
});

it('uses the requested CPU baseline even with a ready GPU pack',async()=>{
  const cpu=simulate(()=>map.slice());
  const engine=await createAccelerator(new ArrayBuffer(1),local,'cpu');
  try {
    await engine.infer(input,shape);
    expect(cpu.infer).toHaveBeenCalledOnce();
    expect(gpuDepthPack).not.toHaveBeenCalled();
    expect(engine.info.backend).toBe('wasm');
  }finally{await engine.release()}
});

it('reports an unavailable requested adapter and returns the actual CPU result',async()=>{
  simulate(()=>map.slice());
  vi.stubGlobal('navigator',{gpu:{requestAdapter:async()=>null}});
  const engine=await createAccelerator(new ArrayBuffer(1),local,'gpu');
  try{
    expect(await engine.infer(input,shape)).toEqual(map);
    expect(engine.info.backend).toBe('wasm');
    expect(engine.info.fallback).toContain('WebGPU');
    expect(engine.info.trial).toBeUndefined();
  }finally{await engine.release()}
});
