import type { Keyframe } from './types';

/** Keyframes are in clip time (seconds from the start of the clip on the timeline).
 *  s = zoom (1 = none), x / y = shift as a fraction of the frame, r = rotation in degrees. */
const smooth = (u: number): number => u * u * (3 - 2 * u);

export interface MotionState { s: number; x: number; y: number; r: number }
const REST: MotionState = { s: 1, x: 0, y: 0, r: 0 };

const sorted = (k: Keyframe[]): Keyframe[] => [...k].sort((a, b) => a.t - b.t);

/** Zoom and shift are limited so the picture never shows its edge. */
export function clampMotion(m: MotionState): MotionState {
  const s = Math.max(1, m.s);
  const lim = (s - 1) / 2;
  return { s, r: m.r, x: Math.max(-lim, Math.min(lim, m.x)), y: Math.max(-lim, Math.min(lim, m.y)) };
}

export function motionAt(kfs: Keyframe[] | undefined, t: number): MotionState {
  if (!kfs?.length) return REST;
  const k = sorted(kfs);
  if (t <= k[0].t) return clampMotion(k[0]);
  const last = k[k.length - 1];
  if (t >= last.t) return clampMotion(last);
  let i = 0;
  while (i < k.length - 2 && t >= k[i + 1].t) i++;
  const a = k[i], b = k[i + 1];
  const u0 = (t - a.t) / Math.max(1e-6, b.t - a.t);
  const u = b.ease === 'smooth' ? smooth(u0) : u0;
  return clampMotion({ s: a.s + (b.s - a.s) * u, x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, r: a.r + (b.r - a.r) * u });
}

export function cssTransform(kfs: Keyframe[] | undefined, t: number): string {
  if (!kfs?.length) return 'none';
  const m = motionAt(kfs, t);
  return `translate(${(m.x * 100).toFixed(3)}%, ${(m.y * 100).toFixed(3)}%) rotate(${m.r.toFixed(3)}deg) scale(${m.s.toFixed(4)})`;
}

const n = (v: number): string => (Math.round(v * 10000) / 10000).toString();

/** Piecewise expression in `t` for one channel, with the same easing as motionAt (no clamping). */
function chan(k: Keyframe[], key: 's' | 'x' | 'y' | 'r'): string {
  let expr = n(k[k.length - 1][key]);
  for (let i = k.length - 2; i >= 0; i--) {
    const a = k[i], b = k[i + 1];
    const u = `((t-${n(a.t)})/${n(Math.max(1e-6, b.t - a.t))})`;
    const e = b.ease === 'smooth' ? `(${u}*${u}*(3-2*${u}))` : u;
    expr = `if(lt(t,${n(b.t)}),${n(a[key])}+(${n(b[key] - a[key])})*${e},${expr})`;
  }
  return `if(lt(t,${n(k[0].t)}),${n(k[0][key])},${expr})`;
}

/** ffmpeg expressions (variable `t`, clip-local) for the same motion. */
export function motionExprs(kfs: Keyframe[]): { s: string; x: string; y: string; r: string } {
  const k = sorted(kfs);
  return { s: `max(1,${chan(k, 's')})`, x: chan(k, 'x'), y: chan(k, 'y'), r: chan(k, 'r') };
}

export const MOTION_PRESETS: { id: string; name: string }[] = [
  { id: 'zoomin', name: 'Slow zoom in' }, { id: 'zoomout', name: 'Slow zoom out' },
  { id: 'panright', name: 'Pan right' }, { id: 'panleft', name: 'Pan left' },
  { id: 'punch', name: 'Punch in' }, { id: 'shake', name: 'Shake' },
];

/** Keyframes for a preset over a clip of `dur` seconds. `amount` 0.05..0.6 sets how strong it is. */
export function presetKeyframes(id: string, dur: number, amount = 0.25): Keyframe[] {
  const d = Math.max(0.2, dur), a = amount;
  switch (id) {
    case 'zoomin': return [{ t: 0, s: 1, x: 0, y: 0, r: 0 }, { t: d, s: 1 + a, x: 0, y: 0, r: 0, ease: 'smooth' }];
    case 'zoomout': return [{ t: 0, s: 1 + a, x: 0, y: 0, r: 0 }, { t: d, s: 1, x: 0, y: 0, r: 0, ease: 'smooth' }];
    case 'panright': return [{ t: 0, s: 1 + a, x: -a / 2, y: 0, r: 0 }, { t: d, s: 1 + a, x: a / 2, y: 0, r: 0, ease: 'smooth' }];
    case 'panleft': return [{ t: 0, s: 1 + a, x: a / 2, y: 0, r: 0 }, { t: d, s: 1 + a, x: -a / 2, y: 0, r: 0, ease: 'smooth' }];
    case 'punch': { const p = Math.min(0.5, d / 2); return [{ t: 0, s: 1, x: 0, y: 0, r: 0 }, { t: p, s: 1 + a, x: 0, y: 0, r: 0, ease: 'smooth' }, { t: d, s: 1 + a, x: 0, y: 0, r: 0 }]; }
    case 'shake': {
      const out: Keyframe[] = [], steps = Math.max(2, Math.floor(d / 0.08));
      for (let i = 0; i <= steps; i++) {
        const s = i % 2 ? 1 : -1;
        out.push({ t: (d * i) / steps, s: 1 + a * 0.5, x: s * a * 0.08, y: (i % 3 ? 1 : -1) * a * 0.05, r: s * a * 2 });
      }
      return out;
    }
    default: return [];
  }
}
