import type { GaussianCloud } from './types';

/** Original procedural miniatures for the empty library. Never mixed with photo geometry. */
export const sampleTitles = ['风过金丘', '鲸湾灯塔'];
export const sampleCaptions = ['金色麦田与山间小屋', '月光、浪花与远航的白帆'];

const { sin, cos, exp, abs, sqrt, PI } = Math;
const tau = 2 * PI;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const sq = (x: number) => x * x;
const bell = (x: number) => exp(-x * x);
type Point = [number, number, number];

/** Work in world units with Y up; bake the initial framing into each splat. */
export function sampleIsland(index: number): GaussianCloud {
  const sea = index % 2 !== 0;
  let seed = sea ? 404 : 1704;
  const random = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
  const jitter = (r = 1) => (2 * random() - 1) * r;
  const pick = (palette: number[]) => palette[Math.floor(random() * palette.length)];
  const pitch = .415, cp = cos(pitch), sp = sin(pitch);
  const capacity = 120000;
  const positions = new Float32Array(3 * capacity), scales = new Float32Array(3 * capacity);
  const colors = new Float32Array(4 * capacity), rotations = new Float32Array(4 * capacity);
  let n = 0;
  // A stroke is a prolate Gaussian with the long axis along the paint direction.
  function dab(x: number, y: number, z: number, color: number, length: number, radius: number,
    dx = 1, dy = 0, dz = 0, light = 1, opacity = .98) {
    const p = n * 3, q = n * 4;
    positions[p] = x;
    positions[p + 1] = .095 - cp * y - sp * z;
    positions[p + 2] = cp * z - sp * y;
    colors[q] = clamp((color >> 16) * light / 255);
    colors[q + 1] = clamp((color >> 8 & 255) * light / 255);
    colors[q + 2] = clamp((color & 255) * light / 255);
    colors[q + 3] = opacity;
    scales[p] = length;
    scales[p + 1] = scales[p + 2] = radius;
    // The sign of the long axis is immaterial. Choose it to avoid the antipodal singularity.
    const inv = (dx < 0 ? -1 : 1) / (sqrt(dx * dx + dy * dy + dz * dz) || 1);
    const w = sqrt((1 + dx * inv) * .5);
    rotations[q] = w;
    rotations[q + 2] = -(cp * dz - sp * dy) * inv / (2 * w);
    rotations[q + 3] = -(cp * dy + sp * dz) * inv / (2 * w);
    n++;
  }

  function line([x, y, z]: Point, [u, v, w]: Point, color: number, thickness: number, light = 1) {
    const dx = u - x, dy = v - y, dz = w - z;
    const count = Math.ceil(sqrt(dx * dx + dy * dy + dz * dz) / (4 * thickness));
    for (let i = 0; i < count; i++) {
      const t = (i + .5) / count;
      dab(x + t * dx, y + t * dy, z + t * dz, color, thickness * 2.5, thickness,
        dx, dy, dz, light + jitter(.04));
    }
  }

  // Wind-swept furrows and foam share a continuous height field, including the rim.
  const path = (z: number) => .16 + .205 * sin(z * 7.8 - .96) - .27 * sq(z - .15);
  const ridge = (x: number, z: number) => z - .21 * sin(x * 5 + z * 3) + .04 * sin(17 * x + 6 * z);
  function height(x: number, z: number) {
    if (sea) {
      const w = ridge(x, z);
      return -.08 + .085 * bell((w + .46) * 12) + .13 * bell((w + .05) * 9)
        + .085 * bell((w - .45) * 13) + .023 * sin(x * 13 + 18 * z) + .012 * sin(x * 27 - 22 * z);
    }
    return -.051 + .051 * sin(4 * z + 3 * x) + .039 * cos(8 * z - 5 * x)
      + .038 * cos(7 * x + 4 * z) + .009 * sin(16 * x + z * 17);
  }
  const edge = .71;
  const rock = sea ? [0x164364, 0x246880, 0x183255, 0x287a8e] : [0x564649, 0x342f39, 0x776052, 0x423c44];
  const grain = [0xf5c34f, 0xfbef98, 0xed9a27, 0xd48220, 0xfbd645];
  const green = [0x436643, 0x639350, 0x8aa43f, 0xacb935, 0xc0c345];
  const waves = [0x105e83, 0x18799a, 0x298da0, 0x238188, 0x185f87];
  const spray = [0x86d6cf, 0xabe6db, 0xe2f4de, 0xf5ffeb, 0x67c5c6];

  // Paint all four bedrock faces down from the actual surface, never an open plane.
  for (let side = 0; side < 4; side++) {
    for (let i = 0; i < 180; i++) {
      const t = (i + .5) / 90 - 1;
      const a = [1, t, -1, -t][side], b = [-t, 1, t, -1][side];
      const x = edge * (.8 * a + .6 * b), z = edge * (.8 * b - .6 * a);
      const top = height(x, z);
      for (let j = 0; j < 20; j++) {
        const h = j / 19;
        const stratum = 17 * top * (1 - h) - 5 * h + .25 * sin(12 * t) + .15 * sin(22 * t + 3 * h);
        const chipped = 1 - h * h * .07 + .01 * sin(stratum * 5) + jitter(.005);
        const y = top * (1 - h) - h * (.31 + .014 * sin(t * 19)) + jitter(.005);
        const color = h < .09 ? sea ? pick(waves) : 0x657537 : rock[Math.floor(40 + stratum * 2) % 4];
        dab(x * chipped, y, z * chipped, color, .011, .0077,
          side % 2 ? .8 : .6, jitter(.24), side % 2 ? -.6 : .8,
          (1.06 - h * .47 + jitter(.23)) * (side === 3 ? .79 : 1));
      }
    }
  }
  for (let i = 0; i < 48; i++) for (let j = 0; j < 48; j++) {
    const a = (i - 23.5) * .027, b = (j - 23.5) * .027;
    dab(.8 * a + .6 * b, -.294 + jitter(.014), .8 * b - .6 * a, pick(rock), .026, .02, 1, 0, 0, .42);
  }

  for (let i = 0; i < 150; i++) for (let j = 0; j < 150; j++) {
    const a = ((i + random()) / 75 - 1) * edge, b = ((j + random()) / 75 - 1) * edge;
    const x = .8 * a + .6 * b, z = .8 * b - .6 * a, y = height(x, z);
    const slope = (height(x + .004, z) - y) / .004;
    if (sea) {
      const w = ridge(x, z);
      const white = Math.min(abs(w + .46), abs(w + .05), abs(w - .45)) < .037 + jitter(.022);
      const light = .81 + y * 3.8 - .17 * Math.tanh(slope) + jitter(.11);
      dab(x, y, z, white ? 0x6cb5bf : pick(waves), .015, .008, 1, slope, 0, light);
      dab(x, y + .009, z, white ? pick(spray) : pick(waves), .016, .0022,
        1, slope + jitter(.25), jitter(.55), light + .2);
      if (white && random() < .34)
        dab(x + jitter(.013), y + .015 + random() ** 3 * .075, z, pick(spray), .004, .0024, 1, 1, 0, 1.1);
    } else {
      const road = abs(x - path(z)) < (.052 - z * .023) + jitter(.006) && z < .245;
      const meadow = sin(x * 6 + .65 * sin(z * 7)) + .6 * sin(z * 9 + x * 3) > .23;
      const shade = .92 - slope * .44 + jitter(.09) - .44 * bell((x + .39) * 8) * bell((z + .14) * 7);
      const tint = road ? 0xe7a454 : meadow ? 0x5f7b35 : 0xc47719;
      dab(x, y, z, tint, .013, .008, 1, slope, 0, shade);
      const hue = road ? 0xffd983 : pick(meadow ? green : grain);
      const wind = .4 + .35 * sin(13 * x + z * 18);
      dab(x, y + (road ? .005 : .018) + jitter(.005), z, hue, road ? .008 : .011, .00295,
        wind + jitter(.28), road ? .09 : .76, jitter(.4), shade + .05);
      if (!road && random() < .23) dab(x + .009, y + .034, z, hue, .006, .0018, wind, .62, 0, shade + .25);
    }
  }

  /** Tall, wind-bent, tapered crowns with an ochre rim facing the sun. */
  function cypress(x: number, z: number, size: number) {
    const foot = height(x, z);
    line([x, foot, z], [x, foot + size * .68, z], 0x432d20, size * .02);
    for (let i = 0; i < size * 4450; i++) {
      const t = random(), a = random() * tau;
      const r = size * (.073 + random() * .054) * Math.pow(sin(PI * (t ** .72)), .61);
      const bend = .02 * sin(t * 6) + .062 * t * t;
      const light = .65 + .42 * cos(a + .64) + .19 * t + jitter(.12);
      const color = pick([0x13352e, 0x285944, 0x395c40, 0x132739, 0x36442c, 0x214432]);
      dab(x + r * cos(a) + bend * size, foot + (.084 + .92 * t) * size, z + r * sin(a),
        light > 1.2 ? 0xa8993c : color, size * .024, size * .0065,
        .25 * cos(a) + .23 * sin(t * 20), 1, .4 * sin(a), light);
    }
  }

  function cottage(x: number, z: number, s: number) {
    const y = height(x, z) + .12 * s;
    // Gable end faces west; deep eaves, slate chimney and a lit window.
    for (let i = 0; i < 2500 * s; i++) {
      const u = jitter(.125), v = jitter(.082), front = i % 2 === 0;
      const h = random() * (front ? .18 : .18 + .072 * (1 - abs(v) / .082));
      const door = abs(u + .054) < .02 && h < .16;
      const window = abs(h - .134) < .016 && abs(u - .056) < .021;
      const sign = random() < .5 ? 1 : -1;
      const hue = front && sign < 0 && (door || window) ? 0x402e2c : 0xffe0a4;
      dab(x + s * (front ? u : .125 * sign), y + s * (h - .18), z + s * (front ? .082 * sign : v),
        hue, .007 * s, .004 * s, 0, 1, 0, (front ? .99 : sign > 0 ? 1.05 : .68) + jitter(.11));
      if (i % 2 === 0) dab(x + u * 1.115 * s, y + (.073 - abs(v)) * s, z + v * 1.18 * s,
        pick([0x8b3522, 0xb84224, 0xdd5927, 0xe47c36]), .009 * s, .004 * s,
        0, v > 0 ? -.88 : .88, 1, .99 + jitter(.12));
    }
    line([x - .138 * s, y + .074 * s, z], [x + .138 * s, y + .074 * s, z], 0xffad52, .006 * s);
    line([x + .076 * s, y + .034 * s, z], [x + .076 * s, y + .125 * s, z], 0x823e23, .012 * s);
    for (let tile = 0; tile < 5; tile++) {
      const h = .066 - tile * .017;
      line([x - .134 * s, y + h * s, z - (tile + .6) * .022 * s],
        [x + .134 * s, y + h * s, z - (tile + .6) * .022 * s], 0x83321e, .0027 * s);
    }
    line([x - .13 * s, y - .011 * s, z - .097 * s], [x + .13 * s, y - .011 * s, z - .097 * s], 0x56221c, .005 * s);
    line([x + .054 * s, y - .067 * s, z - .091 * s], [x + .054 * s, y - .029 * s, z - .091 * s], 0x9d593a, .002 * s);
    for (let i = 0; i < 60; i++) {
      const t = random();
      dab(x + (.076 + .09 * t) * s + jitter(.01), y + (.135 + .09 * t) * s, z, 0xffe9c7, .013, .005,
        1, .93 + jitter(.55), 0, 1, .23 * (1 - t));
    }
  }

  function lighthouse(x: number, z: number) {
    // The rock outcrop grows out of the shared water surface.
    for (let i = 0; i < 4000; i++) {
      const a = random() * tau, r = random() ** .6;
      const h = .215 - .35 * r * r + .019 * cos(a * 6) + jitter(.014);
      dab(x + .26 * cos(a) * r, h, z + .21 * sin(a) * r, pick([0x1d3242, 0x335161, 0x536272, 0x59898a]),
        .018, .009, cos(a), -1, sin(a), .79 + .33 * r - .32 * cos(a) + jitter(.11));
    }
    for (let i = 0; i < 4900; i++) {
      const h = random() * .5, a = random() * tau;
      const r = h > .45 ? .064 * (1 - (h - .45) / .053) : h > .365 ? .04 : .083 - h * .11;
      const band = h > .45 || h > .24 && h < .295 || h > .075 && h < .13;
      const shadow = h > .345 && h < .37 || (abs(a - 4.2) < .165 && abs(h - .18) < .019);
      const lamp = !band && h > .37;
      dab(x + r * cos(a), .17 + h, z + r * sin(a), lamp ? 0xffcd4c : shadow ? 0x142c42 : band ? 0xf55237 : 0xcce4ee,
        .008, .0047, -sin(a), jitter(.1), cos(a), lamp ? 1.28 : .82 - .31 * cos(a - .4) + jitter(.065));
    }
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * tau;
      line([x + .065 * sin(a), .53, z + .065 * cos(a)], [x + .065 * sin(a), .557, z + .065 * cos(a)], 0x243239, .002);
      line([x + .065 * sin(a), .557, z + .065 * cos(a)], [x + .065 * sin(a + tau / 12), .557, z + .065 * cos(a + tau / 12)], 0x243239, .002);
    }
    dab(x, .58, z - .05, 0xffb65b, .16, .06, 1, 0, 0, 1, .45);
    dab(x, .58, z - .064, 0xfff5a6, .034, .025, 1, 0, 0, 1, .8);
  }

  function sailboat(x: number, z: number) {
    const y = height(x, z) + .045;
    line([x, y, z], [x - .056, y + .463, z], 0x693d2e, .0046);
    line([x, y + .075, z], [x + .181, y + .091, z], 0xc3904c, .004);
    line([x - .058, y + .457, z], [x + .047, y + .43, z], 0xf54722, .0085);
    line([x - .052, y + .409, z], [x - .22, y + .062, z], 0xb08d69, .0019);
    for (let i = 0; i < 3500; i++) {
      const t = random(), u = random(), s = i % 2 ? -1 : 1;
      const a = t ** .88;
      const r = (s > 0 ? .213 : .166) * a * u;
      const h = (s > 0 ? .42 : .35) * (1 - a) + .068 + (.026 * u) * a;
      const hue = u > .92 || a > .94 ? 0xf3ad55 : s < 0 ? 0xfff6d4 : 0xdceef6;
      dab(x - .125 * h + s * (r + .012), y + h, z - .08 * sin(u * PI) * a - .05 * a,
        hue, .008, .0033, .6, -s, .26, .78 + .24 * sin(u * PI) + jitter(.05));
      const l = jitter(), w = random();
      dab(x + l * (.175 + w * .054), y + .098 * w - .052 + .031 * l * l,
        z + .076 * s * (1 - sq(l)), w > .86 ? 0xc48237 : w > .74 ? 0x6d3424 : 0x131d34, .009, .005,
        1, .12 * l, -.27 * s * l, .97 + jitter(.15));
    }
  }

  if (sea) {
    lighthouse(.34, .23);
    sailboat(-.238, -.172);
    for (let i = 0; i < 6500; i++) {
      // Fine bristle tips follow the crests and break into spindrift.
      const x = jitter(.94), z = jitter(.78);
      if (abs(.8 * x - .6 * z) > .699 || abs(.6 * x + .8 * z) > .699) continue;
      const y = height(x, z), slope = (height(x + .004, z) - y) / .004;
      const hue = y > -.024 ? pick(spray) : pick([0x094169, 0x4eabbb, 0x338787]);
      dab(x, y + .019 + jitter(.01), z, hue, .018, .00154, 1, slope, .22 * cos(11 * x + z), 1, .83);
    }
  } else {
    cottage(.22, .202, 1.05);
    cottage(.47, .127, .63);
    cypress(-.46, -.055, .47);
    cypress(-.331, -.113, .73);
    cypress(.474, .32, .32);
    cypress(.56, .24, .39);
    let previous: Point | undefined;
    for (let j = 0; j < 17; j++) {
      const z = j * .044 - .555, x = path(z) - .091;
      const y = height(x, z);
      line([x, y, z], [x - .002, y + .059, z], 0x794b2c, .0042);
      const rail: Point = [x, y + .045, z];
      if (previous) line(previous, rail, 0xbf7932, .003);
      previous = rail;
    }
    for (let i = 0; i < 480; i++) {
      const x = jitter(.79), z = jitter(.45) - .26;
      if (abs(.8 * x - .6 * z) > .68 || abs(.6 * x + .8 * z) > .68 || abs(x - path(z)) < .086) continue;
      const y = height(x, z), sunflower = i < 138 && z < -.206;
      const s = sunflower ? .069 + random() * .068 : .031 + random() * .029;
      if (sunflower) line([x, y, z], [x + .01, y + s, z], 0x355322, .0029);
      for (let k = 0; k < (sunflower ? 13 : 3); k++) {
        const t = tau * k / 13, r = sunflower ? .021 : .004;
        dab(x + .01 + r * cos(t), y + s + r * sin(t), z, sunflower ? pick(grain) : (i % 2 ? 0xe5411c : 0xfffee4),
          r * .53, r * .237, cos(t), sin(t), .16, 1.12);
      }
      if (sunflower) dab(x + .01, y + s, z - .009, 0x422018, .011, .01);
    }
  }

  // A painted disc surrounded by soft, tangent strokes. A few cool gulls cross the horizon.
  const sx = sea ? -.51 : .43, sy = sea ? .658 : .689, sz = .409;
  const solar = sea ? [0x98cfef, 0xf3efce, 0xffe09b] : [0xf67c17, 0xffb022, 0xffd147];
  for (let i = 0; i < 2300; i++) {
    const a = random() * tau, r = random() * .154;
    const edge = r > .118;
    const hue = edge ? pick(solar) : r > .089 ? 0xffe281 : 0xfff3a9;
    dab(sx + r * cos(a), sy + r * sin(a), sz + jitter(.024), hue, edge ? .026 : .011,
      .0045, -sin(a), cos(a), .3 * sin(a), 1 + jitter(.1), edge ? .39 : .95);
  }
  for (let i = 0; i < 360; i++) {
    const a = random() * tau, r = .171 + .014 * sin(a * 4) + jitter(.017);
    dab(sx + r * cos(a), sy + r * sin(a), sz + jitter(.028), pick(solar), .011,
      .00165, -sin(a), cos(a), .08 * sin(a), 1 + jitter(.1), .75);
  }
  for (const size of [.1, .169, .29]) dab(sx, sy, sz + .08, sea ? 0x9adfff : 0xffab30, size, size, 1, 0, 0, 1, .24);
  const cloud = sea ? [0x335890, 0x81aac6, 0x68a7cb, 0xc9e3ee] : [0x6785a1, 0x95adc2, 0xe6e6cf, 0xfff5c4];
  function wisp(x: number, y: number, z: number, size: number, tilt: number) {
    for (let i = 0; i < 980; i++) {
      const t = jitter(), v = jitter();
      const a = (t + 1) * 4.8 + .8 * v;
      const w = .055 * (1 - t * t);
      const h = (.063 * sin(a) + .046 * sin(t * 3) + tilt * t) + w * v + jitter(.008);
      const flow = .3 * cos(a) + .138 * cos(t * 3) + tilt;
      const light = .89 + v * .13 + jitter(.13);
      dab(x + size * t, y + size * h, z + size * (.155 * sin(a + v) + jitter(.05)), pick(cloud),
        size * (.021 + random() * .053), size * (.002 + random() * .008), 1, flow + jitter(.1), cos(a + v), light, .56);
    }
  }
  wisp(sea ? .19 : -.324, .704, .46, .514, sea ? .08 : -.16);
  wisp(sea ? -.14 : -.29, .566, .587, .352, .04);
  wisp(sea ? -.66 : .54, .456, .388, .306, -.038);
  for (let i = 0; i < 6; i++) {
    const x = (sea ? .02 : -.07) + jitter(.18), y = .446 + jitter(.119), z = jitter(.18);
    const size = .023 + random() * .034;
    for (const s of [-1, 1]) for (let j = 0; j < 8; j++) {
      const t = j / 8;
      dab(x + s * size * t, y + size * (.4 * sin(2.4 * t) + s * .31 * t), z + .017 * t, sea ? 0xffffe4 : 0xe8e2b9,
        .0048, .00194, s, .96 * cos(2.4 * t) + s * .31, .21);
    }
  }
  for (let i = 0; i < 490; i++) {
    const x = jitter(.95), y = random() * .92 - .18;
    dab(x, y, jitter(.69), sea ? 0xfffce2 : 0xffce56, .001 + random() ** 3 * .004, .0012, 1, jitter(), jitter(), 1, random() * .84);
  }
  if (n > capacity) throw new Error('Island exceeded its splat budget');
  return { count: n, sourceCount: n, positions: positions.subarray(0, 3*n), scales: scales.subarray(0, 3*n),
    colors: colors.subarray(0, 4*n), rotations: rotations.subarray(0, 4*n) };
}
