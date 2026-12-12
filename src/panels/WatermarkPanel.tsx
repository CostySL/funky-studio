import type { Project, WatermarkImage, WatermarkText } from '../../shared/types';
import { FONTS } from '../../shared/presets';
import { projectDuration } from '../../shared/timeline';
import { CornerPicker, Field, Seg, Slider, TimeInput } from '../editor/controls';

interface Props {
  project: Project;
  onChange: (p: Project, key?: string) => void;
  wmUrl: string | null;
}

function Timing({ whole, start, end, onChange }: { whole: boolean; start: number; end: number; onChange: (p: { whole?: boolean; start?: number; end?: number }) => void }) {
  return (
    <>
      <Field label="Shown">
        <Seg value={whole ? 'all' : 'part'} onChange={v => onChange({ whole: v === 'all' })} options={[{ v: 'all', label: 'Whole video' }, { v: 'part', label: 'Part of the video' }]} />
      </Field>
      {!whole && (
        <>
          <Field label="From"><TimeInput value={start} onChange={v => onChange({ start: Math.min(v, end - 0.1) })} /></Field>
          <Field label="Until"><TimeInput value={end} onChange={v => onChange({ end: Math.max(v, start + 0.1) })} /></Field>
        </>
      )}
    </>
  );
}

export default function WatermarkPanel({ project, onChange, wmUrl }: Props) {
  const dur = projectDuration(project);
  const wi = project.watermarkImage, wt = project.watermarkText;
  const setImg = (p: Partial<WatermarkImage>, key: string) => wi && onChange({ ...project, watermarkImage: { ...wi, ...p } }, key);
  const setTxt = (p: Partial<WatermarkText>, key: string) => wt && onChange({ ...project, watermarkText: { ...wt, ...p } }, key);

  const choose = async () => {
    const r = await window.api.pickWatermarkImage();
    if (!r) return;
    const base: WatermarkImage = wi ?? { path: r.path, corner: 'tr', scale: 3, opacity: 0.9, margin: 3, whole: true, start: 0, end: dur };
    onChange({ ...project, watermarkImage: { ...base, path: r.path } });
  };

  return (
    <div className="panel">
      <p className="muted small">You can use one image and one text watermark at the same time.</p>

      <section>
        <h3>Image watermark</h3>
        {!wi ? (
          <button className="btn" onClick={choose}>Choose an image…</button>
        ) : (
          <>
            <div className="wm-thumb">{wmUrl ? <img src={wmUrl} alt="Watermark" /> : <span className="muted small">Loading…</span>}</div>
            <div className="btn-row">
              <button className="btn small-btn" onClick={choose}>Change image</button>
              <button className="btn small-btn ghost danger" onClick={() => onChange({ ...project, watermarkImage: null })}>Remove</button>
            </div>
            <Field label="Corner"><CornerPicker value={wi.corner} onChange={v => setImg({ corner: v }, 'wi-c')} /></Field>
            <Slider label="Size" value={wi.scale} min={1} max={10} step={0.5} format={v => `${v}x`} hint="1x is 5% of the video width, 10x is half of it. It stays the same size in 1080p and 4K."
              onChange={v => setImg({ scale: v }, 'wi-s')} />
            <Slider label="Opacity" value={Math.round(wi.opacity * 100)} min={10} max={100} step={5} format={v => `${v}%`} onChange={v => setImg({ opacity: v / 100 }, 'wi-o')} />
            <Slider label="Distance from edge" value={wi.margin} min={0} max={10} step={0.5} format={v => `${v}%`} onChange={v => setImg({ margin: v }, 'wi-m')} />
            <Timing whole={wi.whole} start={wi.start} end={wi.end} onChange={p => setImg({ ...p, ...(p.whole === false && wi.end <= wi.start ? { end: dur } : {}) }, 'wi-t')} />
          </>
        )}
      </section>

      <section>
        <h3>Text watermark</h3>
        {!wt ? (
          <button className="btn" onClick={() => onChange({ ...project, watermarkText: { text: '@yourname', font: 'Arial', color: '#FFFFFF', corner: 'bl', scale: 3, opacity: 0.85, margin: 3, whole: true, start: 0, end: dur } })}>Add a text watermark</button>
        ) : (
          <>
            <Field label="Text"><input className="text-in" value={wt.text} onChange={e => setTxt({ text: e.target.value }, 'wt-x')} /></Field>
            <Field label="Font"><select value={wt.font} onChange={e => setTxt({ font: e.target.value }, 'wt-f')}>{FONTS.map(f => <option key={f}>{f}</option>)}</select></Field>
            <div className="color-row"><label>Colour <input type="color" value={wt.color} onChange={e => setTxt({ color: e.target.value }, 'wt-col')} /></label></div>
            <Field label="Corner"><CornerPicker value={wt.corner} onChange={v => setTxt({ corner: v }, 'wt-c')} /></Field>
            <Slider label="Size" value={wt.scale} min={1} max={10} step={0.5} format={v => `${v}x`} onChange={v => setTxt({ scale: v }, 'wt-s')} />
            <Slider label="Opacity" value={Math.round(wt.opacity * 100)} min={10} max={100} step={5} format={v => `${v}%`} onChange={v => setTxt({ opacity: v / 100 }, 'wt-o')} />
            <Slider label="Distance from edge" value={wt.margin} min={0} max={10} step={0.5} format={v => `${v}%`} onChange={v => setTxt({ margin: v }, 'wt-m')} />
            <Timing whole={wt.whole} start={wt.start} end={wt.end} onChange={p => setTxt({ ...p, ...(p.whole === false && wt.end <= wt.start ? { end: dur } : {}) }, 'wt-t')} />
            <button className="btn small-btn ghost danger" onClick={() => onChange({ ...project, watermarkText: null })}>Remove text watermark</button>
          </>
        )}
      </section>
    </div>
  );
}
