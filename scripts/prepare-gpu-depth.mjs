// Optional build-time install. With a file argument this uses no network.
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(await readFile(resolve(root, 'src/app/spatial/depthPacks.json'), 'utf8'));
const [precision, file] = process.argv.slice(2);
const pack = manifest.models.find(m => m.precision === precision);
if (!pack) throw Error('Usage: node scripts/prepare-gpu-depth.mjs fp16|fp32 [input.onnx]');
const dir = resolve(root, 'public/models');
const dst = resolve(dir, pack.filename);
const url = 'https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/' +
  manifest.revision + '/onnx/' + pack.source;
async function download() {
  const res = await fetch(url, { signal: AbortSignal.timeout(180_000) });
  if (!res.ok || !res.body || !res.url.startsWith('https://')) throw Error('Cannot retrieve GPU model');
  const data = Buffer.alloc(pack.bytes);
  let offset = 0;
  for await (const chunk of res.body) {
    if (chunk.length + offset > data.length) throw Error('Invalid model size');
    data.set(chunk, offset);
    offset += chunk.length;
  }
  if (offset !== data.length) throw Error('Incomplete GPU model');
  return data;
}
const existing = (await stat(dst).catch(() => null))?.isFile();
const src = file || (existing ? dst : undefined);
if (src && (await stat(src)).size !== pack.bytes) throw Error('Incorrect input length');
const bytes = src ? await readFile(src) : await download();
if (createHash('sha256').update(bytes).digest('hex') !== pack.sha256) throw Error('SHA-256 mismatch');
if (!existing) {
  await mkdir(dir, {recursive:true});
  await writeFile(dst, bytes, {flag:'wx'});
} else if (file && createHash('sha256').update(await readFile(dst)).digest('hex') !== pack.sha256) {
  throw Error('Existing GPU pack differs. Move it aside before replacing.');
}
console.log('Verified ' + pack.filename + ' (' + pack.bytes + ' bytes)\n' + url);
