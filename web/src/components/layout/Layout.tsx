import { useState, type ReactNode } from 'react';
import { Icon } from '../ui/Icon';
import { ROLES, ROLE_LABEL, ROLE_SHORT, TABS } from '../../config-tabs';
import { DEMO_ENABLED } from '../../config';
import { useSession } from '../../state/session';
import { PhoneRootContext } from '../../state/phone';
import { ToastHost } from '../../state/toast';
import { useNav } from '../../hooks/useNav';
import { initials } from '../../lib/format';
import type { Role } from '../../types';

export function PhoneFrame({ children }: { children: ReactNode }) {
  const { demo } = useSession();
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  return (
    <PhoneRootContext.Provider value={el}>
      <div className={`phone${demo ? ' dm' : ''}`} ref={setEl}>
        {demo && <DemoBar />}
        {children}
        <ToastHost />
      </div>
    </PhoneRootContext.Provider>
  );
}

function useSwitchRole() {
  const s = useSession(), nav = useNav();
  return (r: Role) => { s.setRole(r); nav.tab(r, TABS[r][0].slug); };
}

/** Slim role switcher shown on small screens while in demo mode. */
function DemoBar() {
  const { role, exitDemo } = useSession(), nav = useNav(), sw = useSwitchRole();
  return (
    <div className="top">
      {ROLES.map((r) => <button key={r} type="button" className={role === r ? 'on' : ''} onClick={() => sw(r)}>{ROLE_SHORT[r]}</button>)}
      <button type="button" onClick={() => { exitDemo(); nav.landing(); }}>Exit demo</button>
    </div>
  );
}

/** Brand panel beside the phone on wide screens. Holds the role switcher in demo mode. */
export function SidePanel() {
  const { role, demo, exitDemo } = useSession(), nav = useNav(), sw = useSwitchRole();
  return (
    <aside className="side">
      <div className="logo">HUB</div>
      <h1>Every member seen, every gift accounted for.</h1>
      <p>One app for your church’s members, attendance and giving.</p>
      {demo && (
        <>
          <div className="rs">
            {ROLES.map((r) => <button key={r} type="button" className={role === r ? 'on' : ''} onClick={() => sw(r)}>{ROLE_LABEL[r]}</button>)}
          </div>
          <button type="button" className="lk" style={{ color: 'var(--panel)' }} onClick={() => { exitDemo(); nav.landing(); }}>Exit demo</button>
          <small>Demo mode. Nothing here is real data or a real payment.</small>
        </>
      )}
    </aside>
  );
}

export const demoAvailable = DEMO_ENABLED;

/** Church selector with the notification bell. `glass` is the frosted version over the photo. */
export function ChurchBar({ glass }: { glass?: boolean }) {
  const { church, unread } = useSession(), nav = useNav();
  const name = church?.name ?? 'Your church';
  const status = church ? (church.status === 'pending' ? 'Pending verification' : church.status === 'rejected' ? 'Verification needed' : 'Verified') : '';
  return (
    <div className={`sel${glass ? ' gl' : ''}`}>
      <div className="av">{initials(name) || 'H'}</div>
      <div className="n">
        {name}
        {status && <small><Icon name="check" size={12} style={{ verticalAlign: -2 }} /> {status}</small>}
      </div>
      <button type="button" className="bell" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} onClick={() => nav.go('notif')}>
        <Icon name="bell" /><i hidden={unread === 0} />
      </button>
    </div>
  );
}

/** Standard header for tab screens: church bar and a title. */
export function ScreenHeader({ title }: { title: string }) {
  return <div className="head"><ChurchBar /><h2 style={{ marginTop: 18 }}>{title}</h2></div>;
}

/** Header for full-screen flows: back button, optional 4-step progress, title and subtitle. */
export function FlowTitle({ title, sub, onBack, step }: { title: string; sub?: string; onBack: () => void; step?: number }) {
  return (
    <>
      <div className="fh">
        <button type="button" className="bk" aria-label="Back" onClick={onBack}>‹</button>
        {step != null && (
          <div className="stp" role="img" aria-label={`Step ${step} of 4`}>
            {[1, 2, 3, 4].map((i) => <i key={i} className={i <= step ? 'on' : ''} />)}
          </div>
        )}
      </div>
      <h2>{title}</h2>
      {sub && <p className="m" style={{ marginTop: 6 }}>{sub}</p>}
    </>
  );
}

export function TabBar({ role, active }: { role: Role; active: string }) {
  const nav = useNav();
  return (
    <nav className="tabs" aria-label="Main">
      {TABS[role].map((t) => (
        <button key={t.slug} type="button" className={active === t.slug ? 'on' : ''} aria-current={active === t.slug ? 'page' : undefined} onClick={() => nav.tab(role, t.slug)}>
          <Icon name={t.icon} />{t.label}
        </button>
      ))}
    </nav>
  );
}
