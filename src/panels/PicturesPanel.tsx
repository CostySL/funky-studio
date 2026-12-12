import { useEffect, useState } from 'react';
import type { MediaItem, Project, SoundFile, Slideshow } from '../../shared/types';
import { DEFAULT_SLIDESHOW, MAX_PICTURES, buildSlideshow, clearSlideshow, moveItem, pictureTimes, shuffled, slideshowLength, slideshowWarnings, soundsLength } from '../../shared/slideshow';
import { RANDOM_TRANSITION, TRANSITIONS, TRANSITION_GROUPS } from '../../shared/transitions';
import { Field, Seg, Slider } from '../editor/controls';
import { formatDuration } from '../format';

interface Props {
  project: Project;
  onChange: (p: Project, key?: string) => void;
  media: Map<string, MediaItem>;
  soundsDir: string;
  say: (t: string, warn?: boolean) => void;
}

const Thumb = ({ m }: { m?: MediaItem }) => (
  <div className="pic-thumb">
    {m && m.thumb.status === 'ready' ? <img src={`vidmedia://cache/${m.id}/thumb.jpg?v=${m.thumb.version}`} alt="" draggable={false} /> : <span className="muted small">…</span>}
  </div>
);

export default function PicturesPanel({ project, onChange, media, soundsDir, say }: Props) {
  const s: Slideshow = { ...DEFAULT_SLIDESHOW, ...(project.slideshow ?? {}) };
  const [sounds, setSounds] = useState<SoundFile[]>([]);
  const [showFolder, setShowFolder] = useState(false);
  useEffect(() => { window.api.soundsList().then(setSounds); }, [soundsDir]);

  const lookup = (id: string) => media.get(id);
  const set = (patch: Partial<Slideshow>, key?: string) => onChange({ ...project, slideshow: { ...s, ...patch } }, key);
  const total = slideshowLength(s, lookup);
  const times = pictureTimes(s.items, total);
  const warnings = slideshowWarnings(s, lookup);
  const built = project.clips.some(c => c.slide);

  const addPictures = async () => {
    const items = await window.api.mediaPickKind('image');
    if (!items.length) return;
    const room = MAX_PICTURES - s.items.length;
    set({ items: [...s.items, ...items.slice(0, room).map(i => ({ mediaId: i.id }))] });
  };
  const addSounds = async () => {
    const items = await window.api.mediaPickKind('audio');
    if (items.length) set({ sounds: [...s.sounds, ...items.map(i => i.id)] });
  };
  const addFromFolder = async (f: SoundFile) => {
    const it = await window.api.mediaImportOne(f.path);
    if (!it) { say(`Could not read ${f.name}.`, true); return; }
    set({ sounds: [...s.sounds, it.id] });
  };
  const build = () => {
    if (!s.items.length) { say('Add at least one picture first.', true); return; }
    const r = buildSlideshow(project, s, lookup);
    onChange(r.project);
    say(`Slideshow built: ${s.items.length} picture${s.items.length === 1 ? '' : 's'}, ${formatDuration(r.seconds)}. Add captions, voice or a watermark in the other tabs.`);
  };

  return (
    <div className="panel">
      <section>
        <h3>Pictures</h3>
        <div className="btn-row">
          <button className="btn small-btn primary" onClick={addPictures}>+ Add pictures</button>
          <button className="btn small-btn" disabled={s.items.length < 2} onClick={() => set({ items: shuffled(s.items, Date.now()) })}>Shuffle</button>
          <button className="btn small-btn" disabled={s.items.length < 2} onClick={() => set({ items: [...s.items].reverse() })}>Reverse</button>
          <button className="btn small-btn ghost" disabled={!s.items.length} onClick={() => set({ items: [] })}>Clear</button>
        </div>
        {s.items.length === 0 && <p className="muted small">Add the pictures for your video. They show one after another for equal time unless you set a time for one.</p>}
        <div className="pic-list">
          {s.items.map((it, i) => {
            const m = media.get(it.mediaId);
            return (
              <div key={i} className="pic-row">
                <Thumb m={m} />
                <div className="pic-main">
                  <div className="pic-name" title={m?.name}>{i + 1}. {m?.name ?? 'Missing picture'}</div>
                  <div className="pic-fields">
                    <label className="inline small">Seconds
                      <input type="number" min={0.5} step={0.5} placeholder={times[i] ? times[i].toFixed(1) : 'auto'} value={it.seconds ?? ''}
                        onChange={e => { const v = Number(e.target.value); set({ items: s.items.map((x, j) => (j === i ? { ...x, seconds: v > 0 ? v : undefined } : x)) }); }} />
                    </label>
                    <input className="text-in pic-cap" placeholder="Caption for this picture (optional)" value={it.caption ?? ''}
                      onChange={e => set({ items: s.items.map((x, j) => (j === i ? { ...x, caption: e.target.value } : x)) }, `pcap-${i}`)} />
                  </div>
                </div>
                <div className="pic-btns">
                  <button className="btn small-btn ghost" aria-label="Move up" disabled={i === 0} onClick={() => set({ items: moveItem(s.items, i, i - 1) })}>▲</button>
                  <button className="btn small-btn ghost" aria-label="Move down" disabled={i === s.items.length - 1} onClick={() => set({ items: moveItem(s.items, i, i + 1) })}>▼</button>
                  <button className="btn small-btn ghost danger" aria-label="Remove" onClick={() => set({ items: s.items.filter((_, j) => j !== i) })}>✕</button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section>
        <h3>Sounds</h3>
        <div className="btn-row">
          <button className="btn small-btn primary" onClick={addSounds}>+ Add sounds</button>
          <button className="btn small-btn" onClick={() => setShowFolder(v => !v)}>From sounds folder</button>
        </div>
        {showFolder && (
          <div className="pic-folder">
            {sounds.length === 0 && <p className="muted small">No audio in the sounds folder yet.</p>}
            {sounds.map(f => <button key={f.path} className="btn small-btn ghost pic-snd" onClick={() => addFromFolder(f)} title="Add to the slideshow">+ {f.name}</button>)}
          </div>
        )}
        {s.sounds.length === 0 && <p className="muted small">Add one or more sounds. They play one after another, and the video is as long as they are.</p>}
        {s.sounds.map((id, i) => (
          <div key={i} className="snd-row">
            <span className="pic-name">{i + 1}. {media.get(id)?.name ?? 'Missing sound'}</span>
            <span className="muted small">{formatDuration(media.get(id)?.durationSec ?? 0)}</span>
            <button className="btn small-btn ghost" aria-label="Move up" disabled={i === 0} onClick={() => set({ sounds: moveItem(s.sounds, i, i - 1) })}>▲</button>
            <button className="btn small-btn ghost" aria-label="Move down" disabled={i === s.sounds.length - 1} onClick={() => set({ sounds: moveItem(s.sounds, i, i + 1) })}>▼</button>
            <button className="btn small-btn ghost danger" aria-label="Remove sound" onClick={() => set({ sounds: s.sounds.filter((_, j) => j !== i) })}>✕</button>
          </div>
        ))}
        {s.sounds.length > 0 && <Slider label="Sound volume" value={Math.round(s.soundVolume * 100)} min={0} max={200} step={5} format={v => `${v}%`} onChange={v => set({ soundVolume: v / 100 }, 'snd-vol')} />}
      </section>

      <section>
        <h3>Look</h3>
        <Field label="Video length">
          <Seg value={s.lengthMode} onChange={v => set({ lengthMode: v })} options={[{ v: 'sound', label: 'Match the sounds' }, { v: 'custom', label: 'Set my own' }]} />
        </Field>
        {s.lengthMode === 'custom' && (
          <Field label="Seconds" hint={soundsLength(s, lookup) > 0 && s.length > soundsLength(s, lookup) ? 'Longer than the sounds, so the last sound repeats to fill the video.' : undefined}>
            <input type="number" min={1} step={1} value={s.length} onChange={e => set({ length: Math.max(1, Number(e.target.value) || 1) }, 'sl-len')} />
          </Field>
        )}
        <Field label="Picture shape" hint="Pictures that do not match the video shape are cropped, blurred behind, or shown with bars.">
          <Seg value={s.fit} onChange={v => set({ fit: v })} options={[{ v: 'blur', label: 'Blurred background' }, { v: 'crop', label: 'Crop' }, { v: 'letterbox', label: 'Bars' }]} />
        </Field>
        <Field label="Motion">
          <Seg value={s.motion} onChange={v => set({ motion: v })} options={[{ v: 'none', label: 'None' }, { v: 'zoom', label: 'Slow zoom' }, { v: 'random', label: 'Varied' }]} />
        </Field>
        <Field label="Transition">
          <select value={s.transition} onChange={e => set({ transition: e.target.value })}>
            <option value="none">None (hard cut)</option>
            <option value={RANDOM_TRANSITION}>Random for each picture</option>
            {TRANSITION_GROUPS.map(g => <optgroup key={g} label={g}>{TRANSITIONS.filter(t => t.group === g).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>)}
          </select>
        </Field>
        {s.transition !== 'none' && <Slider label="Transition length" value={Math.round(s.transitionDur * 10)} min={2} max={20} format={v => `${(v / 10).toFixed(1)} s`} onChange={v => set({ transitionDur: v / 10 }, 'sl-td')} />}
      </section>

      <section>
        {s.items.length > 0 && (
          <p className="small">{s.items.length} picture{s.items.length === 1 ? '' : 's'} · {formatDuration(times.reduce((a, b) => a + b, 0))}
            {s.items.every(i => !i.seconds) ? ` · ${(times[0] ?? 0).toFixed(1)} s each` : ''}</p>
        )}
        {warnings.map(w => <p key={w} className="small warn-text">{w}</p>)}
        <div className="btn-row">
          <button className="btn primary" disabled={!s.items.length} onClick={build}>{built ? 'Update slideshow' : 'Build slideshow'}</button>
          {built && <button className="btn ghost danger" onClick={() => { onChange(clearSlideshow(project)); say('Removed the slideshow from the timeline. Your list is kept.'); }}>Remove from timeline</button>}
        </div>
        <p className="muted small">{built ? 'Updating replaces the pictures, sounds and per-picture captions made here. Anything else you added (voice, text, watermark, emoji) stays.' : 'This puts the pictures and sounds on the timeline. You can still edit them there and add captions, voice-over, watermark and emoji in the other tabs.'}</p>
      </section>
    </div>
  );
}
