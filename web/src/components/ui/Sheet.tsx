import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { usePhoneRoot } from '../../state/phone';

export function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const root = usePhoneRoot();
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open || !root) return null;
  return createPortal(
    <div className="ov" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>{children}</div>
    </div>,
    root,
  );
}
