// The three small windows the recorder opens: the area picker, the 3-2-1 countdown and the red "recording" dot.
import { useEffect, useRef, useState } from 'react';
import type { RecState } from '../../shared/recording';
import { IDLE_STATE, timerText } from '../../shared/recording';

function useRecState(): RecState {
  const [s, setS] = useState<RecState>(IDLE_STATE);
  useEffect(() => { window.api.recState().then(setS); return window.api.onRecState(setS); }, []);
  return s;
}

export function RegionPicker() {
  const [a, setA] = useState<{ x: number; y: number } | null>(null);
  const [b, setB] = useState<{ x: number; y: number } | null>(null);
  const done = useRef(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { done.current = true; void window.api.recRegionDone(null); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  const r = a && b ? { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) } : null;
  return (
    <div
      className="region-pick"
      onMouseDown={e => { setA({ x: e.clientX, y: e.clientY }); setB({ x: e.clientX, y: e.clientY }); }}
      onMouseMove={e => { if (a) setB({ x: e.clientX, y: e.clientY }); }}
      onMouseUp={() => {
        if (!r || done.current) return;
        if (r.w >= 16 && r.h >= 16) { done.current = true; void window.api.recRegionDone(r); } else { setA(null); setB(null); }
      }}
    >
      {!r && <div className="region-hint">Drag to draw the area to record. Press Esc to cancel.</div>}
      {r && (
        <div className="region-box" style={{ left: r.x, top: r.y, width: r.w, height: r.h }}>
          <span>{Math.round(r.w)} × {Math.round(r.h)}</span>
        </div>
      )}
    </div>
  );
}

export function Countdown() {
  const s = useRecState();
  return <div className="count-wrap"><div className="count-num">{s.countdown > 0 ? s.countdown : ''}</div></div>;
}

export function RecDot() {
  const s = useRecState();
  const paused = s.phase === 'paused';
  return (
    <div className="dot-wrap">
      <span className={`rec-dot ${paused ? 'paused' : ''}`} />
      <span className="rec-time">{paused ? 'Paused ' : ''}{timerText(s.elapsedMs)}</span>
      {s.info && <span className="rec-info">{s.info}</span>}
    </div>
  );
}
