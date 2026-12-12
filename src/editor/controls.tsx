import { clock } from './clock';

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <div className="field-label">{label}</div>
      {children}
      {hint && <div className="muted small">{hint}</div>}
    </div>
  );
}

export function Slider(p: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string; hint?: string }) {
  return (
    <div className="field">
      <div className="field-label"><span>{p.label}</span><span className="mono muted">{p.format ? p.format(p.value) : p.value}</span></div>
      <input type="range" min={p.min} max={p.max} step={p.step ?? 1} value={p.value} onChange={e => p.onChange(Number(e.target.value))} />
      {p.hint && <div className="muted small">{p.hint}</div>}
    </div>
  );
}

export function Seg<T extends string | number>(p: { value: T; options: { v: T; label: string; disabled?: boolean; title?: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg wide">
      {p.options.map(o => (
        <button key={String(o.v)} className={o.v === p.value ? 'on' : ''} disabled={o.disabled} title={o.title} onClick={() => p.onChange(o.v)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Check(p: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; hint?: string }) {
  return (
    <label className={`check ${p.disabled ? 'off' : ''}`}>
      <input type="checkbox" checked={p.checked} disabled={p.disabled} onChange={e => p.onChange(e.target.checked)} />
      <span>{p.label}{p.hint && <span className="muted small"> {p.hint}</span>}</span>
    </label>
  );
}

/** Seconds field with a button that grabs the playhead position. */
export function TimeInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="timein">
      <input type="number" min={0} step={0.1} value={Math.round(value * 100) / 100} onChange={e => onChange(Math.max(0, Number(e.target.value) || 0))} />
      <span className="muted small">s</span>
      <button className="btn small-btn ghost" title="Use the playhead position" onClick={() => onChange(Math.round(clock.get() * 100) / 100)}>Playhead</button>
    </div>
  );
}

export function CornerPicker({ value, onChange }: { value: 'tl' | 'tr' | 'bl' | 'br'; onChange: (v: 'tl' | 'tr' | 'bl' | 'br') => void }) {
  return (
    <div className="corners" role="group" aria-label="Corner">
      {(['tl', 'tr', 'bl', 'br'] as const).map(c => (
        <button key={c} className={value === c ? 'on' : ''} onClick={() => onChange(c)} aria-label={{ tl: 'Top left', tr: 'Top right', bl: 'Bottom left', br: 'Bottom right' }[c]}>
          <span className={`dotc ${c}`} />
        </button>
      ))}
    </div>
  );
}
