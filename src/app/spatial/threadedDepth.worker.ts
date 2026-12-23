import * as ort from 'onnxruntime-web/wasm';
import { serveEngine } from './depthRuntime';

// Use ORT's original module URL for Emscripten's nested pthread imports.
// A bundled app entry point would recursively boot the depth worker instead.
ort.env.wasm.wasmPaths = {
  mjs: new URL('../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs', import.meta.url).href,
  wasm: new URL('../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', import.meta.url).href,
};
serveEngine(ort, false);
