import type { GifInfo, GifItem } from './types';

export const GIF_MIN_SIZE = 5;
export const GIF_MAX_SIZE = 100;

const f = (n: number): string => (Math.round(n * 1000) / 1000).toString();
const even = (n: number): number => Math.max(2, Math.round(n / 2) * 2);
const clamp = (n: number, a: number, b: number): number => Math.max(a, Math.min(b, n));

export const GIF_QUALITY: { v: GifItem['quality']; label: string; hint: string }[] = [
  { v: 'original', label: 'Original', hint: 'Exactly as the GIF is.' },
  { v: 'clean', label: 'Cleaner', hint: 'Smoother resizing and less of the grainy dither shimmer GIFs have.' },
  { v: 'sharp', label: 'Cleaner + sharper', hint: 'Same, then sharpens edges. Good when a small GIF is made bigger.' },
];

/** Seconds a GIF is on screen for one pass at its playback speed. */
export const gifPassLen = (g: Pick<GifItem, 'dur' | 'speed'>): number => Math.max(0.2, g.dur / g.speed);

/** A new GIF: width suits its shape, placed near the middle and nudged so several do not stack. */
export function newGif(id: string, info: GifInfo, start: number, existing: GifItem[], total: number): GifItem {
  const k = existing.length % 5;
  const wide = info.w >= info.h;
  const pass = Math.max(0.5, info.dur || 2);
  return {
    id, path: info.path, name: info.name, w: info.w, h: info.h, dur: pass,
    start, end: start + Math.max(pass, Math.min(3, Math.max(0.5, total - start || 3))),
    x: 0.5 + (k - 2) * 0.06, y: 0.5 + (k % 2) * 0.06,
    size: wide ? 40 : 28, play: 'loop', speed: 1, opacity: 1, quality: 'clean',
  };
}

export const clampGif = (g: GifItem): GifItem => ({
  ...g,
  x: clamp(g.x, 0, 1), y: clamp(g.y, 0, 1),
  size: clamp(g.size, GIF_MIN_SIZE, GIF_MAX_SIZE),
  speed: clamp(g.speed, 0.25, 3), opacity: clamp(g.opacity, 0.1, 1),
});

export interface GifPlan { inputArgs: string[]; chain: string; overlay: string }

/**
 * ffmpeg pieces for one GIF: how to open it, the filters that size and timeshift it, and the overlay options.
 * `chain` reads input [IN] and writes [OUT]; the caller replaces those labels.
 */
export function gifPlan(g: GifItem, W: number, H: number, T: number, key = '0'): GifPlan {
  const end = Math.min(g.end, T);
  const span = Math.max(0.05, end - g.start);
  const S = even(W * g.size / 100);
  const inputArgs = g.play === 'loop' ? ['-stream_loop', '-1', '-t', f(span * g.speed + 0.5), '-i', g.path] : ['-i', g.path];
  const parts = ['format=rgba', `setpts=(PTS-STARTPTS)/${f(g.speed)}`];
  const scale = `scale=${S}:-2:flags=${g.quality === 'original' ? 'bicubic' : 'lanczos'}`;
  let chain: string;
  if (g.quality === 'original') {
    chain = [...parts, scale].join(',');
  } else {
    // Clean the colour only; the see-through part (alpha) is kept aside so soft edges survive.
    const clean = `hqdn3d=1.5:1.5:6:6${g.quality === 'sharp' ? ',unsharp=5:5:0.9:5:5:0' : ''}`;
    chain = `${parts.join(',')},${scale},format=yuva444p,split=2[gc${key}][ga${key}];[ga${key}]alphaextract[gal${key}];[gc${key}]${clean}[gcc${key}];[gcc${key}][gal${key}]alphamerge,format=rgba`;
  }
  if (g.opacity < 0.999) chain += `,colorchannelmixer=aa=${f(g.opacity)}`;
  chain += `,setpts=PTS+${f(g.start)}/TB`;
  const overlay = `x=${f(g.x * W)}-w/2:y=${f(g.y * H)}-h/2:eof_action=${g.play === 'once' ? 'pass' : 'repeat'}:enable='between(t,${f(g.start)},${f(end)})'`;
  return { inputArgs, chain, overlay };
}
