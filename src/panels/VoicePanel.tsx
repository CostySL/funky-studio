import { useEffect, useState } from 'react';
import type { MediaItem, Project, Settings, TtsProgress } from '../../shared/types';
import { VOICE_DEFAULTS, addClip, clipEnd, deleteClips } from '../../shared/timeline';
import { TTS_SPEED_MAX, TTS_SPEED_MIN, VOICES } from '../../shared/voices';
import { Check, Field, Slider } from '../editor/controls';

interface Props {
  project: Project;
  onChange: (p: Project, key?: string) => void;
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
  media: Map<string, MediaItem>;
  say: (text: string, warn?: boolean) => void;
}

export default function VoicePanel({ project, onChange, settings, onSettings, say }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [dl, setDl] = useState<TtsProgress | null>(null);
  const [installed, setInstalled] = useState<boolean | null>(null);

  useEffect(() => window.api.onTtsProgress(setDl), []);
  useEffect(() => { if (settings.ttsEnabled) window.api.ttsStatus().then(s => setInstalled(s.installed)); }, [settings.ttsEnabled, settings.ttsQuality]);

  /** Makes sure the voice model is on this computer, downloading it the first time. */
  const ensure = async (): Promise<boolean> => {
    const st = await window.api.ttsStatus();
    if (st.installed) return true;
    if (!st.runtime) { say('The voice engine is missing from this build. Run build-app.bat again (it needs internet once).', true); return false; }
    const mb = settings.ttsQuality === 'high' ? '330' : '90';
    if (!confirm(`The voices need a one-time download of about ${mb} MB. After that they work offline. Download now?`)) return false;
    setBusy('Downloading the voices…');
    const r = await window.api.ttsInstall();
    setBusy(null); setDl(null); setInstalled(r.installed);
    if (!r.installed) { say('The download did not finish. Check your internet connection and try again.', true); return false; }
    return true;
  };

  if (!settings.ttsEnabled) {
    return (
      <div className="panel">
        <section>
          <h3>Text to speech</h3>
          <p className="muted small">Turns your captions into a natural-sounding spoken voice-over with six voices (three female, three male). Works offline after a one-time download of about 90 MB.</p>
          <button className="btn primary" onClick={() => onSettings({ ttsEnabled: true })}>Turn on text to speech</button>
          <p className="muted small">You can switch it off again in Settings.</p>
        </section>
      </div>
    );
  }

  const captions = [...project.texts].filter(t => t.kind === 'caption' && t.text.trim()).sort((a, b) => a.start - b.start);
  const voiced = project.texts.filter(t => t.voiceClipId && project.clips.some(c => c.id === t.voiceClipId));

  const test = async () => {
    if (!(await ensure())) return;
    setBusy('Preparing the sample…');
    let r;
    try { r = await window.api.ttsSpeak('This is how the voice sounds in your video.'); }
    catch (e) { r = { ok: false as const, error: e instanceof Error ? e.message : 'The sample could not be made.' }; }
    finally { setBusy(null); }
    if (!r.ok) { say(r.error, true); return; }
    new Audio(`vidmedia://source/${r.mediaId}`).play().catch(() => undefined);
  };

  const generate = async () => {
    if (!(await ensure())) return;
    let p = project;
    // clear earlier voice-overs so regenerating replaces them
    const old = p.texts.map(t => t.voiceClipId).filter((x): x is string => !!x);
    if (old.length) p = deleteClips(p, old, false);
    p = { ...p, texts: p.texts.map(t => ({ ...t, voiceClipId: undefined })) };

    let cursor = 0;
    let shifted = 0, lengthened = 0, n = 0;
    for (const cap of captions) {
      setBusy(`Generating voice ${++n} of ${captions.length}…`);
      const r = await window.api.ttsSpeak(cap.text);
      if (!r.ok) { setBusy(null); say(`Voice-over stopped: ${r.error}`, true); return; }
      const start = Math.max(cap.start, cursor);
      const added = addClip(p, { id: r.mediaId, kind: 'audio', durationSec: r.durationSec }, 'a2', start, VOICE_DEFAULTS);
      p = added.project;
      const clip = added.project.clips.find(c => c.id === added.clipId)!;
      cursor = clipEnd(clip) + 0.15;
      const shift = clip.start - cap.start;
      if (shift > 0.01) shifted++;
      const newEnd = Math.max(cap.end + shift, clipEnd(clip));
      if (newEnd > cap.end + shift + 0.01) lengthened++;
      p = { ...p, texts: p.texts.map(t => (t.id === cap.id ? { ...t, start: clip.start, end: newEnd, voiceClipId: clip.id } : t)) };
    }
    setBusy(null);
    onChange(p);
    say(`Voice-over added for ${captions.length} caption${captions.length === 1 ? '' : 's'}.${shifted || lengthened ? ' Captions were moved or lengthened so each one stays on screen while it is spoken.' : ''}`);
  };

  const removeVoices = () => {
    const ids = voiced.map(t => t.voiceClipId!);
    onChange({ ...deleteClips(project, ids, false), texts: project.texts.map(t => ({ ...t, voiceClipId: undefined })) });
    say('Voice-overs removed.');
  };

  return (
    <div className="panel">
      <section>
        <h3>Voice</h3>
        <Field label="Voice">
          <select value={settings.ttsVoice} onChange={e => onSettings({ ttsVoice: e.target.value })}>
            {(['Female', 'Male'] as const).map(g => (
              <optgroup key={g} label={g}>{VOICES.filter(v => v.gender === g).map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</optgroup>
            ))}
          </select>
        </Field>
        <Slider label="Speed" value={Math.round(settings.ttsSpeed * 100)} min={TTS_SPEED_MIN * 100} max={TTS_SPEED_MAX * 100} step={5}
          format={v => (v === 100 ? 'Normal' : `${v}%`)} onChange={v => onSettings({ ttsSpeed: v / 100 })} />
        <div className="btn-row">
          <button className="btn small-btn" onClick={test} disabled={!!busy}>Hear a sample</button>
          {installed === false && <button className="btn small-btn primary" onClick={() => ensure()} disabled={!!busy}>Download the voices</button>}
        </div>
        {dl && dl.phase !== 'done' && dl.phase !== 'error' && (
          <div className="auto-progress">
            <div className="bar"><div style={{ width: `${Math.round(dl.pct * 100)}%` }} /></div>
            <span className="muted small">{dl.message} {Math.round(dl.pct * 100)}%</span>
          </div>
        )}
        {dl?.phase === 'error' && <p className="small" role="alert">{dl.message}</p>}
        <p className="muted small">Heart and Bella are the most polished. The first sample after opening the app takes a few seconds to load.</p>
      </section>

      <section>
        <h3>Speak the captions</h3>
        {captions.length === 0
          ? <p className="muted small">Add captions on the Text tab first. Each caption is spoken at its start time.</p>
          : <p className="muted small">{captions.length} caption{captions.length === 1 ? '' : 's'} will be spoken{voiced.length ? ` (${voiced.length} already have a voice)` : ''}. The voice goes on its own Voice track, so you can adjust its volume or timing afterwards.</p>}
        <Check label="Speak the captions but don't show them on the video" checked={!!project.hideCaptions}
          onChange={v => onChange({ ...project, hideCaptions: v ? true : undefined })} />
        {project.hideCaptions && <p className="muted small">Captions stay on the timeline (faded) and are read out, but they are left out of the preview and the exported video. Plain text (not captions) still shows.</p>}
        <div className="btn-row">
          <button className="btn primary" disabled={!captions.length || !!busy} onClick={generate}>{voiced.length ? 'Regenerate voice-over' : 'Generate voice-over'}</button>
          {voiced.length > 0 && <button className="btn ghost danger" disabled={!!busy} onClick={removeVoices}>Remove</button>}
        </div>
        {busy && <p className="small" role="status">{busy}</p>}
        <p className="muted small">If a spoken line runs longer than its caption, the caption is extended to match so they stay in sync.</p>
      </section>
    </div>
  );
}
