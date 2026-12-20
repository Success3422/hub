import { Button, SmallButton } from '../../components/ui/Button';
import { Icon } from '../../components/ui/Icon';
import { Avatar, Card, Gate, ListRow, Pill } from '../../components/ui/Card';
import { ChurchBar } from '../../components/layout/Layout';
import { useLoad } from '../../hooks/useLoad';
import { useNav } from '../../hooks/useNav';
import { greeting, shortDate, weekdayTime } from '../../lib/format';
import { useSession } from '../../state/session';
import type { StreakSide } from '../../types';

function Tile({ title, side, bg, sub }: { title: string; side: StreakSide; bg: string; sub: string }) {
  return (
    <div className="stk" style={{ background: bg }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Icon name="flame" /><span style={{ fontSize: 13, opacity: 0.9 }}>{title}</span>
      </div>
      <div className="big" style={{ fontSize: 48, marginTop: 10, color: '#fff' }}>{side.count}</div>
      <p style={{ fontSize: 13, opacity: 0.92, minHeight: 36 }}>{sub}</p>
      <div className="dots" aria-hidden="true">{side.recent.slice(-7).map((on, i) => <i key={i} className={on ? 'on' : ''} />)}</div>
    </div>
  );
}

export function MemberHome() {
  const nav = useNav(), s = useSession();
  const state = useLoad((a) => a.member.home());
  const first = state.data?.firstName || s.displayName.split(' ')[0] || '';
  return (
    <>
      <div className="hero">
        <div className="pic" /><ChurchBar glass />
        <h1>{greeting()}{first ? ',' : ''}{first && <><br />{first}</>}</h1>
      </div>
      <Gate state={state}>{(h) => {
        const { attendance: att, giving: giv } = h.streaks, ns = h.nextService;
        const broken = giv.count === 0 && giv.endedAt !== null && !giv.doneThisWeek;
        return (
          <>
            <Card className="up">
              <p className="m">Next service</p>
              <h2 style={{ margin: '4px 0 2px' }}>{ns ? weekdayTime(ns.startsAt) : 'No service scheduled'}</h2>
              {ns ? <><p>{ns.topic}</p><p className="m">Preacher: {ns.preacher}</p></> : <p className="m">Your church will post the next one here.</p>}
              <Button onClick={() => nav.tab('member', 'scan')}>Scan to attend</Button>
            </Card>

            {broken && (
              <Card style={{ background: '#FBF1DE', boxShadow: 'none' }}>
                <b style={{ color: 'var(--warn)' }}>Your giving streak ended at {giv.endedAt} weeks</b>
                <p style={{ color: 'var(--warn)', marginTop: 2 }}>A new one starts with your next gift. No pressure, give when you can.</p>
                <SmallButton style={{ marginTop: 10 }} onClick={() => nav.tab('member', 'give')}>Give</SmallButton>
              </Card>
            )}

            <div className="g2">
              <Tile title="Attendance" side={att} bg="linear-gradient(145deg,#5b5c37,var(--olive))"
                sub={att.count === 0 ? 'Scan in this Sunday to start a streak.' : att.doneThisWeek ? 'weeks in a row. You’re in for this week.' : 'weeks in a row. Scan in this Sunday to keep it going.'} />
              <Tile title="Giving" side={giv} bg={giv.count ? 'linear-gradient(145deg,#c06a24,var(--amber))' : 'linear-gradient(145deg,#9a9482,#7a7566)'}
                sub={giv.count ? (giv.count > 1 ? 'weeks in a row.' : 'week. A new streak has started.') : giv.endedAt !== null ? `Ended at ${giv.endedAt} weeks. Best so far: ${giv.best}.` : 'Give this week to start a streak.'} />
            </div>

            <Card>
              <h3>This week</h3>
              <ListRow title="Attend service" sub={ns ? `Next: ${weekdayTime(ns.startsAt)}` : 'No service scheduled'} right={att.doneThisWeek ? <Pill tone="ok">Done</Pill> : <Pill tone="w">Not yet</Pill>} />
              <ListRow title="Give" sub={giv.doneThisWeek ? 'Gift received' : 'Any fund counts'} right={giv.doneThisWeek ? <Pill tone="ok">Done</Pill> : <Pill tone="w">Not yet</Pill>} />
            </Card>

            {h.recap && (
              <Card style={{ background: 'linear-gradient(135deg,var(--olive),#2b2c1a)', color: '#fff' }}>
                <p style={{ opacity: 0.75 }}>{h.recap.month} recap</p>
                <h2 style={{ margin: '4px 0 14px' }}>You showed up</h2>
                <div style={{ display: 'flex', gap: 22 }}>
                  <Stat n={String(h.recap.attended)} l="services" />
                  <Stat n={String(h.recap.gifts)} l="gifts" />
                  {h.recap.attendanceTopPct !== null && <Stat n={`${h.recap.attendanceTopPct}%`} l="top of members" />}
                </div>
                <div style={{ marginTop: 14 }}>{h.recap.badges.map((b) => <span className="bdg" key={b}>{b}</span>)}</div>
                <SmallButton style={{ background: '#fff', color: 'var(--olive)', marginTop: 6 }} onClick={() => nav.go('recap')}>View recap</SmallButton>
              </Card>
            )}

            <Card>
              <h3 role="button" tabIndex={0} style={{ cursor: 'pointer' }} onClick={() => nav.go('ann')} onKeyDown={(e) => { if (e.key === 'Enter') nav.go('ann'); }}>Latest notices ›</h3>
              {h.notices.length === 0 && <p className="m" style={{ marginTop: 6 }}>No notices yet.</p>}
              {h.notices.slice(0, 3).map((n) => <ListRow key={n.id} title={n.title} sub={shortDate(n.createdAt)} right={n.pinned ? <Pill tone="w">Pinned</Pill> : undefined} />)}
            </Card>

            <Card>
              <h3>Leaders and ushers</h3>
              {h.leaders.length === 0 && <p className="m" style={{ marginTop: 6 }}>Leaders will appear here.</p>}
              {h.leaders.map((l, i) => <ListRow key={l.id} lead={<Avatar name={l.name} style={i % 2 ? { background: 'var(--amber)' } : undefined} />} title={l.name} sub={l.title} />)}
            </Card>
          </>
        );
      }}</Gate>
    </>
  );
}

function Stat({ n, l }: { n: string; l: string }) {
  return <div><div className="big" style={{ fontSize: 36, color: '#fff' }}>{n}</div><p style={{ fontSize: 13, opacity: 0.8 }}>{l}</p></div>;
}
