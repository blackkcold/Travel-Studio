import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAccelerator, depthThreads, evaluateTrial, isGpuDepthSize, saveGpuDepth } from '../src/app/spatial/accelerator';
import { gpuDepthPack } from '../src/app/spatial/depthPacks';
import { validInput } from '../src/app/spatial/depthRuntime';
import { depthInput, depthOutput } from '../src/app/spatial/depthPixels';
import { verifyDepthModel } from '../src/app/spatial/depthModel';

const local = new URL('https://example.test/Travel-Studio/models/base.onnx');
const shape = { width: 168, height: 112, stride: 168, rows: 112 };
const image = depthInput(Uint8ClampedArray.from({ length: 168 * 112 * 4 }, (_, i) => i % 253), shape);
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('hardware selection', () => {
  it('requires page isolation, headroom for rendering and a bounded pool', () => {
    expect(depthThreads(false, 32)).toBe(1);
    expect(depthThreads(true, 2)).toBe(1);
    expect(depthThreads(true, 8, 2)).toBe(1);
    expect(depthThreads(true, 8, 4)).toBe(2);
    expect(depthThreads(true, 4)).toBe(2);
    expect(depthThreads(true, 56)).toBe(4);
  });

  it('rejects invalid patch grids before dispatch', () => {
    expect(validInput(image, shape)).toBe(true);
    for (const patch of [{ width: -1 }, { rows: 12 }, { stride: 0 }, { height: 120 }, { stride: 1680 }]) {
      expect(validInput(image, { ...shape, ...patch })).toBe(false);
    }
    expect(validInput(image.subarray(3), shape)).toBe(false);
  });

  it('requires comparable normalized geometry and 15% lower inference time', () => {
    const a = Float32Array.from({ length: 100 }, (_,i) => i / 100);
    expect(evaluateTrial(a, a, 100, 85).accept).toBe(true);
    expect(evaluateTrial(a, a, 100, 86).accept).toBe(false);
    expect(evaluateTrial(a, a.slice().reverse(), 100, 1).accept).toBe(false);
    expect(evaluateTrial(a, a.slice().fill(NaN), 100, 1).accept).toBe(false);
    expect(evaluateTrial(a, a.slice().fill(1, 0, 2), 100, 1).accept).toBe(false);
  });

  it('does not contact external origins or load FP16 without shader support', async () => {
    const fetch = vi.fn(async () => new Response('missing', {status:404}));
    vi.stubGlobal('fetch', fetch);
    expect(await gpuDepthPack(local, false)).toBeUndefined();
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(new URL('depth-anything-v2-small-fp32.onnx', local),
      expect.objectContaining({ mode:'same-origin', credentials:'omit', redirect:'error' }));
  });

  it('rejects malformed optional packs and evicts corrupt entries', async () => {
    expect(isGpuDepthSize(49_642_442)).toBe(true);
    expect(isGpuDepthSize(99_060_839)).toBe(true);
    expect(isGpuDepthSize(27_258_801)).toBe(false);
    await expect(saveGpuDepth(new Blob(['short']), local)).rejects.toThrow('FP16');
    const remove = vi.fn(async () => true);
    vi.stubGlobal('caches', { open: async () => ({ match: async () => new Response('bad'), delete: remove }) });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad')));
    await expect(gpuDepthPack(local, true)).rejects.toThrow('FP16');
    expect(remove).toHaveBeenCalledOnce();
  });

  it('does not cache a same-sized but incorrect GPU pack', async () => {
    const put = vi.fn();
    vi.stubGlobal('caches', { open: async () => ({ put }) });
    await expect(saveGpuDepth(new Blob([new Uint8Array(49_642_442)]), local)).rejects.toThrow('SHA-256');
    expect(put).not.toHaveBeenCalled();
  });
});

it.skipIf(!process.env.TRAVEL_DEPTH_MODEL)('fallback retries the same input on a real single-thread CPU model', async () => {
  const bytes = Uint8Array.from(await readFile(process.env.TRAVEL_DEPTH_MODEL!)).buffer;
  await verifyDepthModel(bytes);
  vi.stubGlobal('crossOriginIsolated', true);
  vi.stubGlobal('navigator', { hardwareConcurrency: 8 });
  const stop = vi.fn();
  // Simulate a broken pthread, not a working accelerator. ORT itself is not mocked.
  vi.stubGlobal('Worker', class {
    onmessage?: (event: {data:object}) => void;
    terminate = stop;
    postMessage(data:{threads?:number}) {
      this.onmessage?.({ data: data.threads ? {threads:data.threads} : {error:'pthread unavailable'} });
    }
  });
  const model = await createAccelerator(bytes, local);
  try {
    expect(model.info.threads).toBe(4);
    const raw = await model.infer(image, shape);
    expect(stop).toHaveBeenCalled();
    expect(model.info).toMatchObject({ backend:'wasm', threads:1, precision:'uint8' });
    const depth = depthOutput(raw, shape);
    expect(depth.includes(0) && depth.includes(1)).toBe(true);
    expect(await model.infer(image, shape)).toEqual(raw);
    await expect(model.infer(image, { ...shape, rows:1 })).rejects.toThrow('尺寸');
  } finally { await model.release(); }
  await expect(model.infer(image, shape)).rejects.toThrow('释放');
});
