import { Cloud, type Pixels, type Bind } from './cloud';
import type { GaussianCloud } from './types';

const { sin, cos, sqrt, abs, floor, max, min, PI, hypot, atan2, exp } = Math;
const TAU = 2 * PI;
const clamp = (t: number) => max(0, min(1, t));
const bell = (t: number) => exp(-t * t);
type Art = 'orbit' | 'cathedral' | 'silk';

/** Original constructions in camera space. All three use the photograph and
 * its inverse depth; all motion comes from the same 3D viewer as photo mode. */
export function artScene(id: Art, image: Pixels, depth: Float32Array,
  tuning = { focusX: 0, focusY: 0, intensity: .5 }, bind?:Bind): GaussianCloud {
  const amount = Number.isFinite(tuning.intensity) ? clamp(tuning.intensity) : .5;
  const { width: w, height: h, data } = image;
  // Fixed per-scene budgets also bound worker transfer buffers for very large input photos.
  const maxPoints = 204000;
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
    const openSky = edge.some(v => v > .025);
    const width = max(1, Math.round(w / 230));
    const filtered = edge.map((_, x) => {
      const samples = edge.slice(max(0, x - width), x + width + 1).sort();
      return samples[floor(samples.length / 2)];
    });
    const horizon = (u: number) => min(.53, clamp(.5 + (filtered[min(w - 1, floor(clamp(u) * w))] - .5) / crop));
    // Preserve holes beneath eaves, archways and overhanging tree branches.
    const coverage = (v: number, d: number) => openSky && v < .57 ? clamp(d * 105 + max(0, v - .54) * 34) : 1;
    return { horizon, coverage };
  }

  if (id === 'orbit') {
    const crop = min(1, w / h * 1.35);
    const { horizon, coverage } = skyline(crop);
    const tilt = -.038 - .64 * amount;
    const ct = cos(tilt), st = sin(tilt);
    const opening = .275 + .126 * amount, inclination = sqrt(1 - opening * opening);
    // Pull the horizon out of a spherical core. Meridians flatten near the
    // focal region so even small buildings remain legible on the surface.
    const horizonMean = Array.from({ length: 100 }, (_, i) => horizon(i / 100)).reduce((a, b) => a + b) / 100;
    const shift = clamp((horizonMean - .28) * 4);
    const span = 1 - horizonMean + shift * horizonMean * .62;
    for (let a = 0; a < 498; a++) {
      const u = (a + .5) / 498, top = horizon(u);
      const longitude = (u - .5) * PI;
      const ax = sin(longitude) * .59 + (u * 2 - 1) * .41;
      const arc = sqrt(1 - ax ** 2);
      for (let j = 0; j < 313; j++) {
        const f = (j + .5) / 313, v = top + (1 - top) * f;
        const i = pixel(u, (v - .5) * crop + .5), d = depth[i];
        const t = (v - horizonMean) / span;
        const x = .602 * ax;
        const y = arc * (-.525 + .83 * t + .305 * t ** 3 + .379 * shift * (.5 + f * f));
        // Keep the limb continuous where a tower rises above the sphere.
        const z = -.598 * arc * sqrt(max(.038, 1 - (y / (.606 * arc)) ** 2)) - .077 * d * arc;
        // A faint double penumbra follows the rotating ring plane across the ground.
        const band = y * ct - x * st + z * opening / inclination;
        const shadow = 1 - .20 * bell((band + .018) * 22) - .08 * bell((band - .043) * 104);
        const light = max(.05, .34 + .88 * arc - .69 * t ** 2 - .27 * ax - .49 * t ** 6) * (1 + .033 * jitter()) * shadow;
        const rim = bell(z * 7), blue = .095 * t * t + .115 * ax * ax;
        const collar = (1 - ax) * .5 * bell(f * 10);
        cloud.add(x, y, z, channel(i, 0) * light + .019 + .16 * collar + .04 * rim,
          channel(i, 1) * light + blue * .33 + .13 * rim + .048 * collar,
          channel(i, 2) * light + blue + .25 * rim, .997 * coverage(v, d), .00228, .0022 + .00138 * t * t, .0033);
        bind?.(cloud.count-1,i);
        if (j === 0) {
          mark(x, y, z, 0x6cbeff, .039, .026);
          mark(x, y, z - .009, 0xfff2c2, .0024, .93);
          if (a % 4 === 0) mark(x, y - .018, z, 0x819eff, .086, .012);
        }
      }
    }
    for (let i = 0; i < 1500; i++) {
      const a = PI * rand(), r = .611 + .005 * jitter() * rand();
      const x = r * cos(a), y = r * sin(a);
      mark(x, y, .008, 0x518cff, .019, .009);
      mark(x, y, -.014, 0xcdefff, .001 + .002 * rand(), .35 * rand(), .005, a + PI / 2);
    }
    // Rings occupy a tilted plane, passing both behind and in front of the globe.
    function belt(a: number, r: number, width: number, color: number, opacity: number, dust = 0) {
      const ca = cos(a), sa = sin(a);
      const x = r * ca, y = r * opening * sa, z = -r * inclination * sa;
      const exposure = 1 - .68 * bell((a - 5.41) * 3);
      const q = cloud.add(x * ct - y * st, y * ct + x * st + dust, z, (color >> 16) * exposure / 255,
        (color >> 8 & 255) * exposure / 255, (color & 255) * (.23 + .77 * exposure) / 255,
        opacity, dust ? width * 1.48 : .0068, width, width);
      // Rotate each ellipse onto the actual 3D tangent, including its receding end.
      const dx = -sa * ct - ca * opening * st, dy = -sa * st + ca * opening * ct;
      const sign = dx < 0 ? -1 : 1;
      const qw = sqrt((1 + abs(dx)) * .5);
      cloud.rotations[q] = qw;
      cloud.rotations[q + 2] = sign * inclination * ca / (2 * qw);
      cloud.rotations[q + 3] = sign * dy / (2 * qw);
    }
    for (let k = 0; k < 24; k++) {
      const r = [.722, .747, .788, .803, .948, 1.02][k] ?? .862 + .056 * jitter();
      for (let j = 0; j < 800; j++) {
        const a = TAU * j / 800;
        belt(a, r, k === 2 ? .00195 : .00079, k % 3 ? 0xffc776 : 0xa8e6ff, k < 6 ? .87 : .23 * rand());
        if (k === 2 && j % 3 === 0) belt(a, r, .009, 0xffa045, .061);
      }
    }
    for (let j = 0; j < 12000; j++) {
      const a = TAU * rand(), r = .865 + .176 * jitter() * rand();
      const amber = r < .847 || r > .91;
      belt(a, r, .00072 + .0036 * rand() ** 6, amber ? 0xffdc99 : 0x8cdfff, .27 + .65 * rand(), .075 * jitter() * rand() ** 2);
      if (j % 594 === 0) {
        const x = r * cos(a), y = r * opening * sin(a);
        star(x * ct - y * st, y * ct + x * st, -r * inclination * sin(a) - .012, .0029, 0xffedbe);
      }
    }
    for (const [cx, cy, cz, size] of [[-.63, -.57, .12, .088], [.62, .49, -.28, .046], [.58, -.69, .14, .025]]) {
      mark(cx, cy, cz, 0xffc178, size * 1.4, .23);
      for (let i = 0; i < 1850; i++) {
        const a = TAU * rand(), r = sqrt(rand()), x = r * cos(a), y = r * sin(a), z = sqrt(1 - r * r);
        const crater = hypot(x + .36, y + .09);
        const rock = .98 - .28 * bell(crater * 6.1) + .18 * bell((crater - .16) * 29) +
          .075 * sin(x * 13 + 4 * sin(y * 7)) * cos(z * 17) + .12 * jitter();
        const l = max(0, -.65 * x - .63 * y + .27 * z) ** .64 * rock;
        cloud.add(cx + size * x, cy + size * y, cz - size * z,
          .061 + l * 1.28, .093 + .88 * l, .16 + .48 * l + r ** 12 * .14, .99, size * .054, size * .054, size * .054);
      }
    }
    // The source describes only the near hemisphere. Give the reverse a
    // distinct night sky with latitude bands instead of mirroring the photo.
    for (let i = 0; i < 5200; i++) {
      const z = (i + .5) / 5200, r = sqrt(1 - z * z), a = i * 2.39996323;
      const x = r*cos(a), y = r*sin(a), radius = .595;
      const arc = y*ct - x*st;
      const band = .5+.5*cos(20*arc + sin(x*7 + z*2) + .2*sin(39*y));
      const rim = (1-z)**4, light = max(0, -.62*x-.53*y+.42*z);
      const gold = rand() < .022 && z > .14 ? .84 : .0;
      cloud.add(x*radius, y*radius, z*radius-.018,
        .031 + .083*light + rim*.16 + gold,
        .065 + .18*light + .05*band + rim*.29 + gold*.74,
        .15 + .37*light + .13*band + rim*.36 + gold*.35,
        .99, .017, .017, .017);
    }
  }

  if (id === 'cathedral') {
    // Break glass along a depth- and colour-weighted Voronoi diagram. Keep
    // a high-frequency component of the original photograph inside each pane.
    const grid = Math.round(51 - 36 * amount);
    const sample = (u: number, v: number) => pixel(.5 + (u - .5) * min(1, 1.35 * h / w),
      .5 + (v - .5) * min(1, 1.2 * w / h));
    const seeds = Array.from({ length: grid * grid }, (_, k) => {
      const u = (k % grid + .5 + .47 * jitter()) / grid, v = (floor(k / grid) + .5 + .47 * jitter()) / grid;
      const i = sample(u, v);
      return { u, v, i, lum: luma(i), hue: rand(), z: rand() };
    });
    const gems = [0xfeae33, 0xe44a29, 0x8d3b9c, 0x1d6cd5, 0x13bcb8, 0xffde80];
    const radius = .73, bevel = .04 + grid * .00087;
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
            .72 * (depth[s.i] - d) ** 2 + .24 * (s.lum - l) ** 2;
          if (dist < first) { second = first; first = dist; cell = s; }
          else if (dist < second) second = dist;
        }
      const edge = sqrt(second) - sqrt(first), lead = edge < bevel;
      const du = (u - cell.u) * grid, dv = (v - cell.v) * grid;
      // Vary the bevel and the tilt of each pane. A narrow cast highlight
      // faces the upper left, while the opposite edge catches deeper colour.
      const lip = bell((edge / bevel - 1.64) * 1.75);
      const glint = clamp(.5 - du - dv);
      const wave = sin(84 * X + 112 * Y + 5 * sin(17 * Y) + 4 * cell.hue);
      const z = -.053 - .081 * d - .019 * cell.z - .034 * (1 - r ** 2) +
        .009 * (du * cell.hue + dv * cell.z) + .003 * lip;
      const tint = gems[floor(cell.hue * gems.length)];
      const light = .61 + .62 * l + .17 * cell.z + .43 * lip * glint + .058 * wave + .033 * jitter();
      const ripple = .037 * wave ** 4;
      function glass(k: number) {
        const base = .68 * channel(i, k) + .32 * channel(cell.i, k);
        const pigment = (tint >> (16 - k * 8) & 255) / 255;
        const value = (1.56 * base - .62 * l + pigment * .266) * light + ripple;
        // Retain the dye in bright, overcast skies instead of clipping to white.
        return value > .77 ? .77 + .23 * (1 - exp(-4.35 * (value - .77))) - .077 * (1 - pigment) * clamp((value - .77) * 3) : value;
      }
      const m = 1 + z / 3.25;
      const x0 = X * radius * m, y0 = Y * radius * m;
      bind?.(cloud.count,i);
      if (lead) mark(x0, y0, z - .013, glint > .94 ? 0x3f2f24 : 0x0b0d1b, .00212);
      else {
        cloud.add(x0, y0, z, glass(0), glass(1), glass(2), .998, .00305, .00305, .005);
        if (edge < bevel * 1.73 && glint > .57 && highlights < 18900) {
          mark(x0, y0, z - .006, 0xffe4a8, .0013, .48 * glint);
          highlights++;
        }
      }
    }
    // Keep the frame and sky deterministic when the number of facets changes.
    seed = 3007;
    // Nested circular tracery, gilded rims and articulated jewel settings.
    const ring = (x: number, y: number, z: number, r: number, color: number, s: number, n: number) => {
      for (let j = 0; j < n; j++) {
        const a = j / n * TAU;
        mark(x + r * cos(a), y + r * sin(a), z, color, s, .99, 5.6 * r / n, a + PI / 2);
      }
    };
    for (let j = 0; j < 980; j++) {
      const a = TAU * j / 980, side = cos(24 * a);
      const tint = side > 0 ? 0x254998 : 0x922839;
      for (let b = 0; b < 32; b++) {
        const r = .703 + b * .0073;
        const l = .51 + .28 * rand() + .17 * side + .09 * cos(5 * a) + .24 * cos(b * .4);
        cloud.add(r * cos(a), r * sin(a), -.186, (tint >> 16) / 255 * l, (tint >> 8 & 255) / 255 * l, (tint & 255) / 255 * l, .98, .005, .005, .007);
      }
    }
    for (let j = 0; j < 1440; j++) {
      const a = TAU * j / 1440, ca = cos(a), sa = sin(a);
      const r = .687 - .026 * (1 - cos(12 * a));
      const tangent = a + atan2(r, -.312 * sin(12 * a));
      mark(r * ca, r * sa, -.194, 0x150e1a, .0049, .99, .005, tangent);
      mark(r * ca, r * sa, -.196, 0xffcd77, .00136, .94, .004, tangent);
      if (j % 5 === 0) {
        const l = .96 + .014 * cos(a * 24);
        mark(l * ca, l * sa, -.226, 0xffdd94, .0025, .89);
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
        for (let i = 0; i < 26; i++) {
          const t = TAU * i / 26, u = .032 * cos(t), v = .014 * sin(t);
          mark(X + u * cos(b) - v * sin(b), Y + u * sin(b) + v * cos(b), -.224,
            i < 13 ? 0x9b572b : 0xffdf91, .00144, .96, .004, b + atan2(.014 * cos(t), -.032 * sin(t)));
        }
        mark(X, Y, -.218, 0x1b1425, .016, 1, .026, b);
        mark(X, Y, -.222, k % 2 ? 0x27d7ef : 0xff6957, .011, 1, .022, b);
        mark(X - .002, Y - .003, -.228, 0xfff2c9, .0028, .98, .011, b);
      }
      ring(x, y, -.231, .024, 0xf5ca7b, .0018, 46);
      mark(x, y, -.24, 0x100e24, .013);
      mark(x, y, -.247, k % 2 ? 0xff421a : 0x1cb6f7, .008);
      mark(x - .003, y - .003, -.25, 0xfff4e1, .00245);
      star(.94 * cos(a), .94 * sin(a), -.24, k % 3 === 0 ? .0085 : .0028, 0xffcb68);
    }
  }

  if (id === 'silk') {
    const count = 542, rows = 206;
    const radiance = .11 + 1.88 * amount ** 1.12;
    const airglow = .12 + .88 * amount;
    const halfWidth = .74 + .34 * clamp(w / h * .71);
    const crop = min(1, w / h * 1.12);
    const { horizon, coverage } = skyline(crop);
    // Sample a broad profile once, separating fine ridge detail from the
    // slow undulations of the sky. Sharp depth edges cannot tear the curtain.
    const profile = Float32Array.from({ length: 61 }, (_, j) => {
      const u = j / 60;
      let sum = 0;
      for (let k = -6; k <= 6; k++) {
        const v = u + k * .009;
        sum += .58 * horizon(v) + .42 * depth[pixel(v, .43)];
      }
      return sum / 13;
    });
    const trace = (x: number) => {
      const j = clamp(x * .44 + .5) * 60, a = floor(j);
      return profile[a] + (profile[min(60, a + 1)] - profile[a]) * (j - a);
    };
    for (let j = 0; j < count; j++) {
      const u = (j + .5) / count, x = (2 * u - 1) * halfWidth;
      const top = horizon(u);
      const edge = clamp((1 - abs(x) / halfWidth) * 5);
      const foot = .732 - .118 * x * x + .009 * sin(7 * x);
      const ice = .5 + .5 * cos(6 * x);
      const sheen = bell((x - .29) * 5.5) + .61 * bell((x + .46) * 8);
      const gold = .64 * bell((x + .35) * 14) + .28 * bell((x - .65) * 24);
      for (let k = 0; k < rows; k++) {
        const t = k / rows, v = top + (1 - top) * t, i = pixel(u, .5 + (v - .5) * crop), l = luma(i), d = depth[i];
        const y = -.491 + v * (foot + .491);
        const z = .37 - .78 * d - .09 * t, m = 1 + z / 3.25;
        const light = .41 + .72 * l - .34 * t + .041 * jitter();
        const glow = airglow * (.67 * bell(t * 54) + .21 * bell(t * 11) * l);
        const water = clamp((t - .62) * 2.65);
        const reflected = water * airglow * (.17 + .18 * sheen);
        const alpha = coverage(v, d) * edge ** 2.5 * clamp((1 - t) * 5) ** 2 * (top > .001 ? 1 : clamp(t * 7) ** 2);
        const q = cloud.add((x + .033 * jitter() * water) * m, y * m, z,
          channel(i, 0) * light * 1.04 + (.65 - .54 * ice) * glow + reflected * (1 - ice) + .015,
          channel(i, 1) * light + (.17 + .52 * ice) * glow + .033 + reflected * ice,
          .13 + channel(i, 2) * light * 1.15 + .8 * glow + .83 * reflected,
          alpha, .00265 + .013 * water, .00294 - .00178 * water, .006);
        bind?.(cloud.count-1,i);
        rotate(q, .09 * sin(18 * x + t * 12) * (1 - water));
      }
      const ridge = -.491 + top * (foot + .491);
      mark(x * 1.13, ridge, .43, 0x85c6ff, .049, .028 * edge * airglow);
      mark(x * 1.13, ridge - .014, .44, 0x9838ae, .111, .013 * edge * airglow);
      if (j % 3 === 0) mark(x * 1.13, ridge, .455, 0xffa179, .014, .095 * edge * airglow);
      for (let k = 0; k < 19; k++) {
        const t = rand(), y = foot - .106 + .227 * t + .012 * sin(x * 7 - 3 * t);
        const spark = rand(), warm = spark < .06 + gold * .6;
        const weight = warm ? .14 + gold : .075 + .77 * sheen;
        mark(.84 * x, .84 * y, -.52 - .21 * t, warm ? 0xffc678 : x > .025 ? 0x39f7ef : 0xbe80ff,
          .00056 + rand() * .00071, clamp(edge * weight * (1 - t) ** 1.12 * rand() * (.38 + .92 * radiance)),
          .003 + rand() * (.012 + .011 * t), .018 * jitter());
      }
    }
    // A far star field, behind the landscape and separate from the nearer ice.
    for (let j = 0; j < 3000; j++) {
      const u = jitter(), x = u * 1.18, y = -.756 + .17 * u + .235 * jitter() * rand();
      mark(x, y, .51, j % 5 ? 0x8cb9ea : 0xffd19a, .00083 + .0011 * rand() ** 5,
        (.033 + .32 * rand() ** 3) * (1 - u * u));
    }
    // A low, sharply folded emission front and taller translucent filaments.
    // Thread lengths and hues vary continuously with the sampled horizon.
    for (let n = 0; n < 3; n++) {
      const path = (x: number, t: number) => {
        const p = x * 4.2 + .38 * sin(7 * x) + .39 * t + n * 1.67;
        return -.51 + (n - 1) * .111 + .119 * sin(p) + .041 * sin(2.3 * p - t * .32) - x * .123 -
          .14 * t - .091 * trace(x) + .017 * sin(12.3 * x + 1.72 * n + .3 * t);
      };
      for (let j = 0; j < 700; j++) {
        const u = (j + .5) / 700, x = (u - .5) * 2.24, edge = sin(PI * u) ** 1.04;
        const z = .23 - .19 * n + .167 * cos(x * 4.1 + n * 2.2);
        const amp = edge * (.38 + .62 * sin(x * 6 - n * .66) ** 2) * radiance;
        const hue = .5 + .49 * sin(x * 3.7 + n * .86);
        const y0 = path(x, 0);
        const height = .068 + .064 * edge + .038 * rand() + .036 * amount;
        const tilt = -1.42 + .12 * sin(x * 1.7) - .11 * x;
        const striation = .72 + .21 * cos(74 * x + sin(x * 43) * 1.55) + .07 * sin(x * 181);
        mark(x + .016, y0 - .128, z + .031, hue > .72 ? 0xef73ff : 0x607bff, .0033,
          .123 * amp * rand() * striation, 1.47 * height, tilt);
        mark(x + .01, y0 - .075, z + .026, hue > .77 ? 0xff9bcd : 0x43fabe, .00155,
          .31 * amp * rand() ** 1.45 * striation, height, tilt);
        mark(x, y0, z + .063, hue > .74 ? 0xad48d9 : 0x23e6df, .041, .009 * amp);
        const angle = atan2(path(x + .003, 0) - y0, .003);
        mark(x, y0, z - .001, hue > .82 ? 0xffb1df : 0x7bfedd, .00098, .24 * amp * striation, .008, angle);
        for (let k = 0; k < 32; k++) {
          const t = k / 32, y = path(x, t), slope = (path(x + .002, t) - y) / .002;
          const intensity = amp * (.18 + .66 * rand() ** 2) * exp(-3.7 * t);
          const q = cloud.add(x, y, z + .06 * t, .049 + hue ** 4 * .96 + .42 * t,
            .98 - hue ** 3 * .59 - .49 * t, .81 + .18 * hue, .44 * intensity, .011, .0012 + .0055 * t, .003);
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
