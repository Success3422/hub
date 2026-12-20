import { useEffect, useRef, useState } from 'react';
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
import type { AccountType, GoogleResult, Role } from '../../types';


/** Official multicolour G mark, sized to sit with the button label. */
function GoogleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true" style={{ flex: 'none' }}>
      <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
    </svg>
  );
}

/**
 * Google sign-in shared by login and sign-up. Routes by backend truth:
 * incomplete profile -> complete-profile, in a church -> straight in,
 * otherwise -> account type (profile already done, no password step).
 */
function useGoogle() {
  const nav = useNav(), s = useSession(), api = useApi(), toast = useToast();
  const [busy, setBusy] = useState(false);
  const route = (r: GoogleResult) => {
    s.signIn(r.role);
    if (r.accountType) s.setAccountType(r.accountType);
    setPending('name', r.name);
    setPending('phone', r.phone);
    if (!r.profileComplete) { nav.go('complete'); return; }
    setPending('profileDone', '1');
    setPending('hasChurch', r.hasChurch ? '1' : '');
    // Super admins choose how to continue; never forced into super.
    if (r.roles?.includes('super')) { nav.go('rolechoice'); return; }
    if (r.hasChurch) nav.tab(r.role, TABS[r.role][0].slug);
    else nav.go('acct');
  };
  const start = async () => {
    setBusy(true);
    try {
      route(await api.auth.signInWithGoogle());
    } catch (e) {
      toast(`Couldn’t sign in with Google: ${e instanceof Error ? e.message : 'try again'}`);
    } finally { setBusy(false); }
  };
  return { busy, start, route };
}

function GoogleButton({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <>
      <p className="m" style={{ margin: '18px 0 0', textAlign: 'center' }}>or</p>
      <Button variant="white" disabled={busy} onClick={onClick}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
        <GoogleMark />{busy ? 'Opening Google…' : 'Continue with Google'}
      </Button>
    </>
  );
}

export function CompleteProfileScreen() {
  const nav = useNav(), s = useSession(), api = useApi(), toast = useToast();
  const google = useGoogle();
  const [name, setName] = useState(getPending('name'));
  const [phone, setPhone] = useState(getPending('phone'));
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!name.trim() || phone.replace(/\D/g, '').length < 10) {
      toast('Add your name and a valid phone number, e.g. 0803 000 0000');
      return;
    }
    setBusy(true);
    try {
      const r = await api.auth.completeProfile({
        name: name.trim(), phone: phone.trim(), accountType: s.accountType,
      });
      toast('Profile saved');
      google.route(r);
    } catch (e) {
      toast(`Couldn’t save profile: ${e instanceof Error ? e.message : 'try again'}`);
    } finally { setBusy(false); }
  };
  return (
    <>
      <FlowTitle title="Complete your profile" sub="Google confirmed your email. Add your name and phone number to finish. No password needed." onBack={nav.landing} />
      <Field label="Full name" value={name} onChange={setName} placeholder="Your full name" />
      <Field label="Phone number" value={phone} onChange={setPhone} placeholder="+234 800 000 0000" inputMode="tel" />
      <Button disabled={busy} onClick={submit}>{busy ? 'Saving…' : 'Continue'}</Button>
    </>
  );
}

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
      <Button onClick={() => {
        if (getPending('profileDone') === '1') nav.go(s.accountType === 'church' ? 'cprof' : 'find');
        else nav.go('signup');
      }}>Continue</Button>
    </>
  );
}

/** Shown after sign-in only to Hub super admins: pick the view to
 * continue in. The choice is remembered for the session and can be
 * changed later from Profile (Switch view). */
export function RoleChoiceScreen() {
  const nav = useNav(), s = useSession();
  const [choice, setChoice] = useState<'super' | 'individual'>('individual');
  const opts: { id: 'super' | 'individual'; title: string; text: string; icon: 'shield' | 'user' }[] = [
    { id: 'individual', title: 'Continue as individual', text: 'Use Hub as a member of your church: home, attendance, giving and your profile.', icon: 'user' },
    { id: 'super', title: 'Continue as Hub super admin', text: 'Review church registrations and see every church on Hub.', icon: 'shield' },
  ];
  return (
    <>
      <FlowTitle title="How do you want to continue?" sub="You can switch later from your profile." onBack={nav.landing} />
      {opts.map((o) => (
        <button key={o.id} type="button" className={`opt${choice === o.id ? ' on' : ''}`} aria-pressed={choice === o.id} onClick={() => setChoice(o.id)}>
          <div className="av"><Icon name={o.icon} /></div>
          <div style={{ textAlign: 'left' }}><b>{o.title}</b><p className="m">{o.text}</p></div>
        </button>
      ))}
      <Button onClick={() => {
        if (choice === 'super') { s.setRole('super'); nav.tab('super', 'queue'); }
        else if (getPending('hasChurch') === '1') { s.setRole('member'); nav.tab('member', 'home'); }
        else { s.setRole('member'); nav.go('acct'); }
      }}>Continue</Button>
    </>
  );
}

export function SignUpScreen() {
  const nav = useNav(), s = useSession(), api = useApi(), toast = useToast();
  const google = useGoogle();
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
      setPending('phone', f.phone.trim());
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
      <GoogleButton busy={google.busy} onClick={google.start} />
    </>
  );
}

export function VerifyScreen() {
  const nav = useNav(), s = useSession(), api = useApi(), toast = useToast();
  const [code, setCode] = useState('');
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const setDigit = (i: number, v: string) => {
    const digits = v.replace(/\D/g, '');
    if (!digits) {
      setCode((c) => (c.slice(0, i) + ' ' + c.slice(i + 1)).slice(0, 6));
      return;
    }
    const next = (code.padEnd(6, ' ').slice(0, i) + digits + code.slice(i + digits.length)).slice(0, 6);
    setCode(next);
    boxes.current[Math.min(i + digits.length, 5)]?.focus();
  };
  const [left, setLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [sendError, setSendError] = useState('');
  const email = getPending('email');
  const church = s.accountType === 'church';
  const proceed = () => {
    s.signIn(church ? 'admin' : 'member');
    nav.go(church ? 'cprof' : 'find');
  };
  const request = async () => {
    setSendError('');
    try {
      await api.auth.resendCode();
      setSent(true);
      setLeft(60);
      toast('Code sent. Check your email');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'try again';
      setSendError(msg);
      toast(`Couldn’t send code: ${msg}`);
    }
  };
  // Send the first code as soon as the screen opens.
  useEffect(() => { void request(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (left <= 0) return; const t = setTimeout(() => setLeft((l) => l - 1), 1000); return () => clearTimeout(t); }, [left]);
  const submit = async () => {
    if (!/^\d{6}$/.test(code.replace(/\s/g, ''))) { toast('Enter the 6-digit code from your email'); return; }
    setBusy(true);
    try {
      await api.auth.verifyCode(code.replace(/\s/g, ''));
      toast('Email verified');
      proceed();
    } catch (e) { toast(`Couldn’t verify: ${e instanceof Error ? e.message : 'check the code and try again'}`); } finally { setBusy(false); }
  };
  return (
    <>
      <FlowTitle title="Verify your email" sub={sent ? `We emailed a 6-digit code to ${email || 'your email'}. It expires in 10 minutes.` : `We’ll email a 6-digit code to ${email || 'your email'}.`} onBack={() => nav.go('signup')} />
      <div className="otp" role="group" aria-label="Verification code">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <input key={i} ref={(el) => { boxes.current[i] = el; }}
            value={(code[i] ?? '').trim()} inputMode="numeric" autoComplete={i === 0 ? 'one-time-code' : 'off'}
            aria-label={`Digit ${i + 1}`}
            onChange={(e) => setDigit(i, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Backspace' && !(code[i] ?? '').trim() && i > 0) boxes.current[i - 1]?.focus();
            }} />
        ))}
      </div>
      {sendError && <p className="m" style={{ marginTop: 10 }}>{sendError}</p>}
      {left > 0 ? <p className="m" style={{ marginTop: 14 }}>Resend code in 0:{String(left).padStart(2, '0')}</p>
        : <button type="button" className="lk" onClick={request}>Resend code</button>}
      <Button disabled={busy} onClick={submit}>{busy ? 'Verifying…' : 'Verify'}</Button>
      <button type="button" className="lk" onClick={proceed}>Verify later</button>
    </>
  );
}

export function LoginScreen() {
  const nav = useNav(), s = useSession(), api = useApi(), toast = useToast();
  const google = useGoogle();
  const [id, setId] = useState(''), [pw, setPw] = useState('');
  const [hint, setHint] = useState<Role>('member');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const { role, roles } = await api.auth.login({ identifier: id.trim(), password: pw, roleHint: DEMO_ENABLED ? hint : undefined });
      s.signIn(role);
      if (roles?.includes('super')) { setPending('hasChurch', '1'); nav.go('rolechoice'); return; }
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
      <GoogleButton busy={google.busy} onClick={google.start} />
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
