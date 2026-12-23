import type { depthShape } from './depthPixels';

type Runtime = typeof import('onnxruntime-web/wasm');
export type Shape = ReturnType<typeof depthShape>;
export type Inference = (pixels: Float32Array, shape: Shape) => Promise<Float32Array>;
export type Engine = { infer: Inference; release(): Promise<void> };

export function validInput(pixels: Float32Array, { width, height, stride, rows }: Shape) {
  return [width, height, stride, rows].every(n => Number.isInteger(n) && n > 0)
    && rows >= height && stride >= width && stride % 14 === 0 && rows % 14 === 0
    && rows <= 1036 && stride <= 1036 && pixels.length === 3 * stride * rows;
}

// The worker is the isolation boundary for ORT global flags and a failed init.
export async function openSession(ort: Runtime, bytes: ArrayBuffer, gpu: boolean): Promise<Engine> {
  const session = await ort.InferenceSession.create(bytes, {
    executionProviders: gpu ? ['webgpu', 'wasm'] : ['wasm'],
    // The FP16 graph fails ORT 1.23.2 SimplifiedLayerNormFusion at 'all'
    // when normalization nodes land on CPU. 'basic' keeps those nodes intact.
    graphOptimizationLevel: gpu ? 'basic' : 'all',
  });
  return {
    release: () => session.release(),
    async infer(pixels, { rows, stride }) {
      // All three pinned graphs use float32 I/O, including the FP16 weight pack.
      const tensor = new ort.Tensor('float32', pixels, [1, 3, rows, stride]);
      try {
        const { predicted_depth: result } = await session.run({ pixel_values: tensor }, ['predicted_depth']);
        try {
          const size = result.dims;
          if (size.at(-1) !== stride || size.at(-2) !== rows || result.data.length !== rows * stride) {
            throw Error('深度输出尺寸错误。');
          }
          if (result.type === 'float32' && result.data instanceof Float32Array) {
            // ORT may expose a view on a larger allocation. Return an owned buffer.
            return result.data.slice();
          }
          throw Error('深度输出类型不受支持。');
        } finally { result.dispose(); }
      } finally { tensor.dispose(); }
    },
  };
}

type Message = { bytes: ArrayBuffer; threads: number } | { pixels: Float32Array; shape: Shape };
export function serveEngine(ort: Runtime, gpu: boolean) {
  let engine: Engine | undefined;
  let lost = false;
  globalThis.addEventListener('message', async ({ data }: MessageEvent<Message>) => {
    try {
      if ('bytes' in data) {
        ort.env.wasm.numThreads = data.threads;
        engine = await openSession(ort, data.bytes, gpu);
        if (gpu) {
          // Only advertise the WebGPU EP if ORT actually created a device.
          const device = await ort.env.webgpu.device as { lost?: Promise<unknown> } | undefined;
          if (!device?.lost) throw Error('WebGPU 未创建设备。');
          void device.lost.then(() => { lost = true; });
        }
        postMessage({ threads: ort.env.wasm.numThreads });
      } else {
        if (!engine || lost) throw Error('加速设备已断开。');
        const raw = await engine.infer(data.pixels, data.shape);
        if (lost) throw Error('加速设备已断开。');
        postMessage({ raw }, { transfer: [raw.buffer] });
      }
    } catch (error) {
      postMessage({ error: error instanceof Error ? error.message : '设备推理失败。' });
    }
  });
}
