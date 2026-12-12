import type { SpokenCaption } from './types';

interface Word { text: string; start: number; end: number }

/** Words with timings from whisper.cpp's JSON output (-ojf, full output with tokens). */
export function wordsFromWhisper(json: unknown): Word[] {
  const tr = (json as { transcription?: { text?: string; offsets?: { from: number; to: number }; tokens?: { text: string; offsets: { from: number; to: number } }[] }[] })?.transcription ?? [];
  const words: Word[] = [];
  for (const seg of tr) {
    const toks = seg.tokens ?? [];
    let cur: Word | null = null;
    for (const t of toks) {
      if (/^\[_.*_\]$/.test(t.text.trim()) || /^<\|.*\|>$/.test(t.text.trim())) continue;   // special tokens
      const txt = t.text;
      const startsWord = /^\s/.test(txt) || !cur;
      const clean = txt.replace(/^\s+/, '');
      if (!clean) continue;
      if (startsWord) {
        if (cur) words.push(cur);
        cur = { text: clean, start: t.offsets.from / 1000, end: t.offsets.to / 1000 };
      } else if (cur) {
        cur.text += clean; cur.end = t.offsets.to / 1000;
      }
    }
    if (cur) words.push(cur);
    if (!toks.length && seg.text && seg.offsets) {
      // no token data: spread the words evenly across the segment
      const ws = seg.text.trim().split(/\s+/).filter(Boolean);
      const a = seg.offsets.from / 1000, b = seg.offsets.to / 1000;
      // word-per-segment output: a piece without a leading space continues the previous word ("don" + "'t")
      if (ws.length === 1 && !/^\s/.test(seg.text) && words.length) { const w = words[words.length - 1]; w.text += ws[0]; w.end = b; continue; }
      ws.forEach((w, i) => words.push({ text: w, start: a + ((b - a) * i) / ws.length, end: a + ((b - a) * (i + 1)) / ws.length }));
    }
  }
  return words.filter(w => w.text.trim().length > 0 && w.end >= w.start);
}

export interface GroupOptions { maxWords: number; maxSeconds: number; pause: number }
export const DEFAULT_GROUP: GroupOptions = { maxWords: 7, maxSeconds: 4.5, pause: 0.7 };

/** Group timed words into caption lines: break on pauses, sentence ends, and length limits. */
export function captionsFromWhisper(json: unknown, o: GroupOptions = DEFAULT_GROUP, offset = 0): SpokenCaption[] {
  const words = wordsFromWhisper(json);
  const out: SpokenCaption[] = [];
  let cur: Word[] = [];
  const flush = () => {
    if (!cur.length) return;
    out.push({
      text: cur.map(w => w.text).join(' '), start: cur[0].start + offset, end: cur[cur.length - 1].end + offset,
      words: cur.map(w => ({ text: w.text, start: w.start + offset, end: w.end + offset })),
    });
    cur = [];
  };
  for (let i = 0; i < words.length; i++) {
    const w = words[i], prev = cur[cur.length - 1];
    if (prev && (w.start - prev.end > o.pause || cur.length >= o.maxWords || w.end - cur[0].start > o.maxSeconds)) flush();
    cur.push(w);
    const sentenceDone = /[.!?]["')\]]?$/.test(w.text) && cur.length >= 2;
    if (sentenceDone) flush();
  }
  flush();
  return out;
}
