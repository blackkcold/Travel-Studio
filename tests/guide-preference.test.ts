import { describe, expect, it } from 'vitest';
import { guideDecision, GUIDE_KEY, recordGuideDecision } from '../src/app/guidePreference';
function memory(){
  const data=new Map<string,string>();
  return {getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>void data.set(key,value)};
}
describe('tour preference',()=>{
  it('distinguishes new visitors, skipped tutorials and completions without cookies',()=>{
    const store=memory();
    expect(guideDecision(store)).toBeUndefined();
    recordGuideDecision(store,'skipped');expect(guideDecision(store)).toBe('skipped');
    recordGuideDecision(store,'completed');expect(guideDecision(store)).toBe('completed');
  });
  it('tolerates invalid or unavailable browser storage',()=>{
    const store=memory();store.setItem(GUIDE_KEY,'invalid');
    expect(guideDecision(store)).toBeUndefined();
    const unavailable={getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}};
    expect(guideDecision(unavailable)).toBeUndefined();
    expect(()=>recordGuideDecision(unavailable,'skipped')).not.toThrow();
  });
});
