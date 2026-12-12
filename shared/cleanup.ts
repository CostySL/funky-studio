import type { CleanupRegion, Clip, FitMode, TextItem } from './types';
import { defaultTextStyle } from './project';

export const MAX_REGIONS = 4;
const MARGIN = 6;

const f = (n: number): string => (Math.round(n * 1000) / 1000).toString();
const clamp = (n: number, a: number, b: number): number => Math.max(a, Math.min(b, n));
const hex = (c: string | null | undefined, fallback: string): string => (/^#[0-9a-fA-F]{6}$/.test(c ?? '') ? (c as string) : fallback).slice(1);

export function newRegion(id: string, x = 0.1, y = 0.7, w = 0.8, h = 0.12): CleanupRegion {
  return { id, x, y, w, h, method: 'fill', from: null, to: null, color: null, tolerance: 35, grow: 4 };
}

/** Pixel rectangle of a region inside a W x H frame, kept inside the picture. */
export function regionRect(r: CleanupRegion, W: number, H: number): { x: number; y: number; w: number; h: number } {
  const x = clamp(Math.round(r.x * W), 0, W - 4);
  const y = clamp(Math.round(r.y * H), 0, H - 4);
  const w = clamp(Math.round(r.w * W), 4, W - x);
  const h = clamp(Math.round(r.h * H), 4, H - y);
  return { x, y, w, h };
}

export interface CleanupOpts {
  /** Ignore the time ranges (used for the one-frame check). */
  ignoreTime?: boolean;
  /** Clip trim and speed: turns source seconds into seconds on the clip's own output clock. */
  clipIn?: number;
  clipOut?: number;
  speed?: number;
}

/** Output-clock window for a region, or null when the region never shows inside this clip. */
export function regionWindow(r: CleanupRegion, o: CleanupOpts): [number, number] | null | 'always' {
  if (o.ignoreTime) return 'always';
  const cin = o.clipIn ?? 0, cout = o.clipOut ?? Infinity, sp = o.speed || 1;
  const a = Math.max(r.from ?? cin, cin), b = Math.min(r.to ?? cout, cout);
  if (b <= a) return null;
  if (a <= cin + 1e-6 && b >= cout - 1e-6) return 'always';
  return [(a - cin) / sp, (b - cin) / sp];
}

/**
 * filter_complex pieces that repair every region on [inLabel], ending on [outLabel].
 * Returns an empty list when nothing needs doing (the caller then keeps using inLabel).
 */
export function buildCleanupChain(regions: CleanupRegion[] | undefined, W: number, H: number, inLabel: string, outLabel: string, key: string, o: CleanupOpts = {}): string[] {
  const act = (regions ?? []).slice(0, MAX_REGIONS)
    .map(r => ({ r, win: regionWindow(r, o) }))
    .filter(a => a.win !== null) as Array<{ r: CleanupRegion; win: [number, number] | 'always' }>;
  if (!act.length || W < 8 || H < 8) return [];
  const out: string[] = [];
  let cur = inLabel;
  act.forEach(({ r, win }, i) => {
    const id = `${key}r${i}`;
    const last = i === act.length - 1;
    const dst = last ? outLabel : `${id}o`;
    const en = win === 'always' ? '' : `:enable='between(t,${f(win[0])},${f(win[1])})'`;
    const R = regionRect(r, W, H);
    if (r.method === 'bar') {
      out.push(`[${cur}]drawbox=x=${R.x}:y=${R.y}:w=${R.w}:h=${R.h}:color=0x${hex(r.bar, '#000000')}:t=fill${en}[${dst}]`);
    } else if (r.method === 'blur') {
      const sigma = Math.max(6, Math.round(Math.min(R.w, R.h) / 3));
      out.push(`[${cur}]split=2[${id}a][${id}b]`);
      out.push(`[${id}b]crop=${R.w}:${R.h}:${R.x}:${R.y},gblur=sigma=${sigma}[${id}c]`);
      out.push(`[${id}a][${id}c]overlay=${R.x}:${R.y}${en}[${dst}]`);
    } else {
      // Fill: crop a slightly larger area so the repair has real surroundings to copy from.
      const cx = Math.max(0, R.x - MARGIN), cy = Math.max(0, R.y - MARGIN);
      const cw = Math.min(W, R.x + R.w + MARGIN) - cx, ch = Math.min(H, R.y + R.h + MARGIN) - cy;
      const ix = Math.max(1, R.x - cx), iy = Math.max(1, R.y - cy);
      const iw = Math.max(2, Math.min(cw - 1, R.x - cx + R.w) - ix), ih = Math.max(2, Math.min(ch - 1, R.y - cy + R.h) - iy);
      const logo = `delogo=x=${ix}:y=${iy}:w=${iw}:h=${ih}`;
      if (r.color) {
        const sim = f(0.06 + (clamp(r.tolerance, 0, 100) / 100) * 0.4);
        const grow = Math.round(clamp(r.grow, 0, 8));
        const dil = ',dilation'.repeat(grow);
        out.push(`[${cur}]split=2[${id}a][${id}b]`);
        out.push(`[${id}b]crop=${cw}:${ch}:${cx}:${cy},split=2[${id}c][${id}d]`);
        out.push(`[${id}c]format=rgba,colorkey=color=0x${hex(r.color, '#ffffff')}:similarity=${sim}:blend=0,alphaextract,negate${dil},boxblur=1[${id}m]`);
        out.push(`[${id}d]${logo}[${id}f]`);
        out.push(`[${id}f][${id}m]alphamerge[${id}g]`);
        out.push(`[${id}a][${id}g]overlay=${cx}:${cy}${en}[${dst}]`);
      } else {
        const dx = Math.max(1, R.x), dy = Math.max(1, R.y);
        const dw = Math.max(2, Math.min(W - 1, R.x + R.w) - dx), dh = Math.max(2, Math.min(H - 1, R.y + R.h) - dy);
        out.push(`[${cur}]delogo=x=${dx}:y=${dy}:w=${dw}:h=${dh}${en}[${dst}]`);
      }
    }
    cur = dst;
  });
  return out;
}

// ---------- replace a removed caption with new text ----------

/** Where a box over the source frame lands on the project canvas (clip zoom / motion is ignored). */
export function regionOnCanvas(r: CleanupRegion, sw: number, sh: number, cw: number, ch: number, fit: FitMode, cropX: number): { cx: number; cy: number; w: number; h: number } {
  const s = fit === 'crop' ? Math.max(cw / sw, ch / sh) : Math.min(cw / sw, ch / sh);
  const ox = fit === 'crop' ? (sw * s - cw) * cropX : -(cw - sw * s) / 2;
  const oy = fit === 'crop' ? (sh * s - ch) * 0.5 : -(ch - sh * s) / 2;
  const px = (r.x + r.w / 2) * sw * s - ox, py = (r.y + r.h / 2) * sh * s - oy;
  return { cx: Math.max(0.05, Math.min(0.95, px / cw)), cy: Math.max(0.05, Math.min(0.95, py / ch)), w: (r.w * sw * s) / cw, h: (r.h * sh * s) / ch };
}

/** Timeline seconds (start, end) that a box covers on its clip. */
export function regionTimeline(r: CleanupRegion, c: Clip): [number, number] {
  const a = Math.max(r.from ?? c.in, c.in), b = Math.min(r.to ?? c.out, c.out);
  const sp = c.speed || 1;
  const s = c.start + (a - c.in) / sp;
  return [s, Math.max(s + 0.2, c.start + (b - c.in) / sp)];
}

/** A normal caption, centred on the removed one, with a box behind it so leftovers stay hidden. */
export function replacementCaption(id: string, text: string, r: CleanupRegion, c: Clip, sw: number, sh: number, cw: number, ch: number, fit: FitMode, cropX: number, box = true): TextItem {
  const g = regionOnCanvas(r, sw, sh, cw, ch, fit, cropX);
  const style = defaultTextStyle(ch > cw);
  const len = Math.max(4, text.length);
  const fontPx = Math.min((g.w * cw) / (0.58 * len), g.h * ch * 0.85);
  const [start, end] = regionTimeline(r, c);
  return {
    id, kind: 'caption', text, start, end,
    style: { ...style, look: 'plain', size: Math.max(3, Math.min(12, Math.round((fontPx / ch) * 1000) / 10)), x: g.cx, y: g.cy, box },
  };
}

/** Where a box sits over the project canvas, as fractions of the canvas (not clamped, may extend past the edge). */
export function regionBox(r: CleanupRegion, sw: number, sh: number, cw: number, ch: number, fit: FitMode, cropX: number): { left: number; top: number; w: number; h: number } {
  const s = fit === 'crop' ? Math.max(cw / sw, ch / sh) : Math.min(cw / sw, ch / sh);
  const ox = fit === 'crop' ? (sw * s - cw) * cropX : -(cw - sw * s) / 2;
  const oy = fit === 'crop' ? (sh * s - ch) * 0.5 : -(ch - sh * s) / 2;
  return { left: (r.x * sw * s - ox) / cw, top: (r.y * sh * s - oy) / ch, w: (r.w * sw * s) / cw, h: (r.h * sh * s) / ch };
}

/** Is this box in effect at this moment of the original footage? */
export function regionActiveAt(r: CleanupRegion, srcSec: number): boolean {
  return (r.from == null || srcSec >= r.from) && (r.to == null || srcSec <= r.to);
}
