import {useEffect,useRef,useState} from 'react';
import type {Background,Reconstruction,Request} from './multiview.worker';

export const backgrounds:Record<Background,string>={observed:'观测融合',theatre:'舞台补全',curtain:'曲面背景'};
type Source=File|'harbor';
type Active=Reconstruction & {source:Source;mode:Background;draft:boolean;refine:boolean};
export function useCapture(done:()=>void){
  const [active,set]=useState<Active>();
  const [progress,report]=useState(''),[issue,fail]=useState('');
  const [draft,setDraft]=useState(false),[refine,setRefine]=useState(false);
  const running=useRef<AbortController>(undefined);
  useEffect(()=>()=>running.current?.abort(),[]);
  function cancel(){running.current?.abort();running.current=undefined;report('');fail('')}
  async function load(source:Source){
    cancel();
    const controller=new AbortController(),{signal}=controller;
    running.current=controller;report('读取多帧数据…');
    try{
      let file:Blob;
      if(source==='harbor'){
        const response=await fetch(import.meta.env.BASE_URL+'scenes/harbor.tsmv',{mode:'same-origin',redirect:'error',signal});
        if(!response.ok)throw Error('灯塔样片未加载，请检查本机安装或网络。');
        file=await response.blob();
      }else file=source;
      signal.throwIfAborted();
      const worker=new Worker(new URL('./multiview.worker.ts',import.meta.url),{type:'module'});
      signal.addEventListener('abort',()=>worker.terminate(),{once:true});
      worker.onerror=()=>{if(!signal.aborted){cancel();fail('多帧建模无法完成，请尝试轻量模式。')}};
      worker.onmessage=({data}:{data:{progress?:string;result?:Reconstruction;error?:string}})=>{
        if(signal.aborted)return;
        if(data.progress){report(data.progress);return}
        cancel();
        const {result}=data;
        if(!result){fail(data.error||'无法完成建模。');return}
        const mode=active?.source===source&&result.clouds[active.mode]?active.mode:result.clouds.theatre?'theatre':'observed';
        set({...result,source,mode,draft,refine});done()
      };
      worker.postMessage({file,draft,refine} satisfies Request);
    }catch(error){if(!signal.aborted){cancel();fail(error instanceof Error?error.message:'请检查采集包。')}}
  }
  function display(mode:Background){if(active?.clouds[mode]){set({...active,mode});done()}}
  return {active,progress,issue,draft,setDraft,refine,setRefine,load,display,cancel,leave:()=>{cancel();set(undefined)}}
}
