import type { GaussianCloud } from './types';

type Pixels = { width: number; height: number; data: Uint8ClampedArray };
type Depth = { width: number; height: number; depth: Float32Array };
const { abs, min, max, floor, sqrt, sin, cos } = Math;
const clamp = (v: number) => min(1, max(0, v));
function smooth(v: number) { const t = clamp(v); return t * t * (3 - 2 * t); }

/** Jointly resample inverse depth and photo edges. A low-resolution depth tap
 * on the opposite side of a colour boundary should have little influence. */
function resample({ width: w, height: h, data }: Pixels, { width: dw, height: dh, depth }: Depth) {
  if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w < 1 || h < 1 || w * h > 500000 ||
    !Number.isSafeInteger(dw) || !Number.isSafeInteger(dh) || dw < 1 || dh < 1 ||
    data.length !== w * h * 4 || depth.length !== dw * dh) throw new Error('空间照片或深度图的尺寸无效。');
  if (!depth.every(Number.isFinite)) throw new Error('深度图包含无效数据。');
  const result = new Float32Array(w * h);
  const taps = new Uint32Array(dw * dh);
  for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
    taps[y * dw + x] = 4 * (floor((y + .5) * h / dh) * w + floor((x + .5) * w / dw));
  }
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const u = (x + .5) * dw / w - .5, v = (y + .5) * dh / h - .5;
    const x0 = Math.round(u), y0 = Math.round(v), c = 4 * i;
    let sum = 0, weight = 0;
    for (let b = max(0, y0 - 1); b <= min(dh - 1, y0 + 1); b++) {
      for (let a = max(0, x0 - 1); a <= min(dw - 1, x0 + 1); a++) {
        const j = b * dw + a, k = taps[j];
        const rgb = (data[c] - data[k]) ** 2 + (data[c + 1] - data[k + 1]) ** 2 + (data[c + 2] - data[k + 2]) ** 2;
        const spatial = (1.52 - abs(a - u)) * (1.52 - abs(b - v));
        const f = (spatial / (1 + rgb / 3200)) ** 2;
        sum += depth[j] * f;
        weight += f;
      }
    }
    result[i] = clamp(sum / weight);
  }
  return result;
}

class Cloud {
  positions: Float32Array;
  scales: Float32Array;
  rotations: Float32Array;
  colors: Float32Array;
  count = 0;
  constructor(capacity: number) {
    this.positions = new Float32Array(3 * capacity);
    this.scales = new Float32Array(3 * capacity);
    this.rotations = new Float32Array(4 * capacity);
    this.colors = new Float32Array(4 * capacity);
  }
  add(x: number, y: number, z: number, r: number, g: number, b: number, alpha: number, sx: number, sy: number, sz: number) {
    const p = 3 * this.count, c = 4 * this.count++;
    this.positions[p] = x; this.positions[p + 1] = y; this.positions[p + 2] = z;
    this.colors[c] = clamp(r); this.colors[c + 1] = clamp(g); this.colors[c + 2] = clamp(b); this.colors[c + 3] = alpha;
    this.scales[p] = sx; this.scales[p + 1] = sy; this.scales[p + 2] = sz;
    this.rotations[c] = 1;
    return c;
  }
  finish(camera?: GaussianCloud['camera']): GaussianCloud {
    const count = this.count;
    return {
      count, sourceCount: count, camera,
      positions: this.positions.subarray(0, 3 * count), scales: this.scales.subarray(0, 3 * count),
      rotations: this.rotations.subarray(0, 4 * count), colors: this.colors.subarray(0, 4 * count),
    };
  }
}

/** Principal axes of the inverse projection Jacobian J=[(1,0,0)+ray*dx,
 * (0,1,0)+ray*dy]. The two nonzero eigenvalues of J Jᵀ are those of Jᵀ J.
 * This fits a tangent ellipse instead of stretching a patch across silhouettes. */
function tangent(cloud: Cloud, c: number, x: number, y: number, dx: number, dy: number) {
  const ax = 1 + x * dx, ay = y * dx, bx = x * dy, by = 1 + y * dy;
  const a = ax * ax + ay * ay + dx * dx, b = ax * bx + ay * by + dx * dy, d = bx * bx + by * by + dy * dy;
  const disc = sqrt((a - d) ** 2 + 4 * b * b);
  const l = (a + d + disc) * .5;
  if (disc < 1e-7) return;
  const u = a >= d ? l - d : b, v = a >= d ? b : l - a;
  const norm = 1 / sqrt(l * (u * u + v * v));
  let tx = (ax * u + bx * v) * norm, ty = (ay * u + by * v) * norm, tz = (dx * u + dy * v) * norm;
  const z = 1 + x * dx + y * dy, inv = 1 / sqrt(dx * dx + dy * dy + z * z);
  const nx = -dx * inv, ny = -dy * inv, nz = z * inv;
  let sx = ny * tz - nz * ty, sy = nz * tx - nx * tz, sz = nx * ty - ny * tx;
  // The same ellipse admits a half-turn. Select the frame with larger trace.
  if (tx + sy < 0) { tx = -tx; ty = -ty; tz = -tz; sx = -sx; sy = -sy; sz = -sz; }
  const q = .5 * sqrt(1 + tx + sy + nz), f = .25 / q;
  const rotation = cloud.rotations, p = c / 4 * 3;
  rotation[c] = q; rotation[c + 1] = (sz - ny) * f;
  rotation[c + 2] = (nx - tz) * f; rotation[c + 3] = (ty - sx) * f;
  cloud.scales[p] *= sqrt(l);
  cloud.scales[p + 1] *= sqrt(max(.2, (a + d - disc) * .5));
}

// An RGB-D image has no samples behind the first surface. Extend the far side
// of discontinuities on a half-resolution grid, bounded to the orbit's footprint.
// These are colour continuations, not observations of hidden scene geometry.
function occlusionLayer(cloud: Cloud, { width: w, height: h, data }: Pixels, depth: Float32Array, focal: number) {
  const stride = max(1, Math.round(focal / 240));
  const reach = Math.ceil(.078 * focal);
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    const i = y * w + x;
    if (!data[4 * i + 3] || depth[i] < .04) continue;
    let best = 0, sample = -1, distance = 0, inward = 0;
    for (let axis = 0; axis < 4; axis++) {
      const step = [-1, 1, -w, w][axis], end = min(reach, [x, w - x - 1, y, h - y - 1][axis]);
      for (let s = 1; s <= end; s += stride) {
        const j = i + s * step;
        if (!data[j * 4 + 3]) break;
        const gap = depth[i] - depth[j];
        if (gap < .04 || gap * reach + 2 < s) continue;
        const score = gap / (s + stride);
        if (score > best) { best = score; sample = j; distance = s; inward = s + 2 <= end ? 2 * step : 0; }
        if (gap > .15) break;
      }
    }
    if (sample < 0) continue;
    // A boundary tap can still carry a fringe of foreground colour.
    if (data[(sample + inward) * 4 + 3] && depth[sample + inward] < depth[sample] + .025) sample += inward;
    const z = distanceAt(depth[sample]) * 1.005, size = z / focal;
    const c = sample * 4, radius = size * min(2.5, 1.45 + distance * .06);
    cloud.add((x + .5 - w / 2) * size, (y + .5 - h / 2) * size, z,
      data[c] / 255, data[c + 1] / 255, data[c + 2] / 255, .88 * data[c + 3] / 255, radius, radius, .4 * size);
  }
}

// Depth Anything returns relative inverse depth. This mapping is in studio
// units with focus at 3, without any claim of metric scale or calibrated EXIF.
function distanceAt(d: number) { return 3 / (.835 + .525 * d); }
function photoCloud(image: Pixels, depth: Float32Array) {
  const { width: w, height: h, data } = image, cx = w / 2, cy = h / 2, f = 1.08 * max(w, h);
  const cloud = new Cloud(w * h + Math.ceil(w / 2) * Math.ceil(h / 2));
  const distances = depth.map(distanceAt);
  function slope(i: number, prev: number, next: number, size: number) {
    const a = (distances[i] - distances[prev]) / size, b = (distances[next] - distances[i]) / size;
    const gradient = abs(a - b) < 1.25 ? (a + b) * .5 : abs(a) < abs(b) ? a : b;
    return abs(gradient) > 5 ? 0 : gradient;
  }
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const c = 4 * i;
    if (!data[c + 3]) continue;
    const z = distances[i], size = z / f, u = (x + .5 - cx) / f, v = (y + .5 - cy) / f;
    const offset = cloud.add(u * z, v * z, z, data[c] / 255, data[c + 1] / 255, data[c + 2] / 255,
      .995 * data[c + 3] / 255, .695 * size, .695 * size, .23 * size);
    tangent(cloud, offset, u, v, slope(i, x ? i - 1 : i, x + 1 < w ? i + 1 : i, size),
      slope(i, y ? i - w : i, y + 1 < h ? i + w : i, size));
  }
  occlusionLayer(cloud, image, depth, f);
  return cloud.finish({ width: w, height: h, cx, cy, fx: f, fy: f });
}

/** An intentionally non-metric miniature. Fold the photograph onto a tapered
 * relief, let distant sky dissolve into brushwork, and sample the bottom edge
 * to paint the ground and exposed strata. No external scene assets are used. */
function relief({ width: w, height: h, data }: Pixels, depth: Float32Array) {
  const step = max(1, Math.ceil(sqrt(w * h / 13000)));
  // 34,944 base splats and either a sky or a sparse background grid.
  const cloud = new Cloud(w * h + 34944 + max(6100, Math.ceil(w / step) * Math.ceil(h * .81 / step)));
  let seed = 101;
  const rand = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
  const noise = () => 2 * rand() - 1;
  const width = min(1.01, max(.53, .72 * w / h)), height = min(1.51, max(1.12, 2.05 * h / w));
  const radius = (u: number) => .72 - .59 * abs(u) - .055 * u;
  const ground = (u: number, z: number) => .298 - .43 * z + .018 * sin(u * 8 + z * 4) + .009 * sin(u * 23 - z * 12);
  const sample = (u: number, v: number) => 4 * (min(w - 1, floor((u + 1) * w / 2)) + w * min(h - 1, floor(v * h)));
  const sx = min(.027, 2 * width / w), sy = min(.027, height / h);
  // Only dissolve the distant layer when a broad patch actually reaches the
  // top of the frame. A far wall behind a subject need not be open sky.
  const band = max(1, floor(h * .12)) * w;
  let distant = 0;
  for (let i = 0; i < band; i++) if (depth[i] < .013) distant++;
  const open = distant / band > .19;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const c = 4 * i;
    if (!data[c + 3]) continue;
    const u = (x + .5) * 2 / w - 1, v = (y + .5) / h, d = depth[i], span = radius(u);
    const r = data[c] / 255, g = data[c + 1] / 255, b = data[c + 2] / 255;
    const sky = open ? (1 - smooth((d - .006) / .026)) * (1 - smooth((v - .4) / .25)) : 0;
    const opacity = data[c + 3] / 255 * (1 - sky) *
      (.06 + .94 * smooth((v - .024 * sin(u * 17) + .024 * noise()) * 11)) * smooth((1 - abs(u)) / (.035 + .27 * (1 - v)));
    if (opacity < .025) continue;
    const t = smooth((v - .57) / .43);
    const z = span * ((1 - t) * (.93 - 1.82 * d ** .76 - .22 * v) - t);
    const top = -.81 + .12 * u * u + .035 * sin(u * 9);
    const bottom = ground(u, -span);
    const surface = bottom - (1 - v) * min(height, bottom - top);
    const Y = surface * (1 + (1 - t) * z / 3.25) - (1 - v) * t * .12;
    const light = (1.07 + noise() * .08) * (1.02 - .12 * u);
    const stretch = 1 + z / 3.25 * (1 - t);
    const off = cloud.add(width * u * stretch + sx * noise() * .22, Y + sy * noise() * .22, z,
      r * light, g * light, b * light, opacity, sx * 1.15 * stretch, sy * .93, .0064);
    const angle = .28 * sin(9 * u + 11 * v) + .14 * noise();
    cloud.rotations[off] = cos(angle / 2); cloud.rotations[off + 3] = sin(angle / 2);
  }
  // Extend the background of solid backdrops behind near objects. Choose
  // distant neighbours in the same row to suppress foreground silhouettes
  // when rotating past a disocclusion. Never seal the gaps in open sky.
  if (!open && cloud.count) {
    for (let y = 0; y < h * .81; y += step) for (let x = 0; x < w; x += step) {
      const i = y * w + x;
      if (!data[4 * i + 3]) continue;
      const u = (x + .5) * 2 / w - 1, v = (y + .5) / h, span = radius(u);
      let score = depth[i], best = i;
      for (let j = -10; j <= 10; j++) {
        const col = x + Math.round(j * w * .024);
        if (col < 0 || col >= w) continue;
        const k = y * w + col, cost = depth[k] + .014 * abs(j);
        if (data[4 * k + 3] && cost < score) { score = cost; best = k; }
      }
      if (score > depth[i] - .085) continue;
      const c = best * 4, z = span * .97, stretch = 1 + z / 3.25;
      const bottom = ground(u, -span), top = -.81 + .12 * u * u + .035 * sin(u * 9);
      const surface = bottom - (1 - v) * min(height, bottom - top);
      cloud.add(width * u * stretch, surface * stretch, z,
        data[c] / 274, data[c + 1] / 274, data[c + 2] / 274, .72 * data[c + 3] / 255,
        sx * step * 1.25, sy * step * 1.05, .008);
    }
  }
  // Sweep the farthest sky samples into detached, tapered strands. Preserve
  // source colours even for low-key scenes and dusk photographs.
  if (open) {
    for (let i = 0; i < 6100; i++) {
      const u = noise(), v = .37 * rand(), c = sample(u, v);
      if (depth[c / 4] >= .026 || !data[c + 3]) continue;
      const flow = v < .13 ? 0 : v < .27 ? 1 : 2;
      const x = u * [ .73, .51, .38 ][flow] + [ -.15, .45, -.48 ][flow];
      const phase = u * 4.5 + flow * 1.25 + v * 3;
      const tapered = 1 - u * u;
      const y = -.72 + .155 * flow + .068 * sin(phase) - .045 * u + tapered * (.055 * noise() + .22 * (v - .15));
      const z = .23 + .22 * cos(phase + 1.7) + .11 * noise();
      const bristle = .4 + .64 * rand();
      const light = .63 + .47 * rand();
      const k = cloud.add(width * x, y, z, data[c] / 255 * light, data[c + 1] / 255 * light, data[c + 2] / 255 * light,
        data[c + 3] / 255 * .63 * tapered, .025 * bristle, .0015 + .0023 * rand(), .003);
      const angle = (.306 * cos(phase) - .045 + .14 * noise()) * .7;
      cloud.rotations[k] = cos(angle / 2); cloud.rotations[k + 3] = sin(angle / 2);
    }
  }
  if (!cloud.count) return cloud.finish();
  // Recess the mineral layers slightly on each face, keeping a crisp top rim.
  for (let ix = 0; ix < 256; ix++) {
    const u = (ix + .5) / 128 - 1, span = radius(u);
    for (let j = 0; j <= 76; j++) {
      const t = j / 76, z = span * (2 * t - 1);
      const c = sample(u, .99 - .21 * t * rand());
      const exposure = (1.19 + noise() * .25) * (1 - .6 * t);
      cloud.add(width * u, ground(u, z) + .005 * noise() + .064 * (1 - (2 * t - 1) ** 2), z, data[c] / 255 * exposure, data[c + 1] / 255 * exposure,
        data[c + 2] / 255 * exposure, .97, .008, .007, .017);
      if (!(ix % 2 || j % 2)) cloud.add(width * u * .94, .488 - .43 * z, z * .94, .09, .094, .125, .99, .016, .014, .028);
    }
    for (const side of [-1, 1]) for (let j = 0; j <= 19; j++) {
      const t = j / 19, z = side * span, c = sample(u, .93 + rand() * .07);
      const vein = sin(t * 28 + 1.4 * sin(6 * u) + .55 * sin(19 * u + t * 4));
      const edge = 1 - .065 * t ** 2 + .004 * noise();
      const shade = (1.04 - .47 * t + .22 * vein + noise() * .18) * (u > 0 ? .85 : 1);
      const light = (.30 + .27 * (1 - t) ** 8) * shade / 255;
      cloud.add(u * width * edge, ground(u, z) + .193 * t + .003 * noise(), z * edge,
        data[c] * light + .108 * shade, data[c + 1] * light + .112 * shade, data[c + 2] * light + .138 * shade, .99, .011, .007, .008);
    }
  }
  return { ...cloud.finish(), relief:true };
}

export function liftPhoto(image: Pixels, field: Depth, island: boolean): GaussianCloud {
  const depth = resample(image, field);
  return island ? relief(image, depth) : photoCloud(image, depth);
}
