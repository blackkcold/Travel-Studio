import type { GaussianCloud } from './types';

// Degree-zero 3DGS PLY. The on-disk representation uses DC spherical
// harmonics, log standard deviations, logit opacity and wxyz quaternions.
// Optional OpenCV intrinsics and sRGB tag follow the ml-sharp PLY convention.
const FIELDS = ['x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity',
  'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'];
const Y00 = 1 / Math.sqrt(4 * Math.PI);
const MAX_POINTS = 1_048_576;
const MAX_FILE_BYTES = 512 * 1024 * 1024;
const MAX_HEADER_BYTES = 64 * 1024;
const CHUNK_BYTES = 1024 * 1024;
type Camera = NonNullable<GaussianCloud['camera']>;

function checkCount(n: number) {
  if (!Number.isInteger(n) || n < 1 || n > MAX_POINTS) throw new Error('高斯点数超出可处理范围');
}

function checkCamera(c: Camera) {
  if (![c.width, c.height].every(n => Number.isInteger(n) && n > 0 && n <= 0xffffffff) ||
    ![c.fx, c.fy, c.cx, c.cy].every(n => Number.isFinite(Math.fround(n))) ||
    Math.fround(c.fx) <= 0 || Math.fround(c.fy) <= 0) throw new Error('PLY 相机参数无效');
  return c;
}

function checkVertex(cloud: GaussianCloud, i: number) {
  const p = i * 3, q = i * 4;
  for (let k = 0; k < 3; k++) {
    const scale = cloud.scales[p + k];
    if (!Number.isFinite(cloud.positions[p + k]) || !Number.isFinite(scale) || scale <= 0)
      throw new Error('PLY 高斯位置或尺度无效');
  }
  for (let k = 0; k < 4; k++) {
    if (!Number.isFinite(cloud.colors[q + k])) throw new Error('PLY 高斯颜色或透明度无效');
  }
  const r = cloud.rotations;
  const norm = Math.hypot(r[q], r[q + 1], r[q + 2], r[q + 3]);
  if (!Number.isFinite(norm) || norm === 0) throw new Error('PLY 高斯旋转无效');
  return norm;
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** Export the current samples, with no source image, location or EXIF data. */
export function writeGaussianPly(cloud: GaussianCloud): Blob {
  const { positions, colors, scales, rotations, camera } = cloud;
  const count=cloud.environmentStart??cloud.count;
  checkCount(count);
  if (camera) checkCamera(camera);
  const core=cloud.core;
  const header = [
    'ply', 'format binary_little_endian 1.0', 'comment Travel Studio 3DGS',
    ...(core?[`comment TravelStudioCore ${core.version} ${core.scene} ${core.quality} ${core.observed} ${core.inferred} ${core.sourceCount}`]:[]),
    `element vertex ${count}`, ...FIELDS.map(name => `property float ${name}`),
    ...(camera ? ['element intrinsic 9', 'property float intrinsic',
      'element image_size 2', 'property uint image_size'] : []),
    'element color_space 1', 'property uchar color_space', 'end_header', '',
  ].join('\n');

  const data = new DataView(new ArrayBuffer(count * FIELDS.length * 4 + (camera ? 44 : 0) + 1));
  let offset = 0;
  function push(value: number) {
    data.setFloat32(offset, value, true);
    offset += 4;
  }
  for (let i = 0; i < count; i++) {
    const p = i * 3, q = i * 4;
    const norm = checkVertex(cloud, i);
    for (let k = 0; k < 3; k++) push(positions[p + k]);
    for (let k = 0; k < 3; k++) push((clamp(colors[q + k]) - 0.5) / Y00);
    // Finite logits also work in viewers that reject infinities.
    const alpha = Math.max(1e-7, Math.min(1 - 1e-7, colors[q + 3]));
    push(Math.log(alpha / (1 - alpha)));
    for (let k = 0; k < 3; k++) push(Math.log(scales[p + k]));
    for (let k = 0; k < 4; k++) push(rotations[q + k] / norm);
  }
  if (camera) {
    const { fx, fy, cx, cy, width, height } = camera;
    for (const value of [fx, 0, cx, 0, fy, cy, 0, 0, 1]) push(value);
    data.setUint32(offset, width, true);
    data.setUint32(offset + 4, height, true);
    offset += 8;
  }
  data.setUint8(offset, 0); // sRGB
  return new Blob([header, data.buffer], { type: 'application/octet-stream' });
}

interface Element {
  offset: number;
  count: number;
  stride: number;
  fields: Map<string, { type: string; offset: number }>;
}

function parseHeader(bytes: ArrayBuffer, size: number) {
  // Decode one character per byte so a UTF-8 comment cannot skew the data offset.
  const prefix = new TextDecoder('latin1').decode(bytes);
  const end = /^end_header\r?\n/m.exec(prefix);
  if (!end) throw new Error('未找到完整的 PLY 文件头');
  const lines = prefix.slice(0, end.index).split(/\r?\n/);
  if (lines.shift() !== 'ply') throw new Error('请选择 3DGS PLY 文件');
  const elements = new Map<string, Element>();
  let current: Element | undefined;
  let format = false;
  for (const line of lines) {
    const [key, a, b, extra] = line.trim().split(/\s+/);
    if (!key || key === 'comment' || key === 'obj_info') continue;
    if (key === 'format' && !format && a === 'binary_little_endian' && b === '1.0' && !extra) {
      format = true;
    } else if (key === 'element' && a && !elements.has(a) && /^\d+$/.test(b) && +b <= size && !extra) {
      current = { offset: 0, count: +b, stride: 0, fields: new Map() };
      elements.set(a, current);
    } else if (key === 'property' && current && b && !current.fields.has(b) && !extra) {
      const length = /^(u?char|u?int8)$/.test(a) ? 1 : /^(u?short|u?int16)$/.test(a) ? 2 :
        /^(u?int|u?int32|float|float32)$/.test(a) ? 4 : /^(double|float64)$/.test(a) ? 8 : 0;
      if (!length) throw new Error('不支持此 PLY 属性类型');
      current.fields.set(b, { type: a, offset: current.stride });
      current.stride += length;
    } else {
      throw new Error('仅支持未压缩的小端二进制 3DGS PLY 文件');
    }
  }
  if (!format) throw new Error('PLY 缺少格式声明');
  let offset = end.index + end[0].length;
  for (const el of elements.values()) {
    el.offset = offset;
    offset += el.count * el.stride;
    if (!el.stride || offset > size) throw new Error('PLY 文件不完整');
  }
  const vertex = elements.get('vertex');
  if (!vertex?.count) throw new Error('PLY 中没有高斯点');
  const fields = FIELDS.map(name => {
    const field = vertex.fields.get(name);
    if (!field || !/^float(32)?$/.test(field.type)) throw new Error(`3DGS PLY 缺少浮点属性 ${name}`);
    return field.offset;
  });
  return { vertex, fields, elements };
}

/** Bounded reads preserve the selected source file on disk. Extra normals and
 * higher-order spherical harmonics are skipped by their declared byte offsets. */
export async function readGaussianPly(file: Blob, maxPoints = 262_144, signal?: AbortSignal): Promise<GaussianCloud> {
  checkCount(maxPoints);
  if (file.size > MAX_FILE_BYTES) throw new Error('PLY 文件不能超过 512 MiB');
  async function read(offset: number, length: number) {
    signal?.throwIfAborted();
    const bytes = await file.slice(offset, offset + length).arrayBuffer();
    signal?.throwIfAborted();
    return bytes;
  }
  const { vertex, fields, elements } = parseHeader(await read(0, MAX_HEADER_BYTES), file.size);
  async function metadata(name: string, type: RegExp, count: number) {
    const el = elements.get(name);
    const field = el?.fields.get(name);
    if (el?.count === count && field?.offset === 0 && el.fields.size === 1 && type.test(field.type))
      return new DataView(await read(el.offset, el.count * el.stride));
  }
  const intrinsic = await metadata('intrinsic', /^float(32)?$/, 9);
  const dimensions = await metadata('image_size', /^uint(32)?$/, 2);
  const linear = (await metadata('color_space', /^(uchar|uint8)$/, 1))?.getUint8(0) === 1;
  const count = Math.min(vertex.count, maxPoints);
  const cloud: GaussianCloud = {
    count, sourceCount: vertex.count,
    positions: new Float32Array(count * 3), scales: new Float32Array(count * 3),
    colors: new Float32Array(count * 4), rotations: new Float32Array(count * 4),
  };
  if (intrinsic && dimensions) cloud.camera = checkCamera({
    width: dimensions.getUint32(0, true), height: dimensions.getUint32(4, true),
    fx: intrinsic.getFloat32(0, true), fy: intrinsic.getFloat32(16, true),
    cx: intrinsic.getFloat32(8, true), cy: intrinsic.getFloat32(20, true),
  });

  // Stratified deterministic sampling avoids stripes in raster-ordered files.
  let seed = 0x14214, first = 0, limit = 0;
  let data: DataView;
  for (let i = 0; i < count; i++) {
    const lo = Math.floor(i * vertex.count / count), hi = Math.floor((i + 1) * vertex.count / count);
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const row = lo + Math.floor(seed / 2 ** 32 * (hi - lo));
    if (row >= limit) {
      first = row;
      limit = Math.min(vertex.count, first + Math.max(1, Math.floor(CHUNK_BYTES / vertex.stride)));
      data = new DataView(await read(vertex.offset + first * vertex.stride, (limit - first) * vertex.stride));
    }
    const offset = (row - first) * vertex.stride;
    const p = i * 3, q = i * 4;
    for (let k = 0; k < 3; k++) {
      cloud.positions[p + k] = data!.getFloat32(offset + fields[k], true);
      cloud.scales[p + k] = Math.exp(data!.getFloat32(offset + fields[k + 7], true));
      const dc = data!.getFloat32(offset + fields[k + 3], true);
      if (!Number.isFinite(dc)) throw new Error('PLY 高斯颜色无效');
      const c = clamp(0.5 + dc * Y00);
      cloud.colors[q + k] = !linear ? c : c <= .0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - .055;
    }
    cloud.colors[q + 3] = 1 / (1 + Math.exp(-data!.getFloat32(offset + fields[6], true)));
    for (let k = 0; k < 4; k++) cloud.rotations[q + k] = data!.getFloat32(offset + fields[10 + k], true);
    const norm = checkVertex(cloud, i);
    for (let k = 0; k < 4; k++) cloud.rotations[q + k] /= norm;
  }
  return cloud;
}
