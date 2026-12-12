import type { MediaItem } from '../../shared/types';
import { formatDuration } from '../format';
import { MEDIA_MIME } from './Timeline';

interface Props {
  items: MediaItem[];
  onAdd: (item: MediaItem) => void;
  onImport: () => void;
  onRemove: (item: MediaItem) => void;
  ffmpegReady: boolean;
}

export default function MediaBin({ items, onAdd, onImport, onRemove, ffmpegReady }: Props) {
  return (
    <aside className="bin">
      <div className="bin-head">
        <h2>Media</h2>
        <button className="btn small-btn" onClick={onImport} disabled={!ffmpegReady}>Import…</button>
      </div>
      <div className="bin-list">
        {items.length === 0 && <p className="muted small pad">Import video or images, then drag them onto the timeline or double-click to add.</p>}
        {items.map(i => {
          const usable = !i.missing;
          return (
            <div
              key={i.id}
              className={`bin-item ${usable ? '' : 'off'}`}
              draggable={usable}
              onDragStart={e => { e.dataTransfer.setData(MEDIA_MIME, i.id); e.dataTransfer.effectAllowed = 'copy'; }}
              onDoubleClick={() => onAdd(i)}
              title={i.missing ? 'File is missing' : 'Drag to the timeline, or double-click'}
            >
              <div className="bin-thumb">
                {i.thumb.status === 'ready'
                  ? <img src={`vidmedia://cache/${i.id}/thumb.jpg?v=${i.thumb.version}`} alt="" draggable={false} />
                  : <span className="muted small">{i.kind === 'audio' ? '♪' : '…'}</span>}
              </div>
              <div className="bin-meta">
                <div className="bin-name">{i.name}</div>
                <div className="muted small">
                  {i.kind === 'image' ? 'Image' : formatDuration(i.durationSec)}
                  {i.kind === 'video' && i.proxy.status === 'working' && ` · proxy ${Math.round(i.proxy.progress * 100)}%`}
                  {i.missing && ' · missing'}
                </div>
              </div>
              <button className="add rm" onClick={() => onRemove(i)} aria-label={`Remove ${i.name} from the list`} title="Remove from the list (the file on your computer is not deleted)">−</button>
              <button className="add" disabled={!usable} onClick={() => onAdd(i)} aria-label={`Add ${i.name} to timeline`}>+</button>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
