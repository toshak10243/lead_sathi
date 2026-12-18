import React, { useEffect, useState, useCallback } from 'react';
import { api } from './api/index.js';
import { Icon, Logo, initials, timeAgo } from './components/ui.jsx';
import Home from './pages/Home.jsx';
import Inbox from './pages/Inbox.jsx';
import PositiveCustomers from './pages/PositiveCustomers.jsx';
import Leads from './pages/Leads.jsx';
import Channels from './pages/Channels.jsx';
import Knowledge from './pages/Knowledge.jsx';
import Settings from './pages/Settings.jsx';
import Teams from './pages/Teams.jsx';
import Login from './pages/Login.jsx';

const NAV = [
  { id: 'home', label: 'Home', icon: 'home', title: 'Today' },
  { id: 'inbox', label: 'Inbox', icon: 'inbox', title: 'Inbox', sub: 'Every chat from every channel, in one place' },
  { id: 'positive-customers', label: 'Positive Customers', icon: 'spark', title: 'Positive Customers', sub: 'Customer intent signals detected from conversations' },
  { id: 'leads', label: 'Leads', icon: 'users', title: 'Leads' },
  { id: 'channels', label: 'Channels', icon: 'plug', title: 'Channels', sub: 'WhatsApp, Instagram, Facebook, Lead forms, Website' },
  { id: 'knowledge', label: 'AI Knowledge', icon: 'brain', title: 'AI Knowledge', sub: 'The AI answers only from this' },
  { id: 'teams', label: 'Teams', icon: 'users', title: 'Teams', sub: 'Members, payroll, assignments and performance' },
  { id: 'settings', label: 'Settings', icon: 'gear', title: 'Settings', sub: 'Business, AI agent, alerts and integrations' },
];
const inviteFromHash = () => {
  const match = location.hash.match(/^#invite=([^&]+)$/);
  return match ? decodeURIComponent(match[1]) : '';
};
const authLinkFromHash = kind => {
  const match = location.hash.match(new RegExp(`^#${kind}=([^&]+)$`));
  return match ? decodeURIComponent(match[1]) : '';
};
const routeFromHash = () => {
  const h = location.hash.replace('#', '');
  return NAV.some(n => n.id === h) ? h : 'home';
};

export default function App() {
  const [authed, setAuthed] = useState(api.isLoggedIn());
  const [checkingSession, setCheckingSession] = useState(api.mode === 'real');
  const [inviteToken, setInviteToken] = useState(inviteFromHash);
  const [verifyToken, setVerifyToken] = useState(() => authLinkFromHash('verify'));
  const [resetToken, setResetToken] = useState(() => authLinkFromHash('reset'));
  const [loginNotice, setLoginNotice] = useState('');
  const [route, setRoute] = useState(routeFromHash());
  const [me, setMe] = useState(null);
  const [openConv, setOpenConv] = useState(null);
  const [notifs, setNotifs] = useState([]);
  const [bell, setBell] = useState(false);
  const [toast, setToast] = useState('');
  const [aiStatus, setAiStatus] = useState(api.aiStatus?.() || 'live');
  const [unread, setUnread] = useState(0);
  const [positiveCount, setPositiveCount] = useState(0);

  const go = useCallback((id, convId) => {
    if (convId) setOpenConv(convId);
    setRoute(id);
    try { history.replaceState(null, '', '#' + id); } catch { /* sandboxed */ }
  }, []);
  const say = useCallback(t => { setToast(t); setTimeout(() => setToast(''), 2600); }, []);

  useEffect(() => {
    if (api.mode === 'real') api.session().then(setAuthed).finally(() => setCheckingSession(false));
  }, []);
  useEffect(() => {
    const f = () => {
      setRoute(routeFromHash()); setInviteToken(inviteFromHash());
      setVerifyToken(authLinkFromHash('verify')); setResetToken(authLinkFromHash('reset'));
      if (authLinkFromHash('verify') || authLinkFromHash('reset')) history.replaceState(null, '', location.pathname + location.search);
    };
    f();
    window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f);
  }, []);
  useEffect(() => {
    if (!authed || inviteToken) return;
    api.me().then(setMe).catch(e => say(e.message));
    api.notifications().then(setNotifs);
    const refreshUnread = () => api.conversations('all').then(cs => setUnread(cs.filter(c => c.unread).length));
    const refreshPositiveCount = () => api.positiveCustomerCount().then(result => setPositiveCount(result.count)).catch(e => say(e.message));
    refreshUnread();
    refreshPositiveCount();
    const offs = [
      api.on('notification', n => { setNotifs(x => [n, ...x]); if (n.kind !== 'new_lead') say(n.body); }),
      api.on('conversation', refreshUnread),
      api.on('positive-customer', refreshPositiveCount),
      api.on('ai-status', setAiStatus),
    ];
    const poll = setInterval(() => { refreshUnread(); refreshPositiveCount(); }, 30000);
    return () => { clearInterval(poll); offs.forEach(f => f()); };
  }, [authed, inviteToken, say]);

  const role = me?.user?.role;
  const restricted = ['sales_executive','support'].includes(role);
  const visibleNav = NAV.filter(item => {
    if (restricted) return ['inbox','leads'].includes(item.id);
    if (item.id === 'teams') return ['owner','manager'].includes(role);
    if (item.id === 'settings') return role === 'owner';
    return true;
  });
  const selectedRoute = visibleNav.some(item => item.id === route) ? route : visibleNav[0]?.id || 'home';
  const nav = visibleNav.find(n => n.id === selectedRoute);
  useEffect(() => {
    if (me && selectedRoute !== route) {
      setRoute(selectedRoute);
      history.replaceState(null, '', '#' + selectedRoute);
    }
  }, [me, route, selectedRoute]);

  if (verifyToken) return <Login verifyToken={verifyToken} onDone={() => {
    setVerifyToken(''); setInviteToken(''); setMe(null); setAuthed(true);
    history.replaceState(null, '', '#home');
  }} />;
  if (resetToken) return <Login resetToken={resetToken} onResetDone={() => {
    setResetToken(''); setAuthed(false); setMe(null);
    setLoginNotice('Password changed. Please log in.');
    history.replaceState(null, '', location.pathname + location.search);
  }} />;
  if (inviteToken) return <Login inviteToken={inviteToken} onDone={() => {
    setInviteToken('');
    setMe(null);
    setAuthed(true);
    history.replaceState(null, '', '#home');
  }} />;
  if (checkingSession) return <div className="login"><p className="muted">Checking your session…</p></div>;
  if (!authed) return <Login initialNotice={loginNotice} onDone={() => { setLoginNotice(''); setAuthed(true); }} />;
  if (!me) return <div className="login"><p className="muted">Loading your workspace…</p></div>;
  const unreadNotifs = notifs.filter(n => !n.read).length;
  const toggleTheme = () => {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
  };

  return (
    <div className="shell">
      <nav className="rail" aria-label="Main">
        <div className="brand"><Logo /><div><b>LeadSathi</b><small>by DigiInk</small></div></div>
        {visibleNav.map(n => (
          <button key={n.id} className="navbtn" aria-current={selectedRoute === n.id ? 'page' : undefined} onClick={() => go(n.id)}>
            <Icon name={n.icon} /><span>{n.id === 'positive-customers' ? me?.business?.settings?.positive_customers?.label || n.label : n.label}</span>
            {n.id === 'inbox' && unread > 0 && <span className="count">{unread}</span>}
            {n.id === 'positive-customers' && positiveCount > 0 && <span className="count">{positiveCount}</span>}
          </button>
        ))}
        <div className="railfoot">
          {!restricted && <div className="agentcard">
            <b><span className={'pulse' + (aiStatus === 'offline' ? ' off' : '')} />{api.mode === 'demo' ? 'Demo agent' : !me?.ai?.configured ? 'AI needs setup' : aiStatus === 'offline' ? 'AI needs attention' : 'AI configured'}</b>
            {api.mode === 'demo' ? 'Sample conversations' : aiStatus === 'offline' ? 'Check alerts and take over paused chats' : 'Check connections and owner alerts'}
          </div>}
          {me && <div className="bizchip"><div className="av">{initials(me.business.name)}</div><div><b>{me.business.name}</b><span>{me.business.city} · {me.business.plan}</span></div></div>}
        </div>
      </nav>

      <main className="work">
        <header className="topbar">
          <div><h1>{selectedRoute === 'positive-customers' ? me?.business?.settings?.positive_customers?.label || nav.title : nav.title}</h1>{nav.sub && <div className="sub">{nav.sub}</div>}</div>
          <div className="spacer" />
          {api.mode === 'demo' && <span className="demobadge">DEMO · sample data</span>}
          <button className="iconbtn" onClick={toggleTheme} aria-label="Switch theme"><Icon name="moon" /></button>
          {!restricted && <div style={{ position: 'relative' }}>
            <button className="iconbtn" aria-label="Alerts" onClick={() => { setBell(b => !b); if (!bell) api.readNotifications().then(() => setNotifs(x => x.map(n => ({ ...n, read: true })))); }}>
              <Icon name="bell" />{unreadNotifs > 0 && <span className="dot" />}
            </button>
            {bell && <Bell notifs={notifs} onPick={n => { setBell(false); if (n.conversation_id) go('inbox', n.conversation_id); }} />}
          </div>}
          {api.mode === 'real' && <button className="iconbtn" aria-label="Logout" onClick={async () => { try { await api.logout(); setMe(null); setAuthed(false); } catch { say('Could not log out. Try again.'); } }}><Icon name="logout" /></button>}
        </header>
        <div className="content">
          {selectedRoute === 'home' && <Home me={me} go={go} />}
          {selectedRoute === 'inbox' && <Inbox me={me} openId={openConv} setOpenId={setOpenConv} say={say} />}
          {selectedRoute === 'positive-customers' && <PositiveCustomers me={me} go={go} say={say} />}
          {selectedRoute === 'leads' && <Leads me={me} go={go} say={say} />}
          {selectedRoute === 'channels' && <Channels me={me} say={say} go={go} />}
          {selectedRoute === 'knowledge' && <Knowledge say={say} me={me} />}
          {selectedRoute === 'teams' && <Teams me={me} say={say} go={go} />}
          {selectedRoute === 'settings' && <Settings me={me} setMe={setMe} say={say} />}
        </div>
      </main>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function Bell({ notifs, onPick }) {
  const icon = { hot_lead: 'spark', owner_needed: 'alert', new_lead: 'megaphone' };
  return (
    <div className="card" style={{ position: 'absolute', right: 0, top: 46, width: 'min(360px, calc(100vw - 32px))', zIndex: 30, maxHeight: 420, overflow: 'auto', boxShadow: 'var(--shadow-lg)' }}>
      <div className="card-h"><h3>Owner alerts</h3></div>
      <div style={{ padding: '8px 0' }}>
        {notifs.length === 0 && <p className="muted" style={{ padding: '8px 18px' }}>No alerts yet</p>}
        {notifs.slice(0, 12).map(n => (
          <button key={n.id} className="hotrow" style={{ gridTemplateColumns: 'auto 1fr auto' }} onClick={() => onPick(n)}>
            <span className="chlogo" style={{ width: 32, height: 32, borderRadius: 9, background: n.kind === 'hot_lead' ? 'var(--hot)' : n.kind === 'owner_needed' ? 'var(--warm)' : 'var(--new)' }}><Icon name={icon[n.kind] || 'bell'} style={{ width: 16, height: 16 }} /></span>
            <span style={{ fontSize: 14, minWidth: 0 }}>{n.body}</span>
            <span className="time">{timeAgo(n.created_at)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
