/** Verified ONNX Community conversion of Depth Anything V2 Small (Apache-2.0). */
export const DEPTH_URL = 'https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model_quantized.onnx';
export const DEPTH_HASH = 'fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d';
export const DEPTH_BYTES = 27_258_801;
export const DEPTH_FILENAME = 'depth-anything-v2-small-uint8.onnx';

const badSize = '模型大小不符，请选择完整的 Depth Anything V2 Small 量化文件。';

export async function verifyDepthModel(buffer: ArrayBuffer): Promise<void> {
  if (buffer.byteLength !== DEPTH_BYTES) throw new Error(badSize);
  if (!globalThis.crypto?.subtle) throw new Error('请在 HTTPS 或本机地址打开应用以校验深度模型。');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  const hash = Array.from(digest, value => value.toString(16).padStart(2, '0')).join('');
  if (hash !== DEPTH_HASH) throw new Error('深度模型 SHA-256 不符，请重新下载指定版本。');
}

// Bound network and Cache API reads even when no Content-Length is available.
async function readWeights(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error(badSize);
  const data = new Uint8Array(DEPTH_BYTES);
  let offset = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (offset + value.length > data.length) throw new Error(badSize);
      data.set(value, offset);
      offset += value.length;
    }
    if (offset !== data.length) throw new Error(badSize);
    await verifyDepthModel(data.buffer);
    return data.buffer;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

async function openCache() {
  try { return await caches.open('travel-studio-depth-v1'); }
  catch { return undefined; } // Private browsing and storage policies can deny access.
}

export async function saveDepthModel(buffer: ArrayBuffer): Promise<boolean> {
  const cache = await openCache();
  if (!cache) return false;
  try {
    await cache.put(DEPTH_URL, new Response(buffer));
    return true;
  } catch { return false; }
}

export async function loadDepthModel(local: URL, signal: AbortSignal): Promise<ArrayBuffer> {
  const cache = await openCache();
  if (cache) {
    try {
      const cached = await cache.match(DEPTH_URL);
      if (cached) return await readWeights(cached);
    } catch {
      await cache.delete(DEPTH_URL).catch(() => undefined);
    }
  }

  const options: RequestInit = {
    credentials: 'omit', referrerPolicy: 'no-referrer', signal,
  };
  const sameOrigin = await fetch(local, { ...options, mode: 'same-origin' }).catch(() => undefined);
  const response = sameOrigin?.ok && !sameOrigin.headers.get('content-type')?.includes('text/html')
    ? sameOrigin
    : (signal.aborted||globalThis.navigator?.onLine===false)?undefined:await fetch(DEPTH_URL, options).catch(() => undefined);
  if (!response?.ok) throw new Error('无法获取深度模型，请检查网络或导入本地模型。');
  const buffer = await readWeights(response);
  await saveDepthModel(buffer);
  return buffer;
}
