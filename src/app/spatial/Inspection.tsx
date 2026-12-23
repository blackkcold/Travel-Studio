import {APP_VERSION} from '../../domain';
import type {GaussianCloud} from './types';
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
  calibrated:boolean; calibration:Calibration; apply:(c:Calibration)=>void;
  inspect:(a:number)=>void; disabled:boolean; solid:boolean;
};
export function Diagnostics({status,stage,calibration,model}:{
    status:Entry;stage?:Stage;calibration?:Calibration;model?:GaussianCloud;
}){
  const stats=status.stats, drag=stage?.measure();
  function download(){
    if(!stats)return;
    // No file names, image hashes, location, raw user agent or EXIF fields.
    const report={version:APP_VERSION,evidence:'runtime-only',cacheHit:!!status.reused,
      currentBuildMs:status.buildMs,queueToReadyMs:status.totalMs,drag,hostBridge:hasNativeDepth(),
      cpuModelSha256:DEPTH_HASH,isolated:globalThis.crossOriginIsolated,
      logicalProcessors:navigator.hardwareConcurrency,deviceMemoryGiB:(navigator as Navigator&{deviceMemory?:number}).deviceMemory,
      platform:/Android/.test(navigator.userAgent)?'Android':/iPad|iPhone/.test(navigator.userAgent)?'iOS':/Macintosh/.test(navigator.userAgent)?'Mac':/Windows/.test(navigator.userAgent)?'Windows':'Other',
      depth:stats};
    saveBlob(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}),'Travel-Studio-Diagnostics.json');
  }
  return <>
    <h3 id="sg-stats" tabIndex={-1}>推理记录</h3>
    {stats&&<p className="sg-compute">{status.reused?'复用深度缓存 · 以下为上次估深记录 · ':'本次调用 · '}{stats.backend}{stats.passes?.length?' · 整图 '+stats.passes.length+' 路':''}{stats.input&&' · '+stats.input} · 局部精修 {stats.accepted}/{stats.requested}
      {' · 全图 '+(stats.firstMs/1000).toFixed(2)+' 秒 · 估深共 '+(stats.elapsedMs/1000).toFixed(2)+' 秒 · 本次建模 '+((status.buildMs??0)/1000).toFixed(2)+' 秒'}
      {calibration?.focalMM?' · 已校正 '+calibration.focalMM+' mm':status.camera&&' · '+({fallback:'默认视角',exif:'相机焦距',lines:'透视线估计'}[status.camera.source])}
      {stats.trial&&' · CPU / GPU 自检 '+Math.round(stats.trial.cpuMs)+' / '+Math.round(stats.trial.gpuMs)+' ms · 归一化差 '+stats.trial.mae.toFixed(4)}
      {stats.fallback&&' · '+stats.fallback}</p>}
    {model?.parts&&<p>原片采样 {model.primaryCount?.toLocaleString('zh-CN')} · 推断表面 {((model.environmentStart??0)-(model.primaryCount??0)).toLocaleString('zh-CN')} · 天空 {model.parts.sky.toLocaleString('zh-CN')}</p>}
    {model?.core&&!model.parts&&<p>映射观察点 {model.core.observed.toLocaleString('zh-CN')} · 映射补全点 {model.core.inferred.toLocaleString('zh-CN')} · 造型装饰 {(model.count-model.core.observed-model.core.inferred).toLocaleString('zh-CN')}</p>}
    {model&&<p>几何数组约 {(model.count*56/1048576).toFixed(1)} MiB，不含推理、贴图和显存。</p>}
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
  </>;
}

export function Inspection({calibration,apply,inspect,disabled,solid,calibrated}:Props){
  const [mm,setMM]=useState(calibration.focalMM?.toString()??'');
  const valid=mm===''||(Number(mm)>=10&&Number(mm)<=600&&Number.isFinite(Number(mm)));
  return <>
      <h3 id="sg-camera" tabIndex={-1}>检查视角</h3>
      <div className="sg-actions sg-inspect">{[-15,0,15,45,90,135,180].map(a=>
        <button key={a} disabled={disabled} onClick={()=>inspect(a)}>{a}°</button>)}</div>
      {solid&&<div className="sg-actions">{(Object.keys(layers) as Layers[]).map(k=>
        <button key={k} disabled={disabled} aria-pressed={(calibration.layers??'all')===k}
          onClick={()=>apply({...calibration,layers:k})}>{layers[k]}</button>)}</div>}
      {calibrated&&<details className="sg-calibration"><summary>校正视角 · {calibration.focalMM?calibration.focalMM+' mm':'自动'}</summary>
        <p>填写拍摄时的 35 mm 等效焦距，留空恢复自动。只在本次相册内生效，应用到这张照片的所有造型和导出。</p>
        <div className="sg-actions">
          <input aria-label="35 mm 等效焦距" type="number" placeholder="自动" min="10" max="600" step="any" value={mm} onChange={e=>setMM(e.target.value)}/>
          <span>mm</span><button disabled={disabled||!valid} onClick={()=>apply({...calibration,focalMM:mm===''?undefined:Number(mm)})}>应用焦距</button>
          <button disabled={disabled} onClick={()=>{setMM('');apply({...calibration,focalMM:undefined})}}>恢复自动</button>
        </div>
        {!valid&&<p role="alert">请输入 10 至 600 mm 之间的数值。</p>}
      </details>}
  </>;
}
