import { Cloud, type Pixels } from './cloud';
import type { GaussianCloud } from './types';

const { sin, cos, sqrt, abs, floor, max, min, PI, hypot, atan2, exp } = Math;
const TAU = 2 * PI;
const clamp = (t: number) => max(0, min(1, t));
const bell = (t: number) => exp(-t * t);
type Art = 'orbit' | 'cathedral' | 'silk';

/** Original constructions in camera space. All three use the photograph and
 * its inverse depth; all motion comes from the same 3D viewer as photo mode. */
export function artScene(id: Art, image: Pixels, depth: Float32Array): GaussianCloud {
  const { width: w, height: h, data } = image;
  const maxPoints = 240000;
  const cloud = new Cloud(maxPoints);
  let seed = 3202;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const jitter = () => 2 * rand() - 1;
  const pixel = (u: number, v: number) => min(w - 1, floor(clamp(u) * w)) + min(h - 1, floor(clamp(v) * h)) * w;
  const channel = (i: number, c: number) => data[4 * i + c] / 255;
  const luma = (i: number) => .26 * channel(i, 0) + .63 * channel(i, 1) + .11 * channel(i, 2);
  const rotate = (q: number, angle: number) => {
    cloud.rotations[q] = cos(angle / 2);
    cloud.rotations[q + 3] = sin(angle / 2);
  };
  function mark(x: number, y: number, z: number, color: number, radius: number, opacity = 1, length = radius, angle = 0) {
    const q = cloud.add(x, y, z, (color >> 16) / 255, (color >> 8 & 255) / 255, (color & 255) / 255,
      opacity, length, radius, radius);
    if (angle) rotate(q, angle);
  }
  function star(x: number, y: number, z: number, s: number, color: number) {
    mark(x, y, z, color, s * 4, .16);
    mark(x, y, z, color, s, .92);
    for (const angle of [0, PI / 2]) mark(x, y, z, 0xfff6d6, s * .17, .82, s * 6, angle);
  }

  // Find the first sustained surface in columns whose top touches far
  // space. Retain the whole subject if the photo has no discernible sky.
  function skyline(crop: number) {
    const edge = new Float32Array(w);
    let open = 0;
    for (let x = 0; x < w; x++) if (depth[x] < .012) open++;
    if (open > w * .16) {
      for (let x = 0; x < w; x++) {
        const u = (x + .5) / w;
        let v = 0;
        while (v < .55 && min(depth[pixel(u, v)], depth[pixel(u, v + .016)]) < .012) v += 1 / h;
        edge[x] = min(.53, v);
      }
    }
    // Reject ambiguous skies where all columns remain at the far plane.
    if (edge.filter(v => v >= .53).length > .86 * w) edge.fill(0);
    const width = max(1, Math.round(w / 230));
    const filtered = edge.map((_, x) => {
      const samples = edge.slice(max(0, x - width), x + width + 1).sort();
      return samples[floor(samples.length / 2)];
    });
    return (u: number) => min(.53, clamp(.5 + (filtered[min(w - 1, floor(clamp(u) * w))] - .5) / crop));
  }

  if (id === 'orbit') {
    const crop = min(1, w / h * 1.35);
    const horizon = skyline(crop);
    // Pull the horizon out of a spherical core. Meridians flatten near the
    // focal region so even small buildings remain legible on the surface.
    const horizonMean = Array.from({ length: 100 }, (_, i) => horizon(i / 100)).reduce((a, b) => a + b) / 100;
    for (let a = 0; a < 550; a++) {
      const u = (a + .5) / 550, top = horizon(u);
      const longitude = (u - .5) * PI;
      const ax = sin(longitude) * .59 + (u * 2 - 1) * .41;
      const arc = sqrt(1 - ax ** 2);
      for (let j = 0; j < 340; j++) {
        const f = (j + .5) / 340, v = top + (1 - top) * f;
        const i = pixel(u, (v - .5) * crop + .5), d = depth[i];
        const t = max(-.21, (v - horizonMean) / (1 - horizonMean));
        const x = .602 * ax;
        const y = arc * (-.525 + .83 * t + .305 * t ** 3);
        const z = -.59 * sqrt(max(0, 1 - ax ** 2 - (y / .605) ** 2)) - .077 * d * arc;
        const light = max(.04, .28 + .95 * arc - .63 * t ** 2 - .24 * ax - .38 * t ** 6) * (1 + .045 * jitter());
        const blue = .11 * t * t + .15 * ax * ax;
        cloud.add(x, y, z, channel(i, 0) * light + .027, channel(i, 1) * light + blue * .33,
          channel(i, 2) * light + blue, .997, .00225, .00225 + .00135 * t * t, .0035);
        if (j === 0) {
          mark(x, y, z, 0x80dfff, .032, .045);
          mark(x, y, z - .009, 0xfff2c2, .0022, .93);
        }
      }
    }
    for (let i = 0; i < 3300; i++) {
      const a = PI * rand(), r = .611 + .005 * jitter() * rand();
      const x = r * cos(a), y = r * sin(a);
      mark(x, y, .008, 0x518cff, .019, .009);
      mark(x, y, -.014, 0xcdefff, .001 + .002 * rand(), .35 * rand(), .005, a + PI / 2);
    }
    // Rings occupy a tilted plane, passing both behind and in front of the globe.
    function belt(a: number, r: number, width: number, color: number, opacity: number, dust = 0) {
      const x = r * cos(a), y = r * .338 * sin(a), z = -r * .941 * sin(a);
      const tilt = -.305;
      mark(x * cos(tilt) - y * sin(tilt), y * cos(tilt) + x * sin(tilt) + dust, z, color, width, opacity,
        dust ? width * 1.5 : .008, tilt + atan2(.338 * cos(a), -sin(a)));
    }
    for (let k = 0; k < 24; k++) {
      const r = [.732, .751, .803, .819, .947, 1.02][k] ?? .865 + .05 * jitter();
      for (let j = 0; j < 800; j++) {
        const a = TAU * j / 800;
        belt(a, r, k === 2 ? .0019 : .00082, k % 3 ? 0xffce88 : 0xc3ecff, k < 6 ? .89 : .18 * rand());
      }
    }
    for (let j = 0; j < 12000; j++) {
      const a = TAU * rand(), r = .87 + .18 * jitter() * rand();
      belt(a, r, .0008 + .004 * rand() ** 6, rand() < .5 ? 0xffdd9a : 0xa3dcff, .22 + .7 * rand(), .075 * jitter() * rand() ** 2);
    }
    for (const [cx, cy, cz, size] of [[-.63, -.57, .12, .088], [.62, .49, -.28, .046], [.58, -.69, .14, .025]]) {
      mark(cx, cy, cz, 0xffc178, size * 1.4, .23);
      for (let i = 0; i < 2900; i++) {
        const a = TAU * rand(), r = sqrt(rand()), x = r * cos(a), y = r * sin(a), z = sqrt(1 - r * r);
        const l = max(0, -.65 * x - .63 * y + .27 * z) ** .6 * (1 + .15 * jitter());
        cloud.add(cx + size * x, cy + size * y, cz - size * z, .071 + l * 1.28, .11 + .86 * l, .18 + .43 * l, .99, size * .04, size * .04, size * .04);
      }
    }
  }

  if (id === 'cathedral') {
    // Break glass along a depth- and colour-weighted Voronoi diagram. Keep
    // a high-frequency component of the original photograph inside each pane.
    const grid = 35;
    const sample = (u: number, v: number) => pixel(.5 + (u - .5) * min(1, 1.35 * h / w),
      .5 + (v - .5) * min(1, 1.2 * w / h));
    const seeds = Array.from({ length: grid * grid }, (_, k) => {
      const u = (k % grid + .5 + .47 * jitter()) / grid, v = (floor(k / grid) + .5 + .47 * jitter()) / grid;
      return { u, v, i: sample(u, v), hue: rand(), z: rand() };
    });
    const gems = [0xfeae33, 0xe44a29, 0x8d3b9c, 0x1d6cd5, 0x13bcb8, 0xffde80];
    const radius = .73;
    let highlights = 0;
    for (let y = 0; y < 395; y++) for (let x = 0; x < 395; x++) {
      const u = (x + .5) / 395, v = (y + .5) / 395;
      const X = 2 * u - 1, Y = 2 * v - 1, r = hypot(X, Y);
      if (r > 1) continue;
      const i = sample(u, v), d = depth[i], l = luma(i);
      let first = Infinity, second = Infinity, cell = seeds[0];
      for (let b = max(0, floor(v * grid) - 1); b <= min(grid - 1, floor(v * grid) + 1); b++)
        for (let a = max(0, floor(u * grid) - 1); a <= min(grid - 1, floor(u * grid) + 1); a++) {
          const s = seeds[b * grid + a];
          const dist = ((u - s.u) ** 2 + (v - s.v) ** 2) * grid ** 2 +
            .72 * (depth[s.i] - d) ** 2 + .24 * (luma(s.i) - l) ** 2;
          if (dist < first) { second = first; first = dist; cell = s; }
          else if (dist < second) second = dist;
        }
      const edge = sqrt(second) - sqrt(first), lead = edge < .074;
      const z = -.045 - .095 * d - .025 * cell.z - .021 * (1 - r ** 2);
      const tint = gems[floor(cell.hue * gems.length)];
      const light = .57 + .72 * l + .15 * cell.z + .34 * bell((edge - .15) * 17) + .071 * jitter();
      function glass(k: number) {
        const base = .59 * channel(i, k) + .41 * channel(cell.i, k);
        return (1.52 * base - .58 * l + (tint >> (16 - k * 8) & 255) / 255 * .28) * light;
      }
      const m = 1 + z / 3.25;
      const x0 = X * radius * m, y0 = Y * radius * m;
      if (lead) mark(x0, y0, z - .018, 0x0b0d1b, .00202);
      else {
        cloud.add(x0, y0, z, glass(0), glass(1), glass(2), .998, .00305, .00305, .005);
        if (edge < .131 && u + v < cell.u + cell.v && highlights < 38000) {
          mark(x0, y0, z - .006, 0xffedb2, .0016, .46);
          highlights++;
        }
      }
    }
    // Nested circular tracery, gilded rims and articulated jewel settings.
    const ring = (x: number, y: number, z: number, r: number, color: number, s: number, n: number) => {
      for (let j = 0; j < n; j++) {
        const a = j / n * TAU;
        mark(x + r * cos(a), y + r * sin(a), z, color, s, .99, 5.6 * r / n, a + PI / 2);
      }
    };
    for (let j = 0; j < 1800; j++) {
      const a = TAU * j / 1800, side = cos(24 * a);
      const tint = side > 0 ? 0x254998 : 0x922839;
      for (let b = 0; b < 32; b++) {
        const r = .703 + b * .0073;
        const l = .65 + .32 * rand() + .17 * side;
        cloud.add(r * cos(a), r * sin(a), -.186, (tint >> 16) / 255 * l, (tint >> 8 & 255) / 255 * l, (tint & 255) / 255 * l, .98, .004, .005, .007);
      }
    }
    for (const r of [.692, .708, .727, .903, .925, .943]) {
      ring(0, 0, -.207, r, 0x22191d, .008, 860);
      ring(0, 0, -.21, r, 0xffce7c, .0019, 860);
    }
    for (let k = 0; k < 24; k++) {
      const a = k / 24 * TAU, x = .815 * cos(a), y = .815 * sin(a);
      ring(x, y, -.212, .086, 0x261b24, .011, 90);
      ring(x, y, -.215, .085, 0xffd084, .0025, 90);
      const m = a + PI / 24;
      for (const [j, r] of [.76, .79, .816, .842, .87, .955, .971, .985].entries()) {
        const size = [.008, .006, .014, .006, .008, .008, .005, .0025][j];
        mark(r * cos(m), r * sin(m), -.228, 0xfdc673, size);
        mark((r - size * .36) * cos(m), (r - size * .36) * sin(m), -.235, 0xfff2c3, size * .4);
      }
      for (let p = 0; p < 6; p++) {
        const b = a + p * TAU / 6, X = x + .044 * cos(b), Y = y + .044 * sin(b);
        mark(X, Y, -.218, 0x1b1425, .016, 1, .026, b);
        mark(X, Y, -.222, k % 2 ? 0x27d7ef : 0xff6957, .011, 1, .022, b);
        mark(X, Y, -.228, 0xfff2c9, .003, .98, .011, b);
      }
      ring(x, y, -.231, .024, 0xf5ca7b, .0018, 46);
      mark(x, y, -.24, 0x100e24, .013);
      mark(x, y, -.247, k % 2 ? 0xff421a : 0x1cb6f7, .008);
      mark(x - .003, y - .003, -.25, 0xfff4e1, .00245);
      star(.94 * cos(a), .94 * sin(a), -.24, k % 3 === 0 ? .0085 : .0028, 0xffcb68);
    }
  }

  if (id === 'silk') {
    const count = 550, rows = 205;
    const halfWidth = .74 + .34 * clamp(w / h * .71);
    const crop = min(1, w / h * 1.12);
    const horizon = skyline(crop);
    for (let j = 0; j < count; j++) {
      const u = (j + .5) / count, x = (2 * u - 1) * halfWidth;
      const top = horizon(u);
      const edge = clamp((1 - abs(x) / halfWidth) * 5);
      const foot = .737 - .12 * x * x + .009 * sin(7 * x);
      for (let k = 0; k < rows; k++) {
        const t = k / rows, v = top + (1 - top) * t, i = pixel(u, .5 + (v - .5) * crop), l = luma(i), d = depth[i];
        const y = -.491 + v * (foot + .491);
        const z = .37 - .78 * d - .09 * t, m = 1 + z / 3.25;
        const light = .47 + .64 * l - .34 * t + .054 * jitter();
        const glow = .4 * bell(t * 50), water = clamp((t - .59) * 2.45);
        const alpha = edge ** 2.5 * clamp((1 - t) * 5) ** 2 * (top > .001 ? 1 : clamp(t * 7) ** 2);
        const q = cloud.add((x + .036 * jitter() * water) * m, y * m, z, channel(i, 0) * light * .95 + .12 * glow + .019,
          channel(i, 1) * light + .5 * glow + .03, .149 + channel(i, 2) * light * 1.17 + .8 * glow,
          alpha, .00275 + .012 * water, .00302 - .00155 * water, .006);
        rotate(q, .09 * sin(18 * x + t * 12) * (1 - water));
      }
      const ridge = -.491 + top * (foot + .491);
      mark(x * 1.13, ridge, .43, 0x8dd1ff, .053, .022 * edge);
      mark(x * 1.13, ridge - .01, .44, 0x9850be, .135, .0067 * edge);
      for (let k = 0; k < 12; k++) {
        const t = rand(), y = foot - .09 + .17 * t + .012 * sin(x * 7 - 3 * t);
        const sheen = bell((x - .28) * 6) + .6 * bell((x + .46) * 8);
        const gold = rand() < .19;
        mark(.84 * x, .84 * y, -.52, gold ? 0xffcb71 : x > .05 ? 0x51daf4 : 0xbe88ff, .0005 + rand() * .0009,
          edge * (1 - t) * (.1 + .85 * sheen) * rand(), .004 + rand() * .018);
      }
    }
    // A low, sharply folded emission front and taller translucent filaments.
    // Thread lengths and hues vary continuously with the sampled horizon.
    for (let n = 0; n < 3; n++) {
      const path = (x: number, t: number) => {
        const p = x * 4.2 + .38 * sin(7 * x) + .39 * t + n * 1.67;
        return -.51 + (n - 1) * .111 + .119 * sin(p) + .041 * sin(2.3 * p - t * .32) - x * .123 -
          .14 * t - .07 * depth[pixel(x * .45 + .5, .43)];
      };
      for (let j = 0; j < 700; j++) {
        const u = (j + .5) / 700, x = (u - .5) * 2.24, edge = sin(PI * u) ** 1.04;
        const z = .19 - .17 * n + .16 * cos(x * 4.1 + n * 2.2);
        const amp = edge * (.43 + .57 * sin(x * 6 - n * .66) ** 2);
        const hue = .5 + .49 * sin(x * 3.7 + n * .86);
        const y0 = path(x, 0);
        const height = .071 + .087 * amp + .027 * rand();
        const tilt = -1.42 + .12 * sin(x * 1.7) - .11 * x;
        mark(x + .016, y0 - .128, z + .031, hue > .72 ? 0xee88ff : 0x6e8bff, .003, .089 * amp * rand(), 1.47 * height, tilt);
        mark(x + .01, y0 - .075, z + .026, hue > .77 ? 0xff87e3 : 0x46fcd1, .002, .22 * amp * rand() ** 1.3, height, tilt);
        mark(x, y0, z + .063, hue > .74 ? 0xb549d7 : 0x10dbed, .047, .008 * amp);
        for (let k = 0; k < 38; k++) {
          const t = k / 38, y = path(x, t), slope = (path(x + .002, t) - y) / .002;
          const intensity = amp * (.18 + .66 * rand() ** 2) * exp(-3.7 * t);
          const q = cloud.add(x, y, z + .06 * t, .066 + hue ** 4 * .97 + .42 * t,
            .95 - hue ** 3 * .55 - .46 * t, .78 + .21 * hue, .35 * intensity, .011, .0012 + .0055 * t, .003);
          rotate(q, atan2(slope, 1));
        }
      }
    }
  }

  for (let j = 0; j < 1350; j++) {
    const x = jitter() * 1.09, y = jitter() * 1.05, z = .21 + .42 * jitter();
    const color = rand() > .44 ? 0xffda91 : 0xbcf8ff;
    if (j % (id === 'silk' ? 101 : 60) === 0 && hypot(x, y) > .61) star(x, y, z, .0017 + rand() * .003, color);
    else mark(x, y, z, color, .0008 + .0021 * rand() ** 4, .76 * rand());
  }
  if (cloud.count > maxPoints) throw new Error('场景点数超出上限。');
  return cloud.finish();
}
