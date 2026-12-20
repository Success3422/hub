import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Icon } from '../../components/ui/Icon';
import { Field, Toggle } from '../../components/ui/Controls';
import { ListRow } from '../../components/ui/Card';
import { FlowTitle } from '../../components/layout/Layout';
import { useApi } from '../../api/context';
import { DEMO_ENABLED } from '../../config';
import { TABS, ROLE_LABEL, ROLES } from '../../config-tabs';
import { useNav } from '../../hooks/useNav';
import { getPending, setPending } from '../../lib/pending';
import { useSession } from '../../state/session';
import { useToast } from '../../state/toast';
import type { AccountType, Role } from '../../types';

export function AccountTypeScreen() {
  const nav = useNav(), s = useSession();
  const opts: { id: AccountType; title: string; text: string; icon: 'church' | 'user' }[] = [
    { id: 'church', title: 'Church', text: 'Register your church and manage members, attendance and giving.', icon: 'church' },
    { id: 'individual', title: 'Individual', text: 'Join your church, scan in and give.', icon: 'user' },
  ];
  return (
    <>
      <FlowTitle title="How will you use Hub?" sub="You can change this later in settings." onBack={nav.landing} />
      {opts.map((o) => (
        <button key={o.id} type="button" className={`opt${s.accountType === o.id ? ' on' : ''}`} aria-pressed={s.accountType === o.id} onClick={() => s.setAccountType(o.id)}>
          <div className="av"><Icon name={o.icon} /></div>
          <div style={{ textAlign: 'left' }}><b>{o.title}</b><p className="m">{o.text}</p></div>
        </button>
      ))}
      <Button onClick={() => nav.go('signup')}>Continue</Button>
    </>
  );
}

export function SignUpScreen() {
  const nav = useNav(), s = useSession(), api = useApi(), toast = useToast();
  const church = s.accountType === 'church';
  const [f, setF] = useState({ name: '', phone: '', email: '', password: '' });
  const [consent, setConsent] = useState(true);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const submit = async () => {
    if (!f.name.trim() || !f.phone.trim() || !f.email.trim() || f.password.length < 8) { toast('Couldn’t continue: add your name, phone, email and a password of 8+ characters'); return; }
    setBusy(true);
    try {
      await api.auth.signUp({ accountType: s.accountType, name: f.name.trim(), phone: f.phone.trim(), email: f.email.trim(), password: f.password, contactConsent: consent });
      setPending('email', f.email.trim());
      nav.go('verify');
    } catch (e) { toast(`Couldn’t create account: ${e instanceof Error ? e.message : 'try again'}`); } finally { setBusy(false); }
  };
  return (
    <>
      <FlowTitle title={church ? 'Create your admin account' : 'Create your account'} sub={church ? 'You’ll be the first admin of your church.' : undefined} onBack={() => nav.go('acct')} />
      <Field label={church ? 'Your name' : 'Full name'} value={f.name} onChange={set('name')} placeholder="Your full name" />
      <Field label="Phone number" value={f.phone} onChange={set('phone')} placeholder="+234 800 000 0000" inputMode="tel" />
      <Field label="Email" value={f.email} onChange={set('email')} type="email" placeholder="name@example.com" />
      <Field label="Password" value={f.password} onChange={set('password')} type="password" placeholder="At least 8 characters" />
      <div style={{ marginTop: 14 }}>
        <ListRow title={church ? 'I agree to the privacy terms' : 'Church can contact me'} sub={church ? undefined : 'I agree to the privacy terms'} right={<Toggle on={consent} onChange={setConsent} label="Consent" />} />
      </div>
      <Button disabled={busy} onClick={submit}>{busy ? 'Creating…' : 'Create account'}</Button>
    </>
  );
}

export function VerifyScreen() {
  const nav = useNav(), s = useSession(), api = useApi(), toast = useToast();
  const [left, setLeft] = useState(30);
  const [busy, setBusy] = useState(false);
  const email = getPending('email');
  useEffect(() => { if (left <= 0) return; const t = setTimeout(() => setLeft((l) => l - 1), 1000); return () => clearTimeout(t); }, [left]);
  const submit = async () => {
    setBusy(true);
    try {
      await api.auth.verifyCode('');
      const church = s.accountType === 'church';
      s.signIn(church ? 'admin' : 'member');
      nav.go(church ? 'cprof' : 'find');
    } catch (e) { toast(`Couldn’t verify: ${e instanceof Error ? e.message : 'open the link in your email, then tap Verify again'}`); } finally { setBusy(false); }
  };
  const resend = async () => {
    try { await api.auth.resendCode(); setLeft(30); toast('Verification email sent'); }
    catch (e) { toast(`Couldn’t resend: ${e instanceof Error ? e.message : 'try again'}`); }
  };
  return (
    <>
      <FlowTitle title="Verify your email" sub={`We sent a verification link to ${email || 'your email'}. Open it, then come back and tap Verify.`} onBack={() => nav.go('signup')} />
      {left > 0 ? <p className="m" style={{ marginTop: 14 }}>Resend email in 0:{String(left).padStart(2, '0')}</p>
        : <button type="button" className="lk" onClick={resend}>Resend verification email</button>}
      <Button disabled={busy} onClick={submit}>{busy ? 'Checking…' : 'Verify'}</Button>
    </>
  );
}

export function LoginScreen() {
  const nav = useNav(), s = useSession(), api = useApi(), toast = useToast();
  const [id, setId] = useState(''), [pw, setPw] = useState('');
  const [hint, setHint] = useState<Role>('member');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const { role } = await api.auth.login({ identifier: id.trim(), password: pw, roleHint: DEMO_ENABLED ? hint : undefined });
      s.signIn(role);
      nav.tab(role, TABS[role][0].slug);
    } catch (e) { toast(`Couldn’t log in: ${e instanceof Error ? e.message : 'check your details'}`); } finally { setBusy(false); }
  };
  return (
    <>
      <FlowTitle title="Welcome back" sub={DEMO_ENABLED ? 'Log in with your email, or pick a demo account below and tap Log in with the password empty.' : 'Log in with your email.'} onBack={nav.landing} />
      <Field label="Email" value={id} onChange={setId} type="email" placeholder="name@example.com" />
      <Field label="Password" value={pw} onChange={setPw} type="password" placeholder="Your password" />
      <button type="button" className="lk" onClick={() => nav.go('reset')}>Forgot password?</button>
      <Button disabled={busy} onClick={submit}>{busy ? 'Logging in…' : 'Log in'}</Button>
      {DEMO_ENABLED && (
        <>
          <p className="m" style={{ margin: '18px 0 8px' }}>Demo accounts</p>
          <div>{ROLES.map((r) => <button key={r} type="button" className={`chip${hint === r ? ' on' : ''}`} aria-pressed={hint === r} onClick={() => setHint(r)}>{ROLE_LABEL[r]}</button>)}</div>
        </>
      )}
    </>
  );
}

export function ResetScreen() {
  const nav = useNav(), api = useApi(), toast = useToast();
  const [id, setId] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try { await api.auth.requestReset(id.trim()); toast('Reset link sent. Check your email.'); }
    catch (e) { toast(`Couldn’t send reset link: ${e instanceof Error ? e.message : 'try again'}`); }
    finally { setBusy(false); }
  };
  return (
    <>
      <FlowTitle title="Reset password" sub="We’ll email you a link to set a new password." onBack={() => nav.go('login')} />
      <Field label="Email" value={id} onChange={setId} type="email" placeholder="name@example.com" />
      <Button disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Send reset link'}</Button>
    </>
  );
}
