import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import type { Tone } from '../../types';
import { initials } from '../../lib/format';
import type { LoadState } from '../../hooks/useLoad';
import { SmallButton } from './Button';

export function Card({ children, className = '', style, onClick }: { children: ReactNode; className?: string; style?: CSSProperties; onClick?: () => void }) {
  return (
    <div className={`card${className ? ' ' + className : ''}`} style={style} onClick={onClick}
      {...(onClick ? { role: 'button', tabIndex: 0, onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter') onClick(); } } : null)}>
      {children}
    </div>
  );
}

export function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`st ${tone}`}>{children}</span>;
}

export function Avatar({ name, label, style }: { name?: string; label?: string; style?: CSSProperties }) {
  return <div className="av" style={style}>{label ?? (name ? initials(name) : '')}</div>;
}

export function ListRow({ title, sub, right, lead, onClick, style }: {
  title: ReactNode; sub?: ReactNode; right?: ReactNode; lead?: ReactNode; onClick?: () => void; style?: CSSProperties;
}) {
  return (
    <div className="row" style={{ ...(onClick ? { cursor: 'pointer' } : null), ...style }} onClick={onClick}
      {...(onClick ? { role: 'button', tabIndex: 0, onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter') onClick(); } } : null)}>
      {lead}
      <div><b>{title}</b>{sub != null && <p className="m">{sub}</p>}</div>
      {right}
    </div>
  );
}

export function EmptyState({ title, text }: { title: string; text: string }) {
  return (
    <div className="card" style={{ textAlign: 'center', padding: '34px 18px' }}>
      <h3>{title}</h3>
      <p className="m" style={{ marginTop: 6 }}>{text}</p>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="card" role="alert" style={{ textAlign: 'center', padding: '30px 18px' }}>
      <h3>Couldn’t load this</h3>
      <p className="m" style={{ margin: '6px 0 14px' }}>{message}</p>
      <SmallButton onClick={onRetry}>Try again</SmallButton>
    </div>
  );
}

/** Shows skeleton cards while loading, an error card on failure, and the screen once data arrives. */
export function Gate<T>({ state, children, skeletons = 3 }: { state: LoadState<T>; children: (data: T) => ReactNode; skeletons?: number }) {
  if (state.data === null) {
    if (state.error) return <ErrorState message={state.error} onRetry={state.reload} />;
    return <>{Array.from({ length: skeletons }, (_, i) => <div key={i} className="card sk" aria-hidden="true" />)}</>;
  }
  return <>{children(state.data)}</>;
}
