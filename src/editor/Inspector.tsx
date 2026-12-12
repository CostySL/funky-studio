import type { MediaItem, Project, Settings, SoundFile } from '../../shared/types';
import AudioPanel from '../panels/AudioPanel';
import ClipPanel from '../panels/ClipPanel';
import AnimationsPanel from '../panels/AnimationsPanel';
import ExportPanel from '../panels/ExportPanel';
import PicturesPanel from '../panels/PicturesPanel';
import RemovePanel from '../panels/RemovePanel';
import TextPanel from '../panels/TextPanel';
import VoicePanel from '../panels/VoicePanel';
import WatermarkPanel from '../panels/WatermarkPanel';

export type Tab = 'animations' | 'audio' | 'clip' | 'export' | 'pictures' | 'remove' | 'text' | 'voice' | 'watermark';
const BOX = 'M5 4h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2z';
const CIRCLE = 'M12 3a9 9 0 100 18 9 9 0 000-18z';
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'animations', label: 'Animations', icon: CIRCLE + 'M8 14s1.5 2 4 2 4-2 4-2M9 9.5h.01M15 9.5h.01' },
  { id: 'audio', label: 'Audio', icon: 'M9 18V5l11-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0zM20 16a3 3 0 11-6 0 3 3 0 016 0z' },
  { id: 'clip', label: 'Clip', icon: BOX + 'M7 4v16M17 4v16M3 12h18' },
  { id: 'export', label: 'Export', icon: 'M12 3v12M7 8l5-5 5 5M4 17v3h16v-3' },
  { id: 'pictures', label: 'Pictures', icon: BOX + 'M3 17l5-5 4 4 3-3 6 6M9 9.5h.01' },
  { id: 'remove', label: 'Remove', icon: 'M16 3l5 5-9 9H7l-4-4 9-10zM7 17l-3 3h9M10 6l5 5' },
  { id: 'text', label: 'Text', icon: 'M5 6V4h14v2M12 4v16M9 20h6' },
  { id: 'voice', label: 'Voice', icon: 'M12 3a3 3 0 00-3 3v5a3 3 0 006 0V6a3 3 0 00-3-3zM5 11a7 7 0 0014 0M12 18v3' },
  { id: 'watermark', label: 'Watermark', icon: 'M12 3s6 6.5 6 11a6 6 0 01-12 0c0-4.5 6-11 6-11z' },
];

interface Props {
  tab: Tab;
  setTab: (t: Tab) => void;
  project: Project;
  onChange: (p: Project, key?: string) => void;
  media: Map<string, MediaItem>;
  selection: string[];
  selectedText: string | null;
  setSelectedText: (id: string | null) => void;
  selectedEmoji: string | null;
  setSelectedEmoji: (id: string | null) => void;
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
  onAddSound: (f: SoundFile) => void;
  wmUrl: string | null;
  say: (t: string, warn?: boolean) => void;
}

export default function Inspector(p: Props) {
  return (
    <aside className="inspector">
      <div className="tabs" role="tablist" aria-orientation="vertical">
        {TABS.map(t => (
          <button key={t.id} role="tab" aria-selected={p.tab === t.id} className={p.tab === t.id ? 'on' : ''} onClick={() => p.setTab(t.id)} title={t.label}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={t.icon} /></svg>
            <span>{t.label}</span>
          </button>
        ))}
      </div>
      <div className="inspector-body">
        {p.tab === 'audio' && <AudioPanel project={p.project} onChange={p.onChange} media={p.media} selection={p.selection} soundsDir={p.settings.soundsDir} onAddSound={p.onAddSound} />}
        {p.tab === 'clip' && <ClipPanel project={p.project} onChange={p.onChange} selection={p.selection} media={p.media} settings={p.settings} />}
        {p.tab === 'text' && <TextPanel project={p.project} onChange={p.onChange} selectedText={p.selectedText} setSelectedText={p.setSelectedText} captionsEnabled={p.settings.captionsEnabled} />}
        {p.tab === 'voice' && <VoicePanel project={p.project} onChange={p.onChange} settings={p.settings} onSettings={p.onSettings} media={p.media} say={p.say} />}
        {p.tab === 'watermark' && <WatermarkPanel project={p.project} onChange={p.onChange} wmUrl={p.wmUrl} />}
        {p.tab === 'animations' && <AnimationsPanel project={p.project} onChange={p.onChange} selectedId={p.selectedEmoji} setSelectedId={p.setSelectedEmoji} />}
        {p.tab === 'remove' && <RemovePanel project={p.project} onChange={p.onChange} media={p.media} selection={p.selection} setTab={p.setTab} setSelectedText={p.setSelectedText} />}
        {p.tab === 'pictures' && <PicturesPanel project={p.project} onChange={p.onChange} media={p.media} soundsDir={p.settings.soundsDir} say={p.say} />}
        {p.tab === 'export' && <ExportPanel project={p.project} onChange={p.onChange} encoderOverride={p.settings.encoderOverride} />}
      </div>
    </aside>
  );
}
