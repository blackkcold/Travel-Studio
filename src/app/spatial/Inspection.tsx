import {useState} from 'react';
import {saveBlob} from '../context';
import {hasNativeDepth} from './nativeDepth';
import {DEPTH_HASH} from './depthModel';
import type {Entry} from './queue';
import type {Calibration,Layers} from './observation';
import type {Stage} from './stage';
import type {ComputeMode} from './accelerator';

const choices:Record<ComputeMode,string>={
  auto:'自动选择',cpu:'CPU · WASM',gpu:'优先 GPU',native:'系统运行库',npu:'优先 NPU',
};
const layers:Record<Layers,string>={all:'完整场景',geometry:'隐藏天空',observed:'仅原片采样'};

export function ComputePicker({mode,onChange,disabled}:{mode:ComputeMode;onChange:(m:ComputeMode)=>void;disabled:boolean}){
  const available=hasNativeDepth();
  return <label>本次重建引擎
    <select value={mode} disabled={disabled} onChange={e=>onChange(e.target.value as ComputeMode)}>
      {(Object.keys(choices) as ComputeMode[]).filter(m=>available||!['native','npu'].includes(m)).map(m=>
        <option value={m} key={m}>{choices[m]}</option>)}
    </select>
  </label>;
}

type Props={
  status:Entry; calibration:Calibration; apply:(c:Calibration)=>void;
  stage?:Stage; inspect:(a:number)=>void; disabled:boolean; solid:boolean;
};
export function Inspection({status,calibration,apply,stage,inspect,disabled,solid}:Props){
  const stats=status.stats, drag=stage?.measure();
  const [mm,setMM]=useState(calibration.focalMM?.toString()??'');
  const valid=mm===''||(Number(mm)>=10&&Number(mm)<=600&&Number.isFinite(Number(mm)));
  function download(){
    if(!stats)return;
    // No file names, image hashes, location, raw user agent or EXIF fields.
    const report={version:'1.5.0',evidence:'runtime-only',cacheHit:!!status.reused,
      currentBuildMs:status.buildMs,queueToReadyMs:status.totalMs,drag,hostBridge:hasNativeDepth(),
      cpuModelSha256:DEPTH_HASH,isolated:globalThis.crossOriginIsolated,
      logicalProcessors:navigator.hardwareConcurrency,deviceMemoryGiB:(navigator as Navigator&{deviceMemory?:number}).deviceMemory,
      platform:/Android/.test(navigator.userAgent)?'Android':/iPad|iPhone/.test(navigator.userAgent)?'iOS':/Macintosh/.test(navigator.userAgent)?'Mac':/Windows/.test(navigator.userAgent)?'Windows':'Other',
      depth:stats};
    saveBlob(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}),'Travel-Studio-Diagnostics.json');
  }
  return <>
    {stats?.calls&&<div className="sg-record">
      <button type="button" onClick={download}>导出{status.reused?'历史':'本次'}推理记录</button>
      <details><summary>查看 {stats.calls.length} 次调用</summary>
        <p>{status.reused?'历史运行':'本次运行'} · {choices[stats.compute??'auto']} · {stats.passes?.join(' / ')||stats.input}。运行库可能混用多个处理器，具体芯片由系统分析工具核验。</p>
        <ol>{stats.calls.map((c,i)=><li key={i}>
          <b>{c.part==='full'?'整图':'局部'}　{c.stride??c.width} × {c.rows??c.height}</b> · {c.ms} ms<br/>
          {c.runtime||'未完成'}{c.provider&&' · '+c.provider}{c.reason&&' · '+c.reason}
        </li>)}</ol>
        <p>{drag?.p95Ms?'拖动绘制间隔 P95 '+drag.p95Ms+' ms · '+drag.samples+' 次采样':'连续拖动场景后可记录绘制间隔。'}</p>
      </details>
    </div>}
    {solid&&<><h3>检查重建</h3>
      <div className="sg-actions sg-inspect">{[-15,0,15,45,90,135,180].map(a=>
        <button key={a} disabled={disabled} onClick={()=>inspect(a)}>{a}°</button>)}</div>
      <div className="sg-actions">{(Object.keys(layers) as Layers[]).map(k=>
        <button key={k} disabled={disabled} aria-pressed={(calibration.layers??'all')===k}
          onClick={()=>apply({...calibration,layers:k})}>{layers[k]}</button>)}</div>
      <details className="sg-calibration"><summary>校正视角 · {calibration.focalMM?calibration.focalMM+' mm':'自动'}</summary>
        <p>照片缺少焦距时，可填入拍摄时的 35 mm 等效焦距。留空恢复自动。只更新本次相册中的几何和导出。</p>
        <div className="sg-actions">
          <input aria-label="35 mm 等效焦距" type="number" placeholder="自动" min="10" max="600" step="any" value={mm} onChange={e=>setMM(e.target.value)}/>
          <span>mm</span><button disabled={disabled||!valid} onClick={()=>apply({...calibration,focalMM:mm===''?undefined:Number(mm)})}>应用焦距</button>
          <button disabled={disabled} onClick={()=>{setMM('');apply({...calibration,focalMM:undefined})}}>恢复自动</button>
        </div>
        {!valid&&<p role="alert">请输入 10 至 600 mm 之间的数值。</p>}
      </details>
    </>}
  </>;
}
