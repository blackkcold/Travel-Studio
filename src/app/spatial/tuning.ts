import type { SceneOptions as CoreSceneOptions } from '../../core3d';
export type SceneOptions=CoreSceneOptions & {neighbors?:Blob[]};
export { effects, type Tuning, defaults, backs, type Back, frame } from '../../core3d';
import type { TravelLibrary, Coordinate } from '../../domain';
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
