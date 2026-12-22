import { describe, expect, it } from 'vitest';
import { terrainScene } from '../src/app/spatial/terrainScenes';

const ids = ['atlas', 'voxel', 'tide'] as const;
const width = 48, height = 64;
const data = Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => i % 4 === 3 ? 255 : i % 217);
const depth = Float32Array.from({ length: width * height }, (_, i) => i / (width * height));

describe('three-dimensional photographic terrain treatments', () => {
  for (const id of ids) {
    it(`${id} has bounded data and responds to source depth with a change in geometry`, () => {
      const image = { width, height, data };
      const scene = terrainScene(id, image, depth);
      expect(scene.camera).toBeUndefined();
      expect(scene.count).toBeGreaterThan(50_000);
      expect(scene.count).toBeLessThan(240_000);
      expect(scene.positions.length).toBe(3 * scene.count);
      expect(scene.scales.length).toBe(3 * scene.count);
      expect(scene.colors.length).toBe(4 * scene.count);
      expect(scene.rotations.length).toBe(4 * scene.count);
      expect(scene.positions.every(Number.isFinite)).toBe(true);
      expect(scene.scales.every(v => Number.isFinite(v) && v > 0)).toBe(true);
      expect(scene.colors.every(v => v >= 0 && v <= 1)).toBe(true);
      let largestError = 0;
      for (let i = 0; i < scene.rotations.length; i += 4) {
        const q = scene.rotations;
        largestError = Math.max(largestError, Math.abs(Math.hypot(q[i],q[i+1],q[i+2],q[i+3]) - 1));
      }
      expect(largestError).toBeLessThan(1e-5);
      const alternate = terrainScene(id, image, depth.map(d => d ** 2));
      expect(scene.positions.some((v, i) => i % 3 === 2 && Math.abs(v - alternate.positions[i]) > .02)).toBe(true);
    });
  }
  it('preserves an empty transparent image and rejects an incompatible depth field', () => {
    const image = { width: 1, height: 1, data: new Uint8ClampedArray(4) };
    for (const id of ids) {
      expect(terrainScene(id, image, Float32Array.of(.5)).count).toBe(0);
      expect(() => terrainScene(id, image, depth)).toThrow(/深度/);
    }
  });
});
