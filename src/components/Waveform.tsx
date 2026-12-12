import { useEffect, useRef, useState } from 'react';

/** Draws the cached waveform peaks (0..255) as centered bars. */
export default function Waveform({ id, version, height = 64 }: { id: string; version: number; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [peaks, setPeaks] = useState<number[] | null>(null);

  useEffect(() => {
    let alive = true;
    window.api.mediaWaveform(id).then(p => { if (alive) setPeaks(p); });
    return () => { alive = false; };
  }, [id, version]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !peaks) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    canvas.width = w * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, height);
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#46d1c1';

    const bars = Math.max(1, Math.floor(w / 3));
    const per = peaks.length / bars;
    for (let b = 0; b < bars; b++) {
      let max = 0;
      for (let k = Math.floor(b * per); k < Math.min(peaks.length, Math.floor((b + 1) * per) + 1); k++) max = Math.max(max, peaks[k]);
      const h = Math.max(2, (max / 255) * height);
      ctx.fillRect(b * 3, (height - h) / 2, 2, h);
    }
  }, [peaks, height]);

  if (!peaks) return <div className="wave-empty muted small" style={{ height }}>No waveform yet</div>;
  return <canvas ref={ref} className="wave" style={{ height }} />;
}
