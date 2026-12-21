import React, { useEffect, useState } from 'react';
import { api } from '../api/index.js';

function Glyph({ name }) {
  const props = { width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
  if (name === 'mail') return <svg {...props}><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/></svg>;
  if (name === 'lock') return <svg {...props}><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></svg>;
  if (name === 'eye') return <svg {...props}><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/></svg>;
  if (name === 'eye-off') return <svg {...props}><path d="m3 3 18 18M10.5 6.1A11 11 0 0 1 12 6c6.5 0 10 6 10 6a15 15 0 0 1-3.1 3.5M6.3 6.8C3.6 8.5 2 12 2 12s3.5 6 10 6c1.2 0 2.3-.2 3.3-.5"/><path d="M10 10a2.7 2.7 0 0 0 4 4"/></svg>;
  if (name === 'sun') return <svg {...props}><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.5 1.5m11.2 11.2 1.5 1.5M2 12h2m16 0h2M4.9 19.1l1.5-1.5M17.6 6.4l1.5-1.5"/></svg>;
  if (name === 'moon') return <svg {...props}><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5 8.5 8.5 0 1 0 20.5 14.5Z"/></svg>;
  return <svg {...props}><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.5 9A7 7 0 0 1 18 7l2 5M4 12l2 5a7 7 0 0 0 12.5-2"/></svg>;
}

function LoginBrand() {
  return <div className="login-brand"><svg viewBox="0 0 32 32" aria-hidden="true">
    <defs><linearGradient id="login-mark" x1="0" y1="0" x2="32" y2="32"><stop stopColor="#FFC074"/><stop offset="1" stopColor="#FF873F"/></linearGradient></defs>
    <rect width="32" height="32" rx="8" fill="url(#login-mark)"/>
    <path d="M8 10h4l4 5M8 16h6m-6 6h4l4-5m1-1 7-7m-5 0h5v5" fill="none" stroke="#10131D" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
  </svg><span>LeadSathi</span></div>;
}

export default function Login({ onDone, onResetDone, inviteToken, verifyToken, resetToken, initialNotice = '' }) {
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ email: '', password: '', confirmPassword: '', businessName: '', name: '', city: 'Jaipur', phone: '' });
  const [invite, setInvite] = useState(null);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState(initialNotice);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [light, setLight] = useState(() => document.documentElement.dataset.theme === 'light');
  const set = key => e => setF(current => ({ ...current, [key]: e.target.value }));
  const changeMode = next => { setErr(''); setNotice(''); setMode(next); };
  const inviteMode = !!inviteToken, resetMode = !!resetToken, verifyMode = !!verifyToken;

  useEffect(() => {
    if (inviteToken) api.inviteInfo(inviteToken).then(setInvite).catch(e => setErr(e.message));
  }, [inviteToken]);
  useEffect(() => {
    if (!verifyToken) return;
    setBusy(true);
    api.verifyEmail(verifyToken).then(onDone).catch(e => setErr(e.message)).finally(() => setBusy(false));
  }, [verifyToken]);

  const submit = async e => {
    e.preventDefault(); setErr(''); setNotice(''); setBusy(true);
    try {
      if (verifyMode || mode === 'resend') setNotice((await api.resendVerification(f.email)).message);
      else if (resetMode) {
        if (f.password !== f.confirmPassword) throw new Error('Passwords do not match.');
        await api.resetPassword(resetToken, f.password); onResetDone();
      } else if (mode === 'forgot') setNotice((await api.forgotPassword(f.email)).message);
      else if (inviteMode) {
        if (f.password !== f.confirmPassword) throw new Error('Passwords do not match.');
        await api.acceptInvite(inviteToken, f.password);
        setNotice(`Check ${invite?.email || 'your email'} for a verification link before logging in.`);
      } else if (mode === 'login') { await api.login(f.email, f.password); onDone(); }
      else { await api.signup({ ...f, industry: 'solar' }); setNotice(`Check ${f.email} for a verification link before logging in.`); }
    } catch (error) { setErr(error.message); }
    setBusy(false);
  };

  const title = verifyMode ? 'Verify your email' : resetMode ? 'Reset your password' : inviteMode ? 'Join your team' :
    mode === 'forgot' ? 'Reset your password' : mode === 'resend' ? 'Verify your email' : mode === 'signup' ? 'Create your account' : 'Welcome back';
  const subtitle = verifyMode ? 'Confirming your LeadSathi account.' : resetMode ? 'Choose a new password for your account.' :
    inviteMode ? 'Set a password to accept your invitation.' : mode === 'forgot' ? 'We’ll email you a password reset link.' :
    mode === 'resend' ? 'We’ll send a fresh verification link.' : mode === 'signup' ? 'Start turning inquiries into customers.' :
    'Log in to your LeadSathi account.';
  const showPasswordField = !verifyMode && mode !== 'forgot' && mode !== 'resend';

  return <div className={`login-page${light ? ' login-page-light' : ''}`}>
    <div className="login-wave" aria-hidden="true" />
    <header className="login-header">
      <LoginBrand />
      <button className="login-theme" type="button" onClick={() => {
        const next = !light; setLight(next); document.documentElement.dataset.theme = next ? 'light' : 'dark';
      }} aria-label={light ? 'Switch to dark theme' : 'Switch to light theme'} title={light ? 'Dark theme' : 'Light theme'}>
        <Glyph name={light ? 'moon' : 'sun'} />
      </button>
    </header>

    <main className="login-main">
      <section className="login-hero" aria-label="About LeadSathi">
        <h1><span>You’re busy.</span><br /><em>Your AI isn’t.</em></h1>
        <p>LeadSathi replies to your Meta ad inquiries in Hindi or English, day or night. Hot leads go straight to your phone.</p>
      </section>
      <section className="login-card" aria-labelledby="login-title">
        <form onSubmit={submit}>
          <div className="login-card-heading"><h2 id="login-title">{title}</h2><p>{subtitle}</p></div>
          {inviteMode && invite && <div className="login-message">Welcome, <b>{invite.name}</b>. Your login is {invite.email} ({invite.role.replaceAll('_', ' ')}).</div>}
          {inviteMode && !invite && !err && <p className="login-message">Checking invitation…</p>}
          {verifyMode && !err && <p className="login-message">Verifying your email…</p>}
          {!inviteMode && !resetMode && !verifyMode && mode === 'signup' && <>
            <label className="login-field" htmlFor="l-biz"><span>Business name</span><span className="login-input"><input id="l-biz" required autoComplete="organization" value={f.businessName} onChange={set('businessName')} placeholder="Your business name" /></span></label>
            <label className="login-field" htmlFor="l-name"><span>Your name</span><span className="login-input"><input id="l-name" autoComplete="name" value={f.name} onChange={set('name')} placeholder="Your full name" /></span></label>
            <label className="login-field" htmlFor="l-phone"><span>WhatsApp number for alerts</span><span className="login-input"><input id="l-phone" type="tel" autoComplete="tel" value={f.phone} onChange={set('phone')} placeholder="+91 98765 43210" /></span></label>
          </>}
          {!inviteMode && !resetMode && <label className="login-field" htmlFor="l-email"><span>Email address</span><span className="login-input"><Glyph name="mail" /><input id="l-email" type="email" required autoComplete="email" value={f.email} onChange={set('email')} placeholder="you@company.com" /></span></label>}
          {showPasswordField && <div className="login-field"><div className="login-field-label"><label htmlFor="l-pass">{inviteMode || resetMode ? 'New password' : 'Password'}</label>{mode === 'login' && !inviteMode && !resetMode && <button type="button" onClick={() => changeMode('forgot')}>Forgot password?</button>}</div>
            <span className="login-input"><Glyph name="lock" /><input id="l-pass" type={showPassword ? 'text' : 'password'} required minLength={mode === 'login' && !inviteMode && !resetMode ? 1 : 8} autoComplete={mode === 'login' && !inviteMode ? 'current-password' : 'new-password'} value={f.password} onChange={set('password')} placeholder={mode === 'login' ? 'Enter your password' : 'At least 8 characters'} /><button className="login-eye" type="button" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}><Glyph name={showPassword ? 'eye-off' : 'eye'} /></button></span>
          </div>}
          {(inviteMode || resetMode) && <label className="login-field" htmlFor="l-confirm-pass"><span>Confirm password</span><span className="login-input"><Glyph name="lock" /><input id="l-confirm-pass" type={showPassword ? 'text' : 'password'} required minLength={8} autoComplete="new-password" value={f.confirmPassword} onChange={set('confirmPassword')} placeholder="Enter password again" /></span></label>}
          {err && <div className="login-error" role="alert">{err}</div>}
          {notice && <div className="login-message" role="status">{notice}</div>}
          <button className="login-submit" disabled={busy || (inviteMode && (!invite || !!notice)) || (mode === 'signup' && !!notice)}>{busy ? 'Please wait…' : verifyMode || mode === 'resend' ? 'Resend verification' : resetMode ? 'Change password' : inviteMode ? 'Activate account' : mode === 'forgot' ? 'Send reset link' : mode === 'login' ? 'Log in' : 'Create account'}</button>
          {!inviteMode && !resetMode && !verifyMode && <div className="login-switch">{mode === 'login' ? <>New to LeadSathi? <button type="button" onClick={() => changeMode('signup')}>Create an account</button></> : <>Already have an account? <button type="button" onClick={() => changeMode('login')}>Log in</button></>}</div>}
          {!inviteMode && !resetMode && !verifyMode && mode === 'login' && <div className="login-secondary"><button type="button" onClick={() => changeMode('resend')}><Glyph name="refresh" />Resend verification email</button></div>}
          {(inviteMode || verifyMode) && (notice || err) && <div className="login-secondary"><button type="button" onClick={() => { window.location.hash = '#home'; }}>Back to login</button></div>}
        </form>
      </section>
    </main>
  </div>;
}
