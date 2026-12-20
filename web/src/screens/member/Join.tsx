import { useEffect, useState } from 'react';
import { Button, SmallButton } from '../../components/ui/Button';
import { ChipGroup, Field, SearchInput } from '../../components/ui/Controls';
import { Avatar, Card, EmptyState, Gate, ListRow, Pill } from '../../components/ui/Card';
import { FlowTitle } from '../../components/layout/Layout';
import { useApi } from '../../api/context';
import { DEFAULT_DEPARTMENTS } from '../../config';
import { useLoad } from '../../hooks/useLoad';
import { useNav } from '../../hooks/useNav';
import { getPending, setPending } from '../../lib/pending';
import { useToast } from '../../state/toast';
import type { ChurchSummary } from '../../types';

export function FindChurchScreen() {
  const nav = useNav(), api = useApi();
  const [q, setQ] = useState('');
  const [list, setList] = useState<ChurchSummary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      api.churches.search(q.trim()).then((r) => { if (live) { setList(r); setErr(null); } }, (e: unknown) => { if (live) setErr(e instanceof Error ? e.message : 'Search failed'); });
    }, q ? 250 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [q, api]);
  return (
    <>
      <FlowTitle title="Find your church" onBack={() => nav.go('verify')} />
      <div style={{ marginTop: 14 }}><SearchInput value={q} onChange={setQ} placeholder="Search by name or place" label="Search churches" /></div>
      {err && <p className="m" role="alert" style={{ marginTop: 14 }}>{err}</p>}
      {list && list.length === 0 && !err && <div style={{ margin: '14px -16px 0' }}><EmptyState title={q ? 'No churches match' : 'No churches yet'} text={q ? 'Check the spelling, or search by place.' : 'Churches appear here once they register and are verified.'} /></div>}
      {list && list.length > 0 && (
        <Card style={{ margin: '14px 0 0' }}>
          {list.map((c) => (
            <ListRow key={c.id} lead={<Avatar name={c.name} />} title={c.name}
              sub={<><span style={{ color: 'var(--ok)' }}>Verified</span>{c.location ? `, ${c.location}` : ''}</>}
              right={<SmallButton onClick={() => { setPending('churchId', c.id); setPending('churchName', c.name); nav.go('join'); }}>Select</SmallButton>} />
          ))}
        </Card>
      )}
    </>
  );
}

export function JoinScreen() {
  const nav = useNav(), api = useApi(), toast = useToast();
  const church = getPending('churchName');
  const [name, setName] = useState(''), [family, setFamily] = useState('');
  const [dep, setDep] = useState<string>('None');
  const send = async () => {
    if (!name.trim()) { toast('Couldn’t send: add your full name'); return; }
    try {
      await api.churches.requestJoin({ churchId: getPending('churchId'), name: name.trim(), family: family.trim(), department: dep });
      nav.go('mych'); toast('Request sent');
    } catch (e) { toast(`Couldn’t send: ${e instanceof Error ? e.message : 'try again'}`); }
  };
  return (
    <>
      <FlowTitle title="Join this church" sub={church || undefined} onBack={() => nav.go('find')} />
      <Field label="Full name" value={name} onChange={setName} />
      <Field label="Family members" value={family} onChange={setFamily} placeholder="Names, separated by commas" />
      <div className="fl"><span>Department</span>
        <ChipGroup options={[...DEFAULT_DEPARTMENTS, 'None']} value={dep} onChange={setDep} style={{ marginTop: 6 }} />
      </div>
      <Button onClick={send}>Request to join</Button>
    </>
  );
}

export function MyChurchesScreen() {
  const nav = useNav();
  const state = useLoad((a) => a.churches.mine());
  return (
    <>
      <FlowTitle title="My churches" onBack={() => nav.go('join')} />
      <div style={{ margin: '0 -16px' }}>
        <Gate state={state} skeletons={2}>{(list) => list.length === 0
          ? <EmptyState title="No churches yet" text="Find your church and request to join." />
          : <>{list.map((m) => (
              <Card key={m.church.id}>
                <ListRow lead={<Avatar name={m.church.name} />} title={m.church.name} sub={m.membership === 'approved' ? (m.since ? `Member since ${m.since}` : 'Member') : 'Waiting for approval'}
                  right={<Pill tone={m.membership === 'approved' ? 'ok' : 'w'}>{m.membership === 'approved' ? 'Approved' : 'Pending'}</Pill>} />
                {m.membership === 'approved' && <Button style={{ marginTop: 6 }} onClick={() => nav.exit('member', 'home')}>Open church</Button>}
              </Card>
            ))}</>}</Gate>
      </div>
    </>
  );
}
