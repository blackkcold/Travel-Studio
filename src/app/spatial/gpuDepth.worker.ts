import * as ort from 'onnxruntime-web/webgpu';
import { serveEngine } from './depthRuntime';

ort.env.wasm.wasmPaths = {
  wasm: new URL('../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm', import.meta.url).href,
};
serveEngine(ort, true);
