import type { ClipFx } from './types';

export const FX_NONE: ClipFx = { brightness: 0, contrast: 1, saturation: 1, warmth: 0, sharpen: 0, blur: 0, vignette: 0 };

export const FX_PRESETS: { id: string; name: string; fx: Partial<ClipFx> }[] = [
  { id: 'none', name: 'None', fx: {} },
  { id: 'vivid', name: 'Vivid', fx: { contrast: 1.15, saturation: 1.5, sharpen: 0.3 } },
  { id: 'warm', name: 'Warm', fx: { warmth: 0.5, saturation: 1.1, brightness: 0.03 } },
  { id: 'cool', name: 'Cool', fx: { warmth: -0.5, saturation: 1.05 } },
  { id: 'cinematic', name: 'Cinematic', fx: { contrast: 1.2, saturation: 0.9, warmth: 0.15, vignette: 0.5 } },
  { id: 'bw', name: 'Black & white', fx: { saturation: 0, contrast: 1.15 } },
  { id: 'vintage', name: 'Vintage', fx: { saturation: 0.7, warmth: 0.4, contrast: 0.95, brightness: 0.04, vignette: 0.4 } },
  { id: 'faded', name: 'Faded', fx: { contrast: 0.85, saturation: 0.8, brightness: 0.06 } },
  { id: 'dramatic', name: 'Dramatic', fx: { contrast: 1.35, saturation: 0.85, brightness: -0.05, vignette: 0.6, sharpen: 0.4 } },
];

export const presetFx = (id: string): ClipFx => ({ ...FX_NONE, ...(FX_PRESETS.find(p => p.id === id)?.fx ?? {}) });

export const hasFx = (fx: ClipFx | undefined): fx is ClipFx =>
  !!fx && (['brightness', 'contrast', 'saturation', 'warmth', 'sharpen', 'blur', 'vignette'] as const).some(k => Math.abs(fx[k] - FX_NONE[k]) > 1e-3);

/** Preview approximation with CSS filters. Warmth and vignette are close, not identical, to the export. */
export function cssFilter(fx: ClipFx | undefined): string {
  if (!hasFx(fx)) return 'none';
  const parts = [`brightness(${1 + fx.brightness})`, `contrast(${fx.contrast})`, `saturate(${fx.saturation})`];
  if (fx.warmth > 0) parts.push(`sepia(${(fx.warmth * 0.35).toFixed(3)})`);
  if (fx.warmth < 0) parts.push(`hue-rotate(${(fx.warmth * 18).toFixed(1)}deg)`);
  if (fx.blur > 0) parts.push(`blur(${(fx.blur * 0.6).toFixed(2)}cqmin)`);
  return parts.join(' ');
}

const n = (v: number): string => (Math.round(v * 1000) / 1000).toString();

/** ffmpeg filter chain for the look (empty string when nothing is set). */
export function ffmpegFx(fx: ClipFx | undefined): string {
  if (!hasFx(fx)) return '';
  const out: string[] = [];
  if (Math.abs(fx.brightness) > 1e-3 || Math.abs(fx.contrast - 1) > 1e-3 || Math.abs(fx.saturation - 1) > 1e-3) {
    out.push(`eq=brightness=${n(fx.brightness)}:contrast=${n(fx.contrast)}:saturation=${n(fx.saturation)}`);
  }
  if (Math.abs(fx.warmth) > 1e-3) {
    // warm light is about 4500 K, cool about 9000 K; neutral is 6500 K
    const k = fx.warmth > 0 ? 6500 - fx.warmth * 2500 : 6500 - fx.warmth * 2500;
    out.push(`colortemperature=temperature=${Math.round(k)}`);
  }
  if (fx.sharpen > 1e-3) out.push(`unsharp=5:5:${n(fx.sharpen * 1.5)}:5:5:0`);
  if (fx.blur > 1e-3) out.push(`gblur=sigma=${n(fx.blur * 12)}`);
  if (fx.vignette > 1e-3) out.push(`vignette=angle=${n(0.3 + fx.vignette * 0.9)}:mode=backward`);
  return out.join(',');
}
