import {useWorkList} from './useWorkList.js';
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { api } from '../api/index.js';
import { leadFields } from '../lib/fields.js';
import { confirmAction, Loading, Empty, Icon, Avatar, Tag, Switch, ScoreRing, CHANNELS, timeAgo, clock } from '../components/ui.jsx';
import { CallButton, CallHistory } from '../components/CallControls.jsx';

import './inbox.css';

const channelName = key => CHANNELS[key]?.label || key;
const place = lead => lead?.city || lead?.location || lead?.preferred_area;
function ContactAvatar({conv, size}) {
  const colors=['--primary','--info','--c-ig','--teal','--c-fb','--danger'];
  const hash=Array.from(conv.name).reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0);
  return <div className="contact-avatar" style={{'--tint':'var('+colors[hash%colors.length]+')'}}>
    <Avatar name={conv.name} channel={conv.channel} size={size}/>
  </div>;
}

const FILTERS = [['all', 'All'], ['hot', 'Hot'], ['warm', 'Warm'], ['new', 'New'], ['cold', 'Junk']];
const QUICK = ['3kW ka total kitna padega?', 'Subsidy kab tak aati hai?', 'EMI milegi?', 'Mera bill 4500 hai', 'Battery wala system hai?', 'Discount doge?', 'Manager se baat karni hai'];

import Customer360 from './Customer360.jsx';
export default function Inbox({ me, openId, setOpenId, say, go }) {
  const FIELDS = leadFields(me?.business);
  const [channel,setChannel]=useState('');
  const [unread,onlyUnread]=useState(false);

  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [conv, setConv] = useState(null);
  const [typing, setTyping] = useState(false);
  const [leadOpen, setLeadOpen] = useState(matchMedia('(min-width:1151px)').matches);
  const [chatOpen, setChatOpen] = useState(!!openId && matchMedia("(max-width:780px)").matches);

  const drafts=useRef(new Map());
  const search=useRef(null);
  const request=useRef(0);
  const selected=useRef(openId);
  React.useLayoutEffect(()=>{selected.current=openId},[openId]);
  useEffect(()=>{
    const viewport=window.visualViewport;
    if(!viewport)return;
    const shell=search.current.closest('.inbox-shell');
    const resize=()=>{
      if(window.innerWidth<=780 && viewport.scale===1){
        shell.style.setProperty('--chat-height',viewport.height+'px');
      }else shell.style.removeProperty('--chat-height');
    };
    resize();
    viewport.addEventListener('resize',resize);
    return ()=>{
      viewport.removeEventListener('resize',resize);
      shell.style.removeProperty('--chat-height');
    };
  },[]);
  useEffect(()=>{
    const wide=matchMedia('(min-width:1151px)');
    const resize=()=>setLeadOpen(wide.matches);
    const focus=()=>{
      setChatOpen(false);
      if(window.innerWidth<=780){setOpenId(null);setConv(null)}
      requestAnimationFrame(()=>search.current?.focus());
    };
    wide.addEventListener('change',resize);
    window.addEventListener('focus-chat-search',focus);
    return ()=>{
      wide.removeEventListener('change',resize);
      window.removeEventListener('focus-chat-search',focus);
    };
  },[setOpenId]);
  const [chatError,setChatError]=useState(null);
  const {items:list,total,unreadCount,page,pages,setPage,loading,error,refresh:loadList}=
    useWorkList('inbox',{filter,q,channel,unread,limit:40});
  const loadConv = useCallback(async id=>{
    if(id!==selected.current)return;
    const token=++request.current;
    if(!id)return;
    try{
      const next=await api.conversation(id);
      if(token===request.current){
        setChatError(null);setConv(next);
        if(api.mode==='demo'||['sales_executive','support'].includes(me.user.role))loadList();
      }
    }catch(error){
      if(token===request.current){setConv(null);setChatError({id,message:error.message || 'Could not open this chat.'})}
    }
  },[loadList,me.user.role]);

  useEffect(() => {
    const desktop=matchMedia('(min-width:781px)');
    const autoSelect=()=>{if(desktop.matches&&!openId&&list[0])setOpenId(list[0].id)};
    autoSelect();
    desktop.addEventListener('change',autoSelect);
    return ()=>desktop.removeEventListener('change',autoSelect);
  }, [list, openId, setOpenId]);
  useEffect(() => { loadConv(openId); }, [openId, loadConv]);
  useEffect(() => {
    const offs = [
      api.on('conversation', e => { if (e?.conversationId === openId) loadConv(openId); }),
      api.on('message', e => { if (e.conversationId === openId) loadConv(openId); }),
      api.on('typing', e => { if (e.conversationId === openId) setTyping(e.on !== false); }),
    ];
    return () => offs.forEach(f => f());
  }, [openId, loadConv, loadList]);
  useEffect(() => {
    if (api.mode !== 'real' || !['sales_executive','support'].includes(me?.user?.role)) return undefined;
    const timer = setInterval(() => {
      loadList();
      if (openId) loadConv(openId);
    }, 15000);
    return () => clearInterval(timer);
  }, [me?.user?.role, openId, loadConv, loadList]);
  useEffect(() => { setTyping(false); }, [openId]);

  const term=q.trim().toLowerCase();
  const filtered = term || channel || unread || filter !== 'all';
  const resetFilters = () => {setQ('');setChannel('');onlyUnread(false);setFilter('all')};
  const pick = id => { setOpenId(id); setChatOpen(true); };

  return (
    <div className={'inbox' + (chatOpen ? ' chat-open' : '') + (leadOpen ? ' lead-open' : '')} style={{ height: '100%' }} onClick={e => { if (leadOpen && e.target === e.currentTarget) setLeadOpen(false); }}>
      <aside className="ilist" aria-label="Conversations">
        <div className="ilist-h">
          <h1>Conversations <small>{total}</small></h1>
          {api.mode === 'demo' && (
            <button className="btn sun" onClick={async () => { const id = await api.newAdLead(); setFilter('all'); pick(id); }}>
              <Icon name="megaphone" />Simulate a new ad lead
            </button>
          )}
          <label className="search"><Icon name="search" /><span className="sr">Search</span><input ref={search} type="search" maxLength={120} placeholder="Search chats or messages" value={q} onChange={e => setQ(e.target.value)} /><kbd>/</kbd></label>
          <div className="tools"><select className="select" aria-label="Channel" value={channel} onChange={e=>setChannel(e.target.value)}>
            <option value="">All channels</option>{[...new Set([...Object.keys(CHANNELS),"imported",channel,...list.map(c=>c.channel)])].filter(Boolean).map(k=><option value={k} key={k}>{CHANNELS[k]?.label||k}</option>)}</select>
            <button className="unread-filter" aria-pressed={unread} onClick={()=>onlyUnread(!unread)}>Unread ({unreadCount})</button></div>
          <div className="chat-tabs" role="group" aria-label="Filter">
            {FILTERS.map(([k, l]) => <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>)}
          </div>
        </div>
        {loading ? <Loading label="Loading conversations…"/> :
          error ? <Empty retry={loadList}>{error}</Empty> :
          !total && <Empty>{filtered ? <>No conversations match your filters.
            <button className="btn sm" onClick={resetFilters}>Clear filters</button></> :
            'No conversations yet. New customer messages will appear here.'}</Empty>}
        <div className="convs" role="listbox">
          {list.map(c => (
            <button key={c.id} className="conv" role="option" aria-selected={c.id === openId} onClick={() => pick(c.id)}>
              <ContactAvatar conv={c}/>
              <div className="preview">
                <div className="line"><b>{c.name}</b>{c.unread && <i aria-label="Unread"/>}<time>{timeAgo(c.lastAt)}</time></div>
                <div className="p">{c.lastBody}</div>
                <div className="line"><span>{channelName(c.channel)}</span><Tag tag={c.tag}/></div>
              </div>
            </button>
          ))}
        </div>
        {pages>1 && <nav className="work-pages" aria-label="Conversation pages">
          <button className="btn sm" disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button>
          {page} / {pages}
          <button className="btn sm" disabled={page===pages} onClick={()=>setPage(page+1)}>Next</button>
        </nav>}
      </aside>

      {conv && conv.id===openId ? (
        <Chat key={conv.id} drafts={drafts.current} leadOpen={leadOpen}
          conv={conv}
          typing={typing}
          say={say}
          onBack={() => {setChatOpen(false);setOpenId(null);setConv(null)}}
          onLead={() => setLeadOpen(v=>!v)}
          onToggleAi={v => {
            setConv(prev => prev?.id===conv.id ? { ...prev, ai: v } : prev);
            loadList();
          }}
        />
      ) : <section className="ichat chat-placeholder">
        <button className="btn backbtn" onClick={()=>{setChatOpen(false);setOpenId(null)}}>Back to conversations</button>
        {!openId ? <Empty>Select a conversation to read and reply.</Empty> :
          chatError?.id===openId ? <Empty retry={()=>{setChatError(null);loadConv(openId)}}>{chatError.message}</Empty> :
          <Loading label="Opening conversation…"/>}
      </section>}
      {conv && conv.id===openId && leadOpen && <LeadPanel go={go} key={'lead-'+conv.id} conv={conv} fields={FIELDS} me={me} onClose={() => setLeadOpen(false)}
        onSaved={() => loadConv(conv.id)} onDeleted={() => { setConv(null); setOpenId(null); setChatOpen(false); setLeadOpen(false); loadList(); }} say={say} />}
    </div>
  );
}

function Chat({ drafts, leadOpen, conv, typing, say, onBack, onLead, onToggleAi }) {
  const [changing,setChanging]=useState(false);
  const box = useRef(null);
  const atBottom=useRef(true);
  React.useLayoutEffect(()=>{
    if(atBottom.current)box.current.scrollTop=box.current.scrollHeight;
  },[conv.messages,typing,leadOpen]);
  const location=place(conv.lead)||conv.phone;
  let lastDay = '';
  return (
    <section className="ichat" aria-label="Chat">
      <div className="ichat-h">
        <button aria-label="Back to conversations" className="iconbtn backbtn" onClick={onBack}><Icon name="back" /></button>
        <ContactAvatar conv={conv}/>
        <div className="who"><b>{conv.name}</b><span>{channelName(conv.channel)}{location && location!=='—'?' · '+location:''}</span></div>
        <div className="aitoggle" title={conv.ai?'AI is replying. Switch off to reply manually.':'Manual replies. Switch on to resume AI.'}>
          AI
          <Switch on={!!conv.ai} label="AI agent on/off" onChange={async v=>{
            if(changing)return;
            setChanging(true);
            try{await api.update(conv.id,{ai:v});onToggleAi(v)}
            catch(error){say(error.message)}
            finally{setChanging(false)}
          }}/>
        </div>
        <CallButton conversationId={conv.id} phone={conv.phone} name={conv.name} say={say} compact />
        <button className="iconbtn panel-toggle" title="Lead details" aria-label="Lead details" aria-expanded={leadOpen} onClick={onLead}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/></svg>
        </button>
      </div>

      <div className="msgs" ref={box} onScroll={({currentTarget:e})=>{atBottom.current=e.scrollHeight-e.scrollTop-e.clientHeight<60}} onLoadCapture={()=>{if(atBottom.current)box.current.scrollTop=box.current.scrollHeight}} aria-live="polite">
        {conv.adSource && <div className="adsrc"><Icon name="megaphone" style={{ width: 14, height: 14 }} />{conv.adSource.source}: <b>{conv.adSource.headline}</b></div>}
        {conv.messages?.map(m => {
          const day = new Date(m.at).toDateString();
          const sep = day !== lastDay ? (lastDay = day, <div className="daysep" key={'d' + m.id}>{day === new Date().toDateString() ? 'Today' : new Date(m.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}</div>) : null;
          if (m.sender === 'system') return <React.Fragment key={m.id}>{sep}<div className="sysmsg">{m.body}</div></React.Fragment>;
          return (
            <React.Fragment key={m.id}>
              {sep}
              <div className={'message ' + m.sender}>
                <span className="by">{m.sender === 'ai' ? <><Icon name="bot" />AI agent</> : m.sender === 'owner' ? 'You' : conv.name.split(' ')[0]} <time>{clock(m.at)}</time></span>
                <div className="bubble">{m.body?.split(/(https?:\/\/[^\s]+)/g).map((part,i)=>i%2?<a key={i} href={part} target="_blank" rel="noreferrer">{part}</a>:part)}
                {m.media?.map(asset => (
                  <div className="message-attachment" key={asset.id || asset.url}>
                    {asset.type === 'image' ? <a href={asset.url} target="_blank" rel="noreferrer"><img src={asset.url} alt={asset.item_name || asset.name || 'Shared product'} /></a> :
                      asset.type === 'video' ? <video src={asset.url} controls preload="metadata" /> :
                        <a href={asset.url} target="_blank" rel="noreferrer">{asset.name || 'Open catalog PDF'}</a>}
                    {asset.item_name && <span>{asset.item_name}</span>}
                  </div>
                ))}
                </div><span className="t">{m.sender !== 'customer' && m.status ? ({local:'Test only',available:'Available in widget',failed:'Failed',sent:'Sent',delivered:'Delivered',read:'Read'}[m.status] || m.status) : ''}</span>
                {m.error && <span role="alert">{m.error}</span>}
              </div>
            </React.Fragment>
          );
        })}
        {typing && <div className="typing">AI is typing <i /><i /><i /></div>}
      </div>

      <Composer key={String(conv.ai)} conv={conv} drafts={drafts} say={say} changing={changing}/>
    </section>
  );
}

function Composer({conv,drafts,say,changing}){
  const manual=!conv.ai;
  const key=conv.id+':'+manual;
  const [text,setText]=useState(()=>drafts.get(key)||'');
  const [busy,setBusy]=useState(false);
  const field=useRef(null);
  React.useLayoutEffect(()=>{
    if(!field.current)return;
    field.current.style.height='auto';
    field.current.style.height=field.current.scrollHeight+'px';
  },[text]);
  if(!manual && api.mode!=='demo' && !conv.test)
    return <div className="compose">AI is replying · Turn AI off to reply manually.</div>;
  const change=value=>{
    if(value)drafts.set(key,value);else drafts.delete(key);
    setText(value);
  };
  const send=async suggestion=>{
    const body=(suggestion||text).trim();
    if(!body||busy||changing)return;
    setBusy(true);
    try{
      if(manual)await api.sendOwner(conv.id,body);
      else await api.customerSay(conv.id,body);
      if(!suggestion && drafts.get(key)===text)change('');
    }catch(error){say(error.message)}
    finally{setBusy(false)}
  };
  return <div className="compose">
    {!manual&&<div className="quick">{QUICK.map(t=><button key={t} disabled={busy||changing} onClick={()=>send(t)}>{t}</button>)}</div>}
    <form onSubmit={e=>{e.preventDefault();send()}}>
      <textarea ref={field} rows={1} aria-label="Message" placeholder={manual?'Write your reply…':'Type as the customer…'}
        value={text} onChange={e=>change(e.target.value)} onKeyDown={e=>{
          if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send()}
        }}/>
      <div className="line">
        <span>{manual?'Manual reply':(api.mode==='demo'?'Demo':'Sample chat')+' · You’re the customer'}</span>
        <button className="btn sun" disabled={busy||changing||!text.trim()}><Icon name="send"/>{busy?'Sending…':'Send'}</button>
      </div>
    </form>
  </div>
}

function LeadPanel({ conv, fields: FIELDS, me, onClose, onDeleted, onSaved, say, go }) {
  const drawer=useRef(null);
  useEffect(()=>{
    const panel=drawer.current;
    const narrow=matchMedia('(max-width:1150px)');
    const sync=()=>{
      panel.close();
      if(narrow.matches)panel.showModal();else panel.setAttribute("open","");
    };
    sync();narrow.addEventListener('change',sync);
    return ()=>{panel.close();narrow.removeEventListener('change',sync)};
  },[]);
  const interest=conv.lead?.capacity || conv.lead?.config || conv.lead?.need || conv.lead?.looking_for;
  const filled = FIELDS.filter(([k]) => conv.lead?.[k]).length;
  const asked = conv.messages?.filter(m => m.sender === 'ai').length || 0;
  const first = conv.messages?.[0];
  const localDateTime = value => {
    if (!value) return '';
    const date=new Date(value);
    return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
  };
  const [dueAt,setDueAt]=useState(localDateTime(conv.followupDueAt));
  const [note,setNote]=useState(conv.followupNote || '');
  const [feedback,report]=useState('');
  const [saving,setSaving]=useState(false);
  useEffect(() => { setDueAt(localDateTime(conv.followupDueAt)); setNote(conv.followupNote || ''); },[conv.id,conv.followupDueAt,conv.followupNote]);
  const saveFollowup=async complete => {
    if (!complete && (!dueAt || !Number.isFinite(new Date(dueAt).getTime()))) return report('Choose a follow-up date and time');
    report("");setSaving(true);
    try {
      const result=await api.saveFollowup(conv.id,complete ? null : new Date(dueAt).toISOString(),complete ? '' : note);
      setDueAt(localDateTime(result.followup_due_at)); setNote(result.followup_note || '');
      onSaved?.();
      report(complete ? 'Follow-up completed' : 'Follow-up scheduled');
    } catch (error) { report(error.message); }
    finally { setSaving(false); }
  };
  return (
    <dialog ref={drawer} onCancel={onClose} onClick={e=>{if(e.target===e.currentTarget&&e.clientX<drawer.current.getBoundingClientRect().left)onClose()}} className="ilead" aria-label="Lead details">
      <div className="line"><h2>Lead details</h2><button className="iconbtn" aria-label="Close lead details" onClick={onClose}><Icon name="x"/></button></div>
      <div className="profile">
        <ContactAvatar conv={conv} size="lg"/>
        <strong>{conv.name}</strong>
        <span className="phone">{conv.phone || '—'}</span>
        <Tag tag={conv.tag}/>
        <Customer360 id={conv.id} openChat={id=>go('inbox',id)}/>
      </div>
      {conv.alert && <div className="owner-alert"><b><Icon name="bell"/> Owner alert</b>{conv.alert}</div>}
      <dl className="facts">
        {interest&&<><dt>Interest</dt><dd>{interest}</dd></>}
        {place(conv.lead)&&<><dt>Location</dt><dd>{place(conv.lead)}</dd></>}
        <dt>Source</dt><dd>{channelName(conv.channel)}</dd>
        <dt>Owner</dt><dd>{conv.assignedName||'Business owner'}</dd>
      </dl>
      {conv.crmState?.stage && <div className="note"><b>CRM stage: {conv.crmState.stage.replaceAll('_',' ')}</b>{conv.crmState.assigned_to && <p>Assigned to: {conv.crmState.assigned_to}</p>}{['booked','lost','opted_out'].includes(conv.crmState.stage)&&<p>Automated replies are stopped. Reopen this lead in the CRM before resuming AI.</p>}</div>}
      <div className="followup-card" onChange={()=>report("")}>
        <h3><Icon name="calendar"/>Follow-up</h3>
        <label>Due date and time<input className="input" type="datetime-local" value={dueAt} onChange={e => setDueAt(e.target.value)} /></label>
        <label>Note<textarea className="textarea" maxLength={500} value={note} onChange={e => setNote(e.target.value)} placeholder="Add a note for the owner…" /></label>
        {dueAt && new Date(dueAt)<new Date() && <span className="alert">Overdue</span>}
        <div className="row"><button className="btn sun" disabled={saving} onClick={() => saveFollowup(false)}>{saving?'Saving…':'Save follow-up'}</button>
          {conv.followupDueAt && <button className="btn sm" disabled={saving} onClick={() => saveFollowup(true)}>Mark done</button>}</div>
        {feedback&&<span role="status">{feedback}</span>}
      </div>
      {me?.user?.role === 'owner' && api.mode === 'real' && <details className="customer-data"><summary>Manage customer data</summary>
        <p>Export and deletion use this chat and matching phone numbers. Customer 360° links do not change which records are included.</p>
        <button className="btn sm" onClick={() => api.exportCustomer(conv.id).catch(e => say(e.message))}>Export customer data</button>
        <button className="btn sm danger" onClick={async () => {
          if (!await confirmAction(`Delete ${conv.name}'s LeadSathi records across chats with the same phone number? This cannot be undone.`)) return;
          try { await api.deleteCustomer(conv.id); say('Customer data deleted'); onDeleted(); }
          catch (e) { say(e.message); }
        }}>Delete customer data</button>
      </details>}


      <details className="activity-details"><summary>Lead activity and actions</summary>
      <CallButton conversationId={conv.id} phone={conv.phone} name={conv.name} say={say}/>
      {conv.lead?.notes && <div className="summary"><b>Notes</b><div>{conv.lead.notes}</div></div>}

      <div><div className="eyebrow" style={{ marginBottom: 8 }}>AI summary</div><div className="summary">{conv.summary || 'The AI will write a summary as the chat goes on.'}</div></div>

      <div className="qual">
        <ScoreRing value={filled / FIELDS.length} />
        <div><b style={{ display: 'block' }}>Qualification</b><span className="muted" style={{ fontSize: 13 }}>{filled} of {FIELDS.length} key details collected</span></div>
      </div>

      <dl className="facts">
        {FIELDS.map(([k, l]) => <React.Fragment key={k}><dt>{l}</dt><dd className={conv.lead?.[k] ? '' : 'miss'}>{conv.lead?.[k] || 'Not asked yet'}</dd></React.Fragment>)}
      </dl>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn ink" style={{ flex: 1 }} onClick={() => api.update(conv.id, { ai: !conv.ai }).then(onSaved).catch(e=>say(e.message))}>{conv.ai ? 'Take over chat' : 'Hand back to AI'}</button>
        <button className="btn" style={{ flex: 1 }} onClick={async () => {
          try {
            await api.update(conv.id, { tag: conv.tag === 'hot' ? 'warm' : 'hot' });
            onSaved();
            say(conv.tag === 'hot' ? 'Marked warm' : 'Marked hot');
          }catch(error){say(error.message)}
        }}>{conv.tag === 'hot' ? 'Mark warm' : 'Mark hot'}</button>
      </div>
      <CallHistory conversationId={conv.id} say={say} />

      <div>
        <div className="eyebrow" style={{ marginBottom: 10 }}>Timeline</div>
        <div className="timeline">
          {first && <div className="tl"><i className="s" /><span>Inquiry via {(CHANNELS[conv.channel] || {}).label} · {timeAgo(first.at)} ago</span></div>}
          {conv.adSource && <div className="tl"><i /><span>Source: {conv.adSource.source}</span></div>}
          <div className="tl"><i /><span>AI sent {asked} replies</span></div>
          {filled > 0 && <div className="tl"><i /><span>{filled} details collected</span></div>}
          <div className="tl"><i className={conv.tag === 'hot' ? 's' : ''} /><span>Tag: {conv.tag === 'cold' ? 'Junk' : conv.tag}</span></div>
        </div>
      </div>
      </details>
    </dialog>
  );
}
