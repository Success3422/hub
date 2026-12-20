import { useEffect, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';

type Variant = 'primary' | 'olive' | 'white' | 'danger' | 'glass';
const V: Record<Variant, string> = { primary: '', olive: ' olive', white: ' white', danger: ' danger', glass: ' g' };
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement>;

export function Button({ variant = 'primary', className = '', ...p }: BtnProps & { variant?: Variant }) {
  return <button type="button" className={`btn${V[variant]}${className ? ' ' + className : ''}`} {...p} />;
}

export function SmallButton({ variant = 'solid', className = '', ...p }: BtnProps & { variant?: 'solid' | 'outline' | 'danger' }) {
  const c = variant === 'outline' ? ' o' : variant === 'danger' ? ' danger' : '';
  return <button type="button" className={`sm${c}${className ? ' ' + className : ''}`} {...p} />;
}

/** A risky action: the first tap asks "Sure?", the second tap runs it. Resets after 3 seconds. */
export function ConfirmButton({ label, onConfirm, variant = 'outline', className, style, disabled }: {
  label: ReactNode; onConfirm: () => void; variant?: 'solid' | 'outline' | 'danger'; className?: string; style?: CSSProperties; disabled?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <SmallButton variant={variant} className={className} style={style} disabled={disabled} aria-live="polite"
      onClick={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }}>
      {armed ? 'Sure?' : label}
    </SmallButton>
  );
}

/** A link that looks like a small button (tel:, sms:, mailto:). */
export function LinkButton({ href, children, variant = 'solid', flex }: { href: string; children: ReactNode; variant?: 'solid' | 'outline'; flex?: number }) {
  return (
    <a href={href} className={`sm${variant === 'outline' ? ' o' : ''}`}
      style={{ display: 'inline-grid', placeItems: 'center', textDecoration: 'none', ...(flex ? { flex } : null) }}>{children}</a>
  );
}
