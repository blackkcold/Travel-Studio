export type DepthPass = 'dynamic518' | 'square518' | 'dynamic742';
/** The square variant replicates outer pixels without stretching the image.
 * Both regular shapes keep the effective long edge at 37 visual patches.
 * Only explicit high detail can request the larger 53-patch grid. */
export function depthShape(w: number, h: number, pass: DepthPass = 'dynamic518') {
  if (!(Number.isSafeInteger(w) && Number.isSafeInteger(h) && w > 0 && h > 0)) throw new Error('照片尺寸无效。');
  const scale = (pass === 'dynamic742' ? 742 : 518) / Math.max(w, h);
  const width = Math.max(1, Math.round(w * scale));
  const height = Math.max(1, Math.round(h * scale));
  if (pass === 'square518') return { width, height, stride: 518, rows: 518 };
  return { width, height, stride: Math.ceil(width / 14) * 14, rows: Math.ceil(height / 14) * 14 };
}

type Shape = ReturnType<typeof depthShape>;

/** Replicate the right and bottom edges to complete the last patch without stretching the photo. */
export function depthInput(rgba: Uint8ClampedArray, { width, height, stride, rows }: Shape) {
  const plane = stride * rows;
  const data = new Float32Array(3 * plane);
  for (let y = 0; y < rows; y++) {
    const row = Math.min(y, height - 1) * width;
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x, p = (row + Math.min(x, width - 1)) * 4;
      data[i] = (rgba[p] / 255 - .485) / .229;
      data[i + plane] = (rgba[p + 1] / 255 - .456) / .224;
      data[i + 2 * plane] = (rgba[p + 2] / 255 - .406) / .225;
    }
  }
  return data;
}

/** The model predicts relative inverse depth. Crop padding and trim isolated extremes. */
export function depthOutput(raw: Float32Array, { width, height, stride, rows }: Shape) {
  if (raw.length !== rows * stride) throw new Error('深度图尺寸无效。');
  const depth = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    depth.set(raw.subarray(y * stride, y * stride + width), y * width);
  }
  const sorted = depth.slice().sort();
  if (!Number.isFinite(sorted[0]) || !Number.isFinite(sorted[sorted.length - 1])) {
    throw new Error('深度图包含无效数值。');
  }
  const trim = Math.floor(depth.length * .005);
  const lo = sorted[trim], hi = sorted[sorted.length - trim - 1];
  if (hi - lo < 1e-5) throw new Error('照片缺少可辨别的远近层次。');
  for (let i = 0; i < depth.length; i++) depth[i] = Math.max(0, Math.min(1, (depth[i] - lo) / (hi - lo)));
  return depth;
}
