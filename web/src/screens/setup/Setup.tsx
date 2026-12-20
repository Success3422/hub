import { useRef, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Icon, type IconName } from '../../components/ui/Icon';
import { ChipGroup, EditableChips, Field, Segmented, UploadBox } from '../../components/ui/Controls';
import { Gate } from '../../components/ui/Card';
import { FlowTitle } from '../../components/layout/Layout';
import { useApi } from '../../api/context';
import { DEFAULT_DEPARTMENTS, DEFAULT_FUNDS, DEMO_ENABLED } from '../../config';
import { useNav } from '../../hooks/useNav';
import { useLoad } from '../../hooks/useLoad';
import { useToast } from '../../state/toast';
import type { ChurchStatus } from '../../types';

export function ChurchProfileScreen() {
  const nav = useNav(), api = useApi(), toast = useToast();
  const [f, setF] = useState({ name: '', denomination: '', branch: '', address: '' });
  const [logo, setLogo] = useState<File | undefined>();
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const next = async () => {
    if (!f.name.trim()) { toast('Couldn’t continue: add your church name'); return; }
    try { await api.churches.register({ ...f, logo }); nav.go('cver'); }
    catch (e) { toast(`Couldn’t save: ${e instanceof Error ? e.message : 'try again'}`); }
  };
  return (
    <>
      <FlowTitle title="Church profile" onBack={() => nav.go('verify')} step={1} />
      <Field label="Church name" value={f.name} onChange={set('name')} placeholder="Your church’s name" />
      <Field label="Denomination" value={f.denomination} onChange={set('denomination')} placeholder="e.g. Pentecostal" />
      <Field label="Branch" value={f.branch} onChange={set('branch')} placeholder="e.g. Ikeja" />
      <Field label="Address" value={f.address} onChange={set('address')} placeholder="Street, city" />
      <UploadBox label="Add church logo" fileName={logo?.name} onFile={setLogo} />
      <Button onClick={next}>Next</Button>
    </>
  );
}

const STATUS: Record<ChurchStatus, { icon: IconName; title: string; text: string; bg: string; fg: string }> = {
  pending: { icon: 'clock', title: 'In review', text: 'We’re checking your documents. This usually takes 1 to 2 days, and you can keep setting up.', bg: '#FBF1DE', fg: 'var(--warn)' },
  verified: { icon: 'check', title: 'Your church is verified', text: 'Members can now find your church and give online.', bg: '#E3F3EA', fg: 'var(--ok)' },
  rejected: { icon: 'x', title: 'We couldn’t verify this yet', text: 'Upload a clear photo of the full registration page and submit again.', bg: '#FBE4E1', fg: 'var(--err)' },
};

/** `mode="setup"` is step 2 of church setup. `mode="status"` is the same screen opened later from More. */
export function VerifyChurchScreen({ mode }: { mode: 'setup' | 'status' }) {
  const nav = useNav(), api = useApi(), toast = useToast();
  const state = useLoad((a) => a.churches.verification());
  const [preview, setPreview] = useState<ChurchStatus | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const upload = async (file: File | undefined) => {
    if (!file) return;
    try { await api.churches.uploadProof(file); setPicked(file.name); state.reload(); toast('Request sent'); }
    catch (e) { toast(`Couldn’t upload: ${e instanceof Error ? e.message : 'try again'}`); }
  };
  const back = () => (mode === 'setup' ? nav.go('cprof') : nav.exit('admin', 'more'));
  return (
    <>
      <FlowTitle title="Verify your church" sub="Upload your registration so members know your church is real." onBack={back} step={mode === 'setup' ? 2 : undefined} />
      <Gate state={state} skeletons={2}>{(v) => {
        const st = preview ?? v.status, c = STATUS[st], done = st === 'pending' ? 1 : 3;
        const labels = ['Submitted', 'In review', st === 'pending' ? 'Decision' : st === 'verified' ? 'Approved' : 'Rejected'];
        const name = picked ?? v.fileName;
        return (
          <>
            <div className="up2" style={{ marginTop: 0, display: 'flex', gap: 12, alignItems: 'center', textAlign: 'left', borderStyle: 'solid', borderColor: 'var(--line)', background: '#fff' }}>
              <div className="av" style={{ background: 'var(--cream)', color: 'var(--olive)' }}><Icon name="file" /></div>
              <div style={{ flex: 1 }}><b style={{ color: 'var(--ink)' }}>{name ?? 'Registration certificate'}</b><p className="m">{name ? 'Uploaded' : 'Not uploaded yet'}</p></div>
              <button type="button" className="sm o" onClick={() => input.current?.click()}>{name ? 'Replace' : 'Upload'}</button>
              <input ref={input} type="file" accept="image/*,application/pdf" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
            <div className="vs" style={{ background: c.bg }}>
              <div className="vi" style={{ background: c.fg }}><Icon name={c.icon} /></div>
              <h3 style={{ marginTop: 14 }}>{c.title}</h3>
              <p style={{ marginTop: 4, opacity: 0.8 }}>{st === 'rejected' && v.reason ? v.reason : c.text}</p>
              <div className="tl">{labels.map((l, i) => <div key={l} className={`${i < done ? 'd' : i === done ? 'c' : ''} ${st === 'rejected' && i === 2 ? 'x' : ''}`}><i /><span>{l}</span></div>)}</div>
            </div>
            {DEMO_ENABLED && (
              <>
                <p className="m" style={{ margin: '18px 0 6px' }}>Preview a status</p>
                <Segmented flush options={[{ value: 'pending', label: 'Pending' }, { value: 'verified', label: 'Verified' }, { value: 'rejected', label: 'Rejected' }]} value={st} onChange={setPreview} />
              </>
            )}
            <Button onClick={() => (st === 'rejected' ? input.current?.click() : mode === 'setup' ? nav.go('cpay') : back())}>
              {st === 'rejected' ? 'Upload again' : mode === 'setup' ? 'Submit' : 'Done'}
            </Button>
          </>
        );
      }}</Gate>
    </>
  );
}

export function PayoutScreen() {
  const nav = useNav(), api = useApi(), toast = useToast();
  const [kind, setKind] = useState<'Bank' | 'Mobile money'>('Bank');
  const [provider, setProvider] = useState(''), [acct, setAcct] = useState('');
  const [name, setName] = useState('');
  const go = async () => {
    if (name) { nav.go('cfund'); return; }
    if (!provider.trim() || !acct.trim()) { toast('Couldn’t connect: add the provider and account number'); return; }
    try {
      const r = await api.churches.connectPayout({ kind: kind === 'Bank' ? 'bank' : 'mobile', provider: provider.trim(), accountNumber: acct.trim() });
      if (r.accountName) setName(r.accountName); else nav.go('cfund');
    } catch (e) { toast(`Couldn’t connect: ${e instanceof Error ? e.message : 'check the details'}`); }
  };
  return (
    <>
      <FlowTitle title="Payout account" sub="Gifts are paid straight into this account." onBack={() => nav.go('cver')} step={3} />
      <ChipGroup options={['Bank', 'Mobile money'] as const} value={kind} onChange={setKind} style={{ marginTop: 14 }} />
      <Field label={kind === 'Bank' ? 'Bank' : 'Mobile money provider'} value={provider} onChange={setProvider} />
      <Field label="Account number" value={acct} onChange={setAcct} inputMode="numeric" />
      {name && <div className="ok2">Account name: {name}</div>}
      <Button onClick={go}>{name ? 'Continue' : 'Connect'}</Button>
    </>
  );
}

export function FundsDepartmentsScreen() {
  const nav = useNav(), api = useApi(), toast = useToast();
  const [funds, setFunds] = useState(DEFAULT_FUNDS), [deps, setDeps] = useState(DEFAULT_DEPARTMENTS);
  const finish = async () => {
    try { await api.churches.saveFundsDepartments({ funds, departments: deps }); nav.exit('admin', 'dashboard', 'Church created'); }
    catch (e) { toast(`Couldn’t save: ${e instanceof Error ? e.message : 'try again'}`); }
  };
  return (
    <>
      <FlowTitle title="Departments and funds" sub="Suggested to start. Remove any, or add your own." onBack={() => nav.go('cpay')} step={4} />
      <h3 style={{ marginTop: 18 }}>Funds</h3><EditableChips items={funds} onChange={setFunds} label="fund" />
      <h3 style={{ marginTop: 14 }}>Departments</h3><EditableChips items={deps} onChange={setDeps} label="department" />
      <Button onClick={finish}>Finish</Button>
    </>
  );
}
