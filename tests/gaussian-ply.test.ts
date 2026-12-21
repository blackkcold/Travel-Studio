import { describe, expect, it } from 'vitest';
import { readGaussianPly, writeGaussianPly } from '../src/app/spatial/gaussianPly';
import type { GaussianCloud } from '../src/app/spatial/types';

function example(count = 1): GaussianCloud {
  const cloud: GaussianCloud = {
    count, sourceCount: count,
    positions: new Float32Array(count * 3), scales: new Float32Array(count * 3),
    colors: new Float32Array(count * 4), rotations: new Float32Array(count * 4),
    camera: { width: 800, height: 600, fx: 620, fy: 619, cx: 395, cy: 302 },
  };
  for (let i = 0; i < count; i++) {
    cloud.positions.set([i, -2, 3], i * 3);
    cloud.scales.set([.02, .005, .001], i * 3);
    cloud.colors.set([1, .5, 0, .75], i * 4);
    cloud.rotations.set([.8, 0, .6, 0], i * 4);
  }
  return cloud;
}

describe('Gaussian PLY', () => {
  it('writes standard little-endian 3DGS attributes, not raw RGB or linear radii', async () => {
    const file = writeGaussianPly(example());
    const bytes = await file.arrayBuffer();
    const header = new TextDecoder().decode(bytes).split('end_header\n')[0] + 'end_header\n';
    expect(header).toContain('format binary_little_endian 1.0\n');
    expect(header).toContain('element vertex 1\n');
    expect([...header.matchAll(/property float (\w+)/g)].slice(0, 14).map(match => match[1])).toEqual([
      'x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2',
      'rot_0', 'rot_1', 'rot_2', 'rot_3',
    ]);
    const data = new DataView(bytes, header.length);
    expect(data.getFloat32(12, true)).toBeCloseTo(Math.sqrt(Math.PI), 6);
    expect(data.getFloat32(24, true)).toBeCloseTo(Math.log(3), 6);
    expect(data.getFloat32(28, true)).toBeCloseTo(Math.log(.02), 6);
    expect(data.getFloat32(40, true)).toBeCloseTo(.8, 6);
    expect(data.getFloat32(48, true)).toBeCloseTo(.6, 6);
  });

  it('preserves camera and anisotropic splats on round-trip, including alpha endpoints', async () => {
    const original = example(3);
    original.colors[3] = 0;
    original.colors[7] = 1;
    const result = await readGaussianPly(writeGaussianPly(original));
    expect(result.count).toBe(3);
    expect(result.camera).toEqual(original.camera);
    for (const key of ['positions', 'scales', 'rotations', 'colors'] as const)
      original[key].forEach((value, i) => expect(result[key][i]).toBeCloseTo(value, 6));
  });

  it('reads shuffled fields, extra SH/normals, UTF-8 comments and trailing camera metadata', async () => {
    const row = ['z', 'x', 'y', 'nx', 'ny', 'nz', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'f_rest_0',
      'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'];
    const header = [
      'ply', 'format binary_little_endian 1.0', 'comment 测试', 'element vertex 1',
      ...row.map(n => 'property float ' + n), 'element extrinsic 16', 'property float extrinsic',
      'element intrinsic 9', 'property float intrinsic', 'element image_size 2', 'property uint image_size',
      'element frame 2', 'property int frame', 'element disparity 2', 'property float disparity',
      'element color_space 1', 'property uchar color_space', 'element version 3', 'property uchar version',
      'end_header', '',
    ].join('\r\n');
    const file = new Blob([
      header, new Float32Array([3, 4, 5, 0, 0, 0, 0, 0, 0, 24, Infinity, 0, 0, 0, 2, 0, 0, 0]),
      new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
      new Float32Array([520, 0, 320, 0, 520, 240, 0, 0, 1]), new Uint32Array([640, 480]),
      new Int32Array([1, 1]), new Float32Array([1, 1]), new Uint8Array([1, 1, 5, 0]),
    ]);
    const cloud = await readGaussianPly(file);
    expect(cloud.camera).toEqual({ width: 640, height: 480, fx: 520, fy: 520, cx: 320, cy: 240 });
    expect([...cloud.positions]).toEqual([4, 5, 3]);
    expect([...cloud.rotations]).toEqual([1, 0, 0, 0]);
    expect(cloud.colors[0]).toBeCloseTo(.735357, 6);
    expect(cloud.colors[3]).toBe(1);
  });

  it('samples across multiple chunks reproducibly and supports cancellation', async () => {
    const input = example(23_000);
    delete input.camera;
    const file = writeGaussianPly(input);
    const small = await readGaussianPly(file, 32);
    expect(small).toMatchObject({ count: 32, sourceCount: 23_000 });
    expect(small.camera).toBeUndefined();
    expect(small.positions[31 * 3]).toBeGreaterThan(22_000);
    expect((await readGaussianPly(file, 32)).positions).toEqual(small.positions);
    const controller = new AbortController();
    const task = readGaussianPly(file, 32, controller.signal);
    controller.abort();
    await expect(task).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('rejects truncated data, malformed vertices and point clouds without a Gaussian representation', async () => {
    const file = writeGaussianPly(example());
    await expect(readGaussianPly(file.slice(0, -1))).rejects.toThrow(/不完整/);
    await expect(readGaussianPly(file, -2)).rejects.toThrow(/点数/);
    const xyz = new Blob(['ply\nformat binary_little_endian 1.0\nelement vertex 1\nproperty float x\nend_header\n', new Float32Array(1)]);
    await expect(readGaussianPly(xyz)).rejects.toThrow(/缺少浮点属性/);
    const bytes = await file.arrayBuffer();
    const offset = new TextDecoder().decode(bytes).indexOf('end_header\n') + 'end_header\n'.length;
    new DataView(bytes).setFloat32(offset, NaN, true);
    await expect(readGaussianPly(new Blob([bytes]))).rejects.toThrow(/位置/);
    const invalid = example();
    invalid.scales[0] = 0;
    expect(() => writeGaussianPly(invalid)).toThrow(/尺度/);
  });
});
