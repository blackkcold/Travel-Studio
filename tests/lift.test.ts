import { describe, expect, it } from 'vitest';
import { liftPhoto } from '../src/app/spatial/lift';
import type { GaussianCloud } from '../src/app/spatial/types';

function sample(width = 64, height = 48) {
  const data = new Uint8ClampedArray(4 * width * height);
  const depth = new Float32Array(width * height);
  for (let i = 0; i < depth.length; i++) {
    const x = i % width, y = Math.floor(i / width);
    const near = x >= width / 2;
    data.set(near ? [240, 10, 20, 255] : [20, 30, 180, 255], i * 4);
    depth[i] = (near ? .64 : 0) + y / height * .32;
  }
  return { image: { width, height, data }, field: { width, height, depth } };
}
function check(cloud: GaussianCloud) {
  expect(cloud.positions.length).toBe(cloud.count * 3);
  expect(cloud.colors.length).toBe(cloud.count * 4);
  expect(cloud.rotations.length).toBe(cloud.count * 4);
  expect(cloud.scales.length).toBe(cloud.count * 3);
  expect(cloud.positions.every(Number.isFinite)).toBe(true);
  expect(cloud.scales.every(v => Number.isFinite(v) && v > 0)).toBe(true);
  expect(cloud.colors.every(v => v >= 0 && v <= 1)).toBe(true);
  let worst = 0;
  for (let i = 0; i < cloud.rotations.length; i += 4) {
    worst = Math.max(worst, Math.abs(Math.hypot(...cloud.rotations.subarray(i, i + 4)) - 1));
  }
  expect(worst).toBeLessThan(1e-5);
}

describe('single view Gaussian lift', () => {
  it('preserves pixel centres including a portrait frame and produces tilted ellipses', () => {
    const { image, field } = sample(39, 67);
    const model = liftPhoto(image, field, false);
    check(model);
    const { width, height, fx, fy, cx, cy } = model.camera!;
    expect([width, height]).toEqual([39, 67]);
    let worst = 0;
    for (let i = 0; i < width * height; i++) {
      const [x, y, z] = model.positions.subarray(i * 3, i * 3 + 3);
      worst = Math.max(worst, Math.abs(x * fx / z + cx - i % width - .5), Math.abs(y * fy / z + cy - Math.floor(i / width) - .5));
    }
    expect(worst).toBeLessThan(.0001);
    expect(model.rotations.some((v, i) => i % 4 === 1 && Math.abs(v) > .05)).toBe(true);
  });
  it('keeps foreground edges sharp with coarse depth and extends the far layer behind them', () => {
    const { image } = sample(32, 8);
    const coarse = { width: 2, height: 1, depth: Float32Array.of(0, 1) };
    const model = liftPhoto(image, coarse, false);
    check(model);
    const n = image.width * image.height;
    expect(model.positions[15 * 3 + 2]).toBeGreaterThan(3.5);
    expect(model.positions[16 * 3 + 2]).toBeLessThan(2.3);
    expect(model.count).toBeGreaterThan(n);
    expect(model.colors[n * 4 + 2]).toBeGreaterThan(model.colors[n * 4]);
    expect(model.positions[n * 3 + 2]).toBeGreaterThan(3.5);
  });
  it('builds deterministic coloured geometry including a rocky underside for the floating island', () => {
    const { image, field } = sample();
    const model = liftPhoto(image, field, true);
    check(model);
    expect(model.camera).toBeUndefined();
    expect(model.count).toBeGreaterThan(image.width * image.height);
    expect(model.positions.some((v, i) => i % 3 === 1 && v > .6)).toBe(true);
    expect(model.positions.some((v, i) => i % 3 === 2 && v < -.5)).toBe(true);
    expect(model.positions.some((v, i) => i % 3 === 2 && v > .5)).toBe(true);
    const repeated = liftPhoto(image, field, true);
    expect(model.positions.every((v, i) => v === repeated.positions[i])).toBe(true);
  });
  it('does not synthesize content from a fully transparent image and rejects broken inputs', () => {
    const { image, field } = sample(3, 1);
    image.data.fill(0);
    for (const island of [true, false]) expect(liftPhoto(image, field, island).count).toBe(0);
    expect(() => liftPhoto(image, { ...field, height: 2 }, false)).toThrow(/尺寸/);
    field.depth[0] = NaN;
    expect(() => liftPhoto(image, field, false)).toThrow(/无效/);
  });
});
