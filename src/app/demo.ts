// App-level sample inputs; these illustrative map stops are not the photographs' GPS.
import type { Coordinate } from '../domain';
export const DEMO_CENTER: Coordinate = [121.4892, 31.2401];
export const DEMO_STOPS: ReadonlyArray<{file:string; name:string; coordinate:Coordinate}> = [
  {file:'bund-day.jpg', name:'外滩 · 日景', coordinate:[121.4906, 31.2368]},
  {file:'bund-night.jpg', name:'外滩 · 夜景', coordinate:[121.4878, 31.2434]},
];
