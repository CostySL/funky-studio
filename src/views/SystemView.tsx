import { useMemo } from 'react';
import type { FfmpegStatus, InstallProgress, Settings, SystemScan } from '../../shared/types';
import { activeEncoder, activeProxyHeight, recommend } from '../../shared/recommend';
import { ENCODER_LABELS, formatBytes } from '../format';

interface Props {
  settings: Settings;
  scan: SystemScan | null;
  scanning: boolean;
  ffmpeg: FfmpegStatus | null;
  progress: InstallProgress | null;
  installing: boolean;
  onInstall: () => void;
  onRescan: () => void;
}

export default function SystemView({ settings, scan, scanning, ffmpeg, progress, installing, onInstall, onRescan }: Props) {
  const rec = useMemo(() => (scan ? recommend(scan.hardware, scan.probes) : null), [scan]);
  const pct = progress && progress.total > 0 ? Math.round((progress.received / progress.total) * 100) : null;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>System</h1>
          <p className="muted">What this workstation can do, and how the editor will use it.</p>
        </div>
        <button className="btn" onClick={onRescan} disabled={scanning || installing}>
          {scanning ? 'Scanning…' : 'Rescan'}
        </button>
      </header>

      {/* FFmpeg */}
      <section className="card">
        <div className="card-head">
          <h2>FFmpeg</h2>
          {ffmpeg?.installed
            ? <span className="pill good">Ready</span>
            : <span className="pill warn">Not installed</span>}
        </div>

        {ffmpeg?.installed ? (
          <p className="muted">
            Version <span className="mono">{ffmpeg.version}</span> ({ffmpeg.source === 'custom' ? 'custom path' : 'downloaded by the app'})
            <br /><span className="mono small">{ffmpeg.path}</span>
          </p>
        ) : (
          <>
            <p className="muted">
              The editor needs FFmpeg for importing, proxies and exporting. It is a one-time download of roughly 200 MB.
            </p>
            {ffmpeg?.error && <p className="error">{ffmpeg.error}</p>}
            <button className="btn primary" onClick={onInstall} disabled={installing}>
              {installing ? 'Installing…' : 'Download and install FFmpeg'}
            </button>
          </>
        )}

        {installing && (
          <div className="progress-wrap">
            <div className="bar"><div className="bar-fill" style={{ width: `${pct ?? 100}%` }} /></div>
            <p className="small muted">
              {progress?.phase === 'download' && pct !== null
                ? `Downloading… ${pct}% (${formatBytes(progress.received)} of ${formatBytes(progress.total)})`
                : progress?.message ?? 'Starting…'}
            </p>
          </div>
        )}
        {progress?.phase === 'error' && !installing && <p className="error">{progress.message}</p>}
      </section>

      {/* Hardware */}
      <section className="card">
        <div className="card-head"><h2>Hardware</h2></div>
        {!scan ? (
          <p className="muted">{scanning ? 'Detecting hardware…' : 'No scan yet.'}</p>
        ) : (
          <dl className="facts">
            <dt>Processor</dt>
            <dd>{scan.hardware.cpuModel} <span className="muted">· {scan.hardware.cpuThreads} threads</span></dd>
            <dt>Memory</dt>
            <dd>{scan.hardware.ramGB} GB</dd>
            <dt>Graphics</dt>
            <dd>
              {scan.hardware.gpus.length === 0 && <span className="muted">No GPU detected</span>}
              {scan.hardware.gpus.map(g => (
                <div key={g.name}>
                  {g.name}
                  <span className="muted">
                    {g.vramGB ? ` · ${g.vramGB} GB VRAM` : ''} · driver <span className="mono">{g.driverVersion || 'unknown'}</span>
                  </span>
                </div>
              ))}
            </dd>
            <dt>Windows</dt>
            <dd>{scan.hardware.os}</dd>
          </dl>
        )}
      </section>

      {/* Encoders */}
      <section className="card">
        <div className="card-head"><h2>Encoders</h2></div>
        {!scan?.probes ? (
          <p className="muted">Install FFmpeg to test which encoders your GPU supports.</p>
        ) : (
          <>
            <p className="muted small">Each encoder is tested with a real encode, so a green tick means it works with your current driver.</p>
            <ul className="encoders">
              {scan.probes.map(p => (
                <li key={p.id} className={p.available ? 'on' : 'off'}>
                  <span className={`dot ${p.available ? 'good' : 'bad'}`} />
                  {ENCODER_LABELS[p.id]}
                  <span className="muted small">{p.available ? 'works' : 'not available'}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {/* Recommendation */}
      {rec && (
        <section className="card accent">
          <div className="card-head">
            <h2>What the editor will use</h2>
            <span className="pill">{rec.tier === 'high' ? 'High performance' : rec.tier === 'mid' ? 'Balanced' : 'Light'} tier</span>
          </div>
          <dl className="facts">
            <dt>Export encoder</dt>
            <dd>
              {ENCODER_LABELS[activeEncoder(settings, rec)]}
              <span className="muted"> · {settings.encoderOverride === 'auto' ? 'automatic' : 'manual override'}</span>
            </dd>
            <dt>HEVC / AV1</dt>
            <dd>{ENCODER_LABELS[rec.hevc]} / {rec.av1 ? ENCODER_LABELS[rec.av1] : 'not available'}</dd>
            <dt>Proxy size</dt>
            <dd>{activeProxyHeight(settings, rec)}p
              <span className="muted"> · used for 4K, 1440p and 60+ fps footage while editing</span></dd>
            <dt>Preview quality</dt>
            <dd style={{ textTransform: 'capitalize' }}>{rec.previewScale}</dd>
            <dt>Parallel proxy jobs</dt>
            <dd>{rec.proxyJobs}</dd>
          </dl>
          {rec.notes.length > 0 && (
            <ul className="notes">{rec.notes.map(n => <li key={n}>{n}</li>)}</ul>
          )}
        </section>
      )}
    </div>
  );
}
