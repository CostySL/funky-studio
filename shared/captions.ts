import type { TextItem } from './types';

export interface CWord { text: string; start: number; end: number }
export interface Chunk { words: CWord[]; start: number; end: number }

export const wordsOf = (text: string): string[] => text.trim().split(/\s+/).filter(Boolean);

/** Spreads the words across the caption's time span, longer words get a little longer. */
type Timed = Pick<TextItem, 'text' | 'start' | 'end'> & { words?: CWord[] };

export function timedWords(item: Timed): CWord[] {
  // exact timings from speech recognition, stored relative to the start of the caption so moving it keeps them
  if (item.words?.length) return item.words.map(w => ({ text: w.text, start: item.start + w.start, end: item.start + w.end }));
  const ws = wordsOf(item.text);
  if (!ws.length) return [];
  const weights = ws.map(w => w.length + 1);
  const total = weights.reduce((a, b) => a + b, 0);
  const dur = Math.max(0.01, item.end - item.start);
  let t = item.start;
  return ws.map((text, i) => {
    const d = (weights[i] / total) * dur;
    const w = { text, start: t, end: t + d };
    t += d;
    return w;
  });
}

/** TikTok style shows 3 words at a time. */
export function chunks(item: Timed, perChunk = 3): Chunk[] {
  const ws = timedWords(item);
  const out: Chunk[] = [];
  for (let i = 0; i < ws.length; i += perChunk) {
    const words = ws.slice(i, i + perChunk);
    out.push({ words, start: words[0].start, end: words[words.length - 1].end });
  }
  return out;
}

/** What is on screen at time t for the TikTok look, with the active word flagged. */
export function tiktokAt(item: Timed, t: number): { text: string; active: boolean }[] | null {
  if (t < item.start || t >= item.end) return null;
  const cs = chunks(item);
  const chunk = cs.find(c => t >= c.start && t < c.end) ?? cs[cs.length - 1];
  if (!chunk) return null;
  return chunk.words.map(w => ({ text: w.text, active: t >= w.start && t < w.end }));
}
