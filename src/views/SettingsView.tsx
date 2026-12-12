import { useEffect, useState } from 'react';
import type { CacheInfo, EncoderId, FfmpegStatus, ProxyHeight, Settings, SystemScan } from '../../shared/types';
import { ENCODER_LABELS, formatBytes } from '../format';

interface Props {
  settings: Settings;
  scan: SystemScan | null;
  ffmpeg: FfmpegStatus | null;
  onSave: (patch: Partial<Settings>) => void;
  onInstall: () => void;
}

function FolderRow(props: { label: string; help: string; value: string; onBrowse: () => void }) {
  return (
    <div className="row">
      <div className="row-text">
        <div className="row-title">{props.label}</div>
        <div className="muted small">{props.help}</div>
        <div className="mono small path">{props.value}</div>
      </div>
      <div className="row-actions">
        <button className="btn" onClick={props.onBrowse}>Change…</button>
        <button className="btn ghost" onClick={() => window.api.openPath(props.value)}>Open</button>
      </div>
    </div>
  );
}

function Toggle(props: { label: string; help: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="row">
      <div className="row-text">
        <div className="row-title">{props.label}</div>
        <div className="muted small">{props.help}</div>
      </div>
      <button
        role="switch"
        aria-checked={props.checked}
        className={`switch ${props.checked ? 'on' : ''}`}
        onClick={() => props.onChange(!props.checked)}
      >
        <span className="knob" />
      </button>
    </div>
  );
}

export default function SettingsView({ settings, scan, ffmpeg, onSave, onInstall }: Props) {
  const [cache, setCache] = useState<CacheInfo | null>(null);
  const [clearing, setClearing] = useState(false);

  useEffect(() => { window.api.cacheInfo().then(setCache); }, [settings.cacheDir]);

  const pickFolder = async (key: 'cacheDir' | 'soundsDir' | 'projectsDir' | 'exportDir', title: string) => {
    const dir = await window.api.pickFolder(title, settings[key]);
    if (dir) onSave({ [key]: dir });
  };

  const available = (scan?.probes ?? []).filter(p => p.available).map(p => p.id);
  const overrideOptions: EncoderId[] = settings.encoderOverride !== 'auto' && !available.includes(settings.encoderOverride)
    ? [settings.encoderOverride, ...available] : available;

  const overLimit = cache ? cache.bytes > settings.cacheLimitGB * 1024 ** 3 : false;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="muted">Changes save automatically.</p>
        </div>
      </header>

      <section className="card">
        <div className="card-head"><h2>Folders</h2></div>
        <FolderRow
          label="Cache folder"
          help="Proxies, thumbnails, waveforms and preview renders. Put this on a fast drive with plenty of space."
          value={settings.cacheDir}
          onBrowse={() => pickFolder('cacheDir', 'Choose the cache folder')}
        />
        <div className="row sub">
          <div className="row-text">
            <div className="muted small">
              Currently using <strong>{cache ? formatBytes(cache.bytes) : '…'}</strong>
              {overLimit && <span className="error"> (over your limit)</span>}
            </div>
          </div>
          <div className="row-actions">
            <label className="inline">
              Limit
              <input
                type="number" min={5} max={5000} value={settings.cacheLimitGB}
                onChange={e => onSave({ cacheLimitGB: Math.max(5, Number(e.target.value) || 50) })}
              />
              GB
            </label>
            <button
              className="btn"
              disabled={clearing}
              onClick={async () => {
                if (!confirm('Delete all cached proxies, thumbnails and previews? Your original videos are never touched.')) return;
                setClearing(true);
                setCache(await window.api.clearCache());
                setClearing(false);
              }}
            >
              {clearing ? 'Clearing…' : 'Clear cache'}
            </button>
          </div>
        </div>
        <FolderRow
          label="Sounds folder"
          help="Music and sound effects shown in the Audio tab."
          value={settings.soundsDir}
          onBrowse={() => pickFolder('soundsDir', 'Choose the sounds folder')}
        />
        <FolderRow
          label="Exports folder"
          help="Where finished videos are saved by default."
          value={settings.exportDir}
          onBrowse={() => pickFolder('exportDir', 'Choose the exports folder')}
        />
        <FolderRow
          label="Projects folder"
          help="Where project files are saved."
          value={settings.projectsDir}
          onBrowse={() => pickFolder('projectsDir', 'Choose the projects folder')}
        />
      </section>

      <section className="card">
        <div className="card-head"><h2>Features</h2></div>
        <Toggle
          label="Text to speech"
          help="Speak your captions as a voice-over with natural-sounding voices. Downloads a voice model the first time you use it, then works offline."
          checked={settings.ttsEnabled}
          onChange={v => onSave({ ttsEnabled: v })}
        />
        {settings.ttsEnabled && (
          <div className="row sub">
            <div className="row-text"><div className="muted small">Voice quality: Standard is about 90 MB and sounds very good. High is about 330 MB with a little more detail.</div></div>
            <div className="row-actions">
              <select value={settings.ttsQuality} onChange={e => onSave({ ttsQuality: e.target.value as Settings['ttsQuality'] })}>
                <option value="standard">Standard</option><option value="high">High</option>
              </select>
            </div>
          </div>
        )}
        <Toggle
          label="Auto captions"
          help="Generate subtitles from speech in your video, English only. Downloads a speech model the first time you use it, then works offline."
          checked={settings.captionsEnabled}
          onChange={v => onSave({ captionsEnabled: v })}
        />
        {settings.captionsEnabled && (
          <div className="row sub">
            <div className="row-text"><div className="muted small">Speech model: bigger is more accurate but slower. Tiny is about 75 MB, Base 150 MB, Small 490 MB.</div></div>
            <div className="row-actions">
              <select value={settings.whisperModel} onChange={e => onSave({ whisperModel: e.target.value as Settings['whisperModel'] })}>
                <option value="tiny.en">Tiny (fastest)</option><option value="base.en">Base (recommended)</option><option value="small.en">Small (most accurate)</option>
              </select>
            </div>
          </div>
        )}
        <Toggle
          label="Create proxies automatically"
          help="When you import a 4K, 1440p, high frame rate, HEVC or phone clip, build a smooth editing copy in the background."
          checked={settings.autoProxy}
          onChange={v => onSave({ autoProxy: v })}
        />
        <Toggle
          label="Slow motion for high frame rate clips"
          help="Lets you play 120, 240 and 360 fps footage in slow motion. When off, these clips play at normal speed."
          checked={settings.slowMoEnabled}
          onChange={v => onSave({ slowMoEnabled: v })}
        />
      </section>

      <section className="card">
        <div className="card-head"><h2>Performance</h2></div>
        <div className="row">
          <div className="row-text">
            <div className="row-title">Export encoder</div>
            <div className="muted small">
              Automatic picks the best one your GPU supports. {available.length === 0 && 'Run a scan on the System page to list encoders.'}
            </div>
          </div>
          <select
            value={settings.encoderOverride}
            onChange={e => onSave({ encoderOverride: e.target.value as Settings['encoderOverride'] })}
          >
            <option value="auto">Automatic</option>
            {overrideOptions.map(id => <option key={id} value={id}>{ENCODER_LABELS[id]}</option>)}
          </select>
        </div>
        <div className="row">
          <div className="row-text">
            <div className="row-title">Proxy size</div>
            <div className="muted small">Lower is smoother on slower machines. Exports always use the original footage.</div>
          </div>
          <select
            value={String(settings.proxyOverride)}
            onChange={e => onSave({ proxyOverride: e.target.value === 'auto' ? 'auto' : (Number(e.target.value) as ProxyHeight) })}
          >
            <option value="auto">Automatic</option>
            <option value="480">480p</option>
            <option value="540">540p</option>
            <option value="720">720p</option>
            <option value="1080">1080p</option>
          </select>
        </div>
        <div className="row">
          <div className="row-text">
            <div className="row-title">Custom FFmpeg</div>
            <div className="muted small">
              {ffmpeg?.source === 'custom' ? 'Using your own ffmpeg.exe.' : 'Optional. Leave empty to use the downloaded build.'}
            </div>
            {settings.ffmpegPath && <div className="mono small path">{settings.ffmpegPath}</div>}
          </div>
          <div className="row-actions">
            <button
              className="btn"
              onClick={async () => {
                const f = await window.api.pickFile('Choose ffmpeg.exe', 'ffmpeg', ['exe']);
                if (f) { onSave({ ffmpegPath: f }); }
              }}
            >Choose…</button>
            {settings.ffmpegPath && <button className="btn ghost" onClick={() => onSave({ ffmpegPath: '' })}>Reset</button>}
            {!ffmpeg?.installed && <button className="btn primary" onClick={onInstall}>Download FFmpeg</button>}
          </div>
        </div>
      </section>
    </div>
  );
}
