// Runs the same prediction/fusion code as the product, with a CPU-only driver.
// This process reads the left image and never opens a disparity reference.
import * as ort from 'onnxruntime-web';
import {createRequire} from 'node:module';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {rolldown} from 'rolldown';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const sharp = createRequire(import.meta.url)('sharp');
const dir = 'tmp/depth-benchmark15';
const bundle = await rolldown({input:'scripts/depth-benchmark/entry.ts', platform:'node'});
const entry = resolve(dir, 'production.mjs');
try {
  await bundle.write({format:'esm', file:entry});
} finally {
  await bundle.close();
}
const {
  depthShape, depthInput, depthOutput, openSession, verifyDepthModel,
  reconstructDepth, DEPTH_HASH, DEPTH_FILENAME,
} = await import(pathToFileURL(entry).href);
const expected = new Map(fs.readFileSync('scripts/depth-benchmark/sources.sha256','utf8')
  .trim().split(/\r?\n/).map(s=>s.split(/\s+/).reverse()));
const bytes = Uint8Array.from(fs.readFileSync('public/models/'+DEPTH_FILENAME)).buffer;
await verifyDepthModel(bytes);
const hash = b=>createHash('sha256').update(b).digest('hex');
const scenes = JSON.parse(fs.readFileSync(dir+'/scenes.json'));
const requested = process.argv.slice(2);
for (const name of requested) {
  assert(scenes.some(row=>row.scene===name), 'Unknown scene '+name);
}

async function measure(session, {scene,year}) {
  assert(expected.has(scene+'/image.png'));
  const path = dir+'/'+scene+'/';
  const input = fs.readFileSync(path+'image.png');
  assert.equal(hash(input), expected.get(scene+'/image.png'));
  const {width:W,height:H} = await sharp(input).metadata();
  const w = year===2014 ? Math.round(W/4) : W;
  const h = year===2014 ? Math.round(H/4) : H;
  const source = year===2014 ? await sharp(input).resize(w,h,{fit:'fill'}).png().toBuffer() : input;
  const record = {
    scene,year,W,H,w,h,input:hash(input),model:DEPTH_HASH,calls:[],
    runtime:ort.env.versions.web,threads:ort.env.wasm.numThreads,
  };
  async function infer(r,method) {
    const start = performance.now();
    const shape = depthShape(r.width,r.height,method);
    const {width,height} = shape;
    const pixels = await sharp(source)
      .extract({left:r.x,top:r.y,width:r.width,height:r.height})
      .resize(width,height,{fit:'fill'}).ensureAlpha().raw().toBuffer();
    const rgba = Uint8ClampedArray.from(pixels);
    const raw = await session.infer(depthInput(rgba,shape),shape);
    const depth = depthOutput(raw,shape);
    record.calls.push({r,shape,method,ms:Math.round(performance.now()-start)});
    return {rgba,field:{depth,width,height}};
  }

  // Both tiers get byte-identical predictions on their common inputs.
  // Reuse those fields only for this paired experiment. Do not compare times.
  const cache = new Map();
  async function shared(region,pass,part) {
    const k = JSON.stringify([region.x,region.y,region.width,region.height,pass,part]);
    if (!cache.has(k)) cache.set(k, await infer(region,pass));
    return cache.get(k);
  }
  for (const quality of ['normal','fine']) {
    const result = await reconstructDepth({
      width:w,height:h,quality,memoryGiB:8,infer:shared,warn:console.warn,
    });
    const {depth,width,height,accepted,passes} = result;
    assert(depth.every(d=>d>=0&&d<=1));
    fs.writeFileSync(path+quality+'.f32',depth);
    record[quality] = {width,height,accepted,passes,sha:hash(depth)};
  }
  fs.writeFileSync(path+'release.json',JSON.stringify(record,null,2));
  console.log(scene,record.calls.length,'predictions',record.fine.passes.join(' / '));
}

ort.env.wasm.numThreads = 2;
const session = await openSession(ort,bytes,false);
try {
  for (const item of scenes) {
    if (!requested.length || requested.includes(item.scene)) await measure(session,item);
  }
} finally {
  await session.release();
}
