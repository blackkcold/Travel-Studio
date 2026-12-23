// Run from the repository root with the signed-off DA2 Small uint8 file present.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { rolldown } from 'rolldown';

const file = 'tmp/Travel-Studio-1.6-Preview-Portable.html';
const read = path => readFileSync(path, 'utf8');
const model = readFileSync('public/models/depth-anything-v2-small-uint8.onnx');
const wasm = readFileSync('node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
if (!read('src/app/spatial/depthModel.ts').includes("DEPTH_HASH = '" + sha(model) + "'"))
  throw Error('Wrong depth model, refusing to package.');

async function bundle(input) {
  const build = await rolldown({ input, platform: 'browser' });
  try {
    const { output } = await build.generate({ format: 'es', minify: true, codeSplitting: false });
    if (output.length !== 1 || output[0].type !== 'chunk' || output[0].imports.length)
      throw Error('Unexpected external dependencies in ' + input);
    // Classic Blob workers load from file: even where module workers cannot.
    // ORT has no relative assets to fetch here because wasmBinary is supplied.
    return output[0].code
      .replaceAll('new URL(`ort-wasm-simd-threaded.wasm`,import.meta.url)', 'new URL(self.location.href)')
      .replaceAll('import.meta.url','self.location.href').replace(/<\/script/gi, '<\\/script');
  } finally { await build.close(); }
}
const assets = {
  typefaces:['latin','latin-ext','vietnamese','cyrillic','chinese-simplified'].map(subset=>{
    const file='node_modules/@fontsource/noto-sans-sc/files/noto-sans-sc-'+subset+'-400-normal.woff2';
    return '@font-face{font-family:"Noto Sans SC";font-display:swap;src:url(data:font/woff2;base64,'+readFileSync(file).toString('base64')+') format("woff2")}';
  }).join('\n'),
  notices: ['LICENSE','public/models/NOTICE.txt','public/models/LICENSE.txt','docs/THIRD_PARTY_NOTICES.md']
    .map(read).join('\n\n').replaceAll('&','&amp;').replaceAll('<','&lt;'),
  worker: await bundle('scripts/portable/predict.ts'),
  lift: await bundle('src/app/spatial/lift.worker.ts'),
  ui: await bundle('scripts/portable/view.ts'),
  wasm: wasm.toString('base64'),
  model: model.toString('base64'),
};
const html = read('scripts/portable/template.html').replace(/\{\{(\w+)\}\}/g, (_, name) => assets[name]);
mkdirSync('tmp', { recursive: true });
writeFileSync(file, html);
console.log(file, Buffer.byteLength(html), 'bytes · SHA-256', sha(html));
