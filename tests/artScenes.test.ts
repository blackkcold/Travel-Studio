import { expect, it } from 'vitest';
import { artScene } from '../src/app/spatial/artScenes';

const width = 31, height = 63;
const image = { width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) };
const depth = Float32Array.from({ length: width * height }, (_, i) => i < 300 ? 0 : i / (width * height));

for (const id of ['orbit', 'cathedral', 'silk'] as const) {
  it(`${id} produces bounded, depth-responsive splats from a portrait`, () => {
    const scene = artScene(id, image, depth);
    expect(scene.count).toBeLessThanOrEqual(204000);
    expect(scene.positions.length).toBe(3 * scene.count);
    expect(scene.positions.every(Number.isFinite)).toBe(true);
    expect(scene.colors.every(x => x >= 0 && x <= 1)).toBe(true);
    expect(scene.scales.every(x => x > 0 && Number.isFinite(x))).toBe(true);
    expect(scene.rotations.every(Number.isFinite)).toBe(true);
    const flat = artScene(id, image, new Float32Array(depth.length));
    expect(scene.positions.some((x, i) => i % 3 === 2 && Math.abs(x - flat.positions[i]) > .01)).toBe(true);
    const dark = artScene(id, { ...image, data: new Uint8ClampedArray(image.data.length) }, depth);
    expect(scene.colors.some((x, i) => i % 4 !== 3 && x - dark.colors[i] > .25)).toBe(true);
  });
}

const tune = (intensity: number) => ({ intensity, focusX: 0, focusY: 0 });

it('tilts the ring plane in 3D without rotating the source globe', () => {
  const level = artScene('orbit', image, depth, tune(0));
  const tilted = artScene('orbit', image, depth, tune(1));
  expect(level.count).toEqual(tilted.count);
  expect(level.positions.slice(0, 90)).toEqual(tilted.positions.slice(0, 90));
  let moved = 0;
  for (let i = 0; i < tilted.count; i++) {
    const q = 4 * i;
    if (Math.abs(level.positions[i * 3 + 1] - tilted.positions[i * 3 + 1]) < .14) continue;
    moved++;
    const norm = Math.hypot(...tilted.rotations.subarray(q, q + 4));
    if (Math.abs(norm - 1) > 1e-5) throw new Error('Invalid orbit tangent quaternion');
  }
  expect(moved).toBeGreaterThan(10000);
});

it('changes pane density without disturbing the starfield or gilded frame', () => {
  const fine = artScene('cathedral', image, depth, tune(0));
  const coarse = artScene('cathedral', image, depth, tune(1));
  expect(fine.positions.slice(-9000)).toEqual(coarse.positions.slice(-9000));
  expect(fine.colors.slice(-9000)).toEqual(coarse.colors.slice(-9000));
  const lead = (rgba: Float32Array) => {
    let n = 0;
    for (let i = 0; i < rgba.length; i += 4) if (rgba[i] < .1 && rgba[i + 1] < .1 && rgba[i + 2] < .14) n++;
    return n;
  };
  expect(lead(fine.colors)).toBeGreaterThan(lead(coarse.colors));
  expect(fine.count).toBeLessThanOrEqual(204000);
});

it('varies aurora opacity while preserving the source positions and valid alpha', () => {
  const night = artScene('silk', image, depth, tune(0));
  const bright = artScene('silk', image, depth, tune(1));
  expect(bright.count).toBeLessThanOrEqual(204000);
  expect(bright.positions.slice(0, 60)).toEqual(night.positions.slice(0, 60));
  expect(bright.colors.every(c => c >= 0 && c <= 1)).toBe(true);
  let lit = 0;
  for (let i = 3; i < bright.colors.length; i += 4) {
    if (bright.colors[i] - night.colors[i] > .01) lit++;
  }
  expect(lit).toBeGreaterThan(10000);
});

it('closes the reverse hemisphere of the ringed planet with a night sky', () => {
  const model = artScene('orbit', image, depth);
  let back = 0;
  for (let i=0; i<model.count*3; i+=3) {
    const [x,y,z] = model.positions.subarray(i,i+3);
    if (z>.2 && Math.abs(Math.hypot(x,y,z+.018)-.595)<.005) back++;
  }
  expect(back).toBeGreaterThan(2500);
});
