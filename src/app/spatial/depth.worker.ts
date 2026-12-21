import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm';
import { DEPTH_BYTES, DEPTH_FILENAME, loadDepthModel, saveDepthModel, verifyDepthModel } from './depthModel';
import { depthInput, depthOutput, depthShape } from './depthPixels';

env.wasm.numThreads = 1;
env.wasm.wasmPaths = {
  wasm: new URL('../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', import.meta.url).href,
};
// Vite serves the source worker from src/app/spatial and builds it under assets/.
const local = new URL((import.meta.env.DEV ? '../../../' : '../') + 'models/' + DEPTH_FILENAME, self.location.href);

type Request = { id: number } & ({ bitmap: ImageBitmap } | { modelFile: Blob });
let model: InferenceSession | undefined;
let loading: AbortController | undefined;

async function createSession(bytes: ArrayBuffer) {
  return InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
}

async function install(file: Blob) {
  if (file.size !== DEPTH_BYTES) throw new Error('请选择指定版本的 Depth Anything V2 Small 量化文件。');
  const buffer = await file.arrayBuffer();
  await verifyDepthModel(buffer);
  // The digest pins a single model. No need to create a second session on reinstallation.
  model ??= await createSession(buffer);
  return saveDepthModel(buffer);
}

async function predict(id: number, bitmap: ImageBitmap) {
  const shape = depthShape(bitmap.width, bitmap.height);
  const { width, height, rows, stride } = shape;
  const surface = new OffscreenCanvas(width, height);
  const ctx = surface.getContext('2d');
  if (!ctx) throw new Error('当前浏览器无法在后台读取照片。');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  if (!model) {
    postMessage({ id, stage: 'download' });
    loading = new AbortController();
    try {
      const signal = AbortSignal.any([loading.signal, AbortSignal.timeout(180_000)]);
      model = await createSession(await loadDepthModel(local, signal));
    } finally { loading = undefined; }
  }
  postMessage({ id, stage: 'inference' });
  const pixels = depthInput(ctx.getImageData(0, 0, width, height).data, shape);
  const input = new Tensor('float32', pixels, [1, 3, rows, stride]);
  try {
    const result = await model.run({ pixel_values: input }, ['predicted_depth']);
    const output = result.predicted_depth;
    try {
      if (output.type !== 'float32' || !(output.data instanceof Float32Array) || output.dims.at(-2) !== rows || output.dims.at(-1) !== stride) {
        throw new Error('模型未返回有效深度图。');
      }
      const depth = depthOutput(output.data, shape);
      postMessage({ id, width, height, depth }, { transfer: [depth.buffer] });
    } finally { output.dispose(); }
  } finally { input.dispose(); }
}

let queue = Promise.resolve();
globalThis.addEventListener('message', ({ data }: MessageEvent<Request>) => {
  if ('modelFile' in data) loading?.abort();
  queue = queue.then(async () => {
    const { id } = data;
    try {
      if ('modelFile' in data) {
        postMessage({ id, installed: true, cached: await install(data.modelFile) });
      } else {
        await predict(id, data.bitmap);
      }
    } catch (e) {
      const error = e instanceof Error ? e.message : '本地深度推理失败。';
      postMessage({ id, error, unavailable: !model });
    } finally {
      if ('bitmap' in data) data.bitmap.close();
    }
  });
});
