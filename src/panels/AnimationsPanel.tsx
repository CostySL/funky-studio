import { useEffect, useState } from 'react';
import type { Project } from '../../shared/types';
import { Seg } from '../editor/controls';
import EmojiPanel from './EmojiPanel';
import GifPanel from './GifPanel';

interface Props {
  project: Project;
  onChange: (p: Project, key?: string) => void;
  selectedId: string | null;          // an emoji or a GIF (ids never clash)
  setSelectedId: (id: string | null) => void;
}

export default function AnimationsPanel({ project, onChange, selectedId, setSelectedId }: Props) {
  const selIsGif = !!selectedId && (project.gifs ?? []).some(g => g.id === selectedId);
  const [mode, setMode] = useState<'emoji' | 'gif'>(selIsGif ? 'gif' : 'emoji');
  // picking something on the video or the timeline shows the matching section
  useEffect(() => { if (selectedId) setMode(selIsGif ? 'gif' : 'emoji'); }, [selectedId, selIsGif]);
  return (
    <div className="panel anim-panel">
      <Seg value={mode} onChange={setMode} options={[{ v: 'emoji', label: 'Emojis' }, { v: 'gif', label: 'GIFs' }]} />
      {mode === 'emoji'
        ? <EmojiPanel project={project} onChange={onChange} selectedEmoji={selIsGif ? null : selectedId} setSelectedEmoji={setSelectedId} />
        : <GifPanel project={project} onChange={onChange} selectedId={selIsGif ? selectedId : null} setSelectedId={setSelectedId} />}
    </div>
  );
}
