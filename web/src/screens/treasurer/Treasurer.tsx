import { useState } from 'react';
import { Button, ConfirmButton, SmallButton } from '../../components/ui/Button';
import { Icon } from '../../components/ui/Icon';
import { ChipGroup, Field, Segmented, UploadBox } from '../../components/ui/Controls';
import { Card, EmptyState, Gate, ListRow, Pill } from '../../components/ui/Card';
import { FlowTitle, ScreenHeader } from '../../components/layout/Layout';
import { Donut, MoneyBars } from '../../components/charts/Charts';
import { useApi } from '../../api/context';
import { DEFAULT_FUNDS } from '../../config';
import { useLoad } from '../../hooks/useLoad';
import { useNav } from '../../hooks/useNav';
import { ng, shortDate, sum } from '../../lib/format';
import { useToast } from '../../state/toast';
import type { FinanceRecord } from '../../types';

const RECORD_TONE = { approved: 'ok', pending: 'w', rejected: 'e' } as const;
const RECORD_LABEL = { approved: 'Approved', pending: 'Pending', rejected: 'Rejected' } as const;
const money = (r: FinanceRecord) => <b style={{ color: `var(--${r.amount > 0 ? 'ok' : 'err'})` }}>{r.amount > 0 ? '+' : '-'}{ng(Math.abs(r.amount))}</b>;

export function TreasurerOverview() {
  const nav = useNav();
  const state = useLoad((a) => a.finance.overview());
  const [side, setSide] = useState<'in' | 'out'>('in');
  return (
    <>
      <ScreenHeader title="Finance" />
      <Gate state={state}>{(o) => {
        const data = side === 'in' ? o.income : o.expense;
        return (
          <>
            <Card>
              <p className="m">Total balance</p>
              <div className="big" style={{ margin: '6px 0 4px' }}>{ng(o.balance)}</div>
              <p className="m" style={{ color: `var(--${o.monthDelta >= 0 ? 'ok' : 'err'})` }}>{o.monthDelta >= 0 ? 'Up' : 'Down'} {ng(Math.abs(o.monthDelta))} this month</p>
              <MoneyBars weeks={o.weeks} />
            </Card>
            <Card>
              <Segmented flush options={[{ value: 'in', label: 'Where it came from' }, { value: 'out', label: 'Where it went' }]} value={side} onChange={setSide} />
              <div style={{ height: 16 }} />
              <Donut data={data} center={ng(sum(data))} sub={side === 'in' ? 'Money in this month' : 'Money out this month'} />
            </Card>
            <div className="g2">
              {o.funds.map((f) => (
                <Card key={f.id}>
                  <p className="m">{f.name}</p><h3 style={{ marginTop: 4 }}>{ng(f.balance ?? 0)}</h3>
                  {f.target ? <><div className="bar"><i style={{ width: `${Math.min(100, ((f.balance ?? 0) / f.target) * 100)}%` }} /></div><p className="m" style={{ fontSize: 12 }}>Target {ng(f.target)}</p></> : null}
                </Card>
              ))}
            </div>
            <div className="g2">
              <Card><p className="m">Money in</p><h3 style={{ color: 'var(--ok)' }}>{ng(o.moneyIn)}</h3></Card>
              <Card><p className="m">Money out</p><h3 style={{ color: 'var(--err)' }}>{ng(o.moneyOut)}</h3></Card>
            </div>
            <Card>
              <h3>Recent records</h3>
              {o.recent.length === 0 && <p className="m" style={{ marginTop: 6 }}>Gifts and expenses you record appear here.</p>}
              {o.recent.map((r) => <ListRow key={r.id} title={r.title} sub={`${shortDate(r.createdAt)}, ${r.source}`} right={<Pill tone={RECORD_TONE[r.status]}>{RECORD_LABEL[r.status]}</Pill>} />)}
            </Card>
            {o.payout && <Card><ListRow title={o.payout.matched ? 'Paystack payout matched' : 'Paystack payout not matched'} sub={`${o.payout.label}, ${ng(o.payout.amount)}`} right={<Pill tone={o.payout.matched ? 'ok' : 'w'}>{o.payout.matched ? 'Matched' : 'Check'}</Pill>} /></Card>}
            <div className="pad"><Button onClick={() => nav.go('newrec')}>Add record</Button></div>
          </>
        );
      }}</Gate>
    </>
  );
}

export function TreasurerRecords() {
  const nav = useNav();
  const state = useLoad((a) => a.finance.records());
  const [type, setType] = useState<'All' | 'Money in' | 'Money out'>('All');
  const [fund, setFund] = useState('All funds');
  return (
    <>
      <ScreenHeader title="Records" />
      <Gate state={state}>{(list) => {
        const funds = ['All funds', ...Array.from(new Set(list.map((r) => r.fund)))];
        const shown = list.filter((r) => (type === 'All' || (type === 'Money in') === r.amount > 0) && (fund === 'All funds' || r.fund === fund));
        return (
          <>
            <div className="pad" style={{ marginTop: 14 }}><ChipGroup options={['All', 'Money in', 'Money out'] as const} value={type} onChange={setType} /></div>
            <div className="pad"><ChipGroup options={funds} value={funds.includes(fund) ? fund : 'All funds'} onChange={setFund} /></div>
            {shown.length === 0 ? <EmptyState title="No records match" text={list.length ? 'Try different filters.' : 'Gifts and expenses you record appear here.'} />
              : <Card style={{ marginTop: 0 }}>{shown.map((r) => <ListRow key={r.id} title={r.title} sub={`${shortDate(r.createdAt)}, ${r.fund}, ${r.source}`} right={money(r)} />)}</Card>}
          </>
        );
      }}</Gate>
      <div className="pad"><Button onClick={() => nav.go('newrec')}>Add record</Button></div>
    </>
  );
}

export function TreasurerApprovals() {
  const api = useApi(), toast = useToast();
  const state = useLoad((a) => a.finance.expenses());
  const decide = async (id: string, approve: boolean) => {
    try { await api.finance.decideExpense(id, approve); toast(approve ? 'Expense approved' : 'Expense rejected'); state.reload(); }
    catch (e) { toast(`Couldn’t update: ${e instanceof Error ? e.message : 'try again'}`); }
  };
  return (
    <>
      <ScreenHeader title="Approvals" />
      <p className="m pad" style={{ marginTop: 6 }}>A second authorised person approves every expense.</p>
      <Gate state={state} skeletons={2}>{(list) => list.length === 0
        ? <EmptyState title="Nothing to approve" text="Expenses waiting for a second approver appear here." />
        : <>{list.map((e) => (
            <Card key={e.id}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                <div style={{ width: 56, height: 56, borderRadius: 14, background: 'var(--line)', display: 'grid', placeItems: 'center', color: 'var(--mute)', flex: 'none' }}><Icon name="file" /></div>
                <div style={{ flex: 1 }}><b>{e.title}</b><p className="m">{e.fund}, {shortDate(e.createdAt)}, by {e.submittedBy}</p></div>
                <b>{ng(e.amount)}</b>
              </div>
              {e.status !== 'pending' ? (
                <>
                  <p style={{ marginTop: 12 }}><Pill tone={e.status === 'approved' ? 'ok' : 'e'}>{e.status === 'approved' ? 'Approved' : 'Rejected'}</Pill></p>
                  {e.status === 'approved' && <p className="m">Approved records can’t be deleted, only corrected with a new entry.</p>}
                </>
              ) : e.submittedByMe ? (
                <p className="m" style={{ marginTop: 12 }}>Waiting for another approver. You can’t approve your own record.</p>
              ) : (
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                  <SmallButton style={{ flex: 1 }} onClick={() => decide(e.id, true)}>Approve</SmallButton>
                  <ConfirmButton label="Reject" className="" style={{ flex: 1 }} onConfirm={() => decide(e.id, false)} />
                </div>
              )}
            </Card>
          ))}</>}</Gate>
    </>
  );
}

export function TreasurerReports() {
  const api = useApi(), toast = useToast();
  const funds = useLoad((a) => a.giving.funds());
  const [period, setPeriod] = useState('This month'), [fund, setFund] = useState('All funds');
  const state = useLoad((a) => a.finance.report({ period, fund }), [period, fund]);
  const names = ['All funds', ...(funds.data && funds.data.length ? funds.data.map((f) => f.name) : DEFAULT_FUNDS)];
  const exportIt = async () => {
    try { await api.finance.exportReport({ period, fund, format: 'pdf' }); toast('Report exported'); }
    catch (e) { toast(`Couldn’t export: ${e instanceof Error ? e.message : 'try again'}`); }
  };
  return (
    <>
      <ScreenHeader title="Reports" />
      <div className="pad" style={{ marginTop: 14 }}><ChipGroup options={['This month', 'Last month', 'Custom']} value={period} onChange={setPeriod} /></div>
      <div className="pad"><ChipGroup options={names} value={fund} onChange={setFund} /></div>
      <Gate state={state} skeletons={2}>{(r) => (
        <>
          <Card style={{ marginTop: 0 }}>
            <h3>Summary</h3>
            <ListRow title="Opening balance" right={<b>{ng(r.opening)}</b>} />
            <ListRow title="Money in" right={<b style={{ color: 'var(--ok)' }}>{ng(r.moneyIn)}</b>} />
            <ListRow title="Money out" right={<b style={{ color: 'var(--err)' }}>{ng(r.moneyOut)}</b>} />
            <ListRow title="Closing balance" right={<b>{ng(r.closing)}</b>} />
          </Card>
          <Card>
            <h3>By fund</h3>
            {r.byFund.length === 0 && <p className="m" style={{ marginTop: 6 }}>No activity in this period.</p>}
            {r.byFund.map((f) => <ListRow key={f.name} title={f.name} right={<b>{ng(f.amount)}</b>} />)}
          </Card>
          <Card><ListRow title="Payout matching" sub="Paystack payouts against records" right={<Pill tone={r.payoutsMatched ? 'ok' : 'w'}>{r.payoutsMatched ? 'All matched' : 'Check'}</Pill>} /></Card>
        </>
      )}</Gate>
      <div className="pad"><Button onClick={exportIt}>Export report</Button></div>
    </>
  );
}

export function NewRecordScreen() {
  const api = useApi(), nav = useNav(), toast = useToast();
  const funds = useLoad((a) => a.giving.funds());
  const names = funds.data && funds.data.length ? funds.data.map((f) => f.name) : DEFAULT_FUNDS;
  const [kind, setKind] = useState<'Cash gift' | 'Expense'>('Cash gift');
  const [fund, setFund] = useState(''), [amount, setAmount] = useState(''), [date, setDate] = useState(''), [desc, setDesc] = useState('');
  const [receipt, setReceipt] = useState<File | undefined>();
  const submit = async () => {
    const n = Number(amount.replace(/[^\d.]/g, ''));
    if (!n || !date) { toast('Couldn’t submit: add an amount and a date'); return; }
    const expense = kind === 'Expense';
    try {
      await api.finance.addRecord({ kind: expense ? 'expense' : 'gift', fund: fund || names[0]!, amount: n, date, description: desc.trim(), receipt });
      nav.exit('treasurer', expense ? 'approvals' : 'records', 'Record submitted');
    } catch (e) { toast(`Couldn’t submit: ${e instanceof Error ? e.message : 'try again'}`); }
  };
  return (
    <>
      <FlowTitle title="New record" onBack={() => nav.exit('treasurer', 'records')} />
      <div className="fl"><span>Type</span><ChipGroup options={['Cash gift', 'Expense'] as const} value={kind} onChange={setKind} style={{ marginTop: 6 }} /></div>
      <div className="fl"><span>Fund</span><ChipGroup options={names} value={names.includes(fund) ? fund : names[0]!} onChange={setFund} style={{ marginTop: 6 }} /></div>
      <Field label="Amount (₦)" value={amount} onChange={setAmount} inputMode="decimal" placeholder="Amount in naira" />
      <Field label="Date" type="date" value={date} onChange={setDate} />
      <Field label="Description" value={desc} onChange={setDesc} />
      <UploadBox label="Add receipt photo" fileName={receipt?.name} onFile={setReceipt} />
      {kind === 'Expense' && <p className="m" style={{ marginTop: 10 }}>Expenses need a second person to approve them.</p>}
      <Button onClick={submit}>Submit</Button>
    </>
  );
}
