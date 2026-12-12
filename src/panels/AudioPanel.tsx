import { useEffect, useState } from 'react';
import type { MediaItem, Project, SoundFile } from '../../shared/types';
import { patchClips } from '../../shared/timeline';
import { Check, Slider } from '../editor/controls';
import { formatBytes } from '../format';

interface Props {
  project: Project;
  onChange: (p: Project, key?: string) => void;
  media: Map<string, MediaItem>;
  selection: string[];
  soundsDir: string;
  onAddSound: (f: SoundFile) => void;
}

export default function AudioPanel({ project, onChange, media, selection, soundsDir, onAddSound }: Props) {
  const [sounds, setSounds] = useState<SoundFile[]>([]);
  const [q, setQ] = useState('');
  const refresh = () => { window.api.soundsList().then(setSounds); };
  useEffect(refresh, [soundsDir]);

  const audioTracks = new Set(project.tracks.filter(t => t.kind === 'audio').map(t => t.id));
  const sel = project.clips.filter(c => selection.includes(c.id));
  const aud = sel.filter(c => audioTracks.has(c.trackId));
  const vid = sel.filter(c => !audioTracks.has(c.trackId) && media.get(c.mediaId)?.kind === 'video');
  const patch = (clips: typeof sel, p: Parameters<typeof patchClips>[2], key: string) =>
    onChange(patchClips(project, clips.map(c => c.id), p), key);
  const shown = sounds.filter(s => s.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="panel">
      {aud.length > 0 && (
        <section>
          <h3>{aud.length === 1 ? media.get(aud[0].mediaId)?.name ?? 'Sound' : `${aud.length} sounds selected`}</h3>
          <Slider label="Volume" value={Math.round((aud[0].volume ?? 1) * 100)} min={0} max={200} step={5} format={v => `${v}%`}
            hint="The preview plays at most 100%. Anything above is applied when you export."
            onChange={v => patch(aud, { volume: v / 100 }, 'vol-a')} />
          <Check label="Loop until the end of the video" checked={!!aud[0].loop} onChange={v => patch(aud, { loop: v }, 'loop')} />
          <Check label="Smooth crossfade where the loop restarts" checked={aud[0].crossfade ?? true} disabled={!aud[0].loop} onChange={v => patch(aud, { crossfade: v }, 'xf')} />
          <Check label="Fade out over the last 2 seconds" checked={aud[0].fadeOut ?? true} onChange={v => patch(aud, { fadeOut: v }, 'fo')} />
          <p className="muted small">Want a different song after this one? Add another sound and drop it after this one on the timeline instead of looping.</p>
        </section>
      )}

      {vid.length > 0 && (
        <section>
          <h3>Original sound of {vid.length === 1 ? 'this clip' : `${vid.length} clips`}</h3>
          {vid.every(c => media.get(c.mediaId)?.hasAudio === false)
            ? <p className="muted small">This footage has no sound of its own.</p>
            : <>
              <Slider label="Volume" value={Math.round((vid[0].volume ?? 1) * 100)} min={0} max={200} step={5} format={v => `${v}%`}
                onChange={v => patch(vid, { volume: v / 100 }, 'vol-v')} />
              <Check label="Mute the original sound" checked={(vid[0].volume ?? 1) === 0} onChange={v => patch(vid, { volume: v ? 0 : 1 }, 'mute-v')} />
              <p className="muted small">Your added music plays on top of the original sound, so lower the original if you want the music to stand out.</p>
            </>}
        </section>
      )}

      <section>
        <h3>Auto-ducking</h3>
        <Check label="Lower the music while someone is talking" checked={!!project.duck} onChange={v => onChange({ ...project, duck: v })}
          hint="Follows the original sound and the voice-over. Applied when you export." />
      </section>

      {aud.length === 0 && vid.length === 0 && (
        <p className="muted small">Select a clip on the timeline to change its volume, loop it, or fade it out.</p>
      )}

      <section>
        <div className="row-between">
          <h3>Sounds folder</h3>
          <div>
            <button className="btn small-btn ghost" onClick={refresh}>Refresh</button>
            <button className="btn small-btn ghost" onClick={() => window.api.openPath(soundsDir)}>Open</button>
          </div>
        </div>
        <input className="text-in" placeholder="Search sounds…" value={q} onChange={e => setQ(e.target.value)} />
        <div className="sound-list">
          {shown.length === 0 && <p className="muted small">{sounds.length ? 'No match.' : 'No audio files yet. Put music and sound effects in the folder, then press Refresh.'}</p>}
          {shown.map(s => (
            <div key={s.path} className="sound">
              <div className="bin-meta"><div className="bin-name" title={s.name}>{s.name}</div><div className="muted small">{formatBytes(s.sizeBytes)}</div></div>
              <button className="btn small-btn" onClick={() => onAddSound(s)}>Add</button>
            </div>
          ))}
        </div>
        <p className="muted small">Adds the sound at the playhead on the Audio track. You can also drag audio from the media list.</p>
      </section>
    </div>
  );
}
