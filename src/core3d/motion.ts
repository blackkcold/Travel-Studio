import type { GaussianCloud } from './types';
import type { View } from './renderer';

export type Motion = 'still' | 'gentle' | 'wide';
// These limits apply only to the amplitude of the optional camera motion.
export const limits = (cloud?:GaussianCloud) => cloud?.camera ? [.085,.046] : cloud?.relief ? [.21,.12] : [.42,.24];

const PI = Math.PI;
const pitchLimit = PI / 2 - 1e-4;

/**
 * Rotate the visible surface with the pointer. The viewer looks along +Z
 * and screen Y points down. A front point (negative relative Z) therefore
 * follows rightward motion for negative yaw and downward motion for positive pitch.
 * Keep yaw unbounded so crossing the seam or making multiple turns never snaps.
 */
export function orbitView(view: View, horizontal: number, vertical: number): View {
  return {
    yaw: view.yaw - horizontal,
    pitch: Math.min(pitchLimit, Math.max(-pitchLimit, view.pitch + vertical)),
    zoom: view.zoom,
  };
}

export function dragView(view: View, dx: number, dy: number, width: number, height: number): View {
  const pixels = Math.min(width, height);
  if (pixels <= 0 || !Number.isFinite(pixels + dx + dy)) return view;
  // Equal CSS distances on both axes. Zoom changes framing, not pointer sensitivity.
  return orbitView(view, dx * PI / pixels, dy * PI / pixels);
}

/** Only rotate about the vertical axis. Never breathe the focal length or tilt
 * the horizon. At both ends of a clip velocity and displacement vanish. */
export function pose(view: View, cloud: GaussianCloud | undefined, mode: Motion, phase: number): View {
  if (mode === 'still') return view;
  const inferred=cloud?.parts&&cloud.environmentStart?
    1-(cloud.primaryCount??0)/cloud.environmentStart:0;
  const limit = limits(cloud)[0]*(1-.4*Math.min(1,Math.max(0,inferred)));
  const amount = (mode === 'gentle' ? .23 : .52) * limit / Math.max(1,view.zoom);
  const t = Math.sin(phase * 2 * Math.PI);
  return {...view, yaw: view.yaw + amount * t * Math.abs(t)};
}
