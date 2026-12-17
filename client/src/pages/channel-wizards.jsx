import React, { useState } from 'react';
import { api } from '../api/index.js';
import { Icon, Modal, CHANNELS } from '../components/ui.jsx';
import { whatsappEmbeddedSignup, facebookPagesLogin } from '../lib/facebook.js';

/* ---------------- WhatsApp ---------------- */
export function WhatsAppWizard({ me, onClose, onDone }) {
  const [step, setStep] = useState(0);
  const [kind, setKind] = useState('new');
  const [phone, setPhone] = useState('98290 12345');
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState(null);
  const demo = api.mode === 'demo';

  const startMeta = async () => {
    setErr('');
    if (demo) { setStep(2); return; }
    setBusy(true);
    try {
      const payload = await whatsappEmbeddedSignup({ appId: me.meta.appId, configId: me.meta.waConfigId, version: me.meta.graphVersion });
      setResult(await api.connectWhatsApp(payload)); setStep(4); onDone();
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const finishDemo = async () => {
    setBusy(true);
    const r = await api.connectWhatsApp({ display: '+91 ' + phone });
    setResult(r); setBusy(false); setStep(4); onDone();
  };

  const footer = {
    0: <><button className="btn ghost" onClick={onClose}>Later</button><button className="btn sun" onClick={() => setStep(1)}>Continue<Icon name="arrow" /></button></>,
    1: <><button className="btn ghost" onClick={() => setStep(0)}>Back</button><button className="btn fbbtn" disabled={busy} onClick={startMeta}>{busy ? 'Meta window is open…' : 'Continue with Facebook'}</button></>,
    2: <><button className="btn ghost" onClick={() => setStep(1)}>Back</button><button className="btn fbbtn" onClick={() => setStep(3)} disabled={phone.replace(/\D/g, '').length < 10}>Send code</button></>,
    3: <><button className="btn ghost" onClick={() => setStep(2)}>Back</button><button className="btn fbbtn" disabled={otp.length < 6 || busy} onClick={finishDemo}>{busy ? 'Verifying…' : 'Verify'}</button></>,
    4: <button className="btn sun" onClick={onClose}>Done</button>,
  }[step];

  return (
    <Modal title="Connect a WhatsApp number" onClose={onClose} steps={5} step={step} footer={footer}>
      {step === 0 && <>
        <p style={{ margin: 0, color: 'var(--ink-2)' }}>Which number? Connect the number your customers will message.</p>
        <button className="choice" aria-pressed={kind === 'new'} onClick={() => setKind('new')}>
          <span className="rad" /><div><b>A new number <span className="rec">Recommended</span></b>
            <span>Any mobile or landline number not currently on WhatsApp. A new SIM is easiest. The AI and your team get full control of it.</span></div>
        </button>
        <button className="choice" aria-pressed={kind === 'existing'} onClick={() => setKind('existing')}>
          <span className="rad" /><div><b>Your existing WhatsApp Business number</b>
            <span>With Meta’s “coexistence” option the same number keeps working in the WhatsApp Business app, and chats show in both places. The app must be opened at least once every 13 days.</span></div>
        </button>
        <div className="note"><b>Keep ready:</b> the phone with that number (for the code), the owner’s Facebook login, and the business name customers will see.</div>
      </>}

      {step === 1 && <>
        <ul className="list-check">
          {['Meta’s official window opens. Log in with your Facebook account.',
            'Pick your Business portfolio (or create one right there).',
            'Enter the display name customers will see, e.g. “Surya Urja Solutions”.',
            'Enter the number and verify it with the SMS or call code.',
            'That’s it. The number is connected to LeadSathi. No password is shared with us.'].map(t => <li key={t}><Icon name="check" />{t}</li>)}
        </ul>
        {kind === 'existing' && <div className="note">For an existing number, choose “Connect your existing WhatsApp Business app” in Meta’s window and scan the QR code shown, from the WhatsApp Business app on your phone.</div>}
        {err && <div className="err">{err}</div>}
      </>}

      {(step === 2 || step === 3) && (
        <div className="fbwin">
          <div className="fbwin-h"><span className="dots"><i /><i /><i /></span>facebook.com · WhatsApp Business setup</div>
          <div className="fbwin-b">
            {step === 2 ? <>
              <div className="eyebrow">Business: Surya Urja Solutions</div>
              <div className="field"><label htmlFor="wa-name">Display name on WhatsApp</label><input id="wa-name" className="input" defaultValue="Surya Urja Solutions" /></div>
              <div className="field"><label htmlFor="wa-phone">Phone number</label>
                <div style={{ display: 'flex', gap: 8 }}><span className="input" style={{ width: 70, textAlign: 'center' }}>+91</span>
                  <input id="wa-phone" className="input" inputMode="numeric" value={phone} onChange={e => setPhone(e.target.value)} /></div></div>
              <span className="hint">Demo only: in the real app this screen belongs to Meta, not LeadSathi.</span>
            </> : <>
              <div className="eyebrow">6-digit code sent to +91 {phone}</div>
              <div className="otp">
                {Array.from({ length: 6 }, (_, i) => (
                  <input key={i} aria-label={`Digit ${i + 1}`} inputMode="numeric" maxLength={1} value={otp[i] || ''}
                    onChange={e => { const v = e.target.value.replace(/\D/g, ''); const next = (otp.slice(0, i) + v + otp.slice(i + 1)).slice(0, 6); setOtp(next); if (v && e.target.nextSibling) e.target.nextSibling.focus(); }} />
                ))}
              </div>
              <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setOtp('246810')}>Fill demo code</button>
            </>}
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="done">
          <div className="big"><Icon name="checkCircle" /></div>
          <h3>{result?.display_name} is connected</h3>
          <p className="muted" style={{ margin: 0, maxWidth: '44ch' }}>The AI now replies to every message on this number. In Ads Manager, pick this number when you create a Click-to-WhatsApp ad.</p>
        </div>
      )}
    </Modal>
  );
}

/* ---------------- Facebook page / Instagram / Lead forms ---------------- */
export function PagesWizard({ me, onClose, onDone }) {
  const [step, setStep] = useState(0);
  const [pages, setPages] = useState([]);
  const [page, setPage] = useState(null);
  const [types, setTypes] = useState(['messenger', 'instagram', 'leadform']);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const login = async () => {
    setBusy(true); setErr('');
    try {
      const token = api.mode === 'demo' ? 'demo' : await facebookPagesLogin({ appId: me.meta.appId, version: me.meta.graphVersion });
      const ps = await api.pages(token); setPages(ps); setPage(ps[0]?.id); setStep(1);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const connect = async () => {
    setBusy(true); setErr('');
    try { await api.connectPage(page, types); setStep(2); onDone(); } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const sel = pages.find(p => p.id === page);
  const toggle = t => setTypes(x => x.includes(t) ? x.filter(y => y !== t) : [...x, t]);

  return (
    <Modal title="Facebook page, Instagram and Lead forms" onClose={onClose} steps={3} step={step}
      footer={step === 0 ? <><button className="btn ghost" onClick={onClose}>Later</button><button className="btn fbbtn" disabled={busy} onClick={login}>{busy ? 'Meta window is open…' : 'Continue with Facebook'}</button></>
        : step === 1 ? <><button className="btn ghost" onClick={() => setStep(0)}>Back</button><button className="btn sun" disabled={!page || !types.length || busy} onClick={connect}>{busy ? 'Connecting…' : 'Connect'}</button></>
          : <button className="btn sun" onClick={onClose}>Done</button>}>
      {step === 0 && <>
        <p style={{ margin: 0, color: 'var(--ink-2)' }}>One login connects all three, because Instagram DMs, Messenger and Lead forms all run through your Facebook page.</p>
        <ul className="list-check">
          {['Log in with your Facebook account in Meta’s window.', 'Choose the page your ads run from and tap “Allow”.',
            'Your Instagram professional account must be linked to that page (Instagram → Settings → Linked accounts).'].map(t => <li key={t}><Icon name="check" />{t}</li>)}
        </ul>
        <div className="note">We only get permission to read and send messages and to receive leads. We cannot post on your page or change your ads.</div>
        {err && <div className="err">{err}</div>}
      </>}
      {step === 1 && <>
        <div className="eyebrow">Which page?</div>
        {pages.map(p => (
          <button key={p.id} className="choice" aria-pressed={page === p.id} onClick={() => setPage(p.id)}>
            <span className="rad" /><div><b>{p.name}</b><span>{p.instagram ? 'Instagram: @' + p.instagram.username : 'No Instagram account linked'}</span></div>
          </button>
        ))}
        <div className="eyebrow" style={{ marginTop: 6 }}>What to connect</div>
        {['messenger', 'instagram', 'leadform'].map(t => (
          <label key={t} style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 15 }}>
            <input type="checkbox" checked={types.includes(t)} disabled={t === 'instagram' && !sel?.instagram} onChange={() => toggle(t)} />
            {CHANNELS[t].label}{t === 'instagram' && !sel?.instagram ? <span className="muted"> (not linked to this page)</span> : null}
          </label>
        ))}
        {err && <div className="err">{err}</div>}
      </>}
      {step === 2 && (
        <div className="done">
          <div className="big"><Icon name="checkCircle" /></div>
          <h3>{sel?.name} is connected</h3>
          <p className="muted" style={{ margin: 0, maxWidth: '44ch' }}>Every new {types.map(t => CHANNELS[t].label).join(', ')} chat and lead will now appear in the Inbox.</p>
        </div>
      )}
    </Modal>
  );
}

/* ---------------- Website ---------------- */
export function WebsiteModal({ me, onClose, say }) {
  const code = `<script src="${me?.publicUrl || 'https://api.yourdomain.com'}/widget.js"\n        data-key="${me?.business?.widget_key || 'YOUR_KEY'}" async></script>`;
  const copy = async () => { try { await navigator.clipboard.writeText(code); say('Code copied'); } catch { say('Select the code and copy it'); } };
  return (
    <Modal title="Website chat bubble" onClose={onClose} footer={<button className="btn sun" onClick={onClose}>OK</button>}>
      <p style={{ margin: 0, color: 'var(--ink-2)' }}>Paste this line in your website just before <span className="mono">&lt;/body&gt;</span>. On WordPress, use the “Insert Headers and Footers” plugin.</p>
      <div className="code">{code}<button className="btn sm" onClick={copy}><Icon name="copy" />Copy</button></div>
      <div className="note">A chat bubble appears in the corner of your site. The same AI answers visitors, and the chats arrive in the Inbox tagged “Website”.</div>
    </Modal>
  );
}
