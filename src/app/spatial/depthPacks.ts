import manifest from './depthPacks.json';

export type Precision = 'fp16' | 'fp32';
type Pack = typeof manifest.models[number];
const cacheName = 'travel-studio-webgpu-v1';
const key = (pack: Pack, local: URL) => new URL(pack.filename + '?sha256=' + pack.sha256, local.origin).href;
const sizeError = '请使用指定的 DA2 Small FP16 或 FP32 模型。';

export function isGpuDepthSize(size: number) {
  return manifest.models.some(pack => size === pack.bytes);
}

async function verify(pack: Pack, buffer: ArrayBuffer) {
  if (buffer.byteLength !== pack.bytes) throw Error(sizeError);
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const hex = Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join('');
  if (hex !== pack.sha256) throw Error('GPU 深度模型 SHA-256 不符。');
  return buffer;
}

// Optional precision packs live in a separate cache. Never replace the CPU model.
export async function saveGpuDepth(file: Blob, local: URL) {
  const pack = manifest.models.find(m => m.bytes === file.size);
  if (!pack) throw Error(sizeError);
  const bytes = await verify(pack, await file.arrayBuffer());
  try {
    const cache = await caches.open(cacheName);
    await cache.put(key(pack, local), new Response(bytes));
    return true;
  } catch {
    throw Error('浏览器无法保存 GPU 模型，请检查可用空间或安装到本地 models 目录。');
  }
}

async function readPack(pack: Pack, response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw Error(sizeError);
  let offset = 0;
  const bytes = new Uint8Array(pack.bytes);
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value.length > bytes.length - offset) throw Error(sizeError);
      bytes.set(value, offset);
      offset += value.length;
    }
    if (offset !== pack.bytes) throw Error(sizeError);
    return await verify(pack, bytes.buffer);
  } finally { await reader.cancel().catch(() => undefined); }
}

// No automatic external downloads. Read a sideloaded or packaged model only.
export async function gpuDepthPack(local: URL, fp16: boolean) {
  let cache: Cache | undefined;
  try { cache = await caches.open(cacheName); } catch { /* local files remain usable */ }
  for (const pack of manifest.models) {
    if (pack.precision === 'fp16' && !fp16) continue;
    const precision = pack.precision as Precision;
    if (cache) {
      const url = key(pack, local);
      const cached = await cache.match(url).catch(() => undefined);
      if (cached) {
        try { return { precision, bytes: await readPack(pack, cached) }; }
        catch { await cache.delete(url).catch(() => undefined); }
      }
    }
    const response = await fetch(new URL(pack.filename, local), {
      mode: 'same-origin', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(15_000),
    }).catch(() => undefined);
    if (response?.ok && !response.headers.get('content-type')?.includes('text/html')) {
      return { precision, bytes: await readPack(pack, response) };
    }
  }
}
