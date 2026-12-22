import { expect, it } from 'vitest';
import { artScene } from '../src/app/spatial/artScenes';

const width = 31, height = 63;
const image = { width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) };
const depth = Float32Array.from({ length: width * height }, (_, i) => i < 300 ? 0 : i / (width * height));

for (const id of ['orbit', 'cathedral', 'silk'] as const) {
  it(`${id} produces bounded, depth-responsive splats from a portrait`, () => {
    const scene = artScene(id, image, depth);
    expect(scene.count).toBeLessThanOrEqual(240000);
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
