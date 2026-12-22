import { describe, expect, it } from 'vitest';
import { craftScene } from '../src/app/spatial/craftScenes';

const ids = ['theatre', 'globe', 'fan'] as const;
const width = 24, height = 42;
const image = { width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) };
const depth = Float32Array.from({ length: width * height }, (_, i) => i / (width * height));

describe('photo miniatures', () => {
  for (const id of ids) {
    it(`${id} lifts the photograph into the design plane using its depth`, () => {
      const scene = craftScene(id, image, depth);
      expect(scene.count).toBeLessThan(245_000);
      expect(scene.positions.length).toBe(scene.count * 3);
      expect(scene.colors.length).toBe(scene.count * 4);
      expect(scene.positions.every(Number.isFinite)).toBe(true);
      expect(scene.scales.every(s => Number.isFinite(s) && s > 0)).toBe(true);
      expect(scene.colors.every(c => c >= 0 && c <= 1)).toBe(true);

      const flat = craftScene(id, image, new Float32Array(depth.length));
      let shifted = 0;
      for (let i = 2; i < scene.positions.length; i += 3) {
        if (Math.abs(scene.positions[i] - flat.positions[i]) > .01) shifted++;
      }
      expect(shifted).toBeGreaterThan(10_000);

      const silhouette = { ...image, data: image.data.map((v, i) => i % 4 === 3 ? v : 0) };
      const other = craftScene(id, silhouette, depth);
      expect(scene.colors.some((c, i) => i % 4 !== 3 && c - other.colors[i] > .3)).toBe(true);
    });
  }

  it('rejects mismatched depth and skips an empty source before adding ornament', () => {
    const clear = { ...image, data: new Uint8ClampedArray(width * height * 4) };
    for (const id of ids) {
      expect(craftScene(id, clear, depth).count).toBe(0);
      expect(() => craftScene(id, image, depth.subarray(1))).toThrow(/深度/);
    }
  });
});
