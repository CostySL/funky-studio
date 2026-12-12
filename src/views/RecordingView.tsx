import { useEffect, useMemo, useRef, useState } from 'react';
import type { RecInfo, RecTestResult, RecWindow, Settings } from '../../shared/types';
import {
  IDLE_STATE, REC_FPS, REC_HEIGHTS, REC_NATIVE, REC_BRIGHT, REC_LEVELS, RecAudio, RecKeys, RecMode, RecState, RecordingSettings, acceleratorFrom, acceleratorText, isTypingKey,
  allowedFps, allowedHeights, estimateSize, minutesLeft, outputSize, recommendRec, resolutionLabel, sizeText, timerText, validAccelerator,
} from '../../shared/recording';
import { formatBytes } from '../format';

interface Props { settings: Settings; onSave: (patch: Partial<Settings>) => void }

const MODES: { v: RecMode; label: string }[] = [{ v: 'screen', label: 'Whole screen' }, { v: 'window', label: 'One window' }, { v: 'region', label: 'Drawn area' }];
const AUDIO: { v: RecAudio; label: string; help: string }[] = [
  { v: 'system', label: 'Computer sound', help: 'Game and app sound only. The microphone is never opened.' },
  { v: 'mic', label: 'Microphone', help: 'Your voice only.' },
  { v: 'both', label: 'Both', help: 'Computer sound and microphone mixed together.' },
  { v: 'none', label: 'No sound', help: 'Picture only.' },
];

function KeyField({ label, value, onChange }: { label: string; value: string; onChange: (a: string) => void }) {
  const [listening, setListening] = useState(false);
  useEffect(() => {
    if (!listening) return;
    const h = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') { setListening(false); return; }
      const a = acceleratorFrom(e);
      if (a && validAccelerator(a)) { onChange(a); setListening(false); }
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [listening, onChange]);
  return (
    <div className="row">
      <div className="row-text"><div className="row-title">{label}</div></div>
      <div className="row-actions">
        <button className={`keycap ${listening ? 'listening' : ''}`} onClick={() => setListening(true)} onBlur={() => setListening(false)}>
          {listening ? 'Press the keys… (Esc cancels)' : acceleratorText(value)}
        </button>
      </div>
    </div>
  );
}

function MicMeter({ micId, on }: { micId: string; on: boolean }) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!on) return;
    let stop = false, raf = 0, stream: MediaStream | null = null, ctx: AudioContext | null = null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: micId ? { exact: micId } : undefined } });
        if (stop) { stream.getTracks().forEach(t => t.stop()); return; }
        ctx = new AudioContext();
        const an = ctx.createAnalyser(); an.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(an);
        const data = new Uint8Array(an.fftSize);
        const loop = () => {
          an.getByteTimeDomainData(data);
          let peak = 0; for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128);
          if (bar.current) bar.current.style.width = `${Math.min(100, Math.round(peak * 140))}%`;
          raf = requestAnimationFrame(loop);
        };
        loop();
      } catch { /* no mic or no permission: the bar stays empty */ }
    })();
    return () => { stop = true; cancelAnimationFrame(raf); stream?.getTracks().forEach(t => t.stop()); void ctx?.close(); };
  }, [micId, on]);
  return <div className="meter"><div ref={bar} className="meter-fill" /></div>;
}

export default function RecordingView({ settings, onSave }: Props) {
  const rec = settings.recording;
  const [info, setInfo] = useState<RecInfo | null>(null);
  const [wins, setWins] = useState<RecWindow[]>([]);
  const [state, setState] = useState<RecState>(IDLE_STATE);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [test, setTest] = useState<RecTestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [keyNote, setKeyNote] = useState('');

  const set = (p: Partial<RecordingSettings>) => onSave({ recording: { ...rec, ...p } });
  const refresh = () => window.api.recInfo().then(setInfo);

  useEffect(() => { refresh(); window.api.recState().then(setState); return window.api.onRecState(setState); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (rec.mode === 'window') window.api.recWindows().then(setWins); }, [rec.mode]);
  const needsMic = rec.audio === 'mic' || rec.audio === 'both';
  useEffect(() => {
    if (!needsMic) return;
    (async () => {
      try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach(t => t.stop()); } catch { /* asked above; list may lack names */ }
      setMics((await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId !== 'communications'));
    })();
  }, [needsMic]);

  const display = info?.displays.find(d => d.id === rec.display) ?? info?.displays.find(d => d.primary) ?? info?.displays[0];
  const win = wins.find(w => w.title === rec.windowTitle);
  const src = rec.mode === 'window' && win ? { w: win.w, h: win.h } : rec.mode === 'region' && rec.region ? { w: rec.region.w, h: rec.region.h } : display ? { w: display.w, h: display.h } : { w: 1920, h: 1080 };
  const nativeH = display?.h ?? 1080;
  const okH = allowedHeights(nativeH), okFps = allowedFps(display?.hz ?? 60);
  const heightShown = rec.height === REC_NATIVE ? REC_NATIVE : okH.includes(rec.height) ? rec.height : okH[okH.length - 1];
  const fpsShown = okFps.includes(rec.fps) ? rec.fps : okFps[okFps.length - 1];
  const size = outputSize(src.w, src.h, heightShown);
  const hevcOn = rec.codec === 'h265' && !!info?.hardwareEncoder;
  const est = useMemo(() => estimateSize(size.w, size.h, fpsShown, rec.level, hevcOn), [size.w, size.h, fpsShown, rec.level, hevcOn]);
  const left = info ? minutesLeft(info.freeBytes, est) : 0;
  const recommended = display ? recommendRec(display.h, display.hz, info?.encoder ?? null) : null;
  const busy = state.phase !== 'idle';

  const canStart = !!info?.ffmpeg && !busy && (rec.mode !== 'window' || !!win) && (rec.mode !== 'region' || !!rec.region);

  const setKey = async (k: keyof RecKeys, a: string) => {
    const keys = { ...rec.keys, [k]: a };
    set({ keys });
    const r = await window.api.recKeys(keys);
    setKeyNote(r.ok ? '' : `These shortcuts could not be used (another program may own them): ${r.failed.map(acceleratorText).join(', ')}. Pick different keys.`);
  };

  const pickRegion = async () => {
    const r = await window.api.recPickRegion(display?.id ?? 0);
    if (r) set({ region: r, display: r.display });
  };

  const runTest = async () => { setTesting(true); setTest(null); setTest(await window.api.recTest()); setTesting(false); };

  return (
    <div className="page">
      <header className="page-head"><div><h1>Recording</h1><p className="muted">Record your screen, a window or an area. Saved to your recordings folder as MP4.</p></div></header>

      {info && !info.ffmpeg && <section className="card accent"><p>ffmpeg is not installed yet, and recording needs it. Open the System page to install it.</p></section>}
      {info?.ffmpeg && !info.ddagrab && <section className="card accent"><p>This ffmpeg has no fast screen reader, so recording is limited to 30 fps. Reinstall ffmpeg on the System page for the full version.</p></section>}

      {display?.hdr && <section className="card accent"><p><b>Windows HDR looks to be on for this screen.</b> Recordings come out dark and washed out while it is on. Turn it off before recording: Settings, System, Display, HDR (or press Win + Alt + B).</p></section>}

      <section className="card rec-control">
        <div className="rec-status">
          <span className={`rec-light ${state.phase}`} />
          <div>
            <div className="row-title">
              {state.phase === 'idle' ? 'Ready' : state.phase === 'countdown' ? `Starting in ${state.countdown}…` : state.phase === 'recording' ? 'Recording' : state.phase === 'paused' ? 'Paused' : 'Saving…'}
              {(state.phase === 'recording' || state.phase === 'paused') && <span className="rec-big-time"> {timerText(state.elapsedMs)}</span>}
            </div>
            <div className="muted small">Start {acceleratorText(rec.keys.start)} · Pause {acceleratorText(rec.keys.pause)} · Stop {acceleratorText(rec.keys.stop)} (work even when this window is hidden)</div>
          </div>
        </div>
        <div className="row-actions">
          {state.phase === 'idle' || state.phase === 'countdown'
            ? <button className="btn primary" disabled={!canStart && state.phase === 'idle'} onClick={() => (state.phase === 'idle' ? window.api.recStart() : window.api.recStop())}>{state.phase === 'idle' ? 'Start recording' : 'Cancel'}</button>
            : (<>
              <button className="btn" disabled={state.phase === 'finishing'} onClick={() => window.api.recPause()}>{state.phase === 'paused' ? 'Resume' : 'Pause'}</button>
              <button className="btn primary" disabled={state.phase === 'finishing'} onClick={() => window.api.recStop()}>Stop and save</button>
            </>)}
        </div>
        <p className="muted small note">Recording looks too dark? Turn off Windows HDR while recording (Win + Alt + B).</p>
        {state.warning && <p className="note warn">{state.warning}</p>}
        {state.droppedFrames > 0 && busy && <p className="muted small">Repeated frames so far: {state.droppedFrames}</p>}
        {state.message && <p className="note">{state.message}</p>}
        {state.lastFile && state.phase === 'idle' && (
          <p className="note good">Saved: <span className="mono small">{state.lastFile}</span> <button className="btn ghost" onClick={() => window.api.recOpenFolder()}>Open folder</button></p>
        )}
      </section>

      <section className="card">
        <div className="card-head"><h2>What to record</h2></div>
        <div className="seg rec-seg">{MODES.map(m => <button key={m.v} className={rec.mode === m.v ? 'on' : ''} onClick={() => set({ mode: m.v })}>{m.label}</button>)}</div>
        {(rec.mode === 'screen' || rec.mode === 'region') && info && (
          <div className="row sub">
            <div className="row-text"><div className="row-title">{rec.mode === 'screen' ? 'Screen' : 'Draw on screen'}</div><div className="muted small">{info.displays.length > 1 ? 'Pick which monitor.' : 'One monitor found.'}</div></div>
            <div className="row-actions">
              <select value={display?.id} onChange={e => set({ display: Number(e.target.value), region: rec.region && rec.region.display !== Number(e.target.value) ? null : rec.region })}>
                {info.displays.map(d => <option key={d.id} value={d.id}>{d.label} · {d.w}×{d.h} · {Math.round(d.hz)} Hz</option>)}
              </select>
              {rec.mode === 'region' && <button className="btn" onClick={pickRegion}>{rec.region ? 'Draw again' : 'Draw the area'}</button>}
            </div>
          </div>
        )}
        {rec.mode === 'region' && <p className="muted small">{rec.region ? `Area: ${rec.region.w} × ${rec.region.h} pixels.` : 'No area drawn yet.'}</p>}
        {rec.mode === 'window' && (
          <div className="row sub">
            <div className="row-text"><div className="row-title">Window</div><div className="muted small">The window's position when you press start is recorded. It does not follow the window if you move it.</div></div>
            <div className="row-actions">
              <select value={rec.windowTitle} onChange={e => set({ windowTitle: e.target.value })}>
                <option value="">Choose a window…</option>
                {wins.map(w => <option key={w.id} value={w.title}>{w.title.slice(0, 60)} · {w.w}×{w.h}</option>)}
                {rec.windowTitle && !win && <option value={rec.windowTitle}>{rec.windowTitle.slice(0, 60)} (not open)</option>}
              </select>
              <button className="btn" onClick={() => window.api.recWindows().then(setWins)}>Refresh</button>
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head"><h2>Quality</h2>{recommended && <button className="btn" onClick={() => set({ height: recommended.height, fps: recommended.fps, level: recommended.level })}>Use recommended</button>}</div>
        {recommended && display && (
          <p className="note">Recommended for your {display.w}×{display.h} · {Math.round(display.hz)} Hz screen: <b>{resolutionLabel(recommended.height)} at {recommended.fps} fps, {REC_LEVELS.find(l => l.v === recommended.level)?.label}</b>. {recommended.why}</p>
        )}
        <div className="opt-label">Resolution</div>
        <div className="chips">
          <button className={`chip-btn ${heightShown === REC_NATIVE ? 'active' : ''}`} title="Your screen's own size, with no scaling. Sharpest, and the lightest on your graphics card." onClick={() => set({ height: REC_NATIVE })}>Native{src.w ? ` ${src.w}×${src.h}` : ''}</button>
          {REC_HEIGHTS.map(h => {
            const ok = okH.includes(h);
            return <button key={h} className={`chip-btn ${heightShown === h ? 'active' : ''}`} disabled={!ok} title={ok ? '' : `Your screen is ${nativeH}p, higher would only stretch it`} onClick={() => set({ height: h })}>{h === 2160 ? '4K' : `${h}p`}</button>;
          })}
        </div>
        <div className="opt-label">Frames per second</div>
        <div className="chips">
          {REC_FPS.map(f => {
            const ok = okFps.includes(f);
            return <button key={f} className={`chip-btn ${fpsShown === f ? 'active' : ''}`} disabled={!ok} title={ok ? '' : `Your screen only refreshes ${Math.round(display?.hz ?? 60)} times a second`} onClick={() => set({ fps: f })}>{f}</button>;
          })}
        </div>
        <div className="opt-label">Quality</div>
        <div className="seg rec-seg">{REC_LEVELS.map(l => <button key={l.v} className={rec.level === l.v ? 'on' : ''} title={l.hint} onClick={() => set({ level: l.v })}>{l.label}</button>)}</div>
        {info?.hardwareEncoder && (<>
          <div className="opt-label">Video format</div>
          <div className="seg rec-seg">
            <button className={rec.codec === 'h264' ? 'on' : ''} title="Plays everywhere." onClick={() => set({ codec: 'h264' })}>H.264</button>
            <button className={rec.codec === 'h265' ? 'on' : ''} title="Sharper at the same file size." onClick={() => set({ codec: 'h265' })}>H.265</button>
          </div>
          <p className="note">{rec.codec === 'h265' ? 'H.265 looks as good as H.264 with about 30% smaller files. Some older players and editors need a free add-on from Windows to open it.' : 'H.264 plays everywhere. H.265 gives the same sharpness in smaller files.'}</p>
        </>)}
        <div className="opt-label">Brightness boost</div>
        <div className="seg rec-seg">{REC_BRIGHT.map(b => <button key={b.v} className={rec.brightness === b.v ? 'on' : ''} title={b.hint} onClick={() => set({ brightness: b.v })}>{b.label}</button>)}</div>
        <p className="note">{REC_BRIGHT.find(b => b.v === rec.brightness)?.hint} Above 60 fps the boost is applied when you stop, so saving takes longer and some sharpness is lost. Off or Low keeps it sharpest.</p>
        <div className="estimate">
          <div><b>{size.w}×{size.h}</b> at {fpsShown} fps · about {est.mbps} Mbit/s</div>
          <div>{sizeText(est)}</div>
          {info && <div className="muted small">{formatBytes(info.freeBytes)} free where recordings are saved, room for about {left > 600 ? `${Math.floor(left / 60)} hours` : `${left} minutes`}.</div>}
        </div>
        {info && !info.hardwareEncoder && info.ffmpeg && <p className="note warn">No graphics-card video encoder was found. Recording would use your processor and could slow a game down, so it is limited to 1080p and 60 fps.</p>}
        <div className="row sub">
          <div className="row-text"><div className="row-title">5-second test</div><div className="muted small">Records 5 seconds with these settings (no sound), checks for repeated frames, then deletes it. Open your game first for a real result.</div></div>
          <div className="row-actions"><button className="btn" disabled={testing || busy || !info?.ffmpeg} onClick={runTest}>{testing ? 'Testing…' : 'Run test'}</button></div>
        </div>
        {test && <p className={`note ${test.ok ? 'good' : 'warn'}`}>{test.message}</p>}
      </section>

      <section className="card">
        <div className="card-head"><h2>Sound</h2></div>
        <div className="radios">
          {AUDIO.map(a => (
            <label key={a.v} className={`radio ${rec.audio === a.v ? 'on' : ''}`}>
              <input type="radio" name="recaudio" checked={rec.audio === a.v} onChange={() => set({ audio: a.v })} />
              <span><b>{a.label}</b><span className="muted small"> {a.help}</span></span>
            </label>
          ))}
        </div>
        {(rec.audio === 'system' || rec.audio === 'both') && (
          <div className="row"><div className="row-text"><div className="row-title">Computer sound volume</div><div className="muted small">Records whatever plays on your Windows default speakers or headphones.</div></div>
            <div className="row-actions"><input type="range" min={0} max={1.5} step={0.05} value={rec.systemGain} onChange={e => set({ systemGain: Number(e.target.value) })} /><span className="small mono">{Math.round(rec.systemGain * 100)}%</span></div></div>
        )}
        {needsMic && (
          <>
            <div className="row"><div className="row-text"><div className="row-title">Microphone</div></div>
              <div className="row-actions"><select value={rec.micId} onChange={e => set({ micId: e.target.value })}><option value="">Default microphone</option>{mics.filter(m => m.deviceId !== 'default').map(m => <option key={m.deviceId} value={m.deviceId}>{m.label || 'Microphone'}</option>)}</select></div></div>
            <div className="row"><div className="row-text"><div className="row-title">Microphone volume</div><MicMeter micId={rec.micId} on={needsMic && !busy} /></div>
              <div className="row-actions"><input type="range" min={0} max={1.5} step={0.05} value={rec.micGain} onChange={e => set({ micGain: Number(e.target.value) })} /><span className="small mono">{Math.round(rec.micGain * 100)}%</span></div></div>
          </>
        )}
        {rec.audio !== 'none' && (
          <div className="row"><div className="row-text"><div className="row-title">Sound timing</div><div className="muted small">If the sound is early or late against the picture, nudge it. Positive delays the sound.</div></div>
            <div className="row-actions"><input type="number" min={-500} max={500} step={10} value={rec.syncMs} onChange={e => set({ syncMs: Number(e.target.value) })} /><span className="small">ms</span></div></div>
        )}
      </section>

      <section className="card">
        <div className="card-head"><h2>Shortcut keys</h2></div>
        <p className="muted small">Click a box, then press the key you want: one key on its own, or with Ctrl, Alt or Shift. They work from inside a game too.</p>
        <KeyField label="Start recording" value={rec.keys.start} onChange={a => setKey('start', a)} />
        <KeyField label="Pause / resume" value={rec.keys.pause} onChange={a => setKey('pause', a)} />
        <KeyField label="Stop and save" value={rec.keys.stop} onChange={a => setKey('stop', a)} />
        {Object.values(rec.keys).some(isTypingKey) && <p className="note warn">A single letter, number or space key stops working for typing in every program while this app is open. Function keys (F8, F9…), Pause or a combination such as Ctrl + R avoid that.</p>}
        {keyNote && <p className="note warn">{keyNote}</p>}
      </section>

      <section className="card">
        <div className="card-head"><h2>Saving and extras</h2></div>
        <div className="row">
          <div className="row-text"><div className="row-title">Recordings folder</div><div className="muted small">Files are named like Recording3_12-12-2026_14h05_1440p_240fps.mp4 (number, date, time, size, frame rate)</div><div className="mono small path">{rec.dir}</div></div>
          <div className="row-actions">
            <button className="btn" onClick={async () => { const d = await window.api.pickFolder('Choose the recordings folder', rec.dir); if (d) { set({ dir: d }); setTimeout(refresh, 300); } }}>Change…</button>
            <button className="btn ghost" onClick={() => window.api.recOpenFolder()}>Open</button>
          </div>
        </div>
        {([
          ['cursor', 'Show the mouse pointer', 'Draw the pointer in the video.'],
          ['minimize', 'Minimise this app while recording', 'It comes back when you stop.'],
          ['addToMedia', 'Also add the finished recording to my Media list', 'Off by default: files are only saved to the folder.'],
        ] as const).map(([k, t, h]) => (
          <div className="row" key={k}><div className="row-text"><div className="row-title">{t}</div><div className="muted small">{h}</div></div>
            <button role="switch" aria-checked={rec[k]} className={`switch ${rec[k] ? 'on' : ''}`} onClick={() => set({ [k]: !rec[k] } as Partial<RecordingSettings>)}><span className="knob" /></button></div>
        ))}
        <div className="row"><div className="row-text"><div className="row-title">Countdown</div><div className="muted small">Seconds shown before recording begins (0 to skip). The countdown and red dot are not in the video.</div></div>
          <div className="row-actions"><select value={rec.countdown} onChange={e => set({ countdown: Number(e.target.value) })}>{[0, 1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n}</option>)}</select></div></div>
        {info && info.displays.length > 1 && (
          <div className="row"><div className="row-text"><div className="row-title">Wrong monitor recorded?</div><div className="muted small">With several monitors, Windows can number them differently. If the wrong one is recorded, change this and use the 5-second test.</div></div>
            <div className="row-actions"><select value={rec.outputShift} onChange={e => set({ outputShift: Number(e.target.value) })}>{info.displays.map((_, i) => <option key={i} value={i}>Option {i + 1}</option>)}</select></div></div>
        )}
      </section>
    </div>
  );
}
