import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Icon } from '../../components/ui/Icon';
import { Segmented } from '../../components/ui/Controls';
import { Card, EmptyState, Gate, ListRow, Pill } from '../../components/ui/Card';
import { Sheet } from '../../components/ui/Sheet';
import { ScreenHeader } from '../../components/layout/Layout';
import { useApi } from '../../api/context';
import { useLoad } from '../../hooks/useLoad';
import { useNav } from '../../hooks/useNav';
import { dayNum, monthShort, timeOfDay } from '../../lib/format';
import { useToast } from '../../state/toast';
import type { Service } from '../../types';

export function DateTile({ iso, past }: { iso: string; past?: boolean }) {
  return <div className={`dt${past ? ' past' : ''}`}><b>{dayNum(iso)}</b><span>{monthShort(iso)}</span></div>;
}

export function MemberServices() {
  const [kind, setKind] = useState<'upcoming' | 'past'>('upcoming');
  const [open, setOpen] = useState<Service | null>(null);
  const state = useLoad((a) => a.member.services(kind), [kind]);
  return (
    <>
      <ScreenHeader title="Services" />
      <Segmented options={[{ value: 'upcoming', label: 'Upcoming' }, { value: 'past', label: 'Past' }]} value={kind} onChange={setKind} />
      <Gate state={state} skeletons={2}>{(list) => list.length === 0
        ? <EmptyState title={kind === 'upcoming' ? 'No upcoming services' : 'No past services'} text="Services your church schedules will show here." />
        : <>{list.map((s) => (
            <Card key={s.id} onClick={() => setOpen(s)} style={{ display: 'flex', gap: 14, alignItems: 'center', padding: 14, cursor: 'pointer' }}>
              <DateTile iso={s.startsAt} past={kind === 'past'} />
              <div style={{ flex: 1 }}><b>{s.title}</b><p className="m">{s.topic}, {s.preacher}</p></div>
              <span className="m">›</span>
            </Card>
          ))}</>}</Gate>
      <Sheet open={!!open} onClose={() => setOpen(null)}>
        {open && (
          <>
            <h3>{open.title}, {monthShort(open.startsAt)} {dayNum(open.startsAt)}</h3>
            <ListRow title="Time" right={<b>{timeOfDay(open.startsAt)}</b>} />
            <ListRow title="Topic" right={<b>{open.topic}</b>} />
            <ListRow title="Preacher" right={<b>{open.preacher}</b>} />
            <ListRow title="Bible reading" right={<b>{open.readings}</b>} />
            <ListRow title="Classes" right={<b>{open.classes}</b>} />
            <ListRow title="Ushers on duty" right={<b>{open.ushers}</b>} />
            <Button variant="olive" onClick={() => setOpen(null)}>Close</Button>
          </>
        )}
      </Sheet>
    </>
  );
}

type Loc = 'checking' | 'ok' | 'off';
function useLocationStatus(): Loc {
  const api = useApi();
  const [st, setSt] = useState<Loc>('checking');
  useEffect(() => {
    if (!('geolocation' in navigator)) { setSt('off'); return; }
    let live = true;
    navigator.geolocation.getCurrentPosition(
      (p) => { api.attendance.verifyLocation({ lat: p.coords.latitude, lng: p.coords.longitude }).then((r) => { if (live) setSt(r.ok ? 'ok' : 'off'); }, () => { if (live) setSt('off'); }); },
      () => { if (live) setSt('off'); }, { enableHighAccuracy: true, timeout: 10000 },
    );
    return () => { live = false; };
  }, [api]);
  return st;
}

export function MemberScan() {
  const api = useApi(), nav = useNav(), toast = useToast();
  const service = useLoad((a) => a.attendance.current());
  const loc = useLocationStatus();
  const [done, setDone] = useState<{ streak: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const scan = async () => {
    setBusy(true);
    try { const r = await api.attendance.checkIn({ serviceId: service.data?.id }); setDone({ streak: r.attendanceStreak }); }
    catch (e) { toast(`Couldn’t check you in: ${e instanceof Error ? e.message : 'try again'}`); } finally { setBusy(false); }
  };
  const sv = service.data;
  return (
    <div className="cam">
      <h2>{sv?.title ?? 'Service'}</h2>
      <p style={{ color: '#c9c3b0', marginTop: 4 }}>Point your camera at the code on the screen.</p>
      {done ? (
        <div style={{ margin: 'auto', textAlign: 'center' }}>
          <div className="chk"><Icon name="check" /></div>
          <h2>You’re marked present</h2>
          {sv && <p style={{ color: '#c9c3b0', marginTop: 6 }}>{timeOfDay(sv.startsAt)}</p>}
          {done.streak > 0 && <p style={{ marginTop: 14 }}><Pill tone="ok">Attendance streak: {done.streak} weeks</Pill></p>}
        </div>
      ) : (
        <div className="fr"><b /><b /><b /><b /></div>
      )}
      <div className={`ok-b${loc === 'ok' ? '' : ' warn'}`} role="status">
        {loc === 'ok' ? 'Location confirmed at the church' : loc === 'checking' ? 'Checking your location…' : 'Location not confirmed yet. Move closer to the church.'}
      </div>
      {done ? <Button variant="glass" onClick={() => nav.tab('member', 'home')}>Back to home</Button> : <Button disabled={busy} onClick={scan}>{busy ? 'Checking in…' : 'Scan'}</Button>}
    </div>
  );
}

