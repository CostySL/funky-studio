import { THEMES, THEME_GROUPS, type Theme } from '../../shared/themes';
import type { Settings } from '../../shared/types';
import { applyTheme } from '../theme';

function Preview({ t }: { t: Theme }) {
  return (
    <div className="theme-prev" style={{ background: t.ink, borderColor: t.line }} aria-hidden>
      <div style={{ background: t.panel, borderRight: `1px solid ${t.line}` }} className="tp-side">
        <i style={{ background: t.accent }} />
        <i style={{ background: t.raised }} /><i style={{ background: t.raised }} /><i style={{ background: t.raised }} />
      </div>
      <div className="tp-main">
        <div className="tp-bar"><b style={{ background: t.text }} /><b style={{ background: t.muted, width: 26 }} /><span style={{ background: t.accent }} /></div>
        <div className="tp-stage" style={{ background: t.panel, borderColor: t.line }}>
          <em style={{ background: t.raised }} />
        </div>
        <div className="tp-tl"><b style={{ background: t.accent }} /><b style={{ background: t.raised, width: '55%' }} /></div>
      </div>
    </div>
  );
}

export default function ThemesView({ settings, onSave }: { settings: Settings; onSave: (patch: Partial<Settings>) => void }) {
  const choose = (id: string) => { applyTheme(id); onSave({ theme: id }); };
  return (
    <div className="page">
      <h1>Themes</h1>
      <p className="muted">Pick how the whole app looks. It changes straight away and is remembered.</p>
      {THEME_GROUPS.map(g => (
        <section key={g} className="theme-group">
          <h2>{g}</h2>
          <div className="theme-grid">
            {THEMES.filter(t => t.group === g).map(t => (
              <button key={t.id} className={`theme-card ${settings.theme === t.id ? 'on' : ''}`} aria-pressed={settings.theme === t.id} onClick={() => choose(t.id)}>
                <Preview t={t} />
                <span className="theme-name">{t.name}{settings.theme === t.id && <span className="theme-check" aria-label="selected"> ✓</span>}</span>
                <span className="muted small">{t.note}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
