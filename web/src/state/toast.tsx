import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Icon } from '../components/ui/Icon';

const SUB: Record<string, string> = {
  'Church created': 'Verification usually takes 1 to 2 days.', 'Welcome to Hub': 'Your church is ready to set up.',
  'Service saved': 'Members can see it now.', 'Request sent': 'The church will review it.',
  'Record submitted': 'Waiting for a second approver.', Published: 'Members can see it now.',
  'Report exported': 'Saved as PDF and CSV.', 'Church approved': 'The church can now go live.',
  'Role accepted': 'You now have access.', 'Attendance started': 'Members can scan the code.',
  'Password saved': 'You can log in with it now.', 'Badges shared': 'Only your badges, never your giving.', 'Invite sent': 'The link works once and expires.',
};
const NEGATIVE = /reject|declin|removed|couldn|failed|error/i;

interface ToastItem { id: number; title: string; bad: boolean; out: boolean }
type Notify = (title: string) => void;
const Ctx = createContext<{ item: ToastItem | null; notify: Notify }>({ item: null, notify: () => {} });

export function ToastProvider({ children }: { children: ReactNode }) {
  const [item, setItem] = useState<ToastItem | null>(null);
  const notify = useCallback<Notify>((title) => setItem({ id: Date.now(), title, bad: NEGATIVE.test(title), out: false }), []);
  useEffect(() => {
    if (!item) return;
    const a = setTimeout(() => setItem((t) => (t ? { ...t, out: true } : t)), 2400);
    const b = setTimeout(() => setItem(null), 2800);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [item?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const value = useMemo(() => ({ item, notify }), [item, notify]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useToast = (): Notify => useContext(Ctx).notify;

/** Renders the current toast. Place it inside the phone frame. */
export function ToastHost() {
  const { item } = useContext(Ctx);
  if (!item) return null;
  return (
    <div key={item.id} className={`toast${item.out ? ' out' : ''}`} role="status">
      <i className={`tk2${item.bad ? ' bad' : ''}`}><Icon name={item.bad ? 'x' : 'check'} /></i>
      <div><b>{item.title}</b>{SUB[item.title] && <p>{SUB[item.title]}</p>}</div>
    </div>
  );
}
