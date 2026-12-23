/** Camera-space Gaussians in OpenCV axes (+X right, +Y down, +Z forward).
 * Scales are one standard deviation; quaternion order is wxyz. */
export interface GaussianCloud {
  core?: GeometryInfo;
  count: number;
  sourceCount: number;
  positions: Float32Array;
  colors: Float32Array; // unpremultiplied sRGB + opacity, 0..1
  scales: Float32Array;
  rotations: Float32Array;
  baseCount?:number;
  environmentStart?:number;
  parts?:{structure:number;hidden:number;terrain:number;support:number;sky:number};
  miniature?:[number,number];
  rearDetail?:boolean; // Restrict detail to observed splats.
  relief?: boolean; // Photo-derived miniature, with a reduced automatic camera sweep.
  surface?: { width:number; height:number; rgba:Uint8ClampedArray };
  uv?: Float32Array; // Interleaved source coordinates for textured miniature surfaces.
  latticeCount?: number; // Grid observations, before subpixel edge refinement.
  primaryCount?: number; // Excludes the generated occlusion layer.
  camera?: { width: number; height: number; fx: number; fy: number; cx: number; cy: number };
}

export const CORE_VERSION = 1 as const;
export type Quality = 'lite' | 'normal' | 'fine';
/** Only the geometry inputs. Storage, accelerator and inference telemetry stay in the host. */
export interface DepthField {
  width:number; height:number; depth:Float32Array;
  camera?:{focalRatio:number;roll?:number;source?:string;confidence?:number};
  stats?:{quality:Quality};
}
export interface GeometryInfo {
  version: typeof CORE_VERSION;
  scene: import('./scenes').Scene;
  quality: Quality;
  observed: number;
  inferred: number;
  sourceCount: number; // Canonical sample count before styling, excluding sky.
}
