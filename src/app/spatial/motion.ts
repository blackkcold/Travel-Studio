import type { GaussianCloud } from './types';
import type { View } from './renderer';

export type Motion = 'still' | 'gentle' | 'wide';
export const limits = (cloud?:GaussianCloud) => cloud?.camera ? [.085,.046] : cloud?.relief ? [.21,.12] : [.42,.24];

/** Only rotate about the vertical axis. Never breathe the focal length or tilt
 * the horizon. At both ends of a clip velocity and displacement vanish. */
export function pose(view: View, cloud: GaussianCloud | undefined, mode: Motion, phase: number): View {
  if (mode === 'still') return view;
  const limit = limits(cloud)[0];
  const amount = Math.min(limit - Math.abs(view.yaw), (mode === 'gentle' ? .23 : .52) * limit / Math.max(1,view.zoom));
  const t = Math.sin(phase * 2 * Math.PI);
  return {...view, yaw: view.yaw + Math.max(0,amount) * t * Math.abs(t)};
}
