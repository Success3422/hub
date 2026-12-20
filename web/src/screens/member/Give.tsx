import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Button, SmallButton } from '../../components/ui/Button';
import { Icon, type IconName } from '../../components/ui/Icon';
import { Avatar } from '../../components/ui/Card';
import { Sheet } from '../../components/ui/Sheet';
import { useApi } from '../../api/context';
import { DEFAULT_FUNDS, FUND_DESC, QUICK_AMOUNTS, RULER_MAX, RULER_STEP, TICK_PX } from '../../config';
import { useLoad } from '../../hooks/useLoad';
import { useNav } from '../../hooks/useNav';
import { ng, num } from '../../lib/format';
import { useSession } from '../../state/session';
import { useToast } from '../../state/toast';
import type { Fund, GiveResult } from '../../types';

const fundIcon = (name: string): IconName =>
  ({ Tithe: 'church', Offering: 'give', Welfare: 'users', Building: 'home' } as Record<string, IconName>)[name] ?? 'give';

/** Drag-to-scrub amount ruler. Snaps in steps and follows `value` when it changes from outside. */
function AmountRuler({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const emitted = useRef(value), lock = useRef(false), release = useRef<number | undefined>(undefined);
  const ticks = useMemo(() => Array.from({ length: RULER_MAX / RULER_STEP + 1 }, (_, i) => i), []);
  const posFor = (v: number) => Math.min(RULER_MAX / RULER_STEP, v / RULER_STEP) * TICK_PX;
  /** Ignore scroll events caused by our own scrolling until the ruler has settled. */
  const hold = (ms: number) => { lock.current = true; window.clearTimeout(release.current); release.current = window.setTimeout(() => { lock.current = false; }, ms); };
  useLayoutEffect(() => { if (el.current) el.current.scrollLeft = posFor(value); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => window.clearTimeout(release.current), []);
  useEffect(() => {
    if (value === emitted.current) return;
    emitted.current = value; hold(400);
    el.current?.scrollTo({ left: posFor(value), behavior: 'smooth' });
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const onScroll = () => {
    if (!el.current) return;
    if (lock.current) { hold(160); return; }
    const v = Math.min(RULER_MAX / RULER_STEP, Math.round(el.current.scrollLeft / TICK_PX)) * RULER_STEP;
    emitted.current = v; onChange(v);
  };
  return (
    <div className="rl" ref={el} tabIndex={0} role="slider" aria-label="Amount" aria-valuemin={0} aria-valuemax={RULER_MAX} aria-valuenow={value} aria-valuetext={ng(value)} onScroll={onScroll}>
      <div className="rr">
        {ticks.map((i) => <b key={i} className={`t${i % 10 === 0 ? ' x' : i % 5 === 0 ? ' m5' : ''}`}>{i > 0 && i % 10 === 0 && <em>{i}k</em>}</b>)}
      </div>
    </div>
  );
}

/** Slide-to-give control. Drag the handle to the end, or press Enter or Space on it. */
function SlideToGive({ disabled, busy, onComplete }: { disabled: boolean; busy: boolean; onComplete: () => void }) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x0: number; d: number } | null>(null);
  const [x, setX] = useState(0), [snap, setSnap] = useState(true);
  const max = () => Math.max(0, (track.current?.clientWidth ?? 0) - 64);
  const finish = () => { setSnap(true); setX(max()); setTimeout(onComplete, 280); };
  if (busy) {
    return <div className="sl busy" style={{ margin: 0 }}><span className="spin" /><span className="lb" style={{ padding: 0, opacity: 1 }}>Processing payment…</span></div>;
  }
  const p = max() ? x / max() : 0;
  return (
    <div ref={track} className={`sl${disabled ? ' off' : ''}`} style={{ margin: 0, '--p': p } as CSSProperties}>
      <span className="lb">Slide to give</span>
      <button type="button" className="hd" aria-label="Give with Paystack" style={{ transform: `translateX(${x}px)`, transition: snap ? undefined : 'none' }}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x0: e.clientX, d: 0 }; setSnap(false); }}
        onPointerMove={(e) => { if (!drag.current) return; const d = Math.max(0, Math.min(max(), e.clientX - drag.current.x0)); drag.current.d = d; setX(d); }}
        onPointerUp={() => { if (!drag.current) return; const d = drag.current.d; drag.current = null; setSnap(true); if (d > max() * 0.8) finish(); else setX(0); }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); finish(); } }}>
        <Icon name="give" />
      </button>
    </div>
  );
}

function DialPad({ open, fund, initial, onClose, onUse }: { open: boolean; fund: string; initial: number; onClose: () => void; onUse: (v: number) => void }) {
  const [digits, setDigits] = useState('');
  useEffect(() => { if (open) setDigits(''); }, [open]);
  const press = (k: string) => setDigits((d) => (k === '⌫' ? d.slice(0, -1) : (d + k).replace(/^0+/, '')).slice(0, 8));
  return (
    <Sheet open={open} onClose={onClose}>
      <h3>Enter amount</h3><p className="m">to {fund}</p>
      <div className="am" style={{ margin: '14px 0 10px', fontSize: 54 }}><span className="cu">₦</span><span style={{ opacity: digits ? 1 : 0.4 }}>{num(digits ? Number(digits) : initial)}</span></div>
      <div className="key" style={{ padding: 0, margin: 0 }}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k, i) => (
          <button key={i} type="button" aria-label={k === '' ? undefined : k === '⌫' ? 'Delete' : k} disabled={k === ''} onClick={() => press(k)}>{k}</button>
        ))}
      </div>
      <Button onClick={() => onUse(digits ? Number(digits) : initial)}>Use this amount</Button>
    </Sheet>
  );
}

function GiveSuccess({ fund, amount, result, onDone }: { fund: string; amount: number; result: GiveResult; onDone: () => void }) {
  const { displayName, church } = useSession();
  const first = displayName.split(' ')[0];
  return (
    <div className="dn">
      <svg className="ring" viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="48" r="44" /><path d="M30 49l13 13 24-27" /></svg>
      <p style={{ opacity: 0.75 }}>Thank you{first ? `, ${first}` : ''}</p>
      <div className="big" style={{ fontSize: 60, margin: '6px 0 4px' }}>{ng(amount)}</div>
      <p style={{ opacity: 0.75 }}>given to {fund}</p>
      {result.givingStreak > 0 && <p style={{ marginTop: 14 }}><span className="bdg">Giving streak: {result.givingStreak} week{result.givingStreak > 1 ? 's' : ''}</span></p>}
      <div className="tk">
        <div className="row"><div className="m">Church</div><b>{church?.name ?? ''}</b></div>
        {result.receiptNo && <div className="row"><div className="m">Receipt</div><b>{result.receiptNo}</b></div>}
        <div className="row"><div className="m">Paid with</div><b>Paystack</b></div>
      </div>
      <Button variant="white" onClick={onDone}>Done</Button>
    </div>
  );
}

export function MemberGive() {
  const api = useApi(), nav = useNav(), toast = useToast(), { church } = useSession();
  const funds = useLoad((a) => a.giving.funds());
  const list: Fund[] = funds.data && funds.data.length ? funds.data : DEFAULT_FUNDS.map((n) => ({ id: n, name: n }));
  const [fundName, setFundName] = useState<string>('');
  const fund = list.find((f) => f.name === fundName) ?? list[0]!;
  const [amount, setAmount] = useState(10000);
  const [pad, setPad] = useState(false);
  const [status, setStatus] = useState<'idle' | 'busy' | 'done'>('idle');
  const [result, setResult] = useState<GiveResult | null>(null);
  const [slideKey, setSlideKey] = useState(0);

  const give = async () => {
    setStatus('busy');
    try { setResult(await api.giving.give({ fund: fund.name, amount })); setStatus('done'); }
    catch (e) { setStatus('idle'); setSlideKey((k) => k + 1); toast(`Couldn’t complete the payment: ${e instanceof Error ? e.message : 'try again'}`); }
  };

  if (status === 'done' && result) {
    return <GiveSuccess fund={fund.name} amount={amount} result={result} onDone={() => { setStatus('idle'); setResult(null); setAmount(10000); }} />;
  }
  const target = fund.target && fund.balance !== undefined ? { raised: fund.balance, goal: fund.target } : null;
  return (
    <div className="gv">
      <div className="gh">
        <Avatar name={church?.name ?? 'Hub'} />
        <div className="gn"><b>{church?.name ?? 'Your church'}</b><p className="m" style={{ color: 'var(--ok)' }}>{church?.status === 'pending' ? 'Pending verification' : 'Verified'}</p></div>
        <SmallButton variant="outline" style={{ minHeight: 40, padding: '6px 14px' }} onClick={() => nav.go('mg')}>History</SmallButton>
      </div>
      <div className="fg4">
        {list.map((f) => (
          <button key={f.id} type="button" className={`ft${f.name === fund.name ? ' on' : ''}`} aria-pressed={f.name === fund.name} onClick={() => setFundName(f.name)}>
            <span className="fi"><Icon name={fundIcon(f.name)} /></span>{f.name}
          </button>
        ))}
      </div>
      <div className="amb">
        <div className="am" role="button" tabIndex={0} aria-label="Type an amount" style={{ cursor: 'pointer' }} onClick={() => setPad(true)} onKeyDown={(e) => { if (e.key === 'Enter') setPad(true); }}>
          <span className="cu">₦</span><span>{num(amount)}</span>
        </div>
        <p className="m">to {fund.name}{FUND_DESC[fund.name] ? `, ${FUND_DESC[fund.name]}` : ''}</p>
      </div>
      <div className="rw"><AmountRuler value={amount} onChange={setAmount} /></div>
      <div className="qg">
        {QUICK_AMOUNTS.map((n) => <button key={n} type="button" className={n === amount ? 'on' : ''} onClick={() => setAmount(n)}>{n / 1000}k</button>)}
        <button type="button" className="dl" aria-label="Type an amount" onClick={() => setPad(true)}><Icon name="dial" size={24} strokeWidth={3.4} /></button>
      </div>
      {target && (
        <div style={{ padding: '0 16px' }}>
          <div className="bar" style={{ margin: '0 0 6px' }}><i style={{ width: `${Math.min(100, (target.raised / target.goal) * 100)}%` }} /></div>
          <p className="m" style={{ textAlign: 'center', fontSize: 13 }}>{fund.name}: {ng(target.raised)} of {ng(target.goal)}</p>
        </div>
      )}
      <div className="gs">
        <SlideToGive key={slideKey} disabled={amount <= 0} busy={status === 'busy'} onComplete={give} />
        <p className="m" style={{ textAlign: 'center', marginTop: 10, fontSize: 13 }}>Secured by Paystack.</p>
      </div>
      <DialPad open={pad} fund={fund.name} initial={amount} onClose={() => setPad(false)} onUse={(v) => { setAmount(v); setPad(false); }} />
    </div>
  );
}
