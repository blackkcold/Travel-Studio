import {expect,it} from 'vitest';
import {orbitAngle} from '../src/app/spatial/renderer';

it('reuses an identical camera for completed positive and negative orbits',()=>{
  for(const step of [0,15,45,90,135,180,-180,-90,-15]){
    const yaw=step*Math.PI/180;
    for(const n of [-4,-2,-1,0,1,2,4])expect(orbitAngle(yaw+n*2*Math.PI)).toBe(orbitAngle(yaw));
  }
  expect(orbitAngle(-1e-5)).toBeLessThan(0);
  expect(orbitAngle(1e-5)).toBeGreaterThan(0);
});
