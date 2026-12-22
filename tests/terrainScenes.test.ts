import { describe, expect, it } from 'vitest';
import { terrainScene } from '../src/app/spatial/terrainScenes';

const ids = ['atlas', 'voxel', 'tide'] as const;
const width = 48, height = 64;
const data = Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => i % 4 === 3 ? 255 : i % 217);
const depth = Float32Array.from({ length: width * height }, (_, i) => i / (width * height));
const photo = {width, height, data};
const options = (intensity:number) => ({focusX:0,focusY:0,intensity});

// Recover reference-view coordinates from the elliptical feet of the enamel pins.
function pins(route?:[number,number][], intensity=.5) {
  const {count,positions,scales} = terrainScene('atlas',photo,depth,{...options(intensity),route});
  const feet = [];
  for (let i=0;i<3*count;i+=3) {
    const perspective = 1+positions[i+2]/3.25;
    if (Math.abs(scales[i]/perspective-.024)<1e-6 && Math.abs(scales[i+1]/perspective-.009)<1e-6) {
      feet.push([positions[i]/perspective,positions[i+1]/perspective,positions[i+2]]);
    }
  }
  return feet;
}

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

  it('replaces the illustrative map path and keeps the direction of the supplied stops', () => {
    expect(pins()).toHaveLength(3);
    expect(pins([])).toHaveLength(0);
    const stops:[number,number][] = [[0,0],[.5,0],[.5,1],[1,1]];
    const marks=pins(stops);
    expect(marks).toHaveLength(stops.length);
    expect(marks[0][0]).toBeLessThan(-.6);
    expect(marks[3][0]).toBeGreaterThan(.6);
    expect(marks[1][0]).toBeCloseTo(0);
    expect(marks[1][1]).toBeLessThan(marks[2][1]-.3);
    expect(marks[1][2]).toBeGreaterThan(marks[2][2]);
    expect(pins(stops,1)).toEqual(marks);
    expect(pins(stops.reverse())).toEqual(marks.reverse());
  });

  it('adds contours without exhausting the cloud for a long route', () => {
    const route:[number,number][] = Array.from({length:3000},(_,i)=>[i%2,(i%20)/20]);
    const coarse=terrainScene('atlas',photo,depth,{...options(0),route});
    const fine=terrainScene('atlas',photo,depth,{...options(1),route});
    expect(fine.count).toBeGreaterThan(coarse.count+1000);
    expect(fine.count).toBeLessThan(224000);
    expect(fine.positions.every(Number.isFinite)).toBe(true);
  });

  it('moves the physical waterline while preserving the sunset', () => {
    const low=terrainScene('tide',photo,depth,options(0));
    const high=terrainScene('tide',photo,depth,options(1));
    const shoreline=(scene:typeof low)=>{
      // The contact shadow marks the shore at a fixed depth just ahead of the bank.
      const i=scene.positions.findIndex((z,k)=>k%3===2 && Math.abs(z+.407)<1e-6);
      expect(i).toBeGreaterThan(0);
      return scene.positions[i-1]/(1+scene.positions[i]/3.25);
    };
    expect(shoreline(low)-shoreline(high)).toBeGreaterThan(.35);
    expect(high.positions.slice(0,300)).toEqual(low.positions.slice(0,300));
  });

  it('raises near landmarks with a bounded number of courses even on discontinuous depth', () => {
    const tower=depth.map((v,i)=>v>.32 && v<.68 && i%width<width*.48 ? .62 : .1);
    const low=terrainScene('voxel',photo,tower,options(0));
    const high=terrainScene('voxel',photo,tower,options(1));
    const roof=(scene:typeof low)=>{
      let y=Infinity;
      for(let i=0;i<scene.positions.length;i+=3){
        const z=scene.positions[i+2];
        if(z<-.14)y=Math.min(y,scene.positions[i+1]/(1+z/3.25));
      }
      return y;
    };
    expect(roof(low)-roof(high)).toBeGreaterThan(.2);
    const jagged=depth.map((_,i)=>(Math.floor(i/width)+i)%2);
    expect(terrainScene('voxel',photo,jagged,options(1)).count).toBeLessThan(218000);
  });
});
