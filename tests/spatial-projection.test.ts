import { expect, it } from 'vitest';
import { Cloud } from '../src/app/spatial/cloud';
import { orbitDistance, photoWeight } from '../src/app/spatial/renderer';

it('retains front detail and smoothly removes it before grazing or rear views', () => {
  const weight = (yaw: number, pitch: number) => photoWeight(Math.cos(yaw) * Math.cos(pitch));
  expect(weight(0, 0)).toBe(1);
  expect(weight(.21, .12)).toBe(1);
  let previous = 1;
  for (let i = 0; i <= 180; i++) {
    const angle = i * Math.PI / 180, value = weight(angle, 0);
    expect(weight(0, -angle)).toBe(value);
    expect(value).toBeLessThanOrEqual(previous);
    expect(previous - value).toBeLessThan(.05);
    if (i >= 61) expect(value).toBe(0);
    previous = value;
  }
  expect(weight(2 * Math.PI, 0)).toBe(1);
});

it('keeps the original camera for normal scenes and bounds every splat around its pivot', () => {
  const cloud = new Cloud(3);
  const camera = {width: 640, height: 480, fx: 700, fy: 700, cx: 320, cy: 240};
  cloud.add(1, 1, 3, 1, 1, 1, 1, .01, .01, .01);
  expect(orbitDistance(cloud.finish(camera))).toBe(3);
  // Include the farthest anisotropic support even when it isn't the last point.
  cloud.add(3, 4, 3, 1, 1, 1, 1, .01, .25, .01);
  cloud.add(0, 0, 2, 1, 1, 1, 1, .01, .01, .01);
  expect(orbitDistance(cloud.finish(camera))).toBeGreaterThan(5 + 2.8 * .25);
  expect(orbitDistance(cloud.finish())).toBeGreaterThan(Math.sqrt(34) + 2.8 * .25);
  const miniature = new Cloud(1);
  miniature.add(1, -1, .5, 1, 1, 1, 1, .02, .01, .01);
  expect(orbitDistance(miniature.finish())).toBe(3.25);
});
