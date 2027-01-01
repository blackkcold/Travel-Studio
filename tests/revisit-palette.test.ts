import {describe,expect,it} from 'vitest';
import {createEmptyProject, type ProjectDocument} from '../src/domain';
import {photoCredit,revisitGroups,samplePalette,formatRevisitTime,wrapCredit} from '../src/app/revisit-palette';
const fixture=()=>{
  const p=createEmptyProject(),createdAt='2026-07-21T00:00:00Z';
  p.library.places=['a','b','c'].map(id=>({id,name:'Equal names are not identities',crs:'WGS84',source:'user',precision:'exact',status:id==='c'?'candidate':'confirmed'}));
  p.library.visits=['a','b','a','c','c','a'].map((placeId,i)=>({id:'v'+i,placeId,photoIds:i===5?[]:['p'+i],stableIndex:i,createdAt,time:{precision:'unknown',source:'unknown'}}));
  p.library.photos=p.library.visits.flatMap(v=>v.photoIds.map(id=>({id,assetId:id,name:id,mime:'image/jpeg',width:100,height:100,time:v.time,placeId:v.placeId,visitId:v.id,createdAt})));
  return p;
};
describe('revisit palette',()=>{
  it('groups distinct visits with explicit confirmed identity, not equal names or unknown time',()=>{
    const p=fixture(),before=JSON.stringify(p);const groups=revisitGroups(p);
    expect(groups.map(g=>[g.placeId,g.visits.map(v=>v.visit.id)])).toEqual([['a',['v0','v2']]]);
    expect(groups[0].visits[0].visit.time.precision).toBe('unknown');
    expect(JSON.stringify(p)).toBe(before);
  });
  it('does not treat a broken photo binding, missing record or one visit as a repeat',()=>{
    const p=fixture();p.library.photos.find(photo=>photo.id==='p2')!.visitId='v0';
    expect(revisitGroups(p)).toEqual([]);
    p.library.photos=p.library.photos.filter(x=>x.id!=='p0');expect(revisitGroups(p)).toEqual([]);
  });
  it('returns deterministic distinct representative colors, ignoring transparent samples and supporting monochrome',()=>{
    const data=new Uint8ClampedArray([255,0,0,255,255,0,0,255,0,255,0,255,0,0,255,255,0,0,0,0]);
    expect(samplePalette(data)).toEqual(['#ff0000','#0000ff','#00ff00']);
    expect(samplePalette(new Uint8ClampedArray([33,33,33,255]))).toEqual(['#212121']);
    expect(samplePalette(new Uint8ClampedArray([0,0,0,0]))).toEqual([]);
  });
  it('labels date precision without implying ambiguity across days or chronological A/B order',()=>{
    const a={value:'1941-08-13',precision:'date' as const,source:'user' as const};
    const b={...a,value:'2004-08-31'};
    expect(formatRevisitTime(a,b)).toBe('1941-08-13 · 仅日期');
    expect(formatRevisitTime(b,a)).toBe('2004-08-31 · 仅日期');
    expect(formatRevisitTime(a,{...a})).toContain('当日先后未知');
    expect(formatRevisitTime({precision:'unknown',source:'unknown'},a)).toBe('时间待确认');
    expect(formatRevisitTime({value:'2026-01-01T12:00:00',precision:'local',source:'exif'},b)).toContain('时区未知');
  });
  it('wraps attribution at a whole URL boundary and never orphans a final digit',()=>{
    const url='https://www.usgs.gov/media/images/muir-and-riggs-glaciers-muir-inlet-alaska-2004';
    const prefix='02 · Bruce Molnia / USGS · Public Domain';
    const rows=wrapCredit(prefix+' · '+url,90,t=>t.length);
    expect(rows).toEqual([prefix,url]);
    const long='x'.repeat(91);const wrapped=wrapCredit(long,90,t=>t.length);
    expect(wrapped.join('')).toBe(long);expect(wrapped[1].length).toBeGreaterThan(4);
  });
  it('preserves explicit photo attribution and refuses a missing associated record',()=>{
    const p=fixture(),photo=p.library.photos[0];
    p.assets=[{id:photo.assetId,hash:'x',mime:'image/jpeg',byteLength:1,kind:'original',attributionId:'source'}];
    expect(()=>photoCredit(p,photo)).toThrow('来源署名');
    p.provenance=[{id:'source',label:'Author',license:'CC BY 4.0',url:'https://example.com/source',required:true}];
    expect(photoCredit(p,photo)).toContain('Author · CC BY 4.0 · https://example.com/source');
  });
});
