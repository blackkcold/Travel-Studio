/** Camera-space Gaussians in OpenCV axes (+X right, +Y down, +Z forward).
 * Scales are one standard deviation; quaternion order is wxyz. */
export interface GaussianCloud {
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
  primaryCount?: number; // Excludes the generated occlusion layer.
  camera?: { width: number; height: number; fx: number; fy: number; cx: number; cy: number };
}
