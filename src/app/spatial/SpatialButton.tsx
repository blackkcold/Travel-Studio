import { useSyncExternalStore } from 'react';
import { LoaderCircle, Orbit, CircleAlert } from 'lucide-react';
import { Button } from '../../ui';
import { useServices } from '../context';

export function SpatialButton({open}:{open:()=>void}){
  const {spatial}=useServices();
  const status=useSyncExternalStore(spatial.subscribe,spatial.snapshot);
  const all=[...status.values()];
  const ready=all.filter(s=>s.stage==='ready').length;
  const errors=all.filter(s=>s.stage==='failed').length;
  const pending=all.length-ready-errors;
  const Icon=pending&&!spatial.isPaused()?LoaderCircle:errors?CircleAlert:Orbit;
  return <Button className="spatial-button" aria-label="空间相册"
    title={all.length?`已建模 ${ready} / ${all.length} 张${errors?' · '+errors+' 张待重试':''}`:'预览 3D 浮岛'}
    icon={<Icon size={16} className={Icon===LoaderCircle?'spin':undefined}/>} onClick={open}>
    {pending&&!spatial.isPaused()?`建模 ${ready}/${all.length}`:'3D 空间相册'}
  </Button>;
}
