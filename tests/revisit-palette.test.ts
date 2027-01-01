import {describe,expect,it} from 'vitest';
import {createEmptyProject, type ProjectDocument} from '../src/domain';
import {photoCredit,revisitGroups,samplePalette} from '../src/app/revisit-palette';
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
  it('preserves explicit photo attribution and refuses a missing associated record',()=>{
    const p=fixture(),photo=p.library.photos[0];
    p.assets=[{id:photo.assetId,hash:'x',mime:'image/jpeg',byteLength:1,kind:'original',attributionId:'source'}];
    expect(()=>photoCredit(p,photo)).toThrow('来源署名');
    p.provenance=[{id:'source',label:'Author',license:'CC BY 4.0',url:'https://example.com/source',required:true}];
    expect(photoCredit(p,photo)).toContain('Author · CC BY 4.0 · https://example.com/source');
  });
});
