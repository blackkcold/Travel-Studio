import {describe,expect,it} from 'vitest';
import {horizonWithPoint,printGeometry,scaleBar} from '../src/composition';
import {compileMapStyle} from '../src/map';
import {DEFAULT_CAMERA} from '../src/domain';

describe('地图相纸',()=>{
  it('draws an ordered editable skyline with stable edges',()=>{
    let points=horizonWithPoint([[0,.5],[1,.5]],.65,.2);
    points=horizonWithPoint(points,.32,.7);
    points=horizonWithPoint(points,.66,.3);
    points=horizonWithPoint(points,1.1,.6);
    expect(points).toEqual([[0,.5],[.32,.7],[.66,.3],[1,.6]]);
  });
  it('has distinct portrait and landscape crops and a scale bar anchored in ground distance',()=>{
    expect(printGeometry('portrait').h).toBeGreaterThan(printGeometry('portrait').w);
    expect(printGeometry('landscape').h).toBeLessThan(printGeometry('landscape').w);
    for(const latitude of [0,31.2,75])for(const zoom of [8,12,16]){
      const result=scaleBar(latitude,zoom);
      expect(result.pixels).toBeGreaterThan(30);
      expect(result.pixels).toBeLessThanOrEqual(155.00001);
      expect(result.text).toMatch(/ (km|m)$/);
    }
  });
  it('adds relief only to the opt-in terrain recipe',()=>{
    expect(compileMapStyle({camera:DEFAULT_CAMERA}).layers.some(l=>l.type==='hillshade')).toBe(false);
    const layers=compileMapStyle({camera:{...DEFAULT_CAMERA,terrain:true},recipe:{id:'print',relief:true,land:'#233444',water:'#222a37',park:'#748c92',building:'#405664',road:'#cfefff',roadCase:'#373942',label:'#ffffff',route:'#ff0000'}}).layers;
    expect(layers.find(l=>l.id==='print-relief')).toMatchObject({type:'hillshade',source:'terrain'});
  });
});
