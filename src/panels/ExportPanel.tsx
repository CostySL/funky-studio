import { useEffect, useMemo, useState } from 'react';
import type { ExportOptions, ExportProgress, ExportResult, FitMode, PresetId, Project, SystemScan } from '../../shared/types';
import { PRESETS, PRESET_LIST } from '../../shared/presets';
import { activeEncoder, recommend } from '../../shared/recommend';
import { projectDuration } from '../../shared/timeline';
import { Check, Field, Seg, Slider } from '../editor/controls';
import { ENCODER_LABELS, formatDuration } from '../format';

interface Props {
  project: Project;
  onChange: (p: Project, key?: string) => void;
  encoderOverride: 'auto' | string;
}

export default function ExportPanel({ project, onChange, encoderOverride }: Props) {
  const [fps, setFps] = useState<24 | 30 | 60>(PRESETS[project.preset].fps);
  const [codec, setCodec] = useState<ExportOptions['codec']>('h264');
  const [normalize, setNormalize] = useState(true);
  const [scan, setScan] = useState<SystemScan | null>(null);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => { window.api.cachedScan().then(setScan); }, []);
  useEffect(() => window.api.onExportProgress(setProgress), []);

  const rec = useMemo(() => (scan ? recommend(scan.hardware, scan.probes) : null), [scan]);
  const preset = PRESETS[project.preset];
  const dur = projectDuration(project);
  const encoder = rec ? (codec === 'h264' ? activeEncoder({ encoderOverride: encoderOverride as never }, rec) : codec === 'hevc' ? rec.hevc : rec.av1) : null;

  const start = async () => {
    const name = `${project.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim() || 'video'} - ${preset.name}.mp4`;
    const out = await window.api.exportChoosePath(name);
    if (!out) return;
    setResult(null); setProgress({ phase: 'rendering', pct: 0, etaSec: null, speed: null }); setRunning(true);
    const r = await window.api.exportStart(project, { presetId: project.preset, fps, codec, normalize }, out);
    setRunning(false); setResult(r);
  };

  const pct = progress ? Math.round(progress.pct * 100) : 0;

  return (
    <div className="panel">
      <section>
        <h3>Where is it going?</h3>
        <Field label="Platform and size">
          <select value={project.preset} disabled={running} onChange={e => { const id = e.target.value as PresetId; setFps(PRESETS[id].fps); onChange({ ...project, preset: id }); }}>
            {(['Vertical', 'Landscape', 'Other'] as const).map(g => (
              <optgroup key={g} label={g}>
                {PRESET_LIST.filter(p => p.group === g).map(p => <option key={p.id} value={p.id}>{p.name} · {p.w}×{p.h}</option>)}
              </optgroup>
            ))}
          </select>
        </Field>
        <p className="muted small">The preview shows exactly this framing. Switching platform reframes the whole video.</p>
        <Field label="When the video doesn't match the shape">
          <Seg<FitMode> value={project.fit} onChange={v => onChange({ ...project, fit: v })}
            options={[{ v: 'crop', label: 'Crop' }, { v: 'blur', label: 'Blur edges' }, { v: 'letterbox', label: 'Black bars' }]} />
        </Field>
        {project.fit === 'crop' && (
          <Slider label="Crop position" value={Math.round(project.cropX * 100)} min={0} max={100} format={v => (v === 50 ? 'Centre' : v < 50 ? `${v}% from left` : `${v}% from left`)}
            hint="Slide to choose which part of a wide video stays in a tall frame." onChange={v => onChange({ ...project, cropX: v / 100 }, 'cropx')} />
        )}
      </section>

      <section>
        <h3>Quality</h3>
        <Field label="Frame rate">
          <Seg<24 | 30 | 60> value={fps} onChange={setFps} options={[{ v: 24, label: '24' }, { v: 30, label: '30' }, { v: 60, label: '60' }]} />
        </Field>
        <Field label="Format">
          <Seg<ExportOptions['codec']> value={codec} onChange={setCodec} options={[
            { v: 'h264', label: 'H.264', title: 'Works everywhere' },
            { v: 'hevc', label: 'HEVC', title: 'Smaller files' },
            { v: 'av1', label: 'AV1', disabled: !!rec && !rec.av1, title: rec && !rec.av1 ? 'No AV1 encoder on this computer' : 'Smallest files, newest' },
          ]} />
        </Field>
        <Check label="Even out the loudness" hint="to the level YouTube and TikTok play at" checked={normalize} onChange={setNormalize} />
        <p className="muted small">
          {preset.w}×{preset.h} · {fps} fps · {formatDuration(dur)} · {encoder ? ENCODER_LABELS[encoder] : 'run a scan on the System page'}
        </p>
      </section>

      <section>
        <button className="btn primary big" disabled={running || dur <= 0} onClick={start}>{running ? 'Exporting…' : 'Export video…'}</button>
        {dur <= 0 && <p className="muted small">Add a video clip to the timeline first.</p>}

        {running && progress && (
          <div className="progress-wrap">
            <div className="bar"><div className="bar-fill" style={{ width: `${pct}%` }} /></div>
            <p className="small">
              {pct}%{progress.etaSec != null ? ` · about ${formatDuration(progress.etaSec)} left` : ''}{progress.speed ? ` · ${progress.speed.toFixed(1)}x speed` : ''}
            </p>
            {progress.message && <p className="small warn-text">{progress.message}</p>}
            <button className="btn small-btn" onClick={() => window.api.exportCancel()}>Cancel</button>
          </div>
        )}

        {result?.ok && (
          <div className="done-box">
            <strong>Saved.</strong> Rendered in {formatDuration(result.seconds ?? 0)}{result.encoder ? ` with ${ENCODER_LABELS[result.encoder]}` : ''}.
            <div className="mono small path">{result.path}</div>
            {result.warnings?.map((w, i) => <p key={i} className="small warn-text">{w}</p>)}
            <button className="btn small-btn" onClick={() => window.api.showInFolder(result.path!)}>Show in folder</button>
          </div>
        )}
        {result && !result.ok && <p className="error small">{result.error}</p>}
      </section>
    </div>
  );
}
