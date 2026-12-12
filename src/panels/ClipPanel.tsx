import type { ClipFx, MediaItem, Project, Settings, TransitionType } from '../../shared/types';
import { FX_NONE, FX_PRESETS, presetFx } from '../../shared/fx';
import { MOTION_PRESETS, presetKeyframes } from '../../shared/motion';
import { DEFAULT_TRANSITION, RANDOM_TRANSITION, TRANSITIONS, TRANSITION_GROUPS, transitionName } from '../../shared/transitions';
import { clipDur, maxTransition, patchClips, prevAdjacent, setSpeed } from '../../shared/timeline';
import { Field, Seg, Slider } from '../editor/controls';
import { useState } from 'react';

interface Props {
  project: Project;
  onChange: (p: Project, key?: string) => void;
  selection: string[];
  media: Map<string, MediaItem>;
  settings: Settings;
}

const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4];

export default function ClipPanel({ project, onChange, selection, media, settings }: Props) {
  const videoTracks = new Set(project.tracks.filter(t => t.kind === 'video').map(t => t.id));
  const clips = project.clips.filter(c => selection.includes(c.id) && videoTracks.has(c.trackId)).sort((a, b) => a.start - b.start);
  const [strength, setStrength] = useState(25);
  const [browse, setBrowse] = useState(false);
  if (!clips.length) {
    return <div className="panel"><section><h3>Clip</h3><p className="muted small">Select a video clip on the timeline to change its speed, look, motion or the transition into it.</p></section></div>;
  }
  const c0 = clips[0];
  const ids = clips.map(c => c.id);
  const fx: ClipFx = { ...FX_NONE, ...(c0.fx ?? {}) };
  const slow = settings.slowMoEnabled;
  const isImage = media.get(c0.mediaId)?.kind === 'image';

  const applySpeed = (v: number, key?: string) => {
    let p = project;
    for (const c of [...clips].reverse()) p = setSpeed(p, c.id, v);   // later clips first, so each shift is applied once
    onChange(p, key);
  };
  const setFx = (patch: Partial<ClipFx>, key: string) => onChange(patchClips(project, ids, { fx: { ...fx, ...patch } }), key);
  const applyMotion = (id: string) => {
    onChange({ ...project, clips: project.clips.map(c => (ids.includes(c.id) ? { ...c, motion: presetKeyframes(id, clipDur(c), strength / 100) } : c)) });
  };

  const pick = (type: string | undefined) => {
    onChange(patchClips(project, ids, { transition: type ? { type: type as TransitionType, dur: Math.min(tr?.dur ?? DEFAULT_TRANSITION.dur, maxT) } : undefined }));
    setBrowse(false);
  };
  /** Same style on every cut between touching video clips. */
  const applyAll = () => {
    if (!tr) return;
    onChange({ ...project, clips: project.clips.map(c => (videoTracks.has(c.trackId) && prevAdjacent(project, c.id)
      ? { ...c, transition: { type: tr.type, dur: Math.min(tr.dur, maxTransition(project, c.id)) } } : c)) });
  };

  const prev = prevAdjacent(project, c0.id);
  const maxT = maxTransition(project, c0.id);
  const tr = c0.transition;

  return (
    <div className="panel">
      <section>
        <h3>Speed {clips.length > 1 && <span className="muted small">({clips.length} clips)</span>}</h3>
        <Seg value={SPEEDS.includes(c0.speed) ? c0.speed : -1} onChange={v => applySpeed(v)}
          options={SPEEDS.map(s => ({ v: s, label: `${s}x`, disabled: s < 1 && !slow, title: s < 1 && !slow ? 'Turn on slow motion in Settings' : undefined }))} />
        <Slider label="Custom" value={Math.round(c0.speed * 100)} min={slow ? 10 : 100} max={800} step={5} format={v => `${(v / 100).toFixed(2)}x`}
          onChange={v => applySpeed(v / 100, 'speed')} hint={slow ? 'Below 0.5x the original sound is muted.' : 'Slow motion is off. Turn it on in Settings to go below 1x.'} />
        {isImage && <p className="muted small">Speed has no effect on a still image.</p>}
      </section>

      <section>
        <h3>Look</h3>
        <div className="look-grid">
          {FX_PRESETS.map(p => (
            <button key={p.id} className="look-tile" onClick={() => onChange(patchClips(project, ids, { fx: p.id === 'none' ? undefined : presetFx(p.id) }))}>{p.name}</button>
          ))}
        </div>
        <Slider label="Brightness" value={Math.round(fx.brightness * 100)} min={-50} max={50} format={v => `${v}`} onChange={v => setFx({ brightness: v / 100 }, 'fx-b')} />
        <Slider label="Contrast" value={Math.round(fx.contrast * 100)} min={50} max={200} format={v => `${v}%`} onChange={v => setFx({ contrast: v / 100 }, 'fx-c')} />
        <Slider label="Saturation" value={Math.round(fx.saturation * 100)} min={0} max={300} format={v => `${v}%`} onChange={v => setFx({ saturation: v / 100 }, 'fx-s')} />
        <Slider label="Warmth" value={Math.round(fx.warmth * 100)} min={-100} max={100} format={v => (v === 0 ? 'neutral' : v > 0 ? `warm ${v}` : `cool ${-v}`)} onChange={v => setFx({ warmth: v / 100 }, 'fx-w')} />
        <Slider label="Sharpen" value={Math.round(fx.sharpen * 100)} min={0} max={100} format={v => `${v}%`} onChange={v => setFx({ sharpen: v / 100 }, 'fx-sh')} />
        <Slider label="Blur" value={Math.round(fx.blur * 100)} min={0} max={100} format={v => `${v}%`} onChange={v => setFx({ blur: v / 100 }, 'fx-bl')} />
        <Slider label="Vignette" value={Math.round(fx.vignette * 100)} min={0} max={100} format={v => `${v}%`} onChange={v => setFx({ vignette: v / 100 }, 'fx-v')} />
        <p className="muted small">The preview is a close match. The exported video uses the exact look.</p>
      </section>

      <section>
        <h3>Motion</h3>
        <div className="look-grid">
          {MOTION_PRESETS.map(m => <button key={m.id} className="look-tile" onClick={() => applyMotion(m.id)}>{m.name}</button>)}
        </div>
        <Slider label="Strength" value={strength} min={5} max={60} format={v => `${v}%`} onChange={setStrength} />
        <div className="btnrow"><button className="btn small-btn" disabled={!c0.motion?.length} onClick={() => onChange(patchClips(project, ids, { motion: undefined }))}>Remove motion</button></div>
        <p className="muted small">{c0.motion?.length ? `${c0.motion.length} keyframes set over the clip.` : 'Zoom, pan or shake over the length of the clip.'}</p>
      </section>

      <section>
        <h3>Transition into this clip</h3>
        {!prev || clips.length > 1
          ? <p className="muted small">{clips.length > 1 ? 'Select one clip to set a transition.' : 'Put another clip directly before this one (touching it) to add a transition between them.'}</p>
          : <>
            <div className="tr-current">
              {tr && tr.type !== RANDOM_TRANSITION && <img className="tr-sample" src={`./transitions/${tr.type}.webp`} alt="" />}
              <div className="tr-name"><b>{tr ? transitionName(tr.type) : 'None (hard cut)'}</b>
                <button className="btn small-btn" onClick={() => setBrowse(v => !v)}>{browse ? 'Close' : 'Choose style'}</button></div>
            </div>
            {browse && (
              <div className="tr-browser">
                <div className="tr-tiles">
                  <button className={`tr-tile ${!tr ? 'on' : ''}`} onClick={() => pick(undefined)}><span className="tr-none">Cut</span><span>None</span></button>
                  <button className={`tr-tile ${tr?.type === RANDOM_TRANSITION ? 'on' : ''}`} onClick={() => pick(RANDOM_TRANSITION)}><span className="tr-none">?</span><span>Random</span></button>
                </div>
                {TRANSITION_GROUPS.map(g => (
                  <div key={g}>
                    <div className="muted small tr-group">{g}</div>
                    <div className="tr-tiles">
                      {TRANSITIONS.filter(t => t.group === g).map(t => (
                        <button key={t.id} className={`tr-tile ${tr?.type === t.id ? 'on' : ''}`} onClick={() => pick(t.id)} title={t.name}>
                          <img src={`./transitions/${t.id}.webp`} alt="" loading="lazy" /><span>{t.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {tr && <Slider label="Length" value={Math.round(Math.min(tr.dur, maxT) * 10)} min={1} max={Math.max(1, Math.floor(maxT * 10))} format={v => `${(v / 10).toFixed(1)} s`}
              onChange={v => onChange(patchClips(project, ids, { transition: { ...tr, dur: v / 10 } }), 'tr-d')} />}
            {tr && <div className="btnrow"><button className="btn small-btn" onClick={applyAll}>Use this style on every cut</button></div>}
            <p className="muted small">Transitions show in the exported video. The preview shows a plain cut.</p>
          </>}
      </section>
    </div>
  );
}
