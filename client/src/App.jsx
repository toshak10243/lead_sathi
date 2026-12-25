import React, { useEffect, useState, useCallback } from 'react';
import { api } from './api/index.js';
import { Icon, Logo, Loading, Modal, Search, Empty, setTheme, initials, timeAgo } from './components/ui.jsx';
import Platform from './pages/Platform.jsx';
import Home from './pages/Home.jsx';
import Sales from './pages/Sales.jsx';
import Inbox from './pages/Inbox.jsx';
import PositiveCustomers from './pages/PositiveCustomers.jsx';
import Leads from './pages/Leads.jsx';
import Channels from './pages/Channels.jsx';
import Knowledge from './pages/Knowledge.jsx';
import Settings from './pages/Settings.jsx';
import Teams from './pages/Teams.jsx';
import Login from './pages/Login.jsx';

const NAV = [
  { id: 'home', label: 'Home', icon: 'home', title: 'Overview' },
  { id: 'inbox', label: 'Inbox', icon: 'inbox', title: 'Inbox', sub: 'Every chat from every channel, in one place' },
  { id: 'positive-customers', label: 'Positive Customers', icon: 'heart', title: 'Positive Customers', sub: 'Customer intent signals detected from conversations' },
  { id: 'leads', label: 'Leads', icon: 'users', title: 'Leads' },
  { id: 'sales', label: 'Sales', icon: 'calendar', title: 'Sales' },
  { id: 'channels', label: 'Channels', icon: 'plug', title: 'Channels', sub: 'WhatsApp, Instagram, Facebook, Lead forms, Website' },
  { id: 'knowledge', label: 'AI Knowledge', icon: 'brain', title: 'AI Knowledge', sub: 'The AI answers only from this' },
  { id: 'teams', label: 'Teams', icon: 'users', title: 'Teams', sub: 'Members, payroll, assignments and performance' },
  { id: 'platform', label: 'Super Admin', icon: 'shield', title: 'Super Admin' },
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
  const [workspaceError, setWorkspaceError] = useState('');
  const [openConv, setOpenConv] = useState(null);
  const [notifs, setNotifs] = useState([]);
  const [toast, setToast] = useState('');
  const [aiStatus, setAiStatus] = useState(api.aiStatus?.() || 'live');
  const [failures,setFailures]=useState({});
  const [unread, setUnread] = useState(0);
  const [positiveCount, setPositiveCount] = useState(0);

  const [chatRequest,requestChat]=useState(0);
  const [settingsTab,setSettingsTab]=useState('business');
  const go = useCallback((id, convId, tab='business') => {
    setSettingsTab(tab);
    if (convId) { setOpenConv(convId); requestChat(n=>n+1); }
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
    setWorkspaceError('');
    api.me().then(setMe).catch(e => setWorkspaceError(e.message || 'Could not load your workspace.'));
    api.notifications().then(setNotifs).catch(e=>say(e.message));
    let sequence=0,timer;
    const refreshUnread = async () => {
      const id=++sequence;
      try{
        const counts=await api.workspaceCounts();
        if(id===sequence){setUnread(counts.unread);setFailures(counts.failures)}
      }catch(e){if(id===sequence)say(e.message)}
    };
    const refreshPositiveCount = () => api.positiveCustomerCount().then(result => setPositiveCount(result.count)).catch(e => say(e.message));
    refreshUnread();
    refreshPositiveCount();
    const offs = [
      api.on('notification', n => { setNotifs(x => [n, ...x]); if (n.kind !== 'new_lead') say(n.body); }),
      api.on('conversation', ()=>{clearTimeout(timer);timer=setTimeout(refreshUnread,200)}),
      api.on('positive-customer', refreshPositiveCount),
      api.on('ai-status', setAiStatus),
    ];
    const poll = setInterval(() => { refreshUnread(); refreshPositiveCount(); }, 30000);
    return () => { sequence++;clearTimeout(timer);clearInterval(poll); offs.forEach(f => f()); };
  }, [authed, inviteToken, say]);

  const role = me?.user?.role;
  const restricted = ['sales_executive','support'].includes(role);
  useEffect(()=>{
    if(!restricted||!authed)return;
    let active=true,previous;
    async function load(){
      try{
        const items=await api.sales('alerts',{});
        if(!active)return;
        if(previous!==undefined&&items[0]&&items[0].id!==previous)say(items[0].body);
        previous=items[0]?.id||null;
        setNotifs(old=>items.map(n=>({...n,read:old.some(o=>o.id===n.id&&o.read)})));
      }catch{if(active)setNotifs([])}
    }
    load();
    const timer=setInterval(load,30000);
    return ()=>{active=false;clearInterval(timer)};
  },[restricted,authed,say]);
  const visibleNav = NAV.filter(item => {
    if (restricted) return ['inbox','leads','sales'].includes(item.id);
    if (item.id === 'platform') return me?.superAdmin===true;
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
  if (checkingSession) return <div className="login"><Loading label="Checking your session…"/></div>;
  if (!authed) return <Login initialNotice={loginNotice} onDone={() => { setLoginNotice(''); setAuthed(true); }} />;
  if (!me) return <div className="login">{workspaceError ? <Empty retry={()=>location.reload()}>{workspaceError}</Empty> : <Loading label="Loading your workspace…"/>}</div>;
  return (
    <Workspace {...{me,go,visibleNav,selectedRoute,nav,aiStatus,unread,positiveCount,restricted,failures,notifs,setNotifs,say}}
      logout={async()=>{try{await api.logout();setMe(null);setFailures({});setNotifs([]);setOpenConv(null);setAuthed(false)}catch{say('Could not log out. Try again.')}}}>
        <div className="content" key={selectedRoute}>
          {selectedRoute === 'home' && <Home me={me} go={go} say={say} />}
          {selectedRoute === 'inbox' && <Inbox go={go} key={chatRequest} me={me} openId={openConv} setOpenId={setOpenConv} say={say} />}
          {selectedRoute === 'positive-customers' && <PositiveCustomers me={me} go={go} say={say} />}
          {selectedRoute === 'leads' && <Leads me={me} go={go} say={say} />}
          {selectedRoute === 'sales' && <Sales me={me} go={go} say={say} />}
          {selectedRoute === 'channels' && <Channels me={me} say={say} go={go} />}
          {selectedRoute === 'knowledge' && <Knowledge say={say} me={me} />}
          {selectedRoute === 'teams' && <Teams me={me} say={say} go={go} />}
          {selectedRoute === 'platform' && <Platform say={say} setMe={setMe}/>}
          {selectedRoute === 'settings' && <Settings initialTab={settingsTab} me={me} setMe={setMe} say={say} />}
        </div>

      {toast && <div className="toast" role="status">{toast}</div>}
    </Workspace>
  );
}

function Bell({ notifs, onPick }) {
  const icon = { hot_lead: 'spark', owner_needed: 'alert', new_lead: 'megaphone' };
  return (
    <div>
      <div style={{ padding: '8px 0' }}>
        {notifs.length === 0 && <p className="muted" style={{ padding: '8px 18px' }}>No alerts yet</p>}
        {notifs.slice(0, 12).map(n => (
          <button key={n.id} className="hotrow" style={{ gridTemplateColumns: 'auto 1fr auto' }} onClick={() => onPick(n)}>
            <span className="chlogo" style={{ width: 32, height: 32, borderRadius: 9, background: n.kind === 'hot_lead' ? 'var(--hot)' : n.kind === 'owner_needed' ? 'var(--warm)' : 'var(--new)' }}><Icon name={icon[n.kind] || 'bell'} style={{ width: 16, height: 16 }} /></span>
            <span style={{ fontSize: 14, minWidth: 0 }}>{n.body}</span>
            <span className="time">{n.created_at?timeAgo(n.created_at):"Active"}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Workspace({me,go,visibleNav,selectedRoute,nav,aiStatus,unread,positiveCount,restricted,failures,notifs,setNotifs,say,logout,children}) {
  const alerts=Object.entries(failures).filter(([,count])=>count>0).map(([kind,count])=>({
    id:'failure-'+kind,kind,body:({
      crm:`${count} failed CRM ${count===1?'delivery':'deliveries'} · Review integrations`,
      inbound:`${count} failed inbound ${count===1?'message':'messages'} · Review channels`,
      intent:`${count} failed intent ${count===1?'check':'checks'} · Contact your administrator`
    })[kind]
  }));
  const inbox=selectedRoute==='inbox';
  const [compact,collapse]=useState(false);
  const [popup,open]=useState('');
  const [dark,setDark]=useState(document.documentElement.dataset.theme==='dark');
  const close=()=>open('');
  const navigate=(route,id)=>{close();go(route,id)};
  const label=n=>n.id==='positive-customers' ? me.business.settings?.positive_customers?.label || n.label : n.label;
  const status=api.mode==='demo'?'Demo agent':!me.ai?.configured?'AI needs setup':aiStatus==='offline'?'AI needs attention':'AI configured';
  useEffect(()=>{
    const key=e=>{
      if (e.key==='/' && !e.ctrlKey && !e.metaKey && !e.target.closest?.('input,textarea,select,[contenteditable]') && !document.querySelector('dialog:modal')) {
        e.preventDefault();
        if(inbox){
          window.dispatchEvent(new Event('focus-chat-search'));
        }else open('Search leads');
      }
    };
    const sync=()=>setDark(document.documentElement.dataset.theme==='dark');
    window.addEventListener('keydown',key);
    window.addEventListener('themechange',sync);
    return ()=>{window.removeEventListener('keydown',key);window.removeEventListener('themechange',sync)};
  },[inbox]);
  const sidebar=<nav className="rail" aria-label="Main">
    <button className="brand" title={popup?'Close navigation':inbox||compact?'Expand navigation':'Collapse navigation'} onClick={()=>popup?close():inbox?open('Navigation'):collapse(!compact)}>
      <Logo/><div><b>LeadSathi</b><small>By DigiInk</small></div>
    </button>
    {['Workspace','Manage'].map((group,i)=>{
      const items=visibleNav.filter(n=>Number(NAV.indexOf(n)>=5)===i);
      return items.length>0 && <section key={group}><h2>{group}</h2>{items.map(n=>{
        const count=n.id==='inbox'?unread:n.id==='positive-customers'?positiveCount:0;
        return <button key={n.id} className="navbtn" title={label(n)} aria-label={label(n)} aria-current={selectedRoute===n.id?'page':undefined} onClick={()=>navigate(n.id)}>
          <Icon name={n.icon}/><span>{label(n)}</span>{count>0 && <span className="count">{count}</span>}
        </button>
      })}</section>
    })}
    <div className="railfoot">
      {!restricted && <div className="agentcard" title={status}><b><i className={'pulse'+(status.includes('needs')?' off':'')}/><span>{status}</span></b></div>}
      <div className="bizchip" title={me.business.name}><div className="av">{initials(me.business.name)}</div>
        <div><b>{me.business.name}</b><span>{[me.business.city,me.business.plan].filter(Boolean).join(' · ')}</span></div></div>
    </div>
  </nav>;
  return <div className={'shell'+(inbox?' compact inbox-shell':compact?' compact':'')}>
    {sidebar}
    <main className="work">
      <header className="topbar">
        <button className="iconbtn mobile-menu" aria-label="Open navigation" onClick={()=>open('Navigation')}><Icon name="menu"/></button>
        <div className="crumb"><span>{NAV.indexOf(nav)<5?'Workspace':'Manage'}　/　</span><strong>{nav.id==='positive-customers'?label(nav):nav.title}</strong></div>
        {inbox?<span className="workspace-info">{api.mode==='demo'?'Demo':me.business.name} workspace</span>:<button className="find-lead" aria-label="Search leads" onClick={()=>open('Search leads')}><Icon name="search"/><span>Search</span><kbd>/</kbd></button>}
        <button className="iconbtn" aria-label="Switch theme" onClick={()=>setTheme(dark?'light':'dark')}><Icon name={dark?'sun':'moon'}/></button>
        <button className="iconbtn" aria-label="Alerts" onClick={()=>{
          open(restricted?'Sales alerts':'Owner alerts');
          const mark=()=>setNotifs(ns=>ns.map(n=>({...n,read:true})));
          if(restricted)mark();else api.readNotifications().then(mark).catch(e=>say(e.message))
        }}><Icon name="bell"/>{(alerts.length>0||notifs.some(n=>!n.read))&&<i className="dot"/>}</button>
        {api.mode==='real' && <button className="iconbtn signout" aria-label="Logout" onClick={logout}><Icon name="logout"/></button>}
        <button className="av" aria-label="Account" onClick={()=>open('Account')}>{initials(me.user.name||me.user.email)}</button>
      </header>
      {children}
    </main>
    {popup && <Modal title={popup} onClose={close}>
      {popup==='Navigation' && sidebar}
      {popup==='Search leads' && <LeadSearch go={navigate}/>}
      {(popup==='Owner alerts'||popup==='Sales alerts') && <Bell notifs={[...alerts,...notifs]} onPick={n=>{
        close();
        if(n.kind==='crm')go('settings',null,'integrations');
        else if(n.kind==='inbound')go('channels');
        else if(n.conversation_id)go('inbox',n.conversation_id);
      }}/>}
      {popup==='Account' && <><strong>{me.user.name}</strong><p>{me.user.email} · {me.user.role.replaceAll('_',' ')}</p>
        {me.user.role==='owner'&&<button className="btn" onClick={()=>navigate('settings')}>Settings</button>}
        {api.mode==='real'&&<button className="btn" onClick={logout}>Log out</button>}</>}
    </Modal>}
  </div>
}

function LeadSearch({go}) {
  const [q,set]=useState('');
  const [result,show]=useState(null);
  useEffect(()=>{
    let live=true;
    show(null);
    const timer=setTimeout(()=>api.leadPage({q,limit:10}).then(r=>live&&show(r)).catch(e=>live&&show({error:e.message})),200);
    return ()=>{live=false;clearTimeout(timer)};
  },[q]);
  return <><Search value={q} onChange={set} placeholder="Search name, number or details"/>
    {!result?<Loading/>:result.items?.length?result.items.map(c=><button className="hotrow" key={c.id} onClick={()=>go('inbox',c.id)}>
      <span className="av">{initials(c.name)}</span><b>{c.name}</b><span>{c.phone}</span></button>):<Empty>{result.error||'No matching leads'}</Empty>}</>
}
