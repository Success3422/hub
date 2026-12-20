import { useState } from 'react';
import { Button, ConfirmButton, LinkButton, SmallButton } from '../../components/ui/Button';
import { ChipGroup, SearchInput } from '../../components/ui/Controls';
import { Avatar, Card, EmptyState, Gate, ListRow, Pill } from '../../components/ui/Card';
import { Sheet } from '../../components/ui/Sheet';
import { RoleSwitch } from '../../components/ui/RoleSwitch';
import { ScreenHeader } from '../../components/layout/Layout';
import { AttendanceBars, Donut, Sparkline } from '../../components/charts/Charts';
import { useApi } from '../../api/context';
import { useLoad } from '../../hooks/useLoad';
import { useNav } from '../../hooks/useNav';
import { initials, ng, num } from '../../lib/format';
import { useSession } from '../../state/session';
import { useToast } from '../../state/toast';
import { DateTile } from '../member/ServicesScan';
import type { MemberRow } from '../../types';

export function AdminDashboard() {
  const nav = useNav(), { church } = useSession();
  const state = useLoad((a) => a.admin.dashboard());
  const pending = church?.status === 'pending';
  return (
    <>
      <ScreenHeader title="Dashboard" />
      {pending ? (
        <>
          <Card style={{ background: '#FBF1DE', boxShadow: 'none' }}>
            <b style={{ color: 'var(--warn)' }}>Verification pending</b>
            <p style={{ color: 'var(--warn)' }}>We’re reviewing your documents. Online giving opens once approved.</p>
          </Card>
          <Card>
            <h3>Get your church ready</h3>
            <ListRow title="Add your first service" onClick={() => nav.go('svc')} right={<span className="m">›</span>} />
            <ListRow title="Invite your treasurer and ushers" onClick={() => nav.go('inv')} right={<span className="m">›</span>} />
            <ListRow title={`Tell members to search for ${church?.name ?? 'your church'}`} />
          </Card>
          <div className="g2"><Card><p className="m">Attendance</p><h2>0</h2></Card><Card><p className="m">Giving</p><h2>₦0</h2></Card></div>
          <div className="pad"><Button onClick={() => nav.go('svc')}>Add your first service</Button></div>
        </>
      ) : (
        <Gate state={state}>{(d) => (
          <>
            <Card>
              <p className="m">Attendance, last Sunday</p>
              <div className="big" style={{ marginTop: 6 }}>{d.attendance.count} <span className="m" style={{ fontSize: 17, letterSpacing: 0, fontWeight: 500 }}>of {d.attendance.total} members</span></div>
              <Sparkline points={d.attendance.trend} />
              <p className="m">{d.attendance.changeVsAverage >= 0 ? 'Up' : 'Down'} {Math.abs(d.attendance.changeVsAverage)} on the 8-week average</p>
            </Card>
            <div className="g2">
              <Card><p className="m">Giving this month</p><h2 style={{ marginTop: 6 }}>{ng(d.givingThisMonth)}</h2></Card>
              <Card><p className="m">Member growth</p><h2 style={{ marginTop: 6 }}>{d.members.growth >= 0 ? '+' : ''}{d.members.growth}</h2><p className="m">{d.members.total} members</p></Card>
            </div>
            <Card><h3>Pending requests</h3><p className="m" style={{ marginTop: 4 }}>{d.pendingRequests ? `${d.pendingRequests} members are waiting to join.` : 'No requests waiting.'}</p></Card>
            <Card>
              <h3>Follow-up alerts</h3>
              <p className="m" style={{ marginTop: 4 }}>{d.followUps ? `${d.followUps} members need a follow-up.` : 'No one needs a follow-up right now.'}</p>
              <SmallButton style={{ marginTop: 12 }} onClick={() => nav.tab('admin', 'alerts')}>Review alerts</SmallButton>
            </Card>
            <Card>
              <h3>Giving by fund</h3>
              <div style={{ marginTop: 12 }}><Donut data={d.givingByFund} center={ng(d.givingThisMonth)} sub="This month" /></div>
              <SmallButton style={{ marginTop: 12 }} onClick={() => nav.go('fnd')}>Manage funds</SmallButton>
            </Card>
            <div className="pad"><Button onClick={() => nav.tab('admin', 'members')}>Review requests</Button></div>
          </>
        )}</Gate>
      )}
    </>
  );
}

const STATUS_TONE = { Pending: 'w', Active: 'ok', 'Follow up': 'e' } as const;

export function AdminMembers() {
  const api = useApi(), toast = useToast(), nav = useNav(), { church } = useSession();
  const state = useLoad((a) => a.admin.members());
  const [q, setQ] = useState(''), [f, setF] = useState<'All' | 'Pending' | 'Active' | 'Follow up'>('All');
  const [open, setOpen] = useState<MemberRow | null>(null);
  const decide = async (id: string, name: string, approve: boolean) => {
    try { await api.admin.decideRequest(id, approve); toast(approve ? `${name} approved` : 'Request declined'); state.reload(); }
    catch (e) { toast(`Couldn’t update: ${e instanceof Error ? e.message : 'try again'}`); }
  };
  if (church?.status === 'pending') return <><ScreenHeader title="Members" /><EmptyState title="No members yet" text="Members appear here after they search for your church and request to join." /></>;
  return (
    <>
      <ScreenHeader title="Members" />
      <Gate state={state}>{(d) => {
        const came = d.trend.at(-1) ?? 0, avg = d.trend.length ? Math.round(d.trend.reduce((a, b) => a + b, 0) / d.trend.length) : 0;
        const rows = d.members.filter((m) => (f === 'All' || m.status === f) && m.name.toLowerCase().includes(q.toLowerCase()));
        return (
          <>
            <Card>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}><h3>Attendance trend</h3><span className="m">Last {d.trend.length || 8} Sundays</span></div>
              <AttendanceBars came={d.trend} total={d.total} />
              <div style={{ display: 'flex', gap: 24, marginTop: 10 }}>
                <div><p className="m">Came</p><h2 style={{ color: 'var(--olive)' }}>{came}</h2></div>
                <div><p className="m">Did not come</p><h2 style={{ color: 'var(--amber)' }}>{Math.max(0, d.total - came)}</h2></div>
                <div><p className="m">Average</p><h2>{avg}</h2></div>
              </div>
              <SmallButton variant="outline" style={{ marginTop: 12 }} onClick={() => nav.tab('admin', 'alerts')}>See who didn’t come</SmallButton>
            </Card>
            <div className="pad" style={{ marginTop: 14 }}><SearchInput value={q} onChange={setQ} placeholder={`Search ${num(d.total)} members`} label="Search members" /></div>
            <div className="pad" style={{ marginTop: 12 }}><ChipGroup options={['All', 'Pending', 'Active', 'Follow up'] as const} value={f} onChange={setF} /></div>
            {d.requests.length > 0 && (f === 'All' || f === 'Pending') && (
              <Card style={{ marginTop: 0 }}>
                <h3>Join requests</h3>
                {d.requests.map((r) => (
                  <ListRow key={r.id} lead={<Avatar name={r.name} />} title={r.name} sub={r.note}
                    right={<><ConfirmButton label="Decline" onConfirm={() => decide(r.id, r.name, false)} /><SmallButton onClick={() => decide(r.id, r.name, true)}>Approve</SmallButton></>} />
                ))}
              </Card>
            )}
            <Card style={{ marginTop: 12 }}>
              {rows.length === 0 && <p className="m" style={{ padding: '8px 0' }}>{d.members.length ? 'No members match.' : 'Members appear here once they join.'}</p>}
              {rows.map((m) => <ListRow key={m.id} lead={<Avatar name={m.name} />} title={m.name} sub={m.summary} onClick={() => setOpen(m)} right={<Pill tone={STATUS_TONE[m.status]}>{m.status}</Pill>} />)}
            </Card>
          </>
        );
      }}</Gate>
      <Sheet open={!!open} onClose={() => setOpen(null)}>
        {open && (
          <>
            <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
              <Avatar name={open.name} style={{ width: 56, height: 56 }} />
              <div><h3>{open.name}</h3><Pill tone={STATUS_TONE[open.status]}>{open.status}</Pill></div>
            </div>
            <ListRow title="Phone" right={<b>{open.phone}</b>} />
            <ListRow title="Department" right={<b>{open.department}</b>} />
            <ListRow title="Baptism" right={<b>{open.baptism}</b>} />
            <ListRow title="Attendance" sub="Last 10 services" right={<b>{open.attendance}</b>} />
            <p className="m" style={{ marginTop: 8 }}>Giving is private. Only the member and finance staff can see it.</p>
            <div style={{ display: 'flex', gap: 8 }}>
              <a className="btn" href={`tel:${open.phone}`} style={{ marginTop: 12, minHeight: 48, textDecoration: 'none', display: 'grid', placeItems: 'center' }}>Call</a>
              <Button variant="olive" style={{ marginTop: 12, minHeight: 48 }} onClick={() => setOpen(null)}>Close</Button>
            </div>
          </>
        )}
      </Sheet>
    </>
  );
}

export function AdminServices() {
  const nav = useNav(), { church } = useSession();
  const state = useLoad((a) => a.admin.services());
  return (
    <>
      <ScreenHeader title="Services" />
      {church?.status === 'pending' ? <EmptyState title="No services yet" text="Add one so members know when to come and can scan in." /> : (
        <Gate state={state} skeletons={2}>{(list) => list.length === 0
          ? <EmptyState title="No services yet" text="Add one so members know when to come and can scan in." />
          : <>{list.map((s, i) => (
              <Card key={s.id}>
                <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                  <DateTile iso={s.startsAt} />
                  <div style={{ flex: 1 }}><b>{s.title}</b><p className="m">{s.topic}, {s.preacher}</p></div>
                </div>
                <ListRow title="Ushers" right={<b>{s.ushers}</b>} />
                <ListRow title="Follow-up" right={<Pill tone={s.countsForFollowUp ? 'ok' : 'w'}>{s.countsForFollowUp ? 'Counts' : 'Optional'}</Pill>} />
                {i === 0 && <SmallButton className="block" style={{ marginTop: 6, width: '100%' }} onClick={() => nav.go('att')}>Start attendance</SmallButton>}
              </Card>
            ))}</>}</Gate>
      )}
      <div className="pad"><Button onClick={() => nav.go('svc')}>Add service</Button></div>
    </>
  );
}

const OUTCOMES = ['Reached', 'No answer', 'Will return Sunday', 'Needs a visit'];

export function AdminAlerts() {
  const api = useApi(), toast = useToast(), { church } = useSession();
  const state = useLoad((a) => a.admin.followUps());
  const rule = useLoad((a) => a.churches.settings());
  const [openId, setOpenId] = useState<string | null>(null);
  const [outcome, setOutcome] = useState(OUTCOMES[0]!);
  const save = async () => {
    if (!openId) return;
    try { await api.admin.recordOutcome(openId, outcome); setOpenId(null); state.reload(); }
    catch (e) { toast(`Couldn’t save: ${e instanceof Error ? e.message : 'try again'}`); }
  };
  const n = rule.data?.alertRule ?? 2;
  const person = state.data?.find((x) => x.id === openId);
  return (
    <>
      <ScreenHeader title="Follow-up alerts" />
      <p className="m pad" style={{ marginTop: 6 }}>Alert after {n} missed services in a row. Change it in Settings.</p>
      <Gate state={state} skeletons={2}>{(list) => (church?.status === 'pending' || list.length === 0 || list.every((x) => x.outcome))
        ? <EmptyState title="No follow-ups waiting" text={`Members who miss ${n} services in a row appear here.`} />
        : (
          <Card>
            {list.map((a) => (
              <div key={a.id} style={{ padding: '12px 0', borderTop: '1px solid var(--line)' }}>
                <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                  <div className="av">{initials(a.name)}</div>
                  <div style={{ flex: 1 }}><b>{a.name}</b><p className="m">Missed {a.missed} in a row, {a.department}</p></div>
                  {a.outcome && <Pill tone="ok">{a.outcome}</Pill>}
                </div>
                {!a.outcome && (
                  <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                    <LinkButton variant="outline" href={`tel:${a.phone}`} flex={1}>Call</LinkButton>
                    <LinkButton variant="outline" href={`sms:${a.phone}`} flex={1}>Message</LinkButton>
                    <SmallButton style={{ flex: 1.6, padding: 6 }} onClick={() => { setOutcome(OUTCOMES[0]!); setOpenId(a.id); }}>Record outcome</SmallButton>
                  </div>
                )}
              </div>
            ))}
          </Card>
        )}</Gate>
      <Sheet open={!!openId} onClose={() => setOpenId(null)}>
        <h3>Record outcome</h3><p className="m" style={{ margin: '4px 0 12px' }}>{person?.name}</p>
        <ChipGroup options={OUTCOMES} value={outcome} onChange={setOutcome} />
        <Button onClick={save}>Save outcome</Button>
      </Sheet>
    </>
  );
}

export function AdminMore() {
  const nav = useNav();
  const items: { title: string; sub: string; go: () => void }[] = [
    { title: 'Funds', sub: 'Where money came from and where it went', go: () => nav.go('fnd') },
    { title: 'Invites and roles', sub: 'Role holders and pending invites', go: () => nav.go('inv') },
    { title: 'New announcement', sub: 'Notice, pin or urgent', go: () => nav.go('newann') },
    { title: 'Settings', sub: 'Church details, funds, alert rule', go: () => nav.go('set') },
    { title: 'Verification', sub: 'Status of your registration', go: () => nav.go('verification') },
  ];
  return (
    <>
      <ScreenHeader title="More" />
      <Card>{items.map((m) => <ListRow key={m.title} title={m.title} sub={m.sub} onClick={m.go} right={<span className="m">›</span>} />)}</Card>
      <RoleSwitch />
    </>
  );
}
