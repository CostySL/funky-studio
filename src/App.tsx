import { useCallback, useEffect, useState } from 'react';
import type { FfmpegStatus, InstallProgress, MediaItem, Settings, SystemScan } from '../shared/types';
import pkg from '../package.json';
import EditorView from './views/EditorView';
import MediaView from './views/MediaView';
import SettingsView from './views/SettingsView';
import SystemView from './views/SystemView';
import ThemesView from './views/ThemesView';
import AboutView from './views/AboutView';
import RecordingView from './views/RecordingView';
import { applyTheme } from './theme';
import { installRecordingAudio } from './recordingAudio';

type View = 'editor' | 'media' | 'system' | 'settings' | 'recording' | 'themes' | 'about';

export default function App() {
  const [view, setView] = useState<View>('editor');
  const [settings, setSettings] = useState<Settings | null>(null);
  const [scan, setScan] = useState<SystemScan | null>(null);
  const [scanning, setScanning] = useState(false);
  const [ffmpeg, setFfmpeg] = useState<FfmpegStatus | null>(null);
  const [progress, setProgress] = useState<InstallProgress | null>(null);
  const [installing, setInstalling] = useState(false);
  const [media, setMedia] = useState<MediaItem[]>([]);

  const runScan = useCallback(async () => {
    setScanning(true);
    try { setScan(await window.api.scanSystem()); } finally { setScanning(false); }
  }, []);

  useEffect(() => {
    (async () => {
      setSettings(await window.api.getSettings());
      const status = await window.api.ffmpegStatus();
      setFfmpeg(status);
      const cached = await window.api.cachedScan();
      if (cached) setScan(cached);
      if (!cached || (status.installed && !cached.probes)) runScan();
    })();
    window.api.mediaList().then(setMedia);
    const offProgress = window.api.onFfmpegProgress(setProgress);
    const offChanged = window.api.onMediaChanged(item =>
      setMedia(list => list.some(m => m.id === item.id)
        ? list.map(m => (m.id === item.id ? item : m))
        : [item, ...list]));
    const offRemoved = window.api.onMediaRemoved(id => setMedia(list => list.filter(m => m.id !== id)));
    return () => { offProgress(); offChanged(); offRemoved(); };
  }, [runScan]);

  useEffect(() => { installRecordingAudio(); }, []);   // lets the recorder ask this window to capture sound

  useEffect(() => { if (settings) applyTheme(settings.theme); }, [settings?.theme]);  // eslint-disable-line react-hooks/exhaustive-deps

  const install = async () => {
    setInstalling(true);
    setProgress(null);
    const status = await window.api.installFfmpeg();
    setFfmpeg(status);
    setInstalling(false);
    if (status.installed) runScan();
  };

  const save = async (patch: Partial<Settings>) => setSettings(await window.api.updateSettings(patch));

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden>F</span>
          <span className="brand-name">MrFreeman's<br />Funky Studio</span>
        </div>
        <nav>
          <button className={`nav-item ${view === 'editor' ? 'active' : ''}`} onClick={() => setView('editor')}>
            Editor
          </button>
          <button className={`nav-item ${view === 'media' ? 'active' : ''}`} onClick={() => setView('media')}>
            Media
            {media.filter(m => !m.internal).length > 0 && <span className="tag">{media.filter(m => !m.internal).length}</span>}
          </button>
          <button className={`nav-item ${view === 'system' ? 'active' : ''}`} onClick={() => setView('system')}>
            System
            {ffmpeg && !ffmpeg.installed && <span className="dot warn" title="FFmpeg not installed" />}
          </button>
          <button className={`nav-item ${view === 'settings' ? 'active' : ''}`} onClick={() => setView('settings')}>
            Settings
          </button>
          <button className={`nav-item ${view === 'recording' ? 'active' : ''}`} onClick={() => setView('recording')}>
            Recording
          </button>
          <button className={`nav-item ${view === 'themes' ? 'active' : ''}`} onClick={() => setView('themes')}>
            Themes
          </button>
          <button className={`nav-item ${view === 'about' ? 'active' : ''}`} onClick={() => setView('about')}>
            About
          </button>
        </nav>
        <div className="sidebar-foot">v{pkg.version}</div>
      </aside>

      <main className={`content ${view === 'editor' ? 'flush' : ''}`}>
        {/* The editor stays mounted so undo history and playback survive tab switches */}
        <div className="editor-host" style={{ display: view === 'editor' ? 'block' : 'none' }}>
          {settings && <EditorView media={media} active={view === 'editor'} ffmpegReady={!!ffmpeg?.installed} settings={settings} onSettings={save} />}
        </div>
        {!settings ? (
          <p className="muted">Loading…</p>
        ) : view === 'editor' ? null : view === 'media' ? (
          <MediaView items={media.filter(m => !m.internal)} ffmpegReady={!!ffmpeg?.installed} goSystem={() => setView('system')} />
        ) : view === 'recording' ? (
          <RecordingView settings={settings} onSave={save} />
        ) : view === 'themes' ? (
          <ThemesView settings={settings} onSave={save} />
        ) : view === 'about' ? (
          <AboutView />
        ) : view === 'system' ? (
          <SystemView
            settings={settings}
            scan={scan}
            scanning={scanning}
            ffmpeg={ffmpeg}
            progress={progress}
            installing={installing}
            onInstall={install}
            onRescan={runScan}
          />
        ) : (
          <SettingsView settings={settings} scan={scan} ffmpeg={ffmpeg} onSave={save} onInstall={install} />
        )}
      </main>
    </div>
  );
}
