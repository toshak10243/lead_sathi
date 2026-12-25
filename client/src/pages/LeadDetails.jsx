import React,{useEffect,useRef,useState} from 'react';
import {api} from '../api/index.js';
import {Avatar,CHANNELS,Icon,Tag,Modal,confirmAction,Search} from '../components/ui.jsx';
import {CallButton,CallHistory} from '../components/CallControls.jsx';
import {displayPhone,statuses,downloadLeads} from '../lib/leads.js';

const date=at=>new Date(at).toLocaleString();
const localTime=at=>{
  if(!at)return '';
  const d=new Date(at);
  return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
};

export function Source({id}){
  const info=CHANNELS[id];
  return <span className="ld-source" title={info?.label||id}><Icon name={info?.icon||'globe'} style={{color:info?.color}}/><span>{info?.label||id||'—'}</span></span>;
}
export function Assignment({row,assign}){
  return <button className="ld-assign" title={row.assignedName||'Assign member'} aria-label={'Assign '+row.name} onClick={()=>assign([row])}>
    {row.assignedName?<Avatar name={row.assignedName}/>:<Icon name="user"/>}
    <span>{row.assignedName||'Unassigned'}</span>⌄
  </button>;
}

export function AssignmentPicker({rows,team,teamError,close,save}){
  const [q,type]=useState('');
  const [choice,choose]=useState(rows.length===1?rows[0].assignedTo||'':null);
  const [busy,setBusy]=useState(false);
  const [error,fail]=useState('');
  const options=[{id:'',name:'Unassigned'},...team.filter(m=>m.account_status==='active')]
    .filter(m=>[m.name,m.email].some(v=>v?.toLowerCase().includes(q.trim().toLowerCase())));
  async function apply(){
    if(busy||choice===null)return;
    setBusy(true);
    try{await save(choice||null);close()}
    catch(e){fail(e.message)}
    finally{setBusy(false)}
  }
  return <Modal title="Assign leads" onClose={()=>!busy&&close()} footer={<>
    <button className="btn" onClick={close} disabled={busy}>Cancel</button>
    <button className="btn sun" onClick={apply} disabled={busy||choice===null||rows.every(r=>(r.assignedTo||'')===choice)}>{busy?'Saving…':'Apply assignment'}</button>
  </>}>
    <p>{rows.length===1?rows[0].name:rows.length+' leads on this page'}</p>
    <Search value={q} onChange={type} placeholder="Search active members"/>
    {teamError&&<p role="alert">{teamError}</p>}
    {options.map(m=><button className="ld-option" key={m.id} aria-pressed={choice===m.id} onClick={()=>choose(m.id)} disabled={busy}>
      {m.id?<Avatar name={m.name}/>:<Icon name="user"/>}{m.name}{choice===m.id&&<Icon name="check"/>}
    </button>)}
    {!options.length&&<p>No matching members</p>}
    {error&&<p role="alert">{error}</p>}
  </Modal>;
}

function Intent({row}){
  const [signal,setSignal]=useState(null);
  useEffect(()=>{
    let live=true;
    // Only show a signal that explicitly references this conversation.
    api.positiveCustomerPage({q:(row.phone&&row.phone!=='—'?row.phone:row.name).slice(0,120),limit:100})
      .then(data=>{if(live)setSignal(data.items.find(s=>s.conversation_id===row.id))}).catch(()=>{});
    return ()=>{live=false};
  },[row.id]);
  return signal?<div><b>{signal.theme_name} · {signal.total_score} pts</b><p>{signal.reason}</p></div>:null;
}

import Customer360 from './Customer360.jsx';
export function LeadDetails({row,canManage,fields,assign,save,go,close,say}){
  const [detail,show]=useState(null);
  const [attempt,retry]=useState(0);
  const [error,fail]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,report]=useState('');
  const [due,setDue]=useState(localTime(row.followupDueAt));
  const [note,setNote]=useState(row.followupNote||'');
  const [saved,record]=useState({due,note});
  const follow=useRef(null);
  const status=useRef(null);
  const activity=useRef(null);
  const [more,toggle]=useState(false);
  useEffect(()=>{
    let live=true;
    fail('');
    api.previewConversation(row.id).then(c=>{if(live)show(c)}).catch(e=>{if(live)fail(e.message)});
    return ()=>{live=false};
  },[attempt,row.id]);
  const dirty=due!==saved.due||note!==saved.note;
  const leave=async action=>{
    if(!busy&&(!dirty||await confirmAction('Discard your unsaved follow-up changes?','Discard')))action();
  };
  const changeStatus=async tag=>{
    setBusy(true);report('');
    try{await save([row],{tag});report('Status updated')}
    catch(e){report(e.message)}finally{setBusy(false)}
  };
  const schedule=async done=>{
    if(busy)return;
    setBusy(true);report('');
    try{
      const result=await api.saveFollowup(row.id,done?null:new Date(due).toISOString(),done?'':note);
      const next={due:localTime(result.followup_due_at),note:result.followup_note||''};
      record(next);setDue(next.due);setNote(next.note);
      report(done?'Follow-up completed':'Follow-up saved');
      save();
    }catch(e){report(e.message)}finally{setBusy(false)}
  };
  const lead=detail?.lead||row.lead||{};
  const info=new Map(fields);
  for(const key of Object.keys(lead))if(!info.has(key)&&key!=='notes')info.set(key,key.replaceAll('_',' '));
  const events=[{at:row.createdAt,body:'Lead created'},...(detail?.messages||[]),{at:row.followupRemindedAt,body:'Follow-up reminder'}]
    .filter(e=>e.at).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
  const actions=<>
    <button className="iconbtn" title="Edit status and assignment" aria-label="Edit status and assignment" onClick={()=>status.current.focus()}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="m4 16 13-13 4 4-13 13-5 1 1-5ZM14 6l4 4"/></svg>
    </button>
    <button className="iconbtn" title="More actions" aria-label="More actions" aria-expanded={more} onClick={()=>toggle(!more)}>•••</button>
  </>;
  return <Modal title="Lead details" headerActions={actions} onClose={()=>leave(close)}>
    <div className="ld-details">
      {more&&<div className="tools ld-more">
        <button className="btn" onClick={()=>{toggle(false);activity.current.focus()}}>View activity</button>
        {canManage&&<button className="btn" onClick={()=>downloadLeads([row],fields,'filtered')}><Icon name="download"/>Export lead</button>}
      </div>}
      <div className="ld-profile"><Avatar name={row.name} channel={row.channel} size="lg"/>
        <div><h3>{row.name}</h3><span>{displayPhone(row.phone)}</span>{lead.email&&<p>{lead.email}</p>}</div>
        <Tag tag={row.tag}/>
      </div>
      <div className="tools"><Source id={row.channel}/><span>{row.assignedName||'Unassigned'}</span></div>
      <div className="tools ld-quick">
        <CallButton conversationId={row.id} phone={row.phone} name={row.name} say={say}/>
        <Customer360 id={row.id} openChat={id=>leave(()=>go('inbox',id))}/>
        <button className="btn sun" onClick={()=>leave(()=>go('inbox',row.id))}><Icon name="inbox"/>Open Inbox</button>
        <button className="btn" onClick={()=>follow.current.focus()}><Icon name="calendar"/>Follow-up</button>
      </div>
      {message&&<p role="status">{message}</p>}
      <div className="ld-insights"><h3><Icon name="spark"/>AI insights</h3>
        <p>{detail?.summary||row.summary||'No AI summary yet.'}</p>
        {row.alert&&<p>{row.alert}</p>}
        {canManage&&<Intent row={row}/>}
      </div>
      <section><h3>Lead information</h3>
        <dl>{[...info].map(([key,label])=><div key={key}><dt>{label}</dt><dd>{String(lead[key]??'—')}</dd></div>)}</dl>
        {lead.notes&&<><b>Internal notes</b><p>{lead.notes}</p></>}
      </section>
      <section><h3>Status and assignment</h3>
        <div className="tools">
          <select ref={status} className="select" aria-label="Change lead status" value={row.tag} disabled={busy} onChange={e=>changeStatus(e.target.value)}>
            {Object.entries(statuses).map(([k,v])=><option key={k} value={k}>{v}</option>)}
          </select>
          {canManage&&<Assignment row={row} assign={assign}/>}
        </div>
      </section>
      <form onSubmit={e=>{e.preventDefault();schedule(false)}}>
        <h3>Follow-up</h3>
        <small>{row.assignedName||'Business owner'} · {saved.due?(new Date(saved.due)<new Date()?'Overdue':'Scheduled'):'No follow-up scheduled'}</small>
        <label>Due date and time<input ref={follow} required className="input" type="datetime-local" value={due} onChange={e=>setDue(e.target.value)}/></label>
        <label>Follow-up note<textarea className="textarea" maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/></label>
        <div className="tools"><button className="btn sun" disabled={busy}>Save follow-up</button>
          {saved.due&&<button type="button" className="btn" disabled={busy||dirty} onClick={()=>schedule(true)}>Mark done</button>}</div>
      </form>
      <section tabIndex={-1} ref={activity}><h3>Activity timeline</h3>
        {error?<div role="alert">{error} <button className="link-btn" onClick={()=>retry(n=>n+1)}>Retry</button></div>:!detail?<span className="ld-skeleton" role="status" aria-label="Loading activity"/>:
          <ol>{events.map((event,i)=><li key={event.id||i}><small>{event.sender&&event.sender+' · '}{date(event.at)}</small><p>{event.body||'Attachment'}</p></li>)}</ol>}
      </section>
      <CallHistory conversationId={row.id} say={say}/>

    </div>
  </Modal>;
}
