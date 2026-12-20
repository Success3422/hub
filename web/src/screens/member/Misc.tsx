import { useEffect, useState } from 'react';
import { Button, SmallButton } from '../../components/ui/Button';
import { Icon } from '../../components/ui/Icon';
import { ChipGroup, Field, Toggle } from '../../components/ui/Controls';
import { Avatar, Card, EmptyState, Gate, ListRow, Pill } from '../../components/ui/Card';
import { Sheet } from '../../components/ui/Sheet';
import { RoleSwitch } from '../../components/ui/RoleSwitch';
import { FlowTitle, ScreenHeader } from '../../components/layout/Layout';
import { useApi } from '../../api/context';
import { TABS } from '../../config-tabs';
import { useLoad } from '../../hooks/useLoad';
import { useNav } from '../../hooks/useNav';
import { ng, shortDate, timeAgo } from '../../lib/format';
import { useSession } from '../../state/session';
import { useToast } from '../../state/toast';
import type { GiftRecord, ProfilePrefs } from '../../types';

export function MemberProfile() {
  const api = useApi(), s = useSession(), nav = useNav(), toast = useToast();
  const state = useLoad((a) => a.member.profile());
  const [prefs, setPrefs] = useState<ProfilePrefs | null>(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (state.data) setPrefs({ contactConsent: state.data.contactConsent, givingReminders: state.data.givingReminders }); }, [state.data]);
  const startEdit = () => { if (!state.data) return; setName(state.data.name); setPhone(state.data.phone); setEditing(true); };
  const saveEdit = async () => {
    if (!name.trim() || phone.replace(/\D/g, '').length < 10) { toast('Add your name and a valid phone number, e.g. 0803 000 0000'); return; }
    setBusy(true);
    try {
      const r = await api.member.updateProfile({ name: name.trim(), phone: phone.trim() });
      if (state.data) state.setData({ ...state.data, name: r.name, phone: r.phone });
      setEditing(false); toast('Profile updated');
    } catch (e) { toast(`Couldn’t update profile: ${e instanceof Error ? e.message : 'try again'}`); }
    finally { setBusy(false); }
  };
  const save = async () => { if (!prefs) return; try { await api.member.saveProfile(prefs); toast('Saved'); } catch (e) { toast(`Couldn’t save: ${e instanceof Error ? e.message : 'try again'}`); } };
  const logout = async () => { try { await api.auth.logout(); } catch { /* sign out locally anyway */ } s.signOut(); nav.landing(); };
  return (
    <>
      <ScreenHeader title="Profile" />
      <Gate state={state} skeletons={2}>{(p) => (
        <>
          <Card style={{ textAlign: 'center' }}>
            <Avatar name={p.name || s.displayName} style={{ width: 72, height: 72, fontSize: 24, margin: '0 auto 10px' }} />
            <h3>{p.name || s.displayName || 'Your name'}</h3><p className="m">{p.phone}</p>
            {p.email ? <p className="m">{p.email}</p> : null}
            {!editing && <SmallButton variant="outline" style={{ marginTop: 12 }} onClick={startEdit}>Edit profile</SmallButton>}
          </Card>
          {editing && (
            <Card>
              <h3>Edit profile</h3>
              <Field label="Full name" value={name} onChange={setName} placeholder="Your full name" />
              <Field label="Phone number" value={phone} onChange={setPhone} placeholder="+234 800 000 0000" inputMode="tel" />
              {p.email ? <ListRow title="Email" sub={p.email} /> : null}
              <Button variant="olive" disabled={busy} onClick={saveEdit}>{busy ? 'Saving…' : 'Save changes'}</Button>
              <Button variant="white" disabled={busy} style={{ marginTop: 4 }} onClick={() => setEditing(false)}>Cancel</Button>
            </Card>
          )}
          <Card>
            <h3>My churches</h3>
            {p.churches.length === 0 && <p className="m" style={{ marginTop: 6 }}>You haven’t joined a church yet.</p>}
            {p.churches.map((m) => <ListRow key={m.church.id} title={m.church.name} sub={m.membership === 'approved' ? (m.since ? `Member since ${m.since}` : 'Member') : 'Waiting for approval'} right={<Pill tone={m.membership === 'approved' ? 'ok' : 'w'}>{m.membership === 'approved' ? 'Approved' : 'Pending'}</Pill>} />)}
          </Card>
          <RoleSwitch />
          <Card>
            <h3>Preferences</h3>
            <ListRow title="Church can contact me" sub="Calls and messages" right={<Toggle label="Church can contact me" on={prefs?.contactConsent ?? false} onChange={(v) => setPrefs((x) => x && { ...x, contactConsent: v })} />} />
            <ListRow title="Giving reminders" sub="Monthly, optional" right={<Toggle label="Giving reminders" on={prefs?.givingReminders ?? false} onChange={(v) => setPrefs((x) => x && { ...x, givingReminders: v })} />} />
          </Card>
        </>
      )}</Gate>
      <div className="pad">
        <Button variant="olive" onClick={save}>Save</Button>
        <Button variant="danger" style={{ marginTop: 4 }} onClick={logout}>Log out</Button>
      </div>
    </>
  );
}

export function AnnouncementsScreen() {
  const nav = useNav();
  const state = useLoad((a) => a.member.announcements());
  const [cat, setCat] = useState('All');
  return (
    <>
      <FlowTitle title="Announcements" onBack={() => nav.exit('member', 'home')} />
      <Gate state={state} skeletons={2}>{(list) => {
        const cats = ['All', ...Array.from(new Set(list.map((a) => a.category)))];
        const shown = list.filter((a) => cat === 'All' || a.category === cat);
        return (
          <>
            <ChipGroup options={cats} value={cats.includes(cat) ? cat : 'All'} onChange={setCat} style={{ marginTop: 14 }} />
            <div style={{ margin: '0 -16px' }}>
              {shown.length === 0 ? <EmptyState title="No announcements" text="Notices from your church appear here." />
                : <Card style={{ margin: '0 16px' }}>{shown.map((a) => <ListRow key={a.id} title={a.title} sub={shortDate(a.createdAt)} right={<Pill tone={a.pinned ? 'w' : 'ok'}>{a.pinned ? 'Pinned' : a.category}</Pill>} />)}</Card>}
            </div>
          </>
        );
      }}</Gate>
    </>
  );
}

export function NotificationsScreen() {
  const nav = useNav();
  const state = useLoad((a) => a.member.notifications());
  const go = (action?: 'recap' | 'invite' | 'home') => { if (action === 'recap') nav.go('recap'); else if (action === 'invite') nav.go('invite'); else if (action === 'home') nav.exit('member', 'home'); };
  return (
    <>
      <FlowTitle title="Notifications" sub="Newest first" onBack={() => nav.exit('member', 'home')} />
      <div style={{ margin: '0 -16px' }}>
        <Gate state={state} skeletons={2}>{(list) => list.length === 0
          ? <EmptyState title="You’re all caught up" text="Reminders, receipts and church updates show here." />
          : <Card style={{ margin: '16px 16px 0' }}>{list.map((n) => <ListRow key={n.id} title={n.title} sub={timeAgo(n.createdAt)} onClick={n.action ? () => go(n.action) : undefined} right={<Pill tone={n.tone}>{n.badge}</Pill>} />)}</Card>}</Gate>
      </div>
    </>
  );
}

export function InviteScreen() {
  const api = useApi(), nav = useNav(), s = useSession(), toast = useToast();
  const state = useLoad((a) => a.member.invite());
  return (
    <>
      <FlowTitle title="You’re invited" onBack={() => nav.go('notif')} />
      <div style={{ margin: '0 -16px' }}>
        {state.loading && !state.data && state.data === null && !state.error ? <div className="card sk" aria-hidden="true" />
          : state.error ? <EmptyState title="Couldn’t load the invitation" text={state.error} />
          : !state.data ? <EmptyState title="No invitation waiting" text="When a church invites you to a role, it shows here." />
          : (
            <>
              <Card style={{ textAlign: 'center', marginTop: 16 }}><Avatar name={state.data.church} style={{ width: 64, height: 64, margin: '0 auto 10px' }} /><h3>{state.data.church}</h3></Card>
              <Card>
                <ListRow title="Role" right={<b>{state.data.role}</b>} />
                <ListRow title="Sent by" right={<b>{state.data.sentBy}</b>} />
                <ListRow title="Expires" right={<b>In {state.data.expiresInDays} days</b>} />
              </Card>
              <div className="pad" style={{ padding: '0 16px' }}>
                <Button onClick={async () => {
                  try { const r = await api.member.acceptInvite(state.data!.id); s.setRole(r.role); nav.exit(r.role, TABS[r.role][0].slug, 'Role accepted'); }
                  catch (e) { toast(`Couldn’t accept: ${e instanceof Error ? e.message : 'try again'}`); }
                }}>Accept role</Button>
              </div>
            </>
          )}
      </div>
    </>
  );
}

function RecapCard({ n, label, sub }: { n: string; label: string; sub: string }) {
  return <div className="rs2"><b className="n">{n}</b><b>{label}</b><p style={{ opacity: 0.75, fontSize: 14, marginTop: 2 }}>{sub}</p></div>;
}

export function RecapScreen() {
  const nav = useNav(), toast = useToast();
  const state = useLoad((a) => a.member.recap());
  const share = async (badges: string[]) => {
    try { await navigator.share?.({ title: 'My Hub badges', text: badges.join(', ') }); } catch { /* cancelled */ }
    toast('Badges shared');
  };
  return (
    <div className="dn" style={{ margin: 'calc(-16px - env(safe-area-inset-top,0px)) -20px 0', paddingTop: 'calc(20px + env(safe-area-inset-top,0px))' }}>
      <div style={{ textAlign: 'left' }}>
        <button type="button" className="bk" aria-label="Back" onClick={() => nav.exit('member', 'home')} style={{ background: 'rgba(255,255,255,.14)', borderColor: 'rgba(255,255,255,.3)', color: '#fff' }}>‹</button>
      </div>
      {state.data === null ? (
        <p style={{ marginTop: 40, opacity: 0.8 }}>{state.error ?? (state.loading ? 'Loading your recap…' : 'Your recap will be ready at the start of next month.')}</p>
      ) : (
        <>
          <p style={{ opacity: 0.75, marginTop: 18 }}>Your {state.data.month}</p>
          <h2 style={{ fontSize: 40, letterSpacing: '-.04em', marginTop: 4 }}>You showed up.</h2>
          <RecapCard n={`${state.data.attended} of ${state.data.totalServices}`} label="Services attended" sub={state.data.attended >= state.data.totalServices ? 'You didn’t miss a week this month.' : `You missed ${state.data.totalServices - state.data.attended}.`} />
          {state.data.attendanceTopPct !== null && <RecapCard n={`Top ${state.data.attendanceTopPct}%`} label="Of members for attendance" sub={`Early bird: you checked in before service ${state.data.earlyBirdCount} times.`} />}
          <RecapCard n={`${state.data.gifts} gifts`} label="Cheerful giver" sub={`You gave ${state.data.gifts} times this month.${state.data.givingTopPct !== null ? ` Top ${state.data.givingTopPct}% of givers for consistency.` : ''}`} />
          <div style={{ marginTop: 16 }}>{state.data.badges.map((b) => <span className="bdg" key={b}>{b}</span>)}</div>
          <p style={{ opacity: 0.7, fontSize: 13, marginTop: 6 }}>Only you can see your rank. Amounts are never compared.</p>
          <Button variant="white" onClick={() => share(state.data!.badges)}>Share my badges</Button>
        </>
      )}
    </div>
  );
}

export function MyGivingScreen() {
  const nav = useNav();
  const state = useLoad((a) => a.giving.history());
  const [fund, setFund] = useState('All');
  const [open, setOpen] = useState<GiftRecord | null>(null);
  const { church } = useSession();
  return (
    <>
      <FlowTitle title="My giving" sub="Only you and authorised finance staff can see this." onBack={() => nav.tab('member', 'give')} />
      <Gate state={state} skeletons={2}>{(list) => {
        const funds = ['All', ...Array.from(new Set(list.map((g) => g.fund)))];
        const shown = list.filter((g) => fund === 'All' || g.fund === fund);
        return (
          <>
            <ChipGroup options={funds} value={funds.includes(fund) ? fund : 'All'} onChange={setFund} style={{ marginTop: 14 }} />
            <div style={{ margin: '0 -16px' }}>
              {shown.length === 0 ? <EmptyState title="No gifts yet" text="Your gifts and receipts will be listed here." />
                : <Card>{shown.map((g) => <ListRow key={g.id} title={`${g.fund}, ${ng(g.amount)}`} sub={`${shortDate(g.createdAt)}, ${g.receiptNo}`} right={<SmallButton variant="outline" onClick={() => setOpen(g)}>View receipt</SmallButton>} />)}</Card>}
            </div>
          </>
        );
      }}</Gate>
      <Sheet open={!!open} onClose={() => setOpen(null)}>
        {open && (
          <>
            <div style={{ textAlign: 'center' }}>
              <div className="chk" style={{ marginTop: 6 }}><Icon name="check" /></div>
              <h3>Receipt {open.receiptNo}</h3>
              <div className="big" style={{ fontSize: 36, margin: '8px 0' }}>{ng(open.amount)}</div>
            </div>
            <ListRow title="Church" right={<b>{church?.name ?? ''}</b>} />
            <ListRow title="Fund" right={<b>{open.fund}</b>} />
            <ListRow title="Date" right={<b>{shortDate(open.createdAt)}</b>} />
            <ListRow title="Paid with" right={<b>{open.method}</b>} />
            <Button onClick={async () => { try { await navigator.share?.({ title: `Receipt ${open.receiptNo}`, text: `${ng(open.amount)} to ${open.fund}` }); } catch { /* cancelled */ } }}>Share receipt</Button>
          </>
        )}
      </Sheet>
    </>
  );
}

