import type { GaussianCloud } from './types';

export type Pixels = { width: number; height: number; data: Uint8ClampedArray };
const clamp = (v: number) => Math.max(0, Math.min(1, v));

export class Cloud {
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

/** Maps only photo-bearing design samples to the source lattice.
 * Decorative stars, neighbouring frames and mounting hardware never bind. */
export type Bind=(sample:number,pixel:number)=>void;
