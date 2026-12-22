import { createRoot } from 'react-dom/client';
import React, { useEffect } from 'react';

const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', viewBox: '0 0 24 24' };
const paths = {
  menu:<path d="M3 5h18M3 12h18M3 19h18"/>,
  heart:<path d="M12 21 3 12C-2 5 7 0 12 7c5-7 14-2 9 5Z"/>,
  calendar:<path d="M3 5h18v16H3zM7 3v4m10-4v4M3 10h18"/>,
  fire:<path d="M12 22C2 22 3 12 7 9c0 4 3 4 3 4 4-4 2-10 1-11 12 6 13 20 1 20Z"/>,
  bot:<path d="M4 8h16v12H4zM12 8V3m-2 0h4M9 13v2m6-2v2M2 13h2m16 0h2"/>,
  home: <><path d="M4 11l8-7 8 7v9H4z" /><path d="M10 20v-6h4v6" /></>,
  inbox: <><path d="M4 13l2.5-8h11L20 13v6H4z" /><path d="M4 13h5l1 2h4l1-2h5" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M3 20c.6-3.4 3-5 6-5s5.4 1.6 6 5" /><path d="M16 4.5a3.5 3.5 0 010 7M18 15c1.8.6 2.8 2.2 3 5" /></>,
  plug: <><path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 01-12 0z" /><path d="M12 17v4" /></>,
  brain: <><path d="M5 4h10l4 4v12H5z" /><path d="M15 4v4h4M8.5 12h7M8.5 16h5" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.6 1.6 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.6 1.6 0 00-1.8-.3 1.6 1.6 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.6 1.6 0 00-1-1.5 1.6 1.6 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.6 1.6 0 00.3-1.8 1.6 1.6 0 00-1.5-1H3a2 2 0 110-4h.1a1.6 1.6 0 001.5-1 1.6 1.6 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.6 1.6 0 001.8.3H9a1.6 1.6 0 001-1.5V3a2 2 0 114 0v.1a1.6 1.6 0 001 1.5 1.6 1.6 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.6 1.6 0 00-.3 1.8V9a1.6 1.6 0 001.5 1H21a2 2 0 110 4h-.1a1.6 1.6 0 00-1.5 1z" /></>,
  bell: <><path d="M6 8a6 6 0 1112 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.9 1.9 0 003.4 0" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  send: <><path d="M22 2L11 13" /><path d="M22 2l-7 20-4-9-9-4z" /></>,
  spark: <path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z" />,
  phone: <path d="M22 16.9v3a2 2 0 01-2.2 2 19.8 19.8 0 01-8.6-3.1 19.5 19.5 0 01-6-6A19.8 19.8 0 012.1 4.2 2 2 0 014.1 2h3a2 2 0 012 1.7c.1.9.4 1.8.7 2.7a2 2 0 01-.5 2.1L8 9.8a16 16 0 006 6l1.3-1.3a2 2 0 012.1-.4c.9.3 1.8.6 2.7.7a2 2 0 011.7 2z" />,
  alert: <><path d="M12 3l10 18H2z" /><path d="M12 10v5M12 18v.01" /></>,
  check: <path d="M20 6L9 17l-5-5" />,
  checkCircle: <><circle cx="12" cy="12" r="9" /><path d="M8 12l3 3 5-6" /></>,
  shield: <><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" /><path d="M9 12l2 2 4-4" /></>,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  back: <path d="M19 12H5M11 18l-6-6 6-6" />,
  x: <path d="M18 6L6 18M6 6l12 12" />,
  download: <><path d="M12 3v12M7 10l5 5 5-5" /><path d="M4 21h16" /></>,
  upload: <><path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v4h16v-4" /></>,
  trash: <><path d="M4 7h16M10 11v6M14 11v6" /><path d="M6 7l1 13h10l1-13M9 7V4h6v3" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  link: <><path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" /></>,
  card: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18" /></>,
  refresh: <><path d="M20 11a8 8 0 10-2.3 5.7" /><path d="M20 4v7h-7" /></>,
  copy: <><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 012-2h10" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  moon: <path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" />,
  logout: <><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" /><path d="M16 17l5-5-5-5M21 12H9" /></>,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18" /></>,
  form: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></>,
  megaphone: <><path d="M3 11v2a1 1 0 001 1h2l5 4V6L6 10H4a1 1 0 00-1 1z" /><path d="M15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13" /></>,
  wa: <><path d="M20.5 11.6A8.5 8.5 0 017.9 19l-4.4 1.2 1.2-4.2A8.5 8.5 0 1120.5 11.6z" /><path d="M9 8.5c0 3.5 3 6.5 6.5 6.5l1-1.5-2-1-1 .8a4 4 0 01-2.8-2.8l.8-1-1-2z" /></>,
  ig: <><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><path d="M17.5 6.5v.01" /></>,
  fb: <><path d="M21 11.5C21 16.2 17 20 12 20c-1 0-2-.2-2.9-.5L5 21l1.1-3.4A8.2 8.2 0 013 11.5C3 6.8 7 3 12 3s9 3.8 9 8.5z" /><path d="M7.5 13.5l3-3 2.5 2 3.5-3.5" /></>,
};
export function Icon({ name, ...rest }) {
  return <svg {...P} aria-hidden="true" {...rest}>{paths[name]}</svg>;
}

export const CHANNELS = {
  whatsapp: { label: 'WhatsApp', icon: 'wa', color: 'var(--c-wa)', short: 'WA' },
  instagram: { label: 'Instagram', icon: 'ig', color: 'var(--c-ig)', short: 'IG' },
  messenger: { label: 'Messenger', icon: 'fb', color: 'var(--c-fb)', short: 'FB' },
  leadform: { label: 'Lead Form', icon: 'form', color: 'var(--c-form)', short: 'Form' },
  website: { label: 'Website', icon: 'globe', color: 'var(--c-web)', short: 'Web' },
  imported: { label: 'Imported', icon: 'download', color: 'var(--ink-3)', short: 'CSV' },
};

export function ChannelChip({ type }) {
  const c = CHANNELS[type];
  if (!c) return <span className="chip"><i style={{ background: 'var(--ink-3)' }} />{String(type || 'Imported')}</span>;
  return <span className="chip"><i style={{ background: c.color }} />{c.label}</span>;
}

export const initials = n => (n || '#').replace(/[^A-Za-zऀ-ॿ ]/g, '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '#';

export function Avatar({ name, channel, size }) {
  const c = channel && CHANNELS[channel];
  return (
    <div className={'av' + (size === 'lg' ? ' lg' : '')}>
      {initials(name)}
      {c && <span className="chdot" style={{ background: c.color }}><Icon name={c.icon} strokeWidth={3} /></span>}
    </div>
  );
}

const TAGS = { hot: 'Hot', warm: 'Warm', cold: 'Junk', new: 'New' };
export const Tag = ({ tag }) => <span className={'tag ' + tag}>{TAGS[tag] || tag}</span>;

export function Switch({ on, onChange, label }) {
  return <button className="switch" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />;
}

export function ScoreRing({ value }) {
  const r = 26, c = 2 * Math.PI * r, pct = Math.max(0, Math.min(1, value));
  return (
    <svg className="ring" viewBox="0 0 64 64" role="img" aria-label={`${Math.round(pct * 100)}% qualified`}>
      <defs><linearGradient id="sung" x1="0" x2="1"><stop offset="0" stopColor="var(--sun-2)" /><stop offset="1" stopColor="var(--sun)" /></linearGradient></defs>
      <circle cx="32" cy="32" r={r} fill="none" stroke="var(--sunk)" strokeWidth="7" />
      <circle cx="32" cy="32" r={r} fill="none" stroke="url(#sung)" strokeWidth="7" strokeLinecap="round"
        strokeDasharray={`${c * pct} ${c}`} transform="rotate(-90 32 32)" style={{ transition: 'stroke-dasharray .5s' }} />
      <text x="32" y="38" textAnchor="middle">{Math.round(pct * 100)}</text>
    </svg>
  );
}

export function Modal({ title, headerActions, onClose, children, footer, steps, step }) {
  const ref = React.useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    el.querySelector('input[type="search"]')?.focus();
    return () => el.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();onClose()}} className="scrim" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" >
        <div className="modal-h"><h3>{title}</h3>{headerActions}<button className="iconbtn" onClick={onClose} aria-label="Close"><Icon name="x" /></button></div>
        {steps ? <div className="steps">{Array.from({ length: steps }, (_, i) => <i key={i} className={i <= step ? 'done' : ''} />)}</div> : null}
        <div className="modal-b">{children}</div>
        {footer && <div className="modal-f">{footer}</div>}
      </div>
    </dialog>
  );
}

export function confirmAction(message, action='Delete') {
  return new Promise(resolve => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const finish = result => {
      root.unmount();
      host.remove();
      resolve(result);
    };
    root.render(<Modal title={action + ' confirmation'} onClose={() => finish(false)}
      footer={<>
        <button className="btn" onClick={() => finish(false)}>Cancel</button>
        <button className={'btn ' + (action === 'Reactivate' ? 'sun' : 'danger')} onClick={() => finish(true)}>{action}</button>
      </>}>{message}</Modal>);
  });
}

export function Logo({ size = 34 }) {
  return <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="8" fill="var(--primary-light)"/>
    <path d="M7 10h5l4 5M7 16h6m-6 6h5L24 9m-6 0h6v6" fill="none" stroke="var(--sun-ink)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}

export const timeAgo = t => {
  const d = Math.round((Date.now() - new Date(t)) / 60000);
  if (d < 1) return 'now'; if (d < 60) return d + 'm'; if (d < 1440) return Math.round(d / 60) + 'h'; return Math.round(d / 1440) + 'd';
};
export const clock = t => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

export function Loading({label='Loading…'}) {
  return <div className="loading-block" role="status"><span>{label}</span><i/><i/><i/></div>;
}
export function Search({value,onChange,placeholder='Search'}) {
  return <label className="search"><Icon name="search"/><input type="search" aria-label={placeholder} placeholder={placeholder} value={value} maxLength={120} onChange={e=>onChange(e.target.value)}/></label>;
}
export function Empty({children,retry}) {
  return <div className="empty-state" role="status"><Icon name={retry?'alert':'inbox'}/>{children}{retry && <button className="btn sm" onClick={retry}>Try again</button>}</div>;
}
export function setTheme(theme) {
  document.documentElement.dataset.theme=theme;
  document.documentElement.style.background='';
  try { localStorage.setItem('theme',theme); } catch {}
  window.dispatchEvent(new Event('themechange'));
}
