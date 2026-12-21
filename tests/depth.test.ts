import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEPTH_BYTES, DEPTH_FILENAME, DEPTH_URL, loadDepthModel, verifyDepthModel,
} from '../src/app/spatial/depthModel';
import { depthInput, depthOutput, depthShape } from '../src/app/spatial/depthPixels';

const local = new URL('https://example.test/Travel-Studio/models/' + DEPTH_FILENAME);
afterEach(() => vi.unstubAllGlobals());

describe('monocular relative depth', () => {
  it('keeps portrait, landscape and panorama aspect ratios within one pixel and caps attention memory', () => {
    for (const [w, h] of [[360, 720], [1024, 768], [5000, 100], [1, 1]]) {
      const { width, height, rows, stride } = depthShape(w, h);
      expect(Math.max(rows, stride)).toBe(518);
      expect(Math.abs(width * h - height * w)).toBeLessThanOrEqual(Math.max(w, h));
      expect([rows % 14, stride % 14]).toEqual([0, 0]);
    }
    expect(() => depthShape(0, 3)).toThrow();
  });

  it('normalizes planar RGB and extends edges into padding without altering input geometry', () => {
    const shape = { width: 2, height: 1, rows: 2, stride: 3 };
    const values = depthInput(Uint8ClampedArray.of(255, 0, 128, 255, 0, 255, 0, 255), shape);
    expect(values.length).toBe(18);
    expect(values[0]).toBeCloseTo((1 - .485) / .229);
    expect(values[6]).toBeCloseTo(-.456 / .224);
    expect(values[12]).toBeCloseTo((128 / 255 - .406) / .225);
    expect(values[1]).toBe(values[5]);
  });

  it('removes padding, preserves near/far direction, and never fabricates missing depth', () => {
    const shape = { width: 3, height: 1, rows: 1, stride: 4 };
    expect(Array.from(depthOutput(Float32Array.of(1, 3, 5, 100), shape))).toEqual([0, .5, 1]);
    for (const input of [[2, 2, 2, 1], [0, NaN, 1, 0], [0, 1]]) {
      expect(() => depthOutput(Float32Array.from(input), shape)).toThrow();
    }
  });

  it('rejects truncated or corrupted weights even at the expected byte length', async () => {
    await expect(verifyDepthModel(new ArrayBuffer(3))).rejects.toThrow('大小');
    await expect(verifyDepthModel(new ArrayBuffer(DEPTH_BYTES))).rejects.toThrow('SHA-256');
  });

  it('discards invalid cache data and checks the local path before the pinned download', async () => {
    const remove = vi.fn(async () => true);
    vi.stubGlobal('caches', { open: async () => ({ match: async () => new Response('bad'), delete: remove }) });
    const fetch = vi.fn(async () => new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', fetch);
    await expect(loadDepthModel(local, new AbortController().signal)).rejects.toThrow('无法获取');
    expect(remove).toHaveBeenCalledWith(DEPTH_URL);
    expect(fetch).toHaveBeenNthCalledWith(1, local, expect.objectContaining({ mode: 'same-origin' }));
    expect(fetch).toHaveBeenNthCalledWith(2, DEPTH_URL, expect.objectContaining({
      credentials: 'omit', referrerPolicy: 'no-referrer',
    }));
  });

  it('rejects a broken local model without sending an external request', async () => {
    const fetch = vi.fn(async () => new Response('bad'));
    vi.stubGlobal('fetch', fetch);
    await expect(loadDepthModel(local, new AbortController().signal)).rejects.toThrow('大小');
    expect(fetch).toHaveBeenCalledOnce();
  });
});

// Opt in with the pinned local file. CI does not need network access or a 27 MB fixture.
it.skipIf(!process.env.TRAVEL_DEPTH_MODEL)('runs the verified quantized ONNX on one CPU worker', async () => {
  const weights = await readFile(process.env.TRAVEL_DEPTH_MODEL!);
  const bytes = Uint8Array.from(weights).buffer;
  await verifyDepthModel(bytes);
  const { env, InferenceSession, Tensor } = await import('onnxruntime-web/wasm');
  env.wasm.numThreads = 1;
  const model = await InferenceSession.create(bytes, { executionProviders: ['wasm'] });
  try {
    const shape = { width: 168, height: 112, rows: 112, stride: 168 };
    const rgba = Uint8ClampedArray.from({ length: shape.width * shape.height * 4 }, (_, i) => i % 253);
    const input = new Tensor('float32', depthInput(rgba, shape), [1, 3, shape.rows, shape.stride]);
    const { predicted_depth: output } = await model.run({ pixel_values: input });
    expect(output.type).toBe('float32');
    expect(output.dims).toEqual([1, shape.rows, shape.stride]);
    const depth = depthOutput(output.data as Float32Array, shape);
    expect(depth.includes(1) && depth.includes(0)).toBe(true);
  } finally { await model.release(); }
});
