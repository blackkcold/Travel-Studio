import { Cloud, type Pixels, type Bind } from './cloud';
import type { GaussianCloud } from './types';

type RGB = [number, number, number];
const { PI, sin, cos, sqrt, abs, exp, min, max, floor } = Math;
const tau = 2 * PI;
const clamp = (x: number) => min(1, max(0, x));
const blend = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const tint = (a: RGB, t: number): RGB => [a[0] * t, a[1] * t, a[2] * t];
const hex = (c: number): RGB => [(c >> 16) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
const bell = (x: number) => exp(-x * x);
const gold = hex(0xe4ad58),
  glint = hex(0xffe6a4),
  ink = hex(0x101f28),
  ivory = hex(0xffefcc);
const dusk = [0x19203d, 0x423658, 0x864660, 0xdb654d, 0xffab5d, 0xffedac].map(hex);
const silk = [0x102725, 0x1a4846, 0x4d7265, 0x8d9f82, 0xd5c89f, 0xffedc1].map(hex);
function tone(palette: RGB[], v: number) {
  const i = 4.999 * clamp(v);
  return blend(palette[floor(i)], palette[floor(i) + 1], i - floor(i));
}

export function craftScene(
  id: 'theatre' | 'globe' | 'fan',
  image: Pixels,
  depth: Float32Array,
  tuning = { focusX: 0, focusY: 0, intensity: 0.5 },
  bind?:Bind,
): GaussianCloud {
  // Source framing is shared across scene types, before this material pass.
  const strength = Number.isFinite(tuning.intensity) ? clamp(tuning.intensity) : 0.5;
  const { width: w, height: h, data } = image;
  if (
    !Number.isSafeInteger(w) ||
    !Number.isSafeInteger(h) ||
    w < 1 ||
    h < 1 ||
    w * h > 500000 ||
    data.length !== 4 * w * h ||
    depth.length !== w * h ||
    !depth.every((v) => v >= 0 && v <= 1)
  )
    throw new Error('照片与深度数据不匹配。');
  if (!data.some((v, i) => i % 4 === 3 && v > 0)) return new Cloud(0).finish();
  const capacity = id === 'fan' ? 184000 : id === 'globe' ? 214900 : 215000;
  const cloud = new Cloud(capacity);
  let state = 2603;
  const rand = () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296;
  const noise = () => 2 * rand() - 1;
  // Separate the texture sequence from ornament placement. Changing the
  // gilding or snow slider must never move the branches, firs or tassels.
  let textureSeed = 517;
  const grain = () => (textureSeed = (Math.imul(textureSeed, 22695477) + 1) >>> 0) / 4294967296;
  const aspect = w / h;
  const portrait = aspect < 1;
  let scaleX = 1,
    scaleY = 1;
  function pixel(u: number, v: number) {
    const k = min(w - 1, floor(clamp(u) * w)) + w * min(h - 1, floor(clamp(v) * h));
    const j = k * 4,
      d = depth[k];
    const color: RGB = data[j + 3] ? [data[j] / 255, data[j + 1] / 255, data[j + 2] / 255] : ivory;
    const lum = color[0] * 0.29 + color[1] * 0.59 + color[2] * 0.12;
    return { k, d, color, lum, opacity: data[j + 3] / 255 };
  }
  // Coordinates on the frontal design plane. Lift every sample along its
  // camera ray, preserving registration between cutouts at the default angle.
  function dot(x: number, y: number, z: number, c: RGB, s: number, t = s, angle = 0, alpha = 1, sz = min(s, t)) {
    const k = 1 + z / 3.25;
    const stretchX = angle === 0 || scaleX === scaleY ? scaleX : Math.hypot(cos(angle) * scaleX, sin(angle) * scaleY);
    const i = cloud.add(
      x * k * scaleX,
      y * k * scaleY,
      z,
      ...c,
      alpha,
      s * k * stretchX,
      (t * k * scaleX * scaleY) / stretchX,
      sz,
    );
    if (angle) {
      cloud.rotations[i] = cos(angle / 2);
      cloud.rotations[i + 3] = sin(angle / 2);
    }
  }
  function line(x: number, y: number, u: number, v: number, z: number, c: RGB, r: number) {
    const dx = u - x,
      dy = v - y,
      n = Math.ceil(Math.hypot(dx, dy) / (r * 6)),
      a = Math.atan2(dy, dx);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      dot(x + t * dx, y + t * dy, z, c, (i === 0 || i === n - 1 ? 1.92 : 3.7) * r, r, a);
    }
  }
  function ring(x: number, y: number, z: number, r: number, c: RGB, size: number, opacity = 1) {
    const n = Math.ceil((tau * r) / max(0.01, 5 * size));
    for (let i = 0; i < n; i++) {
      const a = (tau * i) / n;
      dot(x + r * cos(a), y + r * sin(a), z, c, ((tau * r) / n) * 0.76, size, a + PI / 2, opacity);
    }
  }
  function sparkle(x: number, y: number, z: number, r: number, c: RGB) {
    dot(x, y, z, c, r * 0.64, r * 0.64, 0, 0.16);
    dot(x, y, z, c, r, 0.0013, 0, 0.9);
    dot(x, y, z, c, r * 0.64, 0.0015, PI / 2, 0.9);
    dot(x, y, z, ivory, 0.0042);
  }

  function fan() {
    const parchment = blend(hex(0xe1ece1), hex(0xe1a34b), strength);
    const border = blend(hex(0x655242), gold, clamp(strength * 1.62));
    const mineral = blend(hex(0x19384b), hex(0x2d3b27), strength);
    const pitch = 0.068 + 0.072 * strength;
    const foil = hex(0xffce64);
    const pivot = 0.544,
      spread = 1.172,
      folds = 18,
      inner = 0.522,
      outer = 1.208;
    const ray = (a: number, r: number) => [r * sin(a), pivot - r * cos(a)];
    // Each gore is folded along the centre and attached to a separate rib.
    const paper = (a: number) => {
      const q = (a / spread + 1) * folds * 0.5,
        f = q - floor(q);
      return 1 - abs(f * 2 - 1);
    };
    // Both the metallic specular band and the paper grain follow each pleat.
    // Deposit sparse flecks close to the fold ridges, not over the photo centre.
    for (let i = 0; i < 670; i++)
      for (let j = 0; j < 238; j++) {
        const u = (i + 0.5) / 670,
          v = (j + 0.5) / 238;
        const a = (2 * u - 1) * spread,
          r = outer - (outer - inner) * v;
        const [x, y] = ray(a, r),
          crease = paper(a);
        const span = portrait ? max(0.325, aspect * 0.46) : 1;
        const aX = x / span;
        const pX = 0.5 + 0.49 * aX;
        const pY = 1 - (1 - clamp((y + 0.635 - 0.267 * x * x) * (portrait ? 1.46 : 1.245) + 0.007)) * (1 - v * 0.08);
        const py = min(pY, 0.968 - 0.016 * cos(24 * x)) + 0.012 * sin(66 * x + v * 84) * v ** 3;
        // Fade the edge of a vertical portrait into the silk instead of stretching
        // the central subject across the full sweep of the fan.
        const edge = clamp((1 - abs(aX) + (portrait ? 0.048 * sin(23 * x + 12 * y) : 0)) * (portrait ? 3.4 : 6));
        const fade = edge * edge * (3 - 2 * edge);
        const { k:source, color, lum, d, opacity } = pixel(pX, py);
        const wash = clamp(0.53 + (lum - 0.49) * 1.54 + (0.4 - d) * 0.17);
        const lightSide = Math.sign(sin(u * folds * tau));
        const weave = 0.023 * cos(r * 1120 + sin(65 * x)) + 0.016 * sin(a * 2450);
        const sheen = bell((a + 0.55 * lightSide - 0.04) / 0.36);
        const leaf = bell((v - 0.023) / 0.082) + bell((v - 0.967) / 0.065);
        const cloudBand = max(1 - fade, clamp((0.042 - d) * 32) * clamp((0.55 - v) * 5));
        let pigment = blend(tone(silk, wash), color, 0.108);
        pigment = blend(pigment, blend(mineral, ivory, wash ** 1.34), clamp(1 - strength * 2) * 0.8);
        pigment = blend(pigment, blend(hex(0x341e1a), foil, wash ** 1.2), clamp(2 * strength - 1) * 0.82);
        const ricePaper = blend(parchment, ivory, clamp(0.16 + v - 0.37 * strength));
        let c = blend(ivory, blend(pigment, ricePaper, cloudBand * 0.965), opacity);
        const redSun = (x - 0.347) ** 2 + (y + 0.461) ** 2 < 0.071 ** 2 && cloudBand > 0.5;
        if (redSun) c = hex(0xbd321f);
        const light = 0.807 + 0.192 * crease + 0.11 * lightSide + noise() * 0.04 + weave;
        const metallic = clamp(0.19 + sheen * 0.62 + 0.26 * cos(18 * a + 4 * v) + weave * 2);
        const goldWeight = clamp(strength * (leaf * 0.85 + cloudBand * 0.38 + bell((crease - 1) / 0.046) * 0.27));
        if (!redSun) c = blend(c, blend(hex(0xa76327), glint, metallic), goldWeight);
        if (j < 6 || j > 231 || j === 10 || j === 227 || i < 3 || i > 666) c = blend(border, glint, metallic * strength);
        else if (j === 6 || j === 231 || j === 11) c = ink;
        const z = 0.067 - pitch * crease - 0.043 * d * fade + 0.06 * x * x;
        bind?.(cloud.count,source);
        dot(x, y, z, tint(c, light), 0.0036, 0.00235, a, 0.99, 0.0024);
        const thread = grain(),
          chance = 0.021 + 0.019 * cloudBand + 0.061 * leaf;
        if (thread < chance && j > 6 && j < 231 && !redSun) {
          const flake = grain() < clamp(0.067 + leaf * 0.59 + cloudBand * 0.18);
          const t = grain();
          const alpha = flake ? strength * (0.36 + 0.64 * metallic) : 0.12 + 0.15 * strength;
          dot(
            x,
            y,
            z - 0.004,
            flake ? (t > 0.23 ? glint : gold) : t > 0.43 ? ivory : ink,
            flake ? 0.0014 + 0.002 * t : 0.004 + 0.009 * t,
            flake ? 0.0011 + 0.0011 * t : 0.00056,
            a + (flake ? 4 * t : PI / 2) + 0.14 * sin(x * 18 + y * 7),
            alpha,
          );
        }
      }
    // Ebony ribs, gold leaf along each ridge and a pair of lacquered guards.
    for (let i = 0; i <= folds; i++) {
      const a = ((i / folds) * 2 - 1) * spread,
        guard = i === 0 || i === folds;
      const radius = guard ? 0.023 : 0.01,
        top = guard ? outer + 0.012 : inner + 0.012;
      for (let j = 0; j < top / 0.008; j++) {
        const r = j * 0.008,
          [x, y] = ray(a, r);
        const z = guard ? -0.135 : 0.092 + (0.015 * i) / folds;
        const dark = guard ? 0x51241b : 0x744529;
        dot(x, y, z, hex(dark), radius * 0.64, 0.008, a);
        dot(
          x + radius * 0.43 * cos(a),
          y + radius * 0.43 * sin(a),
          z - 0.009,
          tint(border, 0.88 + 0.19 * cos(11 * r) + 0.24 * strength * bell((r - 0.36) / 0.071)),
          0.002,
          0.008,
          a,
        );
        if (guard) {
          dot(x - radius * 0.48 * cos(a), y - radius * 0.48 * sin(a), z - 0.011, gold, 0.0016, 0.008, a);
          if (j % 4 === 0) dot(x, y, z - 0.018, glint, 0.0025);
        }
      }
      if (!guard) {
        const [x, y] = ray(a, inner - 0.01);
        dot(x, y, 0.044, glint, 0.004);
      }
    }
    // Gnarled, tapered branches, each terminating in a cluster of plum blossoms.
    function bloom(x: number, y: number, r: number) {
      const z = -0.128;
      for (let k = 0; k < 5; k++) {
        const a = (tau * k) / 5 + 0.6;
        const c = k % 2 ? hex(0x9c322c) : hex(0xde5132);
        const dx = 0.57 * r * cos(a),
          dy = 0.57 * r * sin(a);
        dot(x + dx, y + dy, z, c, 0.35 * r, 0.29 * r, a);
        dot(x + dx * 1.35, y + dy * 1.35, z - 0.002, blend(c, ivory, 0.36), 0.19 * r, 0.15 * r, a);
        dot(x + dx * 0.5, y + dy * 0.5, z - 0.005, glint, 0.046 * r);
      }
      dot(x, y, z - 0.007, gold, 0.145 * r);
    }
    let x = -1.021,
      y = 0.137;
    for (let k = 0; k < 9; k++) {
      const u = x + 0.068 + 0.026 * noise(),
        v = y - 0.045 + 0.043 * noise();
      line(x, y, u, v, -0.104, ink, 0.0074 - 0.00069 * k);
      if (k % 3 !== 0) {
        const a = u - 0.018 + noise() * 0.034,
          b = v - 0.068 + 0.03 * noise();
        line(u, v, a, b, -0.107, ink, 0.0027);
        line(a, b, a + 0.037, b - 0.037, -0.106, ink, 0.0016);
        bloom(a, b, 0.028 + 0.011 * noise());
        bloom(a + 0.036, b - 0.034, 0.016);
        if (k % 2 === 0) bloom(u + 0.009, v + 0.015, 0.022);
        dot(a - 0.018, b + 0.025, -0.11, hex(0x2a4435), 0.025, 0.005, 0.6);
      }
      x = u;
      y = v;
    }
    const red = hex(0xc33721);
    for (let i = 0; i < 72; i++) {
      const t = i / 72,
        x = 0.122 * t,
        y = pivot + 0.191 * t + 0.016 * sin(t * PI);
      dot(x, y, -0.149, tint(red, 0.78 + 0.3 * cos(i)), 0.007);
    }
    for (let i = 0; i < 80; i++) {
      const dx = 0.057 * noise();
      for (let j = 0; j < 20; j++) {
        const t = j / 20;
        dot(
          0.122 + dx * (0.29 + t * 0.71) + 0.041 * t * t,
          pivot + 0.232 + 0.211 * t + 0.009 * noise(),
          -0.145 + dx * dx * 4,
          tint(red, 0.73 + 0.36 * sin(dx * 400) + 0.095 * noise()),
          0.0018,
          0.012,
          -dx * 4,
        );
      }
    }
    dot(0.122, pivot + 0.221, -0.162, red, 0.026, 0.032);
    line(0.099, pivot + 0.207, 0.144, pivot + 0.207, -0.183, gold, 0.006);
    dot(0.122, pivot + 0.189, -0.186, glint, 0.012);
    dot(0, pivot, -0.176, ink, 0.033);
    ring(0, pivot, -0.189, 0.039, gold, 0.004);
    dot(0, pivot, -0.201, gold, 0.016);
    dot(-0.006, pivot - 0.006, -0.206, glint, 0.007);
  }

  function globe() {
    const frostBlue = hex(0xc8ecff),
      snow = hex(0xf4fafa);
    const upperSky = blend(hex(0x345777), hex(0x091840), strength);
    const lowerSky = blend(hex(0xffe4b5), hex(0x81bce5), clamp(0.09 + strength * 1.44));
    const R = 0.84,
      cy = -0.171;
    for (let i = 0; i < 430; i++)
      for (let j = 0; j < 386; j++) {
        const x = (i + 0.5) / 215 - 1,
          y = ((j + 0.5) / 193 - 1) * 0.902 - 0.075;
        const rad = x * x + y * y;
        if (rad > 0.995 || y > 0.775) continue;
        const halfWidth = min(1, max(0.48, aspect * 0.77));
        const u = (x * 0.5) / halfWidth + 0.5,
          v = (y + 0.746) * (portrait ? 0.774 : 0.642);
        const veil = clamp((abs(x) / halfWidth - 0.74) / 0.36);
        const { k:source, lum, d, color, opacity } = pixel(u, v);
        const nz = sqrt(1 - rad);
        const z = -0.17 + R * nz * (0.74 - (1.16 + 0.18 * strength) * (d * (1 - veil)) ** 0.55);
        const rim = 1 - 0.59 * rad ** 3;
        const l = lum ** 0.89;
        const sky = clamp((0.049 - d) * 24) * clamp((0.12 - y) * 4);
        const line = 0.67 - 0.311 * strength + 0.031 * cos(12 * x) - 0.048 * sin(9 * x);
        const drift = clamp((y - line + noise() * 0.014) * 32);
        let c = blend(color, [l * 0.84, l * 0.98, l * 1.07 + 0.063], 0.14 + 0.7 * strength);
        const crust = clamp((l - 0.57 + 0.19 * strength) * 2.3) * clamp(0.21 + strength * 0.64);
        c = blend(c, frostBlue, crust);
        c = blend(c, blend(upperSky, lowerSky, clamp((y + 1) * 1.38)), sky);
        if (halfWidth < 1) c = blend(c, blend(hex(0x24496b), hex(0xc1d4eb), clamp(y + 0.81)), veil);
        const driftZ = -0.165 - R * nz * (0.39 + 0.48 * clamp((y - line) * 3.9));
        const bank = blend(hex(0x7ba2ca), snow, clamp(0.57 + 0.35 * cos(x * 8 + y * 21) + 0.13 * grain()));
        c = blend(c, bank, drift);
        // Let snow collect on edges that face up and are discontinuities in
        // depth. Blending into the original splats keeps the roof ridges crisp.
        if (!drift && y > -0.62 && y < 0.53) {
          const back = depth[min(h - 1, floor(clamp(v - 0.011) * h)) * w + min(w - 1, floor(clamp(u) * w))];
          const cap = clamp((d - back - 0.017) * 23) * strength * (1 - veil);
          c = blend(c, snow, cap * (0.79 + 0.18 * sin(22 * x + 86 * y)));
        }
        bind?.(cloud.count,source);
        dot(x * R, cy + y * R, z + (driftZ - z) * drift, tint(c, rim), 0.0038, 0.0039, 0, 0.985 * opacity, 0.009);
      }
    // Frame a portrait with snow-laden conifers instead of scaling it across the orb.
    if (aspect < 1.15)
      for (let i = 0; i < 18; i++) {
        const x = (i % 2 ? 1 : -1) * (0.412 + 0.235 * rand());
        const t = 0.117 + 0.278 * rand(),
          base = 0.303 + 0.036 * noise() - 0.126 * abs(x);
        const z = -0.252 - 0.12 * rand(),
          c = tint(hex(0x224661), 0.73 + 0.58 * rand());
        for (let j = 0; j < 15; j++) {
          const q = (j + 1) / 16,
            y = base - t * (1 - q),
            width = t * (0.006 + 0.219 * q) * (1 + 0.245 * noise());
          for (let k = -7; k <= 7; k++) {
            const s = k / 7,
              px = x + s * width,
              py = y + abs(s) * width * 0.71 + 0.007 * noise();
            if (px * px + (py - cy) ** 2 > 0.59) continue;
            const frost = clamp((base - py + 0.025) * 9);
            dot(px, py, z, tint(c, 0.89 + 0.15 * noise()), 0.0045 + 0.001 * noise(), 0.008, 0, frost);
            dot(px, py - 0.006, z - 0.003, hex(0xe1f4ff), 0.006, 0.003, s * 0.6, frost * rand() * 0.86);
          }
        }
      }
    // Ornamental plinth of blue enamel turned on a lathe.
    for (let j = 0; j < 108; j++)
      for (let i = 0; i < 390; i++) {
        const a = tau * ((i + 0.5) / 390 - 0.5),
          t = j / 107;
        const lip = bell((t - 0.067) / 0.045) + bell((t - 0.878) / 0.061);
        const r = 0.549 + 0.036 * t + 0.055 * lip - 0.048 * sin(PI * t);
        const x = r * sin(a),
          y = 0.391 + 0.377 * t + 0.1 * cos(a),
          z = -r * cos(a) - 0.069;
        const light = 0.18 + 0.63 * bell((a + 0.73) / 0.26) + 0.49 * bell((a - 0.94) / 0.22)
          + 0.22 * cos(a * 3.1) ** 2 + 0.34 * bell((abs(a) - 2.33) / 0.23);
        const brass = lip > 0.4 || j === 20 || j === 76 || t > 0.968;
        let c = brass ? tint(gold, 0.36 + 1.23 * light) : tint(hex(0x1d4560), 0.45 + light + 0.12 * cos(a * 98));
        if (j >= 34 && j < 62 && abs(abs(j - 48) - 10 * abs(sin(a * 16))) < 0.88) c = tint(gold, 0.45 + light);
        if (abs(j - 48) < 2 && abs(cos(a * 16)) < 0.13) c = glint;
        dot(x, y, z, c, 0.006, 0.004, 0, 0.99, 0.006);
      }
    // Close the underside and the seat of the globe for top and bottom views.
    // Use world coordinates so that no artificial perspective seam opens up.
    for (let i = 0; i < 1650; i++) {
      const a = i * 2.39996323, u = sqrt((i + 0.5) / 1650);
      const x = u * sin(a), z = -u * cos(a);
      cloud.add(x * 0.56, 0.743, z * 0.56 - 0.068, ...tint(ink, 0.86 + 0.15 * cos(u * 82)), 0.98, 0.02, 0.0035, 0.02);
      cloud.add(x * 0.53, 0.463, z * 0.53 - 0.068, ...blend(frostBlue, snow, 1 - u), 0.94, 0.02, 0.005, 0.02);
    }
    // A faint closed glass shell keeps a readable silhouette from the side.
    for (let i = 0; i < 4800; i++) {
      const y = 1.8 * (i + 0.5) / 4800 - 1, a = i * 2.39996323;
      const r = R * sqrt(1 - y * y);
      cloud.add(r * cos(a), cy + y * R, r * sin(a) - 0.166, ...frostBlue, 0.027, 0.025, 0.025, 0.025);
    }
    // Three strata of flakes. Thick foreground crystals carry a diffuse
    // halo, fine distant snow disappears behind the photo silhouettes.
    const flakes = Math.round(41 + 1690 * strength ** 1.47);
    for (let i = 0; i < flakes; i++) {
      const a = tau * rand(),
        r = sqrt(rand()) * 0.948;
      const nz = sqrt(1 - r * r),
        y = r * sin(a);
      if (y > 0.668) continue;
      const band = i % 11 === 0 ? 2 : i % 3 === 0 ? 0 : 1;
      const size = (0.00135 + 0.00265 * rand() ** 3) * (band === 2 ? 1.78 : band === 0 ? 0.76 : 1);
      const z = -0.17 - R * nz * ((band === 0 ? -0.33 : band === 1 ? 0.11 : 0.63) + rand() * 0.25);
      const x = R * r * cos(a),
        py = cy + R * y;
      const opacity = 0.42 + 0.53 * rand();
      dot(x, py, z, snow, size, size, 0, opacity);
      if (band === 2) dot(x, py, z + 0.002, frostBlue, size * 2.6, size * 2.6, 0, 0.157);
    }
    // Fresnel rim and elongated reflections across the convex glass.
    for (let i = 0; i < 600; i++) {
      const a = (tau * i) / 600;
      if (sin(a) > 0.705) continue;
      const shine = 0.44 + 0.42 * cos(a * 2 - 1.1) + 0.12 * sin(a * 9);
      for (let j = 0; j < 24; j++) {
        const q = j / 23,
          r = R * (1 - 0.087 * q * q);
        const z = -0.179 - 0.312 * q;
        dot(r * cos(a), cy + r * sin(a), z, hex(0xc8efff), 0.009, 0.0035, a + PI / 2, clamp(0.06 + 0.14 * shine) * (1 - q) ** 2);
      }
      const rim = R * (0.975 + 0.003 * cos(4 * a));
      const lobe = bell((a - 2.67) / 0.22) + 0.75 * bell((a - 0.22) / 0.15) + 0.44 * bell((a - 4.36) / 0.32);
      if (lobe > 0.012) {
        dot(rim * cos(a), cy + rim * sin(a), -0.36, frostBlue, 0.014, 0.005, a + PI / 2, 0.303 * lobe);
        dot(0.966 * rim * cos(a), cy + 0.966 * rim * sin(a), -0.438, glint, 0.008, 0.0014, a + PI / 2, 0.18 * lobe);
      }
      const r = R * 0.907;
      const glare = bell((a - 3.88) / 0.245) + bell((a - 5.61) / 0.163);
      if (glare > 0.012) {
        dot(0.94 * r * cos(a), cy + 0.94 * r * sin(a), -0.584, ivory, 0.012, 0.0025, a + PI / 2, 0.26 * glare);
        dot(0.881 * r * cos(a), cy + 0.881 * r * sin(a), -0.69, frostBlue, 0.036, 0.019, a + PI / 2, 0.033 * glare);
      }
      dot(r * cos(a), cy + r * sin(a), -0.48, hex(0xf5ffff), 0.014, 0.016, a + PI / 2, 0.58 * glare);
    }
    sparkle(-0.566, -0.723, -0.424, 0.044, ivory);
    sparkle(0.721, -0.47, -0.4, 0.027, hex(0xeaffff));
    sparkle(-0.392, 0.514, -0.621, 0.027, glint);
  }

  function theatre() {
    scaleX = aspect >= 1.435 ? 1 : max(0.6, aspect ** 0.77 * 0.89);
    scaleY = aspect >= 1.435 ? 1 : min(1.26, 1.435 / aspect);
    // Extrude the eight depth bands about their common centre. The cut
    // remains between the timber backing and foreground at every strength.
    const gap = 0.032 + 0.057 * strength;
    const shadowLength = 1 + Math.round(6 * strength);
    const levels = 10 - Math.round(6 * strength);
    const W = 436,
      H = 298;
    // Quantise smoothed inverse depth into eight actual paper planes. Keep
    // seams at the strongest photo edges, and cast the shadow on the lower sheet.
    const layers = new Uint8Array(W * H);
    const luma = new Float32Array(W * H),
      dist = new Float32Array(W * H);
    let open = 0;
    for (let i = 0; i < W; i++)
      for (let j = 0; j < H; j++) {
        const u = (i + 0.5) / W,
          v = (j + 0.5) / H;
        const { d, lum } = pixel(u, v);
        luma[i + W * j] = lum;
        dist[i + W * j] = d;
        const local = pixel(u - 0.008, v).d + pixel(u + 0.008, v).d + pixel(u, v - 0.012).d + pixel(u, v + 0.012).d;
        const smoothed = d * 0.7 + local * 0.075;
        layers[i + W * j] = min(7, floor(7.63 * smoothed ** 0.54 + 0.45 * v));
        if (j < 30 && d < 0.02) open++;
      }
    const landscape = open > W * 15;
    const idx = (x: number, y: number) => min(W - 1, max(0, x)) + W * min(H - 1, max(0, y));
    const layer = (x: number, y: number) => layers[idx(x, y)];
    const glow = hex(0xffc768),
      sunset = hex(0xbd4152),
      beam = hex(0xfff6bb);
    for (let i = 0; i < W; i++)
      for (let j = 0; j < H; j++) {
        const u = (i + 0.5) / W,
          v = (j + 0.5) / H,
          x = (u * 2 - 1) * 0.975,
          y = (v * 2 - 1) * 0.667;
        const { k:source, lum, color, d, opacity } = pixel(u, v);
        const k = layer(i, j),
          z = 0.03 + gap * (3.5 - k);
        const sun = Math.hypot((x - 0.396) * scaleX, (y + 0.442) * scaleY);
        const sky = landscape ? clamp((0.026 - d) * 79) * clamp((0.756 - v) * 4) : 0;

        // Joint bilateral filtering followed by discrete pigment levels. Preserve
        // edges of architecture against a similarly lit mountain or horizon.
        let luminance = 0,
          total = 0;
        for (let yy = max(0, j - 4); yy <= min(H - 1, j + 4); yy += 2)
          for (let xx = max(0, i - 4); xx <= min(W - 1, i + 4); xx += 2) {
            const k = xx + yy * W;
            const weight = 1 / (1 + 50 * (luma[k] - lum) ** 2 + 550 * (dist[k] - d) ** 2);
            luminance += weight * luma[k];
            total += weight;
          }
        const L = luminance / total;
        const region = landscape ? (k <= 1 ? 0.03 : k <= 2 ? -0.031 : 0.02) : 0;
        const vivid = clamp(0.096 + L * 1.05 - 0.196 * d - region);
        const band = Math.round(vivid * levels) / levels;
        const base = tone(dusk, band);
        let c = blend(base, color, 0.035 + 0.57 * (1 - strength) ** 3);
        if (landscape && k <= 1) c = blend(c, tone(dusk, band * 0.96), 0.38);
        // A dusk-blue bounce in front of the warm backlight separates matt
        // paper silhouettes even where the source colours are similar.
        if (k > 1) c = blend(c, hex(0x131d43), strength * (0.34 - 0.24 * band) * clamp((k - 1) * 0.38));
        if (sky) {
          const original = c;
          c = blend(sunset, glow, clamp(v * 3.65));
          c = blend(c, hex(0xffe09f), bell(sun * 3.7) * 0.8);
          if (sun < 0.112 || abs(sun - 0.132) < 0.0026 || abs(sun - 0.145) < 0.0018) c = beam;
          c = blend(original, c, sky * clamp(0.62 + strength * 0.86));
        }
        const shade =
          clamp((layer(i - shadowLength, j - shadowLength) - k) * 0.67) + 0.45 * clamp((layer(i - 2, j - 2) - k) * 0.58);
        const rim = min(u, v, 1 - u, 1 - v);
        const grainLight = 1 + 0.032 * noise();
        const light = grainLight * (1 - min(0.69, shade * (0.16 + 0.41 * strength))) * (0.61 + 0.39 * clamp(rim * 17));
        // Soft dark keyline on the downhill side of a contrast edge, and a
        // thin warm bevel at depth jumps. Suppress isolated texture noise.
        const prev = idx(i - 1, j - 1),
          next = idx(i + 1, j + 1);
        const gradient = luma[prev] - luma[next];
        const edge = clamp((gradient - 0.118) * 5.1) * clamp((luma[prev] - L) * 6);
        const bevel = clamp((dist[next] - dist[prev] - 0.018) * 21) * clamp((d - dist[prev]) * 38);
        c = blend(c, ink, edge * (0.26 + 0.52 * strength));
        c = blend(c, glint, bevel * (0.13 + 0.46 * strength));
        bind?.(cloud.count,source);
        dot(x, y, z, tint(c, light), 0.0034, 0.00345, 0, opacity, 0.0036);
        // Narrow paper fibres lie on the finished surface, independent of
        // the image sampling grid. Keep this secondary pass tightly bounded.
        if (grain() < 0.029 && opacity > 0) {
          const a = grain();
          dot(x, y, z - 0.004, a > 0.6 ? ink : ivory, 0.0046, 0.0007, 3.1 * a, (0.041 + 0.087 * strength) * opacity);
        }
        if (i % 3 === 0 && j % 3 === 0) dot(x, y, 0.366, tint(c, 0.58), 0.011, 0.011, 0, opacity);
      }

    // Overlapping silhouettes with a warm cut edge and offset shadow.
    function bank(x: number, j: number) {
      return (
        0.529 +
        0.024 * j +
        0.036 * sin(4 * x + j * 0.74) +
        0.014 * cos(12 * x + j) -
        0.124 * abs(x) ** 6 -
        strength * (0.132 - 0.022 * j)
      );
    }
    for (let j = 0; j < 6; j++)
      for (let i = 0; i < 461; i++) {
        const x = ((i / 460) * 2 - 1) * 0.986,
          z = -0.225 - 0.026 * j - strength * (0.061 + 0.008 * j);
        const c = tone(dusk, 0.64 - 0.119 * j);
        const h = bank(x, j);
        for (let k = 0; k < 14; k++) {
          const t = k / 13;
          const y = h + (0.691 - h) * t;
          const s = max(0.002, (0.691 - h) * 0.055);
          const shadow = j < 5 ? clamp((bank(x, j + 1) - y) * 27) : 1;
          dot(x, y, z, tint(c, (0.91 + 0.075 * cos(x * 8 + j)) * (0.55 + 0.45 * shadow)), 0.0038, s);
        }
        dot(x, h, z - 0.009, blend(c, gold, 0.24 + 0.72 * strength), 0.0037, 0.0012 + 0.0012 * strength);
      }
    if (landscape) {
      // Tiny layered paper firs break out from both wings of the proscenium.
      for (let k = 0; k < 21; k++) {
        const side = k % 2 === 0 ? 1 : -1,
          x = side * (0.618 + 0.317 * rand()),
          j = k % 5;
        const base = bank(x, j),
          tall = (0.1 + 0.358 * rand() ** 1.6) * abs(x) ** 2;
        const z = -0.218 - 0.026 * j - strength * (0.061 + 0.008 * j),
          c = tone(dusk, 0.37 - 0.078 * j);
        line(x, base, x, base - tall, z, c, 0.0021);
        for (let branch = 0; branch < 9; branch++) {
          const t = (branch + 1) / 10;
          const y = base - tall + tall * t * 0.82;
          for (const wing of [-1, 1]) {
            const r = (0.034 + 0.212 * t) * tall * (0.71 + 0.5 * grain());
            for (let m = 0; m < 6; m++) {
              const q = (m + 0.5) / 6;
              dot(x + wing * r * q, y + r * q * 0.72, z, c, 0.0017 + 0.021 * tall, r * (1 - q) * 0.42 + 0.0018);
            }
            if (wing === -side) line(x, y - r * 0.24, x + wing * r, y + r * 0.74, z - 0.004, blend(c, gold, 0.19), 0.0012);
          }
        }
      }
    }
    // Four enclosing edges extend from the gilded face to the backing card.
    const wood = hex(0x4e2622),
      trim = [ink, wood, gold, glint, wood, ink, wood, gold, ink];
    for (let i = 0; i < trim.length; i++) {
      const a = 0.973 + 0.011 * i,
        b = 0.673 + 0.011 * i;
      for (const s of [-1, 1]) {
        const z = -0.49 - 0.006 * sin(i * 1.75);
        line(-a, s * b, a, s * b, z, trim[i], 0.0056);
        line(s * a, -b, s * a, b, z, trim[i], 0.0056);
      }
    }
    for (let j = 0; j < 46; j++) {
      const z = -0.474 + 0.019 * j,
        a = 1.043 - 0.00144 * j,
        b = 0.757 - 0.00182 * j;
      const c = tint(wood, 0.5 + 0.36 * abs(sin(0.55 * j)) + 0.23 * cos(0.11 * j));
      for (const s of [-1, 1]) {
        line(-a, s * b, a, s * b, z, c, 0.012);
        line(s * a, -b, s * a, b, z, c, 0.012);
      }
    }
    // Tapered mitres and inset corner fillets on the gilded bezel.
    for (const s of [-1, 1])
      for (const t of [-1, 1]) {
        line(s * 0.972, t * 0.675, s * 1.047, t * 0.756, -0.507, ink, 0.0017);
        line(s * 0.919, t * 0.711, s * 0.956, t * 0.711, -0.508, gold, 0.0017);
        line(s * 1.008, t * 0.61, s * 1.008, t * 0.66, -0.508, gold, 0.0017);
      }
    for (const x of [-1.008, 1.008])
      for (const y of [-0.708, 0.708]) {
        dot(x, y, -0.517, wood, 0.018);
        ring(x, y, -0.522, 0.023, gold, 0.0029);
        dot(x, y, -0.526, glint, 0.007);
      }
  }
  if (id === 'fan') fan();
  else if (id === 'globe') globe();
  else theatre();
  if (cloud.count > capacity) throw new Error('场景点数超出预算。');
  return cloud.finish();
}
