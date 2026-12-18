import React, { useEffect, useState } from 'react';
import { api } from '../api/index.js';
import { Logo } from '../components/ui.jsx';

export default function Login({ onDone, onResetDone, inviteToken, verifyToken, resetToken, initialNotice = '' }) {
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ email: '', password: '', confirmPassword: '', businessName: '', name: '', city: 'Jaipur', phone: '' });
  const [invite, setInvite] = useState(null);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState(initialNotice);
  const [busy, setBusy] = useState(false);
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const inviteMode = !!inviteToken;
  const resetMode = !!resetToken;
  const verifyMode = !!verifyToken;

  useEffect(() => {
    if (!inviteToken) return;
    api.inviteInfo(inviteToken).then(setInvite).catch(e => setErr(e.message));
  }, [inviteToken]);
  useEffect(() => {
    if (!verifyToken) return;
    setBusy(true);
    api.verifyEmail(verifyToken).then(onDone).catch(e => setErr(e.message)).finally(() => setBusy(false));
  }, [verifyToken]);

  const submit = async e => {
    e.preventDefault(); setErr(''); setNotice(''); setBusy(true);
    try {
      if (verifyMode) {
        setNotice((await api.resendVerification(f.email)).message);
      } else if (resetMode) {
        if (f.password !== f.confirmPassword) throw new Error('Passwords do not match.');
        await api.resetPassword(resetToken, f.password);
        onResetDone();
      } else if (mode === 'forgot') {
        setNotice((await api.forgotPassword(f.email)).message);
      } else if (inviteMode) {
        if (f.password !== f.confirmPassword) throw new Error('Passwords do not match.');
        await api.acceptInvite(inviteToken, f.password);
        setNotice(`Check ${invite?.email || 'your email'} for a verification link before logging in.`);
      } else if (mode === 'login') {
        await api.login(f.email, f.password); onDone();
      } else {
        await api.signup({ ...f, industry: 'solar' });
        setNotice(`Check ${f.email} for a verification link before logging in.`);
      }
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };

  return (
    <div className="login">
      <div className="login-art">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, position: 'relative', zIndex: 1 }}><Logo /><b style={{ fontFamily: 'var(--f-display)', fontSize: 22 }}>LeadSathi</b></div>
        <h2>You’re busy. Your AI isn’t.</h2>
        <p style={{ color: 'var(--rail-dim)', position: 'relative', zIndex: 1, maxWidth: '40ch' }}>Every inquiry from your Meta ads answered in seconds, in Hindi or English, day and night. Hot leads go straight to your phone.</p>
      </div>
      <div className="login-form">
        <form onSubmit={submit}>
          <h2 style={{ fontSize: 26 }}>{verifyMode ? 'Verify your email' : resetMode ? 'Reset your password' : inviteMode ? 'Accept your invitation' : mode === 'forgot' ? 'Forgot your password?' : mode === 'login' ? 'Log in' : 'Create your account'}</h2>
          {verifyMode && !err && <p className="muted">Verifying your email…</p>}
          {inviteMode && invite && <div className="note">Welcome, <b>{invite.name}</b>. Your login is {invite.email} ({invite.role.replaceAll('_',' ')}).</div>}
          {inviteMode && !invite && !err && <p className="muted">Checking invitation…</p>}
          {!inviteMode && !resetMode && !verifyMode && mode === 'signup' && <>
            <div className="field"><label htmlFor="l-biz">Business name</label><input id="l-biz" className="input" required value={f.businessName} onChange={set('businessName')} /></div>
            <div className="field"><label htmlFor="l-name">Your name</label><input id="l-name" className="input" value={f.name} onChange={set('name')} /></div>
            <div className="field"><label htmlFor="l-phone">WhatsApp number (for alerts)</label><input id="l-phone" className="input" value={f.phone} onChange={set('phone')} /></div>
          </>}
          {!inviteMode && !resetMode && <div className="field"><label htmlFor="l-email">Email</label><input id="l-email" type="email" className="input" required value={f.email} onChange={set('email')} /></div>}
          {!verifyMode && mode !== 'forgot' && <div className="field"><label htmlFor="l-pass">{inviteMode || resetMode ? 'New password' : 'Password'}</label><input id="l-pass" type="password" className="input" required minLength={mode === 'login' && !inviteMode && !resetMode ? 1 : 8} value={f.password} onChange={set('password')} /></div>}
          {(inviteMode || resetMode) && <div className="field"><label htmlFor="l-confirm-pass">Confirm password</label><input id="l-confirm-pass" type="password" className="input" required minLength={8} value={f.confirmPassword} onChange={set('confirmPassword')} /></div>}
          {err && <div className="err">{err}</div>}
          {notice && <div className="note" role="status">{notice}</div>}
          <button className="btn sun" disabled={busy || (inviteMode && (!invite || !!notice)) || (mode === 'signup' && !!notice)}>{busy ? 'Please wait…' : verifyMode ? 'Resend verification' : resetMode ? 'Change password' : inviteMode ? 'Activate account' : mode === 'forgot' ? 'Send reset link' : mode === 'login' ? 'Log in' : 'Create account'}</button>
          {!inviteMode && !resetMode && !verifyMode && <button type="button" className="btn ghost" onClick={() => { setErr(''); setNotice(''); setMode(mode === 'login' ? 'signup' : 'login'); }}>{mode === 'login' ? 'New business? Create an account' : 'Already have an account? Log in'}</button>}
          {!inviteMode && !resetMode && !verifyMode && mode === 'login' && <button type="button" className="btn ghost" onClick={() => { setErr(''); setMode('forgot'); }}>Forgot password?</button>}
          {!inviteMode && !resetMode && !verifyMode && mode === 'login' && <button type="button" className="btn ghost" onClick={async () => { try { setNotice((await api.resendVerification(f.email)).message); } catch (e) { setErr(e.message); } }}>Resend verification email</button>}
          {inviteMode && notice && <button type="button" className="btn ghost" onClick={() => { window.location.hash = '#home'; }}>Back to login</button>}
          {verifyMode && err && <button type="button" className="btn ghost" onClick={() => { window.location.hash = '#home'; }}>Back to login</button>}
        </form>
      </div>
    </div>
  );
}
