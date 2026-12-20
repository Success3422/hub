import { useEffect, type ReactNode } from 'react';
import { PhoneFrame, SidePanel, TabBar } from './components/layout/Layout';
import { Button } from './components/ui/Button';
import { EmptyState } from './components/ui/Card';
import { useApi } from './api/context';
import { useNav, type FlowId } from './hooks/useNav';
import { navigate, parseRoute, usePath } from './router';
import { Landing } from './screens/Landing';
import { APP_SCREENS, FLOWS } from './screens/registry';
import { useSession } from './state/session';

function NotFound() {
  const nav = useNav();
  return (
    <div className="sc an" style={{ paddingTop: 80 }}>
      <EmptyState title="We couldn’t find that page" text="The link may be old or mistyped." />
      <div className="pad"><Button onClick={nav.landing}>Go to the start</Button></div>
    </div>
  );
}

export default function App() {
  const path = usePath(), route = parseRoute(path);
  const { authed, demo, role, setRole, applyBootstrap } = useSession();
  const api = useApi();

  // Protected screens need a signed-in session (or demo mode).
  useEffect(() => { if (route.kind === 'app' && !authed && !demo) navigate('/', true); }, [route.kind, authed, demo]);
  // Keep the session role in step with the screen being shown.
  useEffect(() => { if (route.kind === 'app' && route.role !== role) setRole(route.role); }, [route, role, setRole]);
  // Load the signed-in person, their church and the unread count.
  useEffect(() => {
    if (!authed && !demo) return;
    let live = true;
    api.session.bootstrap().then((b) => { if (live) applyBootstrap(b); }, () => { /* the header falls back to defaults */ });
    return () => { live = false; };
  }, [authed, demo, path, api, applyBootstrap]);

  let body: ReactNode;
  if (route.kind === 'landing') body = <Landing />;
  else if (route.kind === 'flow') {
    const Flow = FLOWS[route.id as FlowId];
    body = Flow ? <div className="sc an" key={route.id}><div className="fw"><Flow /></div></div> : <NotFound />;
  } else {
    const Screen = APP_SCREENS[route.role][route.tab];
    body = Screen ? (
      <>
        <div className="sc an" key={`${route.role}/${route.tab}`}><Screen /></div>
        <TabBar role={route.role} active={route.tab} />
      </>
    ) : <NotFound />;
  }
  return <><SidePanel /><PhoneFrame>{body}</PhoneFrame></>;
}
