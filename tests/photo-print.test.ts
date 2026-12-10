import {describe,expect,it} from 'vitest';
import {horizonWithPoint,levelPrintHorizon,revealPrintHorizon,printHorizonReveal,printFilmCardScale,printFilmLayout,printVideoSpec,printGeometry,scaleBar,foregroundBounds,foregroundPlacement} from '../src/composition';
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

describe('相纸视频输出规格',()=>{
  it('exposes 4K 60 in both orientations without real-time downgrade',()=>{
    const wide=printVideoSpec('landscape','2160',60), tall=printVideoSpec('portrait','2160',60);
    expect(wide).toMatchObject({width:3840,height:2160,fps:60,frames:342,canUseRecorder:false});
    expect(tall).toMatchObject({width:2160,height:3840,fps:60,frames:342,canUseRecorder:false});
    expect(printVideoSpec('portrait','1080',60).canUseRecorder).toBe(false);
    expect(printVideoSpec('landscape','1080',30)).toMatchObject({width:1920,height:1080,frames:171,canUseRecorder:true});
  });
  it('uses native-resolution card pixels whenever a film requests them',()=>{
    for(const orientation of ['portrait','landscape'] as const)for(const shape of ['portrait','landscape'] as const){
      const v=printVideoSpec(orientation,'2160',60), g=printGeometry(shape);
      const layout=printFilmLayout(v.width,v.height,g.width,g.height);
      expect(g.width*printFilmCardScale(shape,v)+.001).toBeGreaterThanOrEqual(layout.card);
      expect(layout.card*g.height/g.width).toBeLessThan(layout.slotY);
    }
  });
  it('adjusts the manual skyline without changing the relative shape',()=>{
    expect(levelPrintHorizon()).toEqual([[0,.56],[1,.56]]);
    const shaped=horizonWithPoint(levelPrintHorizon(),.5,.4);
    const adjusted=revealPrintHorizon(shaped,82);
    expect(printHorizonReveal(adjusted)).toBe(82);
    expect(adjusted[1][1]).toBeCloseTo(.66,8);
    expect(revealPrintHorizon(shaped,100).flat().every(n=>n>=0&&n<=1)).toBe(true);
  });
});

describe('前景图层',()=>{
  it('rejects all-sky and all-foreground masks instead of presenting them as successful detections',()=>{
    expect(foregroundBounds(new Uint8Array(100),10,10)).toBeUndefined();
    expect(foregroundBounds(new Uint8Array(100).fill(255),10,10)).toBeUndefined();
  });
  it('keeps the full detected bounds, locks them to the bottom and changes their size without covering them',()=>{
    const bounds={left:.1,top:.2,right:.92,bottom:.94};
    const a=foregroundPlacement(3000,2000,1112,753,.54,bounds),b=foregroundPlacement(3000,2000,1112,753,.39,bounds);
    expect(a.y+a.height*bounds.bottom).toBeCloseTo(753);
    expect(a.x+a.width*bounds.left).toBeGreaterThanOrEqual(0);
    expect(a.x+a.width*bounds.right).toBeLessThanOrEqual(1112);
    expect(a.height*(bounds.bottom-bounds.top)).toBeCloseTo(753*.54);
    expect(b.y+b.height*bounds.top).toBeGreaterThan(a.y+a.height*bounds.top);
  });
});
