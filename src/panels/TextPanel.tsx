import { useEffect, useState } from 'react';
import type { Project, TextItem, TextStyle, WhisperProgress } from '../../shared/types';
import { FONTS, PRESETS } from '../../shared/presets';
import { defaultTextStyle } from '../../shared/project';
import { uid } from '../../shared/timeline';
import { textShown } from '../../shared/textVisible';
import { clock } from '../editor/clock';
import { Check, Field, Seg, Slider, TimeInput } from '../editor/controls';
import { formatDuration } from '../format';

interface Props {
  project: Project;
  onChange: (p: Project, key?: string) => void;
  selectedText: string | null;
  setSelectedText: (id: string | null) => void;
  captionsEnabled: boolean;
}

export default function TextPanel({ project, onChange, selectedText, setSelectedText, captionsEnabled }: Props) {
  const pr = PRESETS[project.preset];
  const portrait = pr.h > pr.w;
  const items = [...project.texts].sort((a, b) => a.start - b.start);
  const sel = project.texts.find(x => x.id === selectedText) ?? null;
  const [script, setScript] = useState<string | null>(null);
  const [secs, setSecs] = useState(3);
  const [auto, setAuto] = useState<WhisperProgress | null>(null);
  const [autoLook, setAutoLook] = useState<'plain' | 'tiktok'>('tiktok');
  const [autoMsg, setAutoMsg] = useState<string | null>(null);
  useEffect(() => window.api.onWhisperProgress(setAuto), []);
  const autoBusy = !!auto && auto.phase !== 'done' && auto.phase !== 'error';

  const autoCaptions = async () => {
    setAutoMsg(null);
    let st = await window.api.whisperStatus();
    if (!st.installed) {
      if (!confirm(`Automatic captions need a one-time download of the speech engine and the ${st.modelName} English model (about 150 MB). It then works offline. Download now?`)) return;
      st = await window.api.whisperInstall();
      if (!st.installed) { setAutoMsg('The download did not finish. Check your internet connection and try again.'); setAuto(null); return; }
    }
    const r = await window.api.whisperTranscribe(project);
    setAuto(null);
    if (!r.ok || !r.captions) { setAutoMsg(r.error ?? 'Could not make captions.'); return; }
    if (!r.captions.length) { setAutoMsg('No speech was found in the video.'); return; }
    const made: TextItem[] = r.captions.map(c => ({
      id: uid(), kind: 'caption', text: c.text, start: c.start, end: Math.max(c.end, c.start + 0.3),
      style: { ...defaultTextStyle(portrait), look: autoLook },
      words: c.words.map(w => ({ text: w.text, start: Math.max(0, w.start - c.start), end: Math.max(0, w.end - c.start) })),
    }));
    onChange({ ...project, texts: [...project.texts, ...made] });
    setSelectedText(made[0].id);
    setAutoMsg(`Added ${made.length} captions. Check the wording, you can edit any of them.`);
  };

  const add = (kind: 'caption' | 'text') => {
    const start = clock.get();
    const style: TextStyle = { ...defaultTextStyle(portrait), ...(kind === 'text' ? { y: 0.2, size: portrait ? 6 : 7 } : {}) };
    const it: TextItem = { id: uid(), kind, text: kind === 'caption' ? 'New caption' : 'Your text', start, end: start + 3, style };
    onChange({ ...project, texts: [...project.texts, it] });
    setSelectedText(it.id);
  };
  const addScript = () => {
    const lines = (script ?? '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) return;
    let t = clock.get();
    const made: TextItem[] = lines.map(text => { const it: TextItem = { id: uid(), kind: 'caption', text, start: t, end: t + secs, style: defaultTextStyle(portrait) }; t += secs; return it; });
    onChange({ ...project, texts: [...project.texts, ...made] });
    setSelectedText(made[0].id);
    setScript(null);
  };
  const update = (id: string, p: Partial<TextItem>, key: string) =>
    onChange({ ...project, texts: project.texts.map(x => (x.id === id ? { ...x, ...p, ...('text' in p ? { words: undefined } : {}) } : x)) }, key);
  const setStyle = (p: Partial<TextStyle>) => sel && update(sel.id, { style: { ...sel.style, ...p } }, `ts-${sel.id}-${Object.keys(p)[0]}`);
  const remove = (id: string) => { onChange({ ...project, texts: project.texts.filter(x => x.id !== id) }); if (selectedText === id) setSelectedText(null); };
  const duplicate = (it: TextItem) => {
    const copy = { ...it, id: uid(), start: it.end, end: it.end + (it.end - it.start), voiceClipId: undefined };
    onChange({ ...project, texts: [...project.texts, copy] });
    setSelectedText(copy.id);
  };

  return (
    <div className="panel">
      <section>
        <div className="btn-row">
          <button className="btn small-btn primary" onClick={() => add('caption')}>+ Caption</button>
          <button className="btn small-btn" onClick={() => add('text')}>+ Text</button>
          <button className="btn small-btn" onClick={() => setScript(script === null ? '' : null)}>Paste script…</button>
          <button className="btn small-btn" disabled={!captionsEnabled || autoBusy} onClick={autoCaptions}
            title={captionsEnabled ? 'Listen to the video and write captions (English)' : 'Turn on automatic captions in Settings first'}>Auto captions</button>
        </div>
        {captionsEnabled && (
          <div className="auto-box">
            <label className="inline">Auto caption look
              <select value={autoLook} onChange={e => setAutoLook(e.target.value as 'plain' | 'tiktok')}>
                <option value="tiktok">TikTok (highlights each word)</option><option value="plain">Plain</option>
              </select>
            </label>
            {autoBusy && (
              <div className="auto-progress">
                <div className="bar"><div style={{ width: `${Math.round(auto!.pct * 100)}%` }} /></div>
                <span className="muted small">{auto!.message} {Math.round(auto!.pct * 100)}%</span>
                {auto!.phase === 'transcribe' && <button className="btn small-btn ghost" onClick={() => window.api.whisperCancel()}>Cancel</button>}
              </div>
            )}
            {autoMsg && <p className="muted small">{autoMsg}</p>}
          </div>
        )}
        {script !== null && (
          <div className="script-box">
            <textarea rows={5} placeholder={'One caption per line.\nEach line becomes its own caption, starting at the playhead.'} value={script} onChange={e => setScript(e.target.value)} />
            <div className="row-between">
              <label className="inline">Seconds per line <input type="number" min={1} max={30} step={0.5} value={secs} onChange={e => setSecs(Math.max(1, Number(e.target.value) || 3))} /></label>
              <button className="btn small-btn primary" onClick={addScript}>Add captions</button>
            </div>
          </div>
        )}
        <p className="muted small">Captions and text show at the times you set. Drag them on the Text row of the timeline.</p>
      </section>

      <section>
        <h3>On this video ({items.length})</h3>
        <div className="text-list">
          {items.length === 0 && <p className="muted small">Nothing yet. Add a caption to start.</p>}
          {items.map(it => (
            <div key={it.id} className={`text-row ${it.id === selectedText ? 'sel' : ''}`} onClick={() => setSelectedText(it.id)}>
              <span className={`kind ${it.kind}`}>{it.kind === 'caption' ? 'CC' : 'T'}</span>
              <div className="bin-meta"><div className="bin-name">{it.text || '(empty)'}</div><div className="muted small mono">{formatDuration(it.start)} – {formatDuration(it.end)}</div></div>
              {!textShown(project, it) && <span className="pill" title="Not shown on the video">hidden</span>}
              {it.voiceClipId && <span className="pill good" title="Has a voice-over">voice</span>}
              <button className="x" aria-label="Delete" onClick={e => { e.stopPropagation(); remove(it.id); }}>×</button>
            </div>
          ))}
        </div>
      </section>

      {sel && (
        <section>
          <h3>Edit {sel.kind === 'caption' ? 'caption' : 'text'}</h3>
          <textarea className="text-in" rows={3} value={sel.text} onChange={e => update(sel.id, { text: e.target.value }, `tx-${sel.id}`)} />
          <Check label="Show on the video" checked={textShown(project, sel)} disabled={sel.kind === 'caption' && !!project.hideCaptions}
            hint={sel.kind === 'caption' && project.hideCaptions ? '(all captions are hidden, see the Voice tab)' : undefined}
            onChange={v => update(sel.id, { hidden: v ? undefined : true }, `th-${sel.id}`)} />
          {!textShown(project, sel) && <p className="muted small">Hidden. It stays here and on the timeline{sel.kind === 'caption' ? ', and the voice still reads it' : ''}, but it is not in the preview or the exported video.</p>}
          <Field label="Starts"><TimeInput value={sel.start} onChange={v => update(sel.id, { start: Math.min(v, sel.end - 0.1) }, `ts-${sel.id}`)} /></Field>
          <Field label="Ends"><TimeInput value={sel.end} onChange={v => update(sel.id, { end: Math.max(v, sel.start + 0.1) }, `te-${sel.id}`)} /></Field>
          <Field label="Look">
            <Seg value={sel.style.look} onChange={v => setStyle({ look: v })} options={[{ v: 'plain', label: 'Plain subtitle' }, { v: 'tiktok', label: 'TikTok style' }]} />
          </Field>
          {sel.style.look === 'tiktok' && <p className="muted small">Shows 3 words at a time and highlights the word being spoken. Timing is spread evenly across the caption.</p>}
          <Field label="Font">
            <select value={sel.style.font} onChange={e => setStyle({ font: e.target.value })}>{FONTS.map(f => <option key={f}>{f}</option>)}</select>
          </Field>
          <Slider label="Size" value={sel.style.size} min={2} max={12} step={0.2} format={v => `${v.toFixed(1)}%`} onChange={v => setStyle({ size: v })} />
          <div className="color-row">
            <label>Text <input type="color" value={sel.style.color} onChange={e => setStyle({ color: e.target.value })} /></label>
            {sel.style.look === 'tiktok' && <label>Highlight <input type="color" value={sel.style.highlight} onChange={e => setStyle({ highlight: e.target.value })} /></label>}
          </div>
          <Check label="Bold" checked={sel.style.bold} onChange={v => setStyle({ bold: v })} />
          <Check label="Outline" checked={sel.style.outline} onChange={v => setStyle({ outline: v })} />
          <Check label="Dark box behind text" checked={sel.style.box} onChange={v => setStyle({ box: v })} />
          <Field label="Position">
            <div className="btn-row">
              <button className="btn small-btn" onClick={() => setStyle({ y: 0.15 })}>Top</button>
              <button className="btn small-btn" onClick={() => setStyle({ y: 0.5 })}>Middle</button>
              <button className="btn small-btn" onClick={() => setStyle({ y: portrait ? 0.7 : 0.86 })}>Bottom</button>
            </div>
          </Field>
          <Slider label="Up / down" value={Math.round(sel.style.y * 100)} min={5} max={95} format={v => `${v}%`} onChange={v => setStyle({ y: v / 100 })} />
          <Slider label="Left / right" value={Math.round(sel.style.x * 100)} min={10} max={90} format={v => `${v}%`} onChange={v => setStyle({ x: v / 100 })} />
          <div className="btn-row">
            <button className="btn small-btn" onClick={() => duplicate(sel)}>Duplicate</button>
            <button className="btn small-btn ghost danger" onClick={() => remove(sel.id)}>Delete</button>
          </div>
        </section>
      )}
    </div>
  );
}
