import { useRef, useState, type CSSProperties, type InputHTMLAttributes, type KeyboardEvent } from 'react';
import { Icon, type IconName } from './Icon';

export function ChipGroup<T extends string>({ options, value, onChange, style }: {
  options: readonly T[]; value: T; onChange: (v: T) => void; style?: CSSProperties;
}) {
  return (
    <div style={style}>
      {options.map((o) => (
        <button key={o} type="button" className={`chip${value === o ? ' on' : ''}`} aria-pressed={value === o} onClick={() => onChange(o)}>{o}</button>
      ))}
    </div>
  );
}

export function Segmented<T extends string>({ options, value, onChange, flush }: {
  options: readonly { value: T; label: string }[]; value: T; onChange: (v: T) => void; flush?: boolean;
}) {
  const n = options.length, idx = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div className="seg" role="tablist" style={{ gridTemplateColumns: `repeat(${n},1fr)`, ...(flush ? { margin: 0 } : null) }}>
      <i style={{ width: `calc((100% - 8px)/${n})`, transform: `translateX(${idx * 100}%)` }} />
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" className={`tg${on ? ' on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />;
}

export function Field({ label, value, onChange, type = 'text', placeholder, inputMode }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string; inputMode?: InputHTMLAttributes<HTMLInputElement>['inputMode'];
}) {
  return (
    <label className="fl">
      <span>{label}</span>
      <input type={type} value={value} placeholder={placeholder} inputMode={inputMode} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function SearchInput({ value, onChange, placeholder, label }: { value: string; onChange: (v: string) => void; placeholder: string; label: string }) {
  return <input className="srch" value={value} placeholder={placeholder} aria-label={label} onChange={(e) => onChange(e.target.value)} />;
}

export function UploadBox({ label, fileName, onFile, icon, style }: {
  label: string; fileName?: string | null; onFile: (f: File) => void; icon?: IconName; style?: CSSProperties;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const key = (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ref.current?.click(); } };
  return (
    <div className="up2" style={style} role="button" tabIndex={0} onClick={() => ref.current?.click()} onKeyDown={key}>
      {icon && <Icon name={icon} />}{icon && <br />}
      {fileName ? <b style={{ color: 'var(--ink)' }}>{fileName}</b> : label}
      <input ref={ref} type="file" accept="image/*,application/pdf" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
    </div>
  );
}

/** Removable chips with an "Add your own" field. Used for funds and departments. */
export function EditableChips({ items, onChange, label }: { items: string[]; onChange: (v: string[]) => void; label: string }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const v = draft.trim();
    if (v && !items.some((i) => i.toLowerCase() === v.toLowerCase())) onChange([...items, v]);
    setDraft('');
  };
  return (
    <>
      <div style={{ marginTop: 8 }}>
        {items.map((c) => (
          <button key={c} type="button" className="chip on" aria-label={`Remove ${c}`} onClick={() => onChange(items.filter((i) => i !== c))}>{c} ✕</button>
        ))}
      </div>
      <div className="ad">
        <input value={draft} placeholder="Add your own" aria-label={`Add ${label}`} onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
        <button type="button" className="sm" onClick={add}>Add</button>
      </div>
    </>
  );
}
