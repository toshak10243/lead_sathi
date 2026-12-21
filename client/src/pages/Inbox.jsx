import React, { useEffect, useRef, useState, useCallback } from 'react';
import { api } from '../api/index.js';
import { leadFields } from '../lib/fields.js';
import { confirmAction, Icon, Avatar, Tag, Switch, ScoreRing, CHANNELS, ChannelChip, timeAgo, clock } from '../components/ui.jsx';
import { CallButton, CallHistory } from '../components/CallControls.jsx';

const FILTERS = [['all', 'All'], ['hot', 'Hot'], ['warm', 'Warm'], ['new', 'New'], ['cold', 'Junk']];
const QUICK = ['3kW ka total kitna padega?', 'Subsidy kab tak aati hai?', 'EMI milegi?', 'Mera bill 4500 hai', 'Battery wala system hai?', 'Discount doge?', 'Manager se baat karni hai'];

export default function Inbox({ me, openId, setOpenId, say }) {
  const FIELDS = leadFields(me?.business);
  const [channel,setChannel]=useState('');
  const [unread,onlyUnread]=useState(false);
  const [list, setList] = useState([]);
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [conv, setConv] = useState(null);
  const [typing, setTyping] = useState(false);
  const [leadOpen, setLeadOpen] = useState(!!openId || matchMedia('(min-width:1241px)').matches);
  const [chatOpen, setChatOpen] = useState(!!openId);

  const [listState,setListState]=useState('Loading…');
  const sequence=useRef(0);
  const loadList = useCallback(async()=>{
    const id=++sequence.current;
    try{
      const rows=await api.conversations(filter);
      if(id===sequence.current){setList(rows);setListState('')}
    }catch(error){if(id===sequence.current)setListState(error.message)}
  },[filter]);
  const loadConv = useCallback(id => id && api.conversation(id).then(setConv).catch(e => { setConv(null); say?.(e.message); }), [say]);

  useEffect(() => { loadList(); }, [loadList]);
  useEffect(() => {
    if (!openId && list[0]) setOpenId(list[0].id);
  }, [list, openId, setOpenId]);
  useEffect(() => { loadConv(openId); }, [openId, loadConv]);
  useEffect(() => {
    const offs = [
      api.on('conversation', e => { loadList(); if (e?.conversationId === openId) loadConv(openId); }),
      api.on('message', e => { if (e.conversationId === openId) loadConv(openId); loadList(); }),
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

  const shown = list.filter(c=>(!channel||c.channel===channel)&&(!unread||c.unread)).filter(c => !q || (c.name + ' ' + (c.phone || '') + ' ' + (c.lastBody || '')).toLowerCase().includes(q.toLowerCase()));
  const pick = id => { setOpenId(id); setChatOpen(true); };

  return (
    <div className={'inbox' + (chatOpen ? ' chat-open' : '') + (leadOpen ? ' lead-open' : '')} style={{ height: '100%' }} onClick={e => { if (leadOpen && e.target === e.currentTarget) setLeadOpen(false); }}>
      <aside className="ilist" aria-label="Conversations">
        <div className="ilist-h">
          {api.mode === 'demo' && (
            <button className="btn sun" onClick={async () => { const id = await api.newAdLead(); setFilter('all'); pick(id); }}>
              <Icon name="megaphone" />Simulate a new ad lead
            </button>
          )}
          <label className="search"><Icon name="search" /><span className="sr">Search</span><input placeholder="Search name, number or message" value={q} onChange={e => setQ(e.target.value)} /></label>
          <div className="tools"><select className="select" aria-label="Channel" value={channel} onChange={e=>setChannel(e.target.value)}>
            <option value="">All channels</option>{[...new Set(list.map(c=>c.channel))].map(k=><option value={k} key={k}>{CHANNELS[k]?.label||k}</option>)}</select>
            <label><input type="checkbox" checked={unread} onChange={e=>onlyUnread(e.target.checked)}/> Unread ({list.filter(c=>c.unread).length})</label></div>
          <div className="seg" role="group" aria-label="Filter">
            {FILTERS.map(([k, l]) => <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>)}
          </div>
        </div>
        <div className="convs" role="listbox">
          {shown.length === 0 && <p className="muted" style={{ padding: 20, textAlign: 'center' }}>{listState||'No chats found'} {listState&&listState!=='Loading…'&&<button className="btn sm" onClick={loadList}>Retry</button>}</p>}
          {shown.map(c => (
            <button key={c.id} className="conv" role="option" aria-selected={c.id === openId} onClick={() => pick(c.id)}>
              <Avatar name={c.name} channel={c.channel} />
              <div style={{ minWidth: 0 }}>
                <div className="n">{c.unread && <span className="ud" />}{c.name}</div>
                <div className="p">{c.lastSender === 'ai' ? 'AI: ' : c.lastSender === 'owner' ? 'You: ' : ''}{c.lastBody}</div>
              </div>
              <div className="r"><span className="time">{timeAgo(c.lastAt)}</span><Tag tag={c.tag} /></div>
            </button>
          ))}
        </div>
      </aside>

      {conv ? (
        <Chat
          conv={conv}
          typing={typing}
          say={say}
          onBack={() => setChatOpen(false)}
          onLead={() => setLeadOpen(v=>!v)}
          onToggleAi={v => {
            setConv(prev => prev ? { ...prev, ai: v } : prev);
            setList(prev => prev.map(c => c.id === conv.id ? { ...c, ai: v } : c));
          }}
        />
      ) : <section className="ichat" />}
      {conv && leadOpen && <LeadPanel conv={conv} fields={FIELDS} me={me} onClose={() => setLeadOpen(false)}
        onSaved={() => loadConv(conv.id)} onDeleted={() => { setConv(null); setOpenId(null); setLeadOpen(false); loadList(); }} say={say} />}
    </div>
  );
}

function Chat({ conv, typing, say, onBack, onLead, onToggleAi }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [localAi, setLocalAi] = useState(conv.ai);

  useEffect(() => {
    setLocalAi(conv.ai);
  }, [conv.id, conv.ai]);

  const box = useRef(null);
  useEffect(() => { box.current && (box.current.scrollTop = box.current.scrollHeight); }, [conv.messages?.length, typing]);
  const ch = CHANNELS[conv.channel] || CHANNELS.website;
  const ownerMode = !localAi;

  const send = async (t = text) => {
    t = t.trim(); if (!t || busy) return;
    setText(''); setBusy(true);
    try {
      if (ownerMode) await api.sendOwner(conv.id, t);
      else if (api.customerSay) await api.customerSay(conv.id, t);
    } catch (e) { say(e.message); }
    setBusy(false);
  };

  let lastDay = '';
  return (
    <section className="ichat" aria-label="Chat">
      <div className="ichat-h">
        <button className="btn ghost sm backbtn" onClick={onBack}><Icon name="back" />Inbox</button>
        <Avatar name={conv.name} channel={conv.channel} />
        <div className="who"><b>{conv.name}</b><span>{ch.label}{conv.phone && conv.phone !== '—' ? ' · ' + conv.phone : ''}</span></div>
        <div className="aitoggle">
          <span>{localAi ? 'AI is replying' : 'You are replying'}</span>
          <Switch on={!!localAi} label="AI agent on/off" onChange={async v => {
            setLocalAi(v);
            onToggleAi && onToggleAi(v);
            try {
              await api.update(conv.id, { ai: v });
            } catch (e) {
              setLocalAi(!v);
              onToggleAi && onToggleAi(!v);
              say && say(e.message);
            }
          }} />
        </div>
        <CallButton conversationId={conv.id} phone={conv.phone} name={conv.name} say={say} compact />
        <button className="btn sm leadbtn" onClick={onLead}>Lead card</button>
      </div>

      <div className="msgs" ref={box} aria-live="polite">
        {conv.adSource && <div className="adsrc"><Icon name="megaphone" style={{ width: 14, height: 14 }} />{conv.adSource.source}: <b>{conv.adSource.headline}</b></div>}
        {conv.messages?.map(m => {
          const day = new Date(m.at).toDateString();
          const sep = day !== lastDay ? (lastDay = day, <div className="daysep" key={'d' + m.id}>{day === new Date().toDateString() ? 'Today' : new Date(m.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</div>) : null;
          if (m.sender === 'system') return <React.Fragment key={m.id}>{sep}<div className="sysmsg">{m.body}</div></React.Fragment>;
          return (
            <React.Fragment key={m.id}>
              {sep}
              <div className={'bub ' + m.sender}>
                <span className="by">{m.sender === 'ai' ? <><Icon name="spark" />AI Agent</> : m.sender === 'owner' ? 'You' : conv.name.split(' ')[0]}</span>
                {m.body}
                {m.media?.map(asset => (
                  <div className="message-attachment" key={asset.id || asset.url}>
                    {asset.type === 'image' ? <a href={asset.url} target="_blank" rel="noreferrer"><img src={asset.url} alt={asset.item_name || asset.name || 'Shared product'} /></a> :
                      asset.type === 'video' ? <video src={asset.url} controls preload="metadata" /> :
                        <a href={asset.url} target="_blank" rel="noreferrer">{asset.name || 'Open catalog PDF'}</a>}
                    {asset.item_name && <span>{asset.item_name}</span>}
                  </div>
                ))}
                <span className="t">{clock(m.at)}{m.sender !== 'customer' && m.status ? ' · ' + ({local:'Test only',available:'Available in widget',failed:'Failed',sent:'Sent',delivered:'Delivered',read:'Read'}[m.status] || m.status) : ''}</span>
                {m.error && <span role="alert">{m.error}</span>}
              </div>
            </React.Fragment>
          );
        })}
        {typing && <div className="typing">AI is typing <i /><i /><i /></div>}
      </div>

      <div className="composer">
        {ownerMode ? (
          <div className="mode owner"><span className="k">You are replying.</span> The AI is paused. Turn the switch on to hand the chat back.</div>
        ) : (api.mode === 'demo' || conv.test) ? (
          <>
            <div className="mode"><span className="k">{api.mode === 'demo' ? 'Demo:' : 'Sample chat:'}</span> you are the customer. Ask anything and the AI agent will reply.</div>
            <div className="quick">{QUICK.map(t => <button key={t} disabled={busy} onClick={() => send(t)}>{t}</button>)}</div>
          </>
        ) : (
          <div className="mode"><span className="k">The AI is handling this chat.</span> Turn the switch off above to reply yourself.</div>
        )}
        {(ownerMode || api.mode === 'demo' || conv.test) && (
          <form className="sendrow" onSubmit={e => { e.preventDefault(); send(); }}>
            <label className="sr" htmlFor="msg">Message</label>
            <input id="msg" className="input" autoComplete="off" value={text} onChange={e => setText(e.target.value)}
              placeholder={ownerMode ? 'Write your reply to the customer…' : 'Type as the customer…'} />
            <button className={'btn ' + (ownerMode ? 'ink' : 'sun')} disabled={busy || !text.trim()}><Icon name="send" />{ownerMode ? 'Reply' : 'Send'}</button>
          </form>
        )}
      </div>
    </section>
  );
}

function LeadPanel({ conv, fields: FIELDS, me, onClose, onDeleted, onSaved, say }) {
  const drawer=useRef(null);
  useEffect(()=>{
    const panel=drawer.current;
    const narrow=matchMedia('(max-width:1240px)');
    const sync=()=>{
      panel.close();
      if(narrow.matches)panel.showModal();else panel.show();
    };
    sync();narrow.addEventListener('change',sync);
    return ()=>{panel.close();narrow.removeEventListener('change',sync)};
  },[]);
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
  const [saving,setSaving]=useState(false);
  useEffect(() => { setDueAt(localDateTime(conv.followupDueAt)); setNote(conv.followupNote || ''); },[conv.id,conv.followupDueAt,conv.followupNote]);
  const saveFollowup=async complete => {
    if (!complete && (!dueAt || !Number.isFinite(new Date(dueAt).getTime()))) return say?.('Choose a follow-up date and time');
    setSaving(true);
    try {
      const result=await api.saveFollowup(conv.id,complete ? null : new Date(dueAt).toISOString(),complete ? '' : note);
      setDueAt(localDateTime(result.followup_due_at)); setNote(result.followup_note || '');
      onSaved?.();
      say?.(complete ? 'Follow-up completed' : 'Follow-up scheduled');
    } catch (error) { say?.(error.message); }
    finally { setSaving(false); }
  };
  return (
    <dialog ref={drawer} onCancel={onClose} onClick={e=>{if(e.target===e.currentTarget&&e.clientX<drawer.current.getBoundingClientRect().left)onClose()}} className="ilead" aria-label="Lead details">
      <button className="btn ghost sm leadbtn" style={{ alignSelf: 'flex-end' }} onClick={onClose}><Icon name="x" />Close</button>
      <div className="ilead-top">
        <Avatar name={conv.name} channel={conv.channel} size="lg" />
        <div style={{ minWidth: 0, flex: 1 }}><b>{conv.name}</b><span className="phone">{conv.phone || '—'}</span>
          <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}><Tag tag={conv.tag} /><ChannelChip type={conv.channel} /></div></div>
        <CallButton conversationId={conv.id} phone={conv.phone} name={conv.name} say={say} />
      </div>

      {me?.user?.role === 'owner' && api.mode === 'real' && <div className="privacy-actions">
        <button className="btn sm" onClick={() => api.exportCustomer(conv.id).catch(e => say(e.message))}>Export customer data</button>
        <button className="btn sm danger" onClick={async () => {
          if (!await confirmAction(`Delete ${conv.name}'s LeadSathi records across chats with the same phone number? This cannot be undone.`)) return;
          try { await api.deleteCustomer(conv.id); say('Customer data deleted'); onDeleted(); }
          catch (e) { say(e.message); }
        }}>Delete customer data</button>
      </div>}

      {conv.crmState?.stage && <div className="note"><b>CRM stage: {conv.crmState.stage.replaceAll('_',' ')}</b>{conv.crmState.assigned_to && <p>Assigned to: {conv.crmState.assigned_to}</p>}{['booked','lost','opted_out'].includes(conv.crmState.stage)&&<p>Automated replies are stopped. Reopen this lead in the CRM before resuming AI.</p>}</div>}
      <div className="followup-card">
        <b>Human follow-up</b>
        <span className="muted">Owner: {conv.assignedName || 'Business owner'}</span>
        <label>Due date and time<input className="input" type="datetime-local" value={dueAt} onChange={e => setDueAt(e.target.value)} /></label>
        <label>Note<input className="input" maxLength={500} value={note} onChange={e => setNote(e.target.value)} placeholder="What should the owner do?" /></label>
        {dueAt && new Date(dueAt)<new Date() && <span className="alert">Overdue</span>}
        <div className="row"><button className="btn sm" disabled={saving} onClick={() => saveFollowup(false)}>Save follow-up</button>
          {conv.followupDueAt && <button className="btn sm" disabled={saving} onClick={() => saveFollowup(true)}>Mark done</button>}</div>
      </div>
      {conv.lead?.notes && <div className="summary"><b>Notes</b><div>{conv.lead.notes}</div></div>}
      {conv.alert && <div className="alert"><Icon name="alert" /><div><b>Owner alert</b>{conv.alert}</div></div>}

      <div><div className="eyebrow" style={{ marginBottom: 8 }}>AI summary</div><div className="summary">{conv.summary || 'The AI will write a summary as the chat goes on.'}</div></div>

      <div className="qual">
        <ScoreRing value={filled / FIELDS.length} />
        <div><b style={{ display: 'block' }}>Qualification</b><span className="muted" style={{ fontSize: 13 }}>{filled} of {FIELDS.length} key details collected</span></div>
      </div>

      <dl className="facts">
        {FIELDS.map(([k, l]) => <React.Fragment key={k}><dt>{l}</dt><dd className={conv.lead?.[k] ? '' : 'miss'}>{conv.lead?.[k] || 'Not asked yet'}</dd></React.Fragment>)}
      </dl>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn ink" style={{ flex: 1 }} onClick={() => api.update(conv.id, { ai: !conv.ai })}>{conv.ai ? 'Take over chat' : 'Hand back to AI'}</button>
        <button className="btn" style={{ flex: 1 }} onClick={() => { api.update(conv.id, { tag: conv.tag === 'hot' ? 'warm' : 'hot' }); say(conv.tag === 'hot' ? 'Marked warm' : 'Marked hot'); }}>{conv.tag === 'hot' ? 'Mark warm' : 'Mark hot'}</button>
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
    </dialog>
  );
}
