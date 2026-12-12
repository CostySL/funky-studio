import { useEffect, useMemo, useRef, useState } from 'react';
import type { CleanupRegion, Clip, MediaItem, Project } from '../../shared/types';
import { MAX_REGIONS, newRegion, replacementCaption } from '../../shared/cleanup';
import { PRESETS } from '../../shared/presets';
import { uid } from '../../shared/timeline';
import { clock } from '../editor/clock';
import { Check, Field, Seg, Slider } from '../editor/controls';

interface Props {
  project: Project;
  onChange: (p: Project, key?: string) => void;
  media: Map<string, MediaItem>;
  selection: string[];
  setTab: (t: 'text') => void;
  setSelectedText: (id: string | null) => void;
}

const r2 = (n: number): number => Math.round(n * 100) / 100;
const toHex = (r: number, g: number, b: number): string => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');

export default function RemovePanel({ project, onChange, media, selection, setTab, setSelectedText }: Props) {
  const clip: Clip | null = project.clips.find(c => c.id === selection[0]) ?? null;
  const m = clip ? media.get(clip.mediaId) : undefined;
  const isVideo = !!clip && !!m && m.kind === 'video';
  const regions = useMemo(() => clip?.cleanup ?? [], [clip?.cleanup]);
  const [selId, setSelId] = useState<string | null>(null);
  const [before, setBefore] = useState<string | null>(null);
  const [after, setAfter] = useState<string | null>(null);
  const [view, setView] = useState<'before' | 'after'>('before');
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState(false);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [text, setText] = useState('');
  const [boxBehind, setBoxBehind] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);

  const sel = regions.find(r => r.id === selId) ?? regions[0] ?? null;

  // Source-media second shown in the frame view: the playhead when it is over this clip, otherwise the clip start.
  const srcTime = (): number => {
    if (!clip) return 0;
    const t = clock.get();
    const inside = t >= clip.start && t <= clip.start + (clip.out - clip.in) / clip.speed;
    return inside ? clip.in + (t - clip.start) * clip.speed : clip.in;
  };

  const grab = async () => {
    if (!clip || !isVideo) return;
    setBusy(true); setMsg(null);
    const src = await window.api.cleanupFrame(clip.mediaId, srcTime(), []);
    setBusy(false);
    setBefore(src); setAfter(null); setView('before');
    if (!src) setMsg('Could not read a frame from this video.');
  };

  const checkFrame = async () => {
    if (!clip || !isVideo || !regions.length) return;
    setBusy(true); setMsg(null);
    const src = await window.api.cleanupFrame(clip.mediaId, srcTime(), regions);
    setBusy(false);
    if (!src) { setMsg('Could not make the preview for this frame.'); return; }
    setAfter(src); setView('after');
  };

  useEffect(() => { setBefore(null); setAfter(null); setView('before'); setSelId(null); setPick(false); if (clip && isVideo) void grab(); /* eslint-disable-next-line */ }, [clip?.id]);
  // Keep an "after" picture current while the person tweaks a box.
  const regionKey = JSON.stringify(regions.map(r => [r.x, r.y, r.w, r.h, r.method, r.color, r.tolerance, r.grow, r.bar]));
  useEffect(() => {
    if (view !== 'after') return;
    const t = setTimeout(() => void checkFrame(), 450);
    return () => clearTimeout(t);
    // eslint-disable-next-line
  }, [regionKey]);

  if (!clip || !isVideo) {
    return (
      <div className="panel">
        <h3>Remove</h3>
        <p className="muted">Click a video clip on the timeline, then come back here to remove or replace a caption, logo or watermark that is burned into it.</p>
      </div>
    );
  }

  const setRegions = (next: CleanupRegion[], key: string) =>
    onChange({ ...project, clips: project.clips.map(c => (c.id === clip.id ? { ...c, cleanup: next.length ? next : undefined } : c)) }, key);
  const patch = (id: string, p: Partial<CleanupRegion>, field: string) =>
    setRegions(regions.map(r => (r.id === id ? { ...r, ...p } : r)), `rm-${id}-${field}`);

  const frac = (e: React.PointerEvent): { x: number; y: number } => {
    const b = frameRef.current!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)), y: Math.max(0, Math.min(1, (e.clientY - b.top) / b.height)) };
  };
  const sample = (p: { x: number; y: number }) => {
    const img = imgRef.current;
    if (!img || !sel || view !== 'before') return;
    const cv = document.createElement('canvas');
    cv.width = img.naturalWidth; cv.height = img.naturalHeight;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(Math.min(cv.width - 1, Math.round(p.x * cv.width)), Math.min(cv.height - 1, Math.round(p.y * cv.height)), 1, 1).data;
    patch(sel.id, { color: toHex(d[0], d[1], d[2]) }, 'color');
    setPick(false);
  };
  const down = (e: React.PointerEvent) => {
    const p = frac(e);
    if (pick) { sample(p); return; }
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
  };
  const move = (e: React.PointerEvent) => { if (drag) { const p = frac(e); setDrag({ ...drag, x1: p.x, y1: p.y }); } };
  const up = () => {
    if (!drag) return;
    const x = Math.min(drag.x0, drag.x1), y = Math.min(drag.y0, drag.y1), w = Math.abs(drag.x1 - drag.x0), h = Math.abs(drag.y1 - drag.y0);
    setDrag(null);
    if (w < 0.02 || h < 0.01) return;
    const box = { x: r2(x), y: r2(y), w: r2(w), h: r2(h) };
    const target = selId ? regions.find(r => r.id === selId) : null;
    if (target) patch(target.id, box, 'box');
    else if (regions.length < MAX_REGIONS) {
      const nr = { ...newRegion(uid()), ...box };
      setRegions([...regions, nr], `rm-${nr.id}-new`);
      setSelId(nr.id);
    } else if (sel) patch(sel.id, box, 'box');
  };

  const addBox = () => {
    if (regions.length >= MAX_REGIONS) return;
    const nr = newRegion(uid(), 0.1, 0.62 + regions.length * 0.03, 0.8, 0.12);
    setRegions([...regions, nr], `rm-${nr.id}-new`);
    setSelId(nr.id);
  };
  const removeBox = (id: string) => { setRegions(regions.filter(r => r.id !== id), `rm-${id}-del`); setSelId(null); };

  // Times are shown on the timeline clock; the box stores source seconds so trimming and splitting keep working.
  const tl = (src: number): number => clip.start + (src - clip.in) / clip.speed;
  const src = (t: number): number => Math.max(clip.in, Math.min(clip.out, clip.in + (t - clip.start) * clip.speed));
  const part = !!sel && (sel.from != null || sel.to != null);

  const replace = () => {
    if (!sel || !m || !text.trim()) return;
    const pr = PRESETS[project.preset];
    const it = replacementCaption(uid(), text.trim(), sel, clip, m.width, m.height, pr.w, pr.h, project.fit, project.cropX, boxBehind);
    onChange({ ...project, texts: [...project.texts, it] });
    setSelectedText(it.id);
    setTab('text');
  };

  const shown = view === 'after' && after ? after : before;
  const dr = drag ? { x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0) } : null;
  const pc = (n: number): string => `${n * 100}%`;

  return (
    <div className="panel remove-panel">
      <h3>Remove</h3>
      <p className="muted small">Draw a box over the caption, pick how to hide it, then check one frame. It is applied to the original video when you export.</p>

      <div className="rm-bar">
        <Seg value={view} onChange={v => { if (v === 'after' && !after) void checkFrame(); else setView(v); }} options={[{ v: 'before', label: 'Before' }, { v: 'after', label: 'After', disabled: !regions.length }]} />
        <button className="btn small-btn" onClick={grab} disabled={busy} title="Show the frame under the playhead">Use playhead frame</button>
      </div>

      <div className={`rm-frame ${pick ? 'picking' : ''}`} ref={frameRef} onPointerDown={down} onPointerMove={move} onPointerUp={up} style={{ aspectRatio: `${m!.width} / ${m!.height}`, width: `min(100%, ${Math.round(340 * (m!.width / m!.height))}px)` }}>
        {shown ? <img ref={imgRef} src={shown} alt="Frame from the selected clip" draggable={false} /> : <div className="rm-empty muted">{busy ? 'Reading the frame…' : 'No frame yet'}</div>}
        {view === 'before' && regions.map((r, i) => (
          <div key={r.id} className={`rm-box ${sel?.id === r.id ? 'on' : ''}`} style={{ left: pc(r.x), top: pc(r.y), width: pc(r.w), height: pc(r.h) }}
            onPointerDown={e => { if (!pick) { e.stopPropagation(); setSelId(r.id); } }}><span>{i + 1}</span></div>
        ))}
        {dr && <div className="rm-box drawing" style={{ left: pc(dr.x), top: pc(dr.y), width: pc(dr.w), height: pc(dr.h) }} />}
        {busy && shown && <div className="rm-busy">Working…</div>}
      </div>
      <div className="muted small">{pick ? 'Click the colour of the caption letters.' : view === 'after' ? 'This is the exact result of the export filters for this one frame.' : 'Drag on the picture to draw a box. Drag again to redraw the selected one.'}</div>
      {msg && <div className="warn small" role="alert">{msg}</div>}

      <div className="rm-tabs" role="tablist" aria-label="Boxes">
        {regions.map((r, i) => (
          <button key={r.id} role="tab" aria-selected={sel?.id === r.id} className={`chip-btn ${sel?.id === r.id ? 'active' : ''}`} onClick={() => setSelId(r.id)}>Box {i + 1}</button>
        ))}
        <button className="btn small-btn" onClick={addBox} disabled={regions.length >= MAX_REGIONS} title={regions.length >= MAX_REGIONS ? `Up to ${MAX_REGIONS} boxes per clip` : 'Add another box'}>+ Add box</button>
      </div>

      {sel && (
        <div className="rm-edit">
          <Field label="How to hide it">
            <Seg value={sel.method} onChange={v => patch(sel.id, { method: v }, 'method')} options={[
              { v: 'fill', label: 'Fill', title: 'Repairs the area from what is around it. Best on plain backgrounds.' },
              { v: 'blur', label: 'Blur', title: 'Smears the area' },
              { v: 'bar', label: 'Bar', title: 'A solid bar' },
            ]} />
          </Field>

          {sel.method === 'fill' && (
            <>
              <Field label="Caption colour" hint="Pick the letter colour so only the letters are repaired, not the background around them.">
                <div className="rm-color">
                  <button className={`btn small-btn ${pick ? 'primary' : ''}`} onClick={() => { setView('before'); setPick(p => !p); }} disabled={!before}>{pick ? 'Click the letters…' : 'Pick colour'}</button>
                  {sel.color ? <><span className="rm-swatch" style={{ background: sel.color }} aria-label={`Picked colour ${sel.color}`} /><span className="mono muted">{sel.color}</span><button className="btn small-btn ghost" onClick={() => patch(sel.id, { color: null }, 'color')}>Clear</button></> : <span className="muted small">Not set: the whole box is repaired.</span>}
                </div>
              </Field>
              {sel.color && (
                <>
                  <Slider label="Colour match" value={sel.tolerance} min={0} max={100} onChange={v => patch(sel.id, { tolerance: v }, 'tol')} format={v => `${v}%`} hint="Higher catches more shades of the letters." />
                  <Slider label="Grow" value={sel.grow} min={0} max={8} onChange={v => patch(sel.id, { grow: v }, 'grow')} format={v => `${v} px`} hint="Widen the repair to cover outlines and glow." />
                </>
              )}
              <div className="muted small">Busy or moving backgrounds can leave a smudge. Use Check to see.</div>
            </>
          )}
          {sel.method === 'bar' && (
            <Field label="Bar colour"><input type="color" value={sel.bar ?? '#000000'} onChange={e => patch(sel.id, { bar: e.target.value }, 'bar')} aria-label="Bar colour" /></Field>
          )}

          <Field label="When">
            <Seg value={part ? 'part' : 'whole'} onChange={v => patch(sel.id, v === 'whole' ? { from: null, to: null } : { from: src(clock.get()), to: clip.out }, 'when')} options={[{ v: 'whole', label: 'Whole clip' }, { v: 'part', label: 'Part of the clip' }]} />
          </Field>
          {part && (
            <div className="rm-when">
              <label>From <input type="number" min={0} step={0.1} value={r2(tl(sel.from ?? clip.in))} onChange={e => patch(sel.id, { from: src(Number(e.target.value) || 0) }, 'from')} /></label>
              <button className="btn small-btn ghost" onClick={() => patch(sel.id, { from: src(clock.get()) }, 'from')}>Playhead</button>
              <label>To <input type="number" min={0} step={0.1} value={r2(tl(sel.to ?? clip.out))} onChange={e => patch(sel.id, { to: src(Number(e.target.value) || 0) }, 'to')} /></label>
              <button className="btn small-btn ghost" onClick={() => patch(sel.id, { to: src(clock.get()) }, 'to')}>Playhead</button>
              <div className="muted small">Seconds on the timeline.</div>
            </div>
          )}

          <div className="rm-row">
            <button className="btn small-btn primary" onClick={checkFrame} disabled={busy}>Check this frame</button>
            <button className="btn small-btn ghost" onClick={() => removeBox(sel.id)}>Remove box</button>
          </div>

          <div className="rm-replace">
            <Field label="Replace with your own caption" hint="Adds an ordinary caption over this box, for the same time. You can move, restyle, hide or speak it in the Text and Voice tabs.">
              <input type="text" value={text} placeholder="New caption text" onChange={e => setText(e.target.value)} aria-label="New caption text" />
            </Field>
            <Check label="Dark box behind the new text" checked={boxBehind} onChange={setBoxBehind} hint="hides any leftovers" />
            <button className="btn small-btn primary" onClick={replace} disabled={!text.trim()}>Add my own caption here</button>
          </div>
        </div>
      )}
      {!sel && <div className="muted small">Drag a box over the caption in the picture above to start.</div>}
    </div>
  );
}
