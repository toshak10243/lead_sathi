import React, { useEffect, useState } from 'react';
import { api } from '../api/index.js';
import { Logo } from '../components/ui.jsx';

export default function Login({ onDone, inviteToken }) {
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ email: '', password: '', confirmPassword: '', businessName: '', name: '', city: 'Jaipur', phone: '' });
  const [invite, setInvite] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const inviteMode = !!inviteToken;

  useEffect(() => {
    if (!inviteToken) return;
    api.inviteInfo(inviteToken).then(setInvite).catch(e => setErr(e.message));
  }, [inviteToken]);

  const submit = async e => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      if (inviteMode) {
        if (f.password !== f.confirmPassword) throw new Error('Passwords do not match.');
        await api.acceptInvite(inviteToken, f.password);
      } else if (mode === 'login') await api.login(f.email, f.password);
      else await api.signup({ ...f, industry: 'solar' });
      onDone();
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
          <h2 style={{ fontSize: 26 }}>{inviteMode ? 'Accept your invitation' : mode === 'login' ? 'Log in' : 'Create your account'}</h2>
          {inviteMode && invite && <div className="note">Welcome, <b>{invite.name}</b>. Your login is {invite.email} ({invite.role.replaceAll('_',' ')}).</div>}
          {inviteMode && !invite && !err && <p className="muted">Checking invitation…</p>}
          {!inviteMode && mode === 'signup' && <>
            <div className="field"><label htmlFor="l-biz">Business name</label><input id="l-biz" className="input" required value={f.businessName} onChange={set('businessName')} /></div>
            <div className="field"><label htmlFor="l-name">Your name</label><input id="l-name" className="input" value={f.name} onChange={set('name')} /></div>
            <div className="field"><label htmlFor="l-phone">WhatsApp number (for alerts)</label><input id="l-phone" className="input" value={f.phone} onChange={set('phone')} /></div>
          </>}
          {!inviteMode && <div className="field"><label htmlFor="l-email">Email</label><input id="l-email" type="email" className="input" required value={f.email} onChange={set('email')} /></div>}
          <div className="field"><label htmlFor="l-pass">{inviteMode ? 'Create password' : 'Password'}</label><input id="l-pass" type="password" className="input" required minLength={inviteMode ? 8 : 6} value={f.password} onChange={set('password')} /></div>
          {inviteMode && <div className="field"><label htmlFor="l-confirm-pass">Confirm password</label><input id="l-confirm-pass" type="password" className="input" required minLength={8} value={f.confirmPassword} onChange={set('confirmPassword')} /></div>}
          {err && <div className="err">{err}</div>}
          <button className="btn sun" disabled={busy || (inviteMode && !invite)}>{busy ? 'Please wait…' : inviteMode ? 'Activate account' : mode === 'login' ? 'Log in' : 'Create account'}</button>
          {!inviteMode && <button type="button" className="btn ghost" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>{mode === 'login' ? 'New business? Create an account' : 'Already have an account? Log in'}</button>}
        </form>
      </div>
    </div>
  );
}
