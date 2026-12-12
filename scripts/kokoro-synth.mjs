// One line of speech: splits it into sentences, speaks each, and joins them with a short breath between.
// The text must go through a closed TextSplitterStream. Passing a plain string never finishes.
export async function synth(tts, TextSplitterStream, text, { voice, speed }) {
  const splitter = new TextSplitterStream();
  splitter.push(text);
  splitter.close();
  const parts = []; let rate = 24000, total = 0;
  for await (const c of tts.stream(splitter, { voice, speed })) {
    parts.push(c.audio.audio); rate = c.audio.sampling_rate; total += c.audio.audio.length;
    const gap = new Float32Array(Math.round(rate * 0.12));          // short breath between sentences
    parts.push(gap); total += gap.length;
  }
  if (!parts.length) throw new Error('The voice produced no sound for this text.');
  const all = new Float32Array(total); let o = 0;
  for (const p of parts) { all.set(p, o); o += p.length; }
  return { samples: all, rate };
}
