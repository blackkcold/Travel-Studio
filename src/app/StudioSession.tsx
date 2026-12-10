import { useRef, useState } from 'react';
import { bootstrap, type AppServices } from './bootstrap';
import { ServicesContext } from './context';
import { App } from './App';
import { browserGuideStore, guideDecision, recordGuideDecision, type GuideDecision } from './guidePreference';

export function StudioSession({personal}:{personal:AppServices}){
  const [demo,setDemo]=useState<AppServices>();
  const [guide,setGuide]=useState(()=>{
    const {library,artworks}=personal.document.document;
    return !personal.startupRecovery&&!library.photos.length&&!library.visits.length&&!artworks.length&&!guideDecision(browserGuideStore());
  });
  const [loading,setLoading]=useState(false),[error,setError]=useState('');
  const pending=useRef(false);
  const startDemo=async(withGuide:boolean)=>{
    if(pending.current)return;
    pending.current=true;setLoading(true);setError('');
    try{
      if(personal.useUI.getState().saveState!=='saved')await personal.flush();
      const next=await bootstrap('demo');
      setDemo(next);setGuide(withGuide);
    }catch(e){setError(e instanceof Error?e.message:'示例未能打开，请重试。');}
    finally{pending.current=false;setLoading(false);}
  };
  const finishGuide=(decision:GuideDecision)=>{
    recordGuideDecision(browserGuideStore(),decision);
    setGuide(false);
  };
  return <ServicesContext.Provider value={demo??personal}>
    <App key={demo?'demo':'personal'} demo={!!demo} guide={guide} loadingDemo={loading} demoError={error}
      onDemo={startDemo} onGuide={()=>setGuide(true)} onFinishGuide={finishGuide}
      onClearDemo={()=>{demo?.dispose();setDemo(undefined);if(guide)finishGuide('skipped');setError('');}}/>
  </ServicesContext.Provider>;
}
