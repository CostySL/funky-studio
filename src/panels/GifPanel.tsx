import { useEffect, useState } from 'react';
import type { GifItem, Project } from '../../shared/types';
import { GIF_MAX_SIZE, GIF_MIN_SIZE, GIF_QUALITY, gifPassLen, newGif } from '../../shared/gif';
import { projectDuration, uid } from '../../shared/timeline';
import { clock } from '../editor/clock';
import { Field, Seg, Slider, TimeInput } from '../editor/controls';

interface Props {
  project: Project;
  onChange: (p: Project, key?: string) => void;
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
}

const SPOTS = [[0.15, 0.15], [0.5, 0.15], [0.85, 0.15], [0.15, 0.5], [0.5, 0.5], [0.85, 0.5], [0.15, 0.85], [0.5, 0.85], [0.85, 0.85]];
const SIZES = [{ label: 'Small', v: 15 }, { label: 'Medium', v: 30 }, { label: 'Large', v: 55 }, { label: 'Full width', v: 100 }];

function Thumb({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { let live = true; window.api.imageUrl(path).then(u => { if (live) setUrl(u); }); return () => { live = false; }; }, [path]);
  return url ? <img src={url} alt="" /> : <div style={{ width: 44, height: 44 }} />;
}

export default function GifPanel({ project, onChange, selectedId, setSelectedId }: Props) {
  const gifs = project.gifs ?? [];
  const sel = gifs.find(g => g.id === selectedId) ?? null;
  const dur = projectDuration(project);
  const [msg, setMsg] = useState<string | null>(null);

  const setGifs = (next: GifItem[], key?: string) => onChange({ ...project, gifs: next }, key);
  const set = (p: Partial<GifItem>, key?: string) => sel && setGifs(gifs.map(g => (g.id === sel.id ? { ...g, ...p } : g)), key);

  const add = async () => {
    setMsg(null);
    const picked = await window.api.gifPick();
    if (!picked?.length) return;
    const t = Math.round(clock.get() * 100) / 100;
    const made: GifItem[] = [];
    for (const info of picked) made.push(newGif(uid(), info, t, [...gifs, ...made], dur));
    setGifs([...gifs, ...made]);
    setSelectedId(made[made.length - 1].id);
  };

  return (
    <div className="panel">
      <section>
        <h3>GIFs</h3>
        <p className="muted small">Add an animated GIF on top of the video. Drag it on the video to place it, and drag its corner to resize.</p>
        <button className="btn primary" onClick={add}>+ Add GIF…</button>
        {msg && <div className="warn small" role="alert">{msg}</div>}
        {gifs.length > 0 && (
          <div className="gif-list">
            {gifs.map(g => (
              <button key={g.id} className={`gif-row ${g.id === sel?.id ? 'on' : ''}`} onClick={() => setSelectedId(g.id)} aria-label={`Select GIF ${g.name}`}>
                <Thumb path={g.path} /><span>{g.name}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {!sel && <p className="muted small">{gifs.length ? 'Select a GIF to change it.' : 'No GIFs yet.'}</p>}
      {sel && (
        <section>
          <h3>{sel.name}</h3>

          <Field label="Size">
            <div className="chip-row">
              {SIZES.map(s => <button key={s.label} className={`chip-btn ${Math.abs(sel.size - s.v) < 1 ? 'active' : ''}`} onClick={() => set({ size: s.v })}>{s.label}</button>)}
            </div>
          </Field>
          <Slider label="Exact size" value={Math.round(sel.size)} min={GIF_MIN_SIZE} max={GIF_MAX_SIZE} format={v => `${v}% of width`} onChange={v => set({ size: v }, 'gsize')} />

          <Field label="When it reaches the end">
            <Seg value={sel.play} onChange={v => set({ play: v })} options={[
              { v: 'loop', label: 'Loop', title: 'Repeat for as long as it is on the video' },
              { v: 'once', label: 'Play once', title: 'Play one time, then disappear' },
              { v: 'hold', label: 'Play once, freeze', title: 'Play one time, then stay on the last frame' },
            ]} />
          </Field>
          <Slider label="Speed" value={sel.speed} min={0.25} max={3} step={0.05} format={v => `${v}x`} onChange={v => set({ speed: v }, 'gspeed')} />
          <Slider label="See-through" value={Math.round(sel.opacity * 100)} min={10} max={100} format={v => `${v}% visible`} onChange={v => set({ opacity: v / 100 }, 'gop')} />

          <Field label="Picture quality" hint={GIF_QUALITY.find(q => q.v === sel.quality)?.hint}>
            <Seg value={sel.quality} onChange={v => set({ quality: v })} options={GIF_QUALITY.map(q => ({ v: q.v, label: q.label }))} />
          </Field>
          <div className="muted small">GIFs only have 256 colours, so a small GIF made large looks soft. Cleaner uses smoother resizing, and Sharper adds crispness. Applied when you export.</div>

          <Field label="Position" hint="Or drag the GIF in the preview.">
            <div className="spots" role="group" aria-label="Quick positions">
              {SPOTS.map(([x, y]) => (
                <button key={`${x}${y}`} className={Math.abs(sel.x - x) < 0.01 && Math.abs(sel.y - y) < 0.01 ? 'on' : ''} aria-label={`Position ${x},${y}`} onClick={() => set({ x, y })}><span /></button>
              ))}
            </div>
          </Field>
          <Slider label="Left to right" value={Math.round(sel.x * 100)} min={0} max={100} format={v => `${v}%`} onChange={v => set({ x: v / 100 }, 'gx')} />
          <Slider label="Top to bottom" value={Math.round(sel.y * 100)} min={0} max={100} format={v => `${v}%`} onChange={v => set({ y: v / 100 }, 'gy')} />

          <Field label="From"><TimeInput value={sel.start} onChange={v => set({ start: Math.min(v, sel.end - 0.2) })} /></Field>
          <Field label="Until"><TimeInput value={sel.end} onChange={v => set({ end: Math.max(v, sel.start + 0.2) })} /></Field>
          <div className="btnrow">
            <button className="btn small-btn" onClick={() => set({ start: 0, end: Math.max(dur, 0.2) })}>Whole video</button>
            <button className="btn small-btn" title="Show it for exactly one play of the GIF" onClick={() => set({ end: sel.start + gifPassLen(sel) })}>One play ({gifPassLen(sel).toFixed(1)} s)</button>
          </div>
          <div className="btnrow">
            <button className="btn small-btn" onClick={() => {
              const c: GifItem = { ...sel, id: uid(), x: Math.min(1, sel.x + 0.08), y: Math.min(1, sel.y + 0.08) };
              setGifs([...gifs, c]); setSelectedId(c.id);
            }}>Duplicate</button>
            <button className="btn small-btn danger" onClick={() => { setGifs(gifs.filter(g => g.id !== sel.id)); setSelectedId(null); }}>Delete</button>
          </div>
        </section>
      )}
      <p className="muted small">In the preview a GIF always repeats; the exported video follows the choices above. Make sure you have the right to use any GIF you add.</p>
    </div>
  );
}
