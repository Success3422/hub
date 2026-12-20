import { Button } from '../components/ui/Button';
import { DEMO_ENABLED } from '../config';
import { useNav } from '../hooks/useNav';
import { useSession } from '../state/session';

export function Landing() {
  const nav = useNav(), s = useSession();
  return (
    <div className="land">
      <div className="pic" /><div className="shade" />
      <div className="nav">
        <button type="button" className="pill gl" onClick={() => nav.go('login')}>Log in</button>
        <div className="logo">HUB</div>
        <span style={{ width: 78 }} />
      </div>
      <h1>Every member seen, every gift accounted for.</h1>
      <p>One app for your church’s members, attendance and giving.</p>
      <Button onClick={() => nav.go('acct')}>Get started</Button>
      {DEMO_ENABLED && <Button variant="glass" onClick={() => { s.startDemo(); nav.tab('member', 'home'); }}>Explore Demo</Button>}
    </div>
  );
}
