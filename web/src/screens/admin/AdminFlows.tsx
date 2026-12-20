import { useEffect, useState } from 'react';
import { Button, ConfirmButton, SmallButton } from '../../components/ui/Button';
import { ChipGroup, EditableChips, Field, Segmented, Toggle } from '../../components/ui/Controls';
import { Card, Gate, ListRow } from '../../components/ui/Card';
import { FlowTitle } from '../../components/layout/Layout';
import { Donut, QrCode } from '../../components/charts/Charts';
import { useApi } from '../../api/context';
import { DEMO_ENABLED } from '../../config';
import { useLoad } from '../../hooks/useLoad';
import { useNav } from '../../hooks/useNav';
import { useOnline } from '../../hooks/useOnline';
import { ng, sum } from '../../lib/format';
import { useToast } from '../../state/toast';
import type { AttendanceSession, ChurchSettings } from '../../types';

export function ManageServiceScreen() {
  const api = useApi(), nav = useNav(), toast = useToast();
  const [f, setF] = useState({ date: '', topic: '', preacher: '', readings: '', classes: '', ushers: '' });
  const [counts, setCounts] = useState(true);
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const save = async () => {
    if (!f.date || !f.topic.trim()) { toast('Couldn’t save: add the date and topic'); return; }
    try { await api.admin.saveService({ ...f, countsForFollowUp: counts }); nav.exit('admin', 'services', 'Service saved'); }
    catch (e) { toast(`Couldn’t save: ${e instanceof Error ? e.message : 'try again'}`); }
  };
  return (
    <>
      <FlowTitle title="Manage service" onBack={() => nav.exit('admin', 'services')} />
      <Field label="Date and time" type="datetime-local" value={f.date} onChange={set('date')} />
      <Field label="Topic" value={f.topic} onChange={set('topic')} placeholder="e.g. A New Season" />
      <Field label="Preacher" value={f.preacher} onChange={set('preacher')} />
      <Field label="Bible readings" value={f.readings} onChange={set('readings')} placeholder="e.g. Isaiah 43:19" />
      <Field label="Classes" value={f.classes} onChange={set('classes')} placeholder="e.g. Adults, Children, Youth" />
      <Field label="Ushers on duty" value={f.ushers} onChange={set('ushers')} />
      <div style={{ marginTop: 12 }}><ListRow title="Counts for follow-up" sub="Turn off for optional weekday services" right={<Toggle on={counts} onChange={setCounts} label="Counts for follow-up" />} /></div>
      <Button onClick={save}>Save service</Button>
    </>
  );
}

export function AttendanceScreen() {
  const api = useApi(), nav = useNav(), toast = useToast(), online = useOnline();
  const state = useLoad((a) => a.attendance.session());
  const [simOffline, setSimOffline] = useState(false);
  const [done, setDone] = useState<Set<string>>(new Set());
  const { setData } = state, open = state.data?.open;
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => { api.attendance.session().then(setData, () => { /* keep last value */ }); }, 5000);
    return () => clearInterval(t);
  }, [open, api, setData]);
  const start = async () => { try { setData(await api.attendance.start()); toast('Attendance started'); } catch (e) { toast(`Couldn’t start: ${e instanceof Error ? e.message : 'try again'}`); } };
  const mark = async (id: string) => {
    try { const r = await api.attendance.markPresent(id); setDone((p) => new Set(p).add(id)); setData({ ...(state.data as AttendanceSession), count: r.count }); }
    catch (e) { toast(`Couldn’t mark present: ${e instanceof Error ? e.message : 'try again'}`); }
  };
  const offline = !online || simOffline;
  return (
    <>
      <FlowTitle title="Attendance" sub={state.data?.title} onBack={() => nav.exit('admin', 'services')} />
      <Gate state={state} skeletons={2}>{(s) => (
        <div style={{ margin: '0 -16px' }}>
          <Card style={{ textAlign: 'center', margin: '16px 16px 0' }}>
            <QrCode src={s.qrDataUrl} />
            <p className="m" style={{ marginTop: 10 }}>Show this on the projector. The code expires after the service.</p>
            <div className="big" style={{ marginTop: 12 }}>{s.count}</div><p className="m">of {s.total} members checked in</p>
          </Card>
          <div style={{ padding: '0 16px' }}>
            {s.open ? <div className="ok2">Attendance is open. Each scan updates the count.</div> : <Button onClick={start}>Start attendance</Button>}
          </div>
          <Card style={{ margin: '14px 16px 0' }}>
            <h3>Mark by hand</h3>
            {s.walkIns.length === 0 && <p className="m" style={{ marginTop: 6 }}>People without phones appear here so an usher can mark them present.</p>}
            {s.walkIns.map((w) => (
              <ListRow key={w.id} title={w.name} sub={w.note} right={done.has(w.id) ? <SmallButton variant="outline" disabled>Present</SmallButton> : <SmallButton variant="outline" onClick={() => mark(w.id)}>Mark present</SmallButton>} />
            ))}
            {DEMO_ENABLED && <ListRow title="Simulate offline" sub="Attendance saves and syncs later" right={<Toggle on={simOffline} onChange={setSimOffline} label="Simulate offline" />} />}
          </Card>
          {offline && <div style={{ padding: '0 16px' }}><div className="ok2" role="status" style={{ background: '#f8e8cc', color: 'var(--warn)' }}>Offline. Attendance is saved and syncs later.</div></div>}
        </div>
      )}</Gate>
    </>
  );
}

const ROLE_OPTIONS = ['Treasurer', 'Usher', 'Pastor', 'Group leader'] as const;

export function InvitesRolesScreen() {
  const api = useApi(), nav = useNav(), toast = useToast();
  const state = useLoad((a) => a.admin.roles());
  const [role, setRole] = useState<(typeof ROLE_OPTIONS)[number]>('Treasurer');
  const [contact, setContact] = useState('');
  const act = async (fn: () => Promise<void>, msg: string) => { try { await fn(); toast(msg); state.reload(); } catch (e) { toast(`Couldn’t update: ${e instanceof Error ? e.message : 'try again'}`); } };
  const send = async () => {
    if (!contact.trim()) { toast('Couldn’t send: add a phone number or email'); return; }
    await act(() => api.admin.sendInvite({ role, contact: contact.trim() }), 'Invite sent'); setContact('');
  };
  return (
    <>
      <FlowTitle title="Invites and roles" onBack={() => nav.exit('admin', 'more')} />
      <div style={{ margin: '0 -16px' }}>
        <Gate state={state} skeletons={2}>{(d) => (
          <>
            <Card style={{ marginTop: 16 }}>
              <h3>Role holders</h3>
              {d.holders.length === 0 && <p className="m" style={{ marginTop: 6 }}>No one has a role yet.</p>}
              {d.holders.map((h) => <ListRow key={h.id} title={h.name} sub={h.role} right={<ConfirmButton label="Remove" onConfirm={() => act(() => api.admin.removeRole(h.id), 'Role removed')} />} />)}
            </Card>
            {d.invites.length > 0 && (
              <Card>
                <h3>Pending invites</h3>
                {d.invites.map((i) => <ListRow key={i.id} title={i.contact} sub={`${i.role}, expires in ${i.expiresInDays} days`} right={<SmallButton variant="outline" onClick={() => act(() => api.admin.resendInvite(i.id), 'Invite sent')}>Resend</SmallButton>} />)}
              </Card>
            )}
          </>
        )}</Gate>
        <Card>
          <h3>New invite</h3>
          <div className="fl"><span>Role</span><ChipGroup options={ROLE_OPTIONS} value={role} onChange={setRole} style={{ marginTop: 6 }} /></div>
          <Field label="Phone number or email" value={contact} onChange={setContact} />
          <Button onClick={send}>Send invite</Button>
        </Card>
      </div>
    </>
  );
}

export function SettingsScreen() {
  const api = useApi(), nav = useNav(), toast = useToast();
  const state = useLoad((a) => a.churches.settings());
  const [s, setS] = useState<ChurchSettings | null>(null);
  useEffect(() => { if (state.data) setS(state.data); }, [state.data]);
  const save = async () => { if (!s) return; try { await api.churches.saveSettings(s); nav.exit('admin', 'more', 'Settings saved'); } catch (e) { toast(`Couldn’t save: ${e instanceof Error ? e.message : 'try again'}`); } };
  return (
    <>
      <FlowTitle title="Settings" onBack={() => nav.exit('admin', 'more')} />
      {s && (
        <>
          <Field label="Church name" value={s.name} onChange={(v) => setS({ ...s, name: v })} />
          <Field label="Denomination" value={s.denomination} onChange={(v) => setS({ ...s, denomination: v })} />
          <h3 style={{ marginTop: 18 }}>Funds</h3><EditableChips items={s.funds} onChange={(funds) => setS({ ...s, funds })} label="fund" />
          <h3 style={{ marginTop: 14 }}>Departments</h3><EditableChips items={s.departments} onChange={(departments) => setS({ ...s, departments })} label="department" />
          <div className="card" style={{ margin: '16px 0 0' }}>
            <div className="row" style={{ border: 0 }}>
              <div><b>Alert rule</b><p className="m">Missed services in a row</p></div>
              <button type="button" className="sm o" aria-label="Fewer" onClick={() => setS({ ...s, alertRule: Math.max(1, s.alertRule - 1) })}>-</button>
              <b style={{ minWidth: 20, textAlign: 'center' }} aria-live="polite">{s.alertRule}</b>
              <button type="button" className="sm o" aria-label="More" onClick={() => setS({ ...s, alertRule: Math.min(6, s.alertRule + 1) })}>+</button>
            </div>
          </div>
          <Button onClick={save}>Save</Button>
        </>
      )}
      {!s && !state.error && <div className="card sk" aria-hidden="true" style={{ margin: '16px 0 0' }} />}
      {state.error && <p className="m" role="alert" style={{ marginTop: 16 }}>{state.error}</p>}
    </>
  );
}

const CATEGORIES = ['General', 'Events', 'Duties', 'Weddings'] as const;

export function NewAnnouncementScreen() {
  const api = useApi(), nav = useNav(), toast = useToast();
  const [title, setTitle] = useState(''), [message, setMessage] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('General');
  const [pinned, setPinned] = useState(false), [urgent, setUrgent] = useState(false);
  const publish = async () => {
    if (!title.trim()) { toast('Couldn’t publish: add a title'); return; }
    try { await api.admin.publishAnnouncement({ title: title.trim(), message: message.trim(), category, pinned, urgent }); nav.exit('admin', 'more', 'Published'); }
    catch (e) { toast(`Couldn’t publish: ${e instanceof Error ? e.message : 'try again'}`); }
  };
  return (
    <>
      <FlowTitle title="New announcement" onBack={() => nav.exit('admin', 'more')} />
      <Field label="Title" value={title} onChange={setTitle} />
      <Field label="Message" value={message} onChange={setMessage} />
      <div className="fl"><span>Category</span><ChipGroup options={CATEGORIES} value={category} onChange={setCategory} style={{ marginTop: 6 }} /></div>
      <div style={{ marginTop: 10 }}>
        <ListRow title="Pin to top" right={<Toggle on={pinned} onChange={setPinned} label="Pin to top" />} />
        <ListRow title="Urgent" sub="Also sends a notification" right={<Toggle on={urgent} onChange={setUrgent} label="Urgent" />} />
      </div>
      <Button onClick={publish}>Publish</Button>
    </>
  );
}

export function FundsScreen() {
  const nav = useNav();
  const [period, setPeriod] = useState<'This month' | 'Last month' | 'This year'>('This month');
  const [side, setSide] = useState<'in' | 'out'>('in');
  const state = useLoad((a) => a.admin.fundsSummary(period), [period]);
  return (
    <>
      <FlowTitle title="Funds" sub="Money in, money out and targets" onBack={() => nav.exit('admin', 'more')} />
      <ChipGroup options={['This month', 'Last month', 'This year'] as const} value={period} onChange={setPeriod} style={{ marginTop: 14 }} />
      <div style={{ margin: '0 -16px' }}>
        <Gate state={state} skeletons={2}>{(d) => {
          const data = side === 'in' ? d.income : d.expense;
          return (
            <>
              <Card style={{ margin: '0 16px' }}>
                <Segmented flush options={[{ value: 'in', label: 'Where it came from' }, { value: 'out', label: 'Where it went' }]} value={side} onChange={setSide} />
                <div style={{ height: 16 }} />
                <Donut data={data} center={ng(sum(data))} sub={side === 'in' ? `Money in, ${period.toLowerCase()}` : `Money out, ${period.toLowerCase()}`} />
              </Card>
              <Card>
                <h3>Fund balances</h3>
                {d.funds.length === 0 && <p className="m" style={{ marginTop: 6 }}>Funds you set up appear here.</p>}
                {d.funds.map((f) => (
                  <div className="row" key={f.id}>
                    <div><b>{f.name}</b>
                      {f.target ? <><div className="bar" style={{ margin: '8px 0 2px' }}><i style={{ width: `${Math.min(100, ((f.balance ?? 0) / f.target) * 100)}%` }} /></div><p className="m" style={{ fontSize: 12 }}>Target {ng(f.target)}</p></> : <p className="m">No target</p>}
                    </div>
                    <b>{ng(f.balance ?? 0)}</b>
                  </div>
                ))}
              </Card>
              <div style={{ padding: '0 16px' }}><Button variant="olive" onClick={() => nav.go('set')}>Edit funds</Button></div>
            </>
          );
        }}</Gate>
      </div>
    </>
  );
}

