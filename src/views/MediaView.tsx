import { useEffect, useMemo, useState } from 'react';
import type { ImportResult, MediaItem } from '../../shared/types';
import { IMAGE_EXT, AUDIO_EXT, VIDEO_EXT } from '../../shared/media';
import Waveform from '../components/Waveform';
import { fpsLabel, formatBytes, formatDuration } from '../format';

interface Props {
  items: MediaItem[];
  ffmpegReady: boolean;
  goSystem: () => void;
}

const thumbUrl = (i: MediaItem) => `vidmedia://cache/${i.id}/thumb.jpg?v=${i.thumb.version}`;
const proxyUrl = (i: MediaItem) => `vidmedia://cache/${i.id}/proxy.mp4?v=${i.proxy.version}`;
const sourceUrl = (i: MediaItem) => `vidmedia://source/${i.id}`;

function proxyChip(i: MediaItem): { text: string; cls: string } | null {
  if (i.kind !== 'video') return null;
  const p = i.proxy;
  if (p.status === 'working') return { text: `Proxy ${Math.round(p.progress * 100)}%`, cls: 'warn' };
  if (p.status === 'queued') return { text: 'Proxy queued', cls: 'warn' };
  if (p.status === 'ready') return { text: 'Proxy ready', cls: 'good' };
  if (p.status === 'error') return { text: 'Proxy failed', cls: 'bad' };
  if (i.needsProxy) return { text: 'Needs proxy', cls: 'warn' };
  return { text: 'Plays directly', cls: '' };
}

export default function MediaView({ items, ffmpegReady, goSystem }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'video' | 'audio' | 'image'>('all');
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);

  const shown = useMemo(() => items.filter(i => filter === 'all' || i.kind === filter), [items, filter]);
  const selected = items.find(i => i.id === selectedId) ?? null;

  useEffect(() => { if (selectedId && !items.some(i => i.id === selectedId)) setSelectedId(null); }, [items, selectedId]);

  const handleResult = (r: ImportResult) => setResult(r.skipped.length ? r : null);

  const doImport = async () => {
    setBusy(true);
    try { handleResult(await window.api.mediaPickAndImport()); } finally { setBusy(false); }
  };

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const paths = Array.from(e.dataTransfer.files).map(f => window.api.pathForFile(f)).filter(Boolean);
    if (!paths.length) return;
    setBusy(true);
    try { handleResult(await window.api.mediaImport(paths)); } finally { setBusy(false); }
  };

  return (
    <div
      className={`page wide media-page ${dragging ? 'dragging' : ''}`}
      onDragOver={e => { e.preventDefault(); setDragging(true); }}
      onDragLeave={e => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={onDrop}
    >
      <header className="page-head">
        <div>
          <h1>Media</h1>
          <p className="muted">Files stay where they are on disk. The app only keeps a reference and builds previews.</p>
        </div>
        <button className="btn primary" onClick={doImport} disabled={busy || !ffmpegReady}>
          {busy ? 'Importing…' : 'Import files…'}
        </button>
      </header>

      {!ffmpegReady && (
        <div className="banner warn">
          FFmpeg is needed to read video files. <button className="link" onClick={goSystem}>Install it on the System page</button>
        </div>
      )}

      {result && (
        <div className="banner">
          <div>
            {result.added > 0 ? `${result.added} added. ` : ''}Skipped {result.skipped.length}:
            <ul>{result.skipped.map((s, k) => <li key={k}><span className="mono">{s.name}</span> <span className="muted">— {s.reason}</span></li>)}</ul>
          </div>
          <button className="link" onClick={() => setResult(null)}>Dismiss</button>
        </div>
      )}

      <div className="media-layout">
        <div className="media-main">
          <div className="filters">
            {(['all', 'video', 'audio', 'image'] as const).map(f => (
              <button key={f} className={`chip-btn ${filter === f ? 'active' : ''}`} onClick={() => setFilter(f)}>
                {f === 'all' ? 'All' : f === 'video' ? 'Video' : f === 'audio' ? 'Audio' : 'Images'}
                <span className="muted"> {f === 'all' ? items.length : items.filter(i => i.kind === f).length}</span>
              </button>
            ))}
          </div>

          {shown.length === 0 ? (
            <div className="empty">
              <p><strong>Drop files here</strong> or use Import files.</p>
              <p className="muted small">Video: {VIDEO_EXT.join(', ')}<br />Audio: {AUDIO_EXT.join(', ')}<br />Images: {IMAGE_EXT.join(', ')}</p>
            </div>
          ) : (
            <div className="grid">
              {shown.map(i => {
                const chip = proxyChip(i);
                return (
                  <button key={i.id} className={`mcard ${selectedId === i.id ? 'sel' : ''} ${i.missing ? 'gone' : ''}`} onClick={() => setSelectedId(i.id)}>
                    <div className="thumb">
                      {i.thumb.status === 'ready'
                        ? <img src={thumbUrl(i)} alt="" draggable={false} />
                        : <span className="thumb-ph">{i.kind === 'audio' ? 'Audio' : i.thumb.status === 'error' ? 'No preview' : '…'}</span>}
                      {i.kind !== 'image' && <span className="badge dur">{formatDuration(i.durationSec)}</span>}
                      {i.kind === 'video' && i.fps > 60.5 && <span className="badge fps">{Math.round(i.fps)} fps</span>}
                    </div>
                    <div className="mname" title={i.name}>{i.name}</div>
                    <div className="mmeta muted small">
                      {i.kind === 'audio'
                        ? `${i.audioCodec?.toUpperCase() ?? 'audio'} · ${formatBytes(i.sizeBytes)}`
                        : `${i.width}×${i.height}${i.kind === 'video' ? ` · ${fpsLabel(i.fps)}` : ''} · ${formatBytes(i.sizeBytes)}`}
                    </div>
                    {i.missing
                      ? <span className="chip bad">File missing</span>
                      : chip && <span className={`chip ${chip.cls}`}>{chip.text}</span>}
                    {i.proxy.status === 'working' && (
                      <div className="bar thin"><div className="bar-fill" style={{ width: `${i.proxy.progress * 100}%` }} /></div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <aside className="detail">
          {selected ? <Detail item={selected} onResult={handleResult} /> : <p className="muted">Select a clip to see its details and play it.</p>}
        </aside>
      </div>
      {dragging && <div className="drop-veil">Drop to import</div>}
    </div>
  );
}

function Detail({ item: i, onResult }: { item: MediaItem; onResult: (r: ImportResult) => void }) {
  const [useProxy, setUseProxy] = useState(true);
  const proxyReady = i.proxy.status === 'ready';
  const src = i.missing ? null : useProxy && proxyReady ? proxyUrl(i) : sourceUrl(i);

  useEffect(() => { setUseProxy(true); }, [i.id]);

  const relink = async () => {
    const exts = i.kind === 'video' ? VIDEO_EXT : i.kind === 'audio' ? AUDIO_EXT : IMAGE_EXT;
    const f = await window.api.pickFile(`Locate ${i.name}`, 'Media', exts);
    if (f) onResult(await window.api.mediaRelink(i.id, f));
  };

  return (
    <div className="detail-inner">
      <h3 title={i.name}>{i.name}</h3>

      <div className="player">
        {i.missing && <div className="empty small"><p>The original file can't be found.</p><button className="btn" onClick={relink}>Relink…</button></div>}
        {src && i.kind === 'video' && <video key={src} src={src} controls preload="metadata" />}
        {src && i.kind === 'audio' && <audio key={src} src={src} controls preload="metadata" />}
        {src && i.kind === 'image' && <img src={src} alt="" />}
      </div>

      {i.kind === 'video' && !i.missing && (
        <div className="seg">
          <button className={useProxy ? 'on' : ''} disabled={!proxyReady} onClick={() => setUseProxy(true)}>Proxy</button>
          <button className={!useProxy || !proxyReady ? 'on' : ''} onClick={() => setUseProxy(false)}>Original</button>
        </div>
      )}

      {i.hasAudio && !i.missing && (
        <div className="wave-wrap"><Waveform id={i.id} version={i.waveform.version} /></div>
      )}

      <dl className="facts compact">
        <dt>Duration</dt><dd>{i.kind === 'image' ? '—' : formatDuration(i.durationSec)}</dd>
        {i.kind !== 'audio' && <><dt>Size</dt><dd>{i.width}×{i.height}{i.rotation ? ` (rotated ${i.rotation}°)` : ''}</dd></>}
        {i.kind === 'video' && <>
          <dt>Frame rate</dt><dd>{fpsLabel(i.fps)}{i.vfr && <span className="muted"> · variable</span>}</dd>
          <dt>Video</dt><dd>{i.videoCodec?.toUpperCase()} · {i.bitDepth}-bit{i.hdr ? ' · HDR' : ''}</dd>
        </>}
        {i.hasAudio && <><dt>Audio</dt><dd>{i.audioCodec?.toUpperCase()} · {i.audioChannels === 1 ? 'mono' : i.audioChannels === 2 ? 'stereo' : `${i.audioChannels} ch`} · {Math.round(i.sampleRate / 100) / 10} kHz</dd></>}
        <dt>File</dt><dd className="mono small path">{i.path}</dd>
        {i.kind === 'video' && <><dt>Proxy</dt><dd>
          {i.needsProxy ? `Recommended: ${i.proxyReasons.join(', ')}` : 'Not needed, plays smoothly as is'}
          {i.proxy.status === 'error' && <div className="error small">{i.proxy.error}</div>}
        </dd></>}
      </dl>

      <div className="detail-actions">
        {i.kind === 'video' && !i.missing && (
          <button className="btn" disabled={i.proxy.status === 'working' || i.proxy.status === 'queued'} onClick={() => window.api.mediaMakeProxy(i.id)}>
            {proxyReady ? 'Rebuild proxy' : 'Create proxy'}
          </button>
        )}
        {!i.missing && <button className="btn ghost" onClick={() => window.api.showInFolder(i.path)}>Show in folder</button>}
        {i.missing && <button className="btn" onClick={relink}>Relink…</button>}
        <button className="btn ghost danger" onClick={() => { if (confirm('Remove from the library? The original file is not deleted.')) window.api.mediaRemove(i.id); }}>Remove</button>
      </div>
    </div>
  );
}
