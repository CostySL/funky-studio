import type { EmojiItem, Project } from '../../shared/types';
import { EMOJIS, EMOJI_DEFAULT_LEN, EMOJI_MAX_SIZE, EMOJI_MIN_SIZE, emojiDef, emojiStartPosition } from '../../shared/emojis';
import { projectDuration } from '../../shared/timeline';
import { clock } from '../editor/clock';
import { Field, Slider, TimeInput } from '../editor/controls';
import { EmojiFrame } from '../editor/EmojiSprite';

interface Props {
  project: Project;
  onChange: (p: Project, key?: string) => void;
  selectedEmoji: string | null;
  setSelectedEmoji: (id: string | null) => void;
}

const SPOTS = [[0.15, 0.15], [0.5, 0.15], [0.85, 0.15], [0.15, 0.5], [0.5, 0.5], [0.85, 0.5], [0.15, 0.85], [0.5, 0.85], [0.85, 0.85]];

export default function EmojiPanel({ project, onChange, selectedEmoji, setSelectedEmoji }: Props) {
  const dur = projectDuration(project);
  const sel = project.emojis.find(e => e.id === selectedEmoji) ?? null;
  const set = (p: Partial<EmojiItem>, key?: string) => sel && onChange({ ...project, emojis: project.emojis.map(e => (e.id === sel.id ? { ...e, ...p } : e)) }, key);

  const add = (emoji: string) => {
    const t = Math.round(clock.get() * 100) / 100;
    const item: EmojiItem = { id: 'e' + Math.random().toString(36).slice(2, 9), emoji, start: t, end: t + EMOJI_DEFAULT_LEN, size: 18, ...emojiStartPosition(project.emojis) };
    onChange({ ...project, emojis: [...project.emojis, item] });
    setSelectedEmoji(item.id);
  };

  return (
    <div className="panel">
      <section>
      <h3>Emoji</h3>
      <p className="muted small">Click an emoji to add it at the playhead. Drag it on the video to place it anywhere, and drag its corner to resize.</p>
      <div className="emoji-grid">
        {EMOJIS.map(d => (
          <button key={d.id} className="emoji-tile" title={`Add ${d.name}`} onClick={() => add(d.id)}>
            <div className="emoji-tile-pic"><EmojiFrame id={d.id} frame={10} size={0} style={{ width: '100%', height: '100%', animation: 'none' }} /></div>
            <span>{d.name}</span>
          </button>
        ))}
      </div>

      </section>
      {!sel && <p className="muted small">{project.emojis.length ? 'Select an emoji on the video or the timeline to change it.' : 'No emojis yet.'}</p>}
      {sel && (
        <section>
          <h3>{emojiDef(sel.emoji)?.char} {emojiDef(sel.emoji)?.name}</h3>
          <Slider label="Size" value={sel.size} min={EMOJI_MIN_SIZE} max={EMOJI_MAX_SIZE} step={1} format={v => `${v}% of width`} onChange={v => set({ size: v }, 'esize')} />
          <Field label="Position" hint="Or drag the emoji in the preview.">
            <div className="spots" role="group" aria-label="Quick positions">
              {SPOTS.map(([x, y]) => (
                <button key={`${x}${y}`} className={Math.abs(sel.x - x) < 0.01 && Math.abs(sel.y - y) < 0.01 ? 'on' : ''} aria-label={`Position ${x},${y}`} onClick={() => set({ x, y })}><span /></button>
              ))}
            </div>
          </Field>
          <Slider label="Left to right" value={Math.round(sel.x * 100)} min={0} max={100} format={v => `${v}%`} onChange={v => set({ x: v / 100 }, 'ex')} />
          <Slider label="Top to bottom" value={Math.round(sel.y * 100)} min={0} max={100} format={v => `${v}%`} onChange={v => set({ y: v / 100 }, 'ey')} />
          <Field label="From"><TimeInput value={sel.start} onChange={v => set({ start: Math.min(v, sel.end - 0.2) })} /></Field>
          <Field label="Until"><TimeInput value={sel.end} onChange={v => set({ end: Math.max(v, sel.start + 0.2) })} /></Field>
          <div className="btnrow">
            <button className="btn small-btn" onClick={() => set({ start: 0, end: Math.max(dur, 0.2) })}>Whole video</button>
            <button className="btn small-btn" onClick={() => {
              const c: EmojiItem = { ...sel, id: 'e' + Math.random().toString(36).slice(2, 9), x: Math.min(1, sel.x + 0.08), y: Math.min(1, sel.y + 0.08) };
              onChange({ ...project, emojis: [...project.emojis, c] }); setSelectedEmoji(c.id);
            }}>Duplicate</button>
            <button className="btn small-btn danger" onClick={() => { onChange({ ...project, emojis: project.emojis.filter(e => e.id !== sel.id) }); setSelectedEmoji(null); }}>Delete</button>
          </div>
        </section>
      )}
      <p className="muted small credit">Animated emoji: Microsoft Fluent Emoji (MIT licence).</p>
    </div>
  );
}
