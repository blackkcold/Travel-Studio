import type { TravelLibrary, Coordinate } from '../../domain';
import type { Preset } from './scenes';

export const effects:Record<Preset,string>={
  theatre:'纸雕层次',globe:'风雪浓度',tide:'水位高度',fan:'金箔浓度',atlas:'等高线密度',
  filmstrip:'胶片弧度',cathedral:'玻璃颗粒',voxel:'地标高度',silk:'极光亮度',orbit:'星环倾角'
};
export type Tuning={focusX:number;focusY:number;intensity:number;crop:number;personal:boolean};
export const defaults:Tuning={focusX:0,focusY:0,intensity:.5,crop:0,personal:false};
export const backs={solid:'单图重建',sides:'侧面补全',stage:'微缩舞台',extend:'背景延伸',original:'原始空间'};
export type Back=keyof typeof backs;
export type SceneOptions=Tuning & import('./observation').Calibration & {back?:Back;preview?:boolean;route?:Coordinate[];neighbors?:Blob[]};
export function frame({focusX,focusY,crop}:Tuning){
  const margin=Math.min(.65,Math.max(0,crop));
  return {left:(1+focusX)*margin*.5,top:(1+focusY)*margin*.5,size:1-margin};
}

/** Preserve repeated stops, omit unconfirmed data, unwrap the date line and
 * fit at a common scale. This connects visits in import order, not GPS tracks. */
export function atlasRoute({visits,places}:TravelLibrary):Coordinate[]|undefined {
  const byId=new Map(places.map(p=>[p.id,p]));
  const points:Coordinate[]=[];
  let west=Infinity, east=-Infinity, north=Infinity, south=-Infinity;
  for(const v of [...visits].sort((a,b)=>a.stableIndex-b.stableIndex)){
    const p=v.placeId&&byId.get(v.placeId);
    if(!p||p.status!=='confirmed'||!p.coordinate)continue;
    const [lng,lat]=p.coordinate;
    if(!(Math.abs(lng)<=180&&Math.abs(lat)<=90))continue;
    const prev=points.at(-1)?.[0]??lng;
    const x=lng+360*Math.round((prev-lng)/360);
    const y=-Math.asinh(Math.tan(Math.max(-85,Math.min(85,lat))*Math.PI/180))*180/Math.PI;
    if(points.at(-1)?.[0]===x&&points.at(-1)?.[1]===y)continue;
    points.push([x,y]);
    west=Math.min(west,x);east=Math.max(east,x);north=Math.min(north,y);south=Math.max(south,y);
  }
  const span=Math.max(east-west,south-north);
  if(points.length<2||span<1e-8)return;
  return points.map(([x,y])=>[.5+.8*(x-(west+east)/2)/span,.5+.8*(y-(south+north)/2)/span]);
}
