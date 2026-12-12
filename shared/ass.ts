import type { Corner, TextItem, WatermarkText } from './types';
import { chunks } from './captions';

// Builds an ASS subtitle file. ffmpeg's "ass" filter burns it into the video.
// Captions, free text and the text watermark are all drawn this way, so they look identical at any resolution.

// ASS measures font height slightly differently from CSS, so scale up to match the preview.
const FS = 1.15;

export const assTime = (sec: number): string => {
  const t = Math.max(0, sec);
  const cs = Math.round((t % 1) * 100);
  const carry = cs === 100 ? 1 : 0;
  const whole = Math.floor(t) + carry;
  const h = Math.floor(whole / 3600), m = Math.floor((whole % 3600) / 60), s = whole % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(carry ? 0 : cs).padStart(2, '0')}`;
};

/** '#RRGGBB' -> '&HAABBGGRR' (ASS stores colours as BGR, alpha 00 = opaque) */
export function assColor(hex: string, alpha = 0): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  const [r, g, b] = m ? [m[1], m[2], m[3]] : ['ff', 'ff', 'ff'];
  const a = Math.round(Math.min(255, Math.max(0, alpha))).toString(16).padStart(2, '0');
  return `&H${a}${b}${g}${r}`.toUpperCase();
}

/** Colour for inline override tags: '&HBBGGRR&' (no alpha digits). */
const tagColor = (hex: string): string => assColor(hex).replace(/^&H00/, '&H') + '&';

const alphaOf = (opacity: number): number => Math.round((1 - Math.min(1, Math.max(0, opacity))) * 255);
const escape = (s: string): string => s.replace(/\\/g, '/').replace(/[{}]/g, m => (m === '{' ? '(' : ')')).replace(/\r?\n/g, '\\N');

const ALIGN: Record<Corner, number> = { tl: 7, tr: 9, bl: 1, br: 3 };

interface StyleSpec { name: string; font: string; size: number; primary: string; outline: string; back: string; bold: boolean; borderStyle: 1 | 3; outlineW: number; align: number; mH: number; mV: number }

function styleLine(s: StyleSpec): string {
  return [
    'Style: ' + s.name, s.font, s.size.toFixed(1), s.primary, s.primary, s.outline, s.back,
    s.bold ? -1 : 0, 0, 0, 0, 100, 100, 0, 0, s.borderStyle, s.outlineW.toFixed(1), 0, s.align, s.mH, s.mH, s.mV, 1,
  ].join(',');
}

export function buildAss(items: TextItem[], wm: WatermarkText | null, W: number, H: number, videoEnd: number): string | null {
  const styles: string[] = [];
  const events: string[] = [];
  const side = Math.round(W * 0.06);

  items.forEach((it, i) => {
    const st = it.style;
    const end = Math.min(it.end, videoEnd);
    if (!it.text.trim() || end <= it.start) return;
    const name = `T${i}`;
    const px = (st.size / 100) * H;
    const size = px * FS;
    const tiktok = st.look === 'tiktok';
    styles.push(styleLine({
      name, font: st.font, size,
      primary: assColor(st.color),
      outline: st.box ? assColor('#000000', 90) : assColor('#000000'),
      back: assColor('#000000', 128),
      bold: st.bold || tiktok,
      borderStyle: st.box ? 3 : 1,
      outlineW: st.box ? px * 0.22 : st.outline || tiktok ? Math.max(1, px * 0.07) : 0,
      align: 5, mH: side, mV: 0,
    }));
    const pos = `{\\an5\\pos(${Math.round(st.x * W)},${Math.round(st.y * H)})}`;

    if (tiktok) {
      const cs = chunks({ text: it.text, start: it.start, end, words: it.words }, 3);
      cs.forEach((c, ci) => {
        const chunkEnd = ci + 1 < cs.length ? cs[ci + 1].start : end;
        c.words.forEach((w, wi) => {
          const wEnd = wi + 1 < c.words.length ? c.words[wi + 1].start : chunkEnd;
          const line = c.words
            .map((x, k) => (k === wi ? `{\\1c${tagColor(st.highlight)}}${escape(x.text.toUpperCase())}{\\1c${tagColor(st.color)}}` : escape(x.text.toUpperCase())))
            .join(' ');
          events.push(`Dialogue: 0,${assTime(w.start)},${assTime(wEnd)},${name},,0,0,0,,${pos}${line}`);
        });
      });
    } else {
      events.push(`Dialogue: 0,${assTime(it.start)},${assTime(end)},${name},,0,0,0,,${pos}${escape(it.text)}`);
    }
  });

  if (wm && wm.text.trim()) {
    const short = Math.min(W, H);
    const px = wm.scale * 0.025 * short;
    const m = Math.round((wm.margin / 100) * short);
    styles.push(styleLine({
      name: 'WM', font: wm.font, size: px * FS, primary: assColor(wm.color), outline: assColor('#000000'), back: assColor('#000000'),
      bold: true, borderStyle: 1, outlineW: Math.max(1, px * 0.06), align: ALIGN[wm.corner], mH: m, mV: m,
    }));
    const a = alphaOf(wm.opacity).toString(16).padStart(2, '0').toUpperCase();
    const start = wm.whole ? 0 : wm.start;
    const end = wm.whole ? videoEnd : Math.min(wm.end, videoEnd);
    if (end > start) events.push(`Dialogue: 1,${assTime(start)},${assTime(end)},WM,,0,0,0,,{\\1a&H${a}&\\3a&H${a}&}${escape(wm.text)}`);
  }

  if (!events.length) return null;
  return [
    '\ufeff[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding',
    ...styles, '',
    '[Events]', 'Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text',
    ...events, '',
  ].join('\n');
}
