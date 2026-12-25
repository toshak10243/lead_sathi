import React, {useEffect, useState} from 'react';
import {createPortal} from 'react-dom';
import {api} from '../api/index.js';
import {Modal, Avatar, ChannelChip, Loading, Icon, confirmAction} from '../components/ui.jsx';
import './customer360.css';

const labels = {customer:'Customer',ai:'AI',owner:'Team',system:'Activity',call:'Call',inquiry:'New inquiry'};
const date = value => new Date(value).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'});

export default function Customer360({id,openChat}) {
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" className="btn" onClick={()=>setOpen(true)}><Icon name="users"/>Customer 360°</button>
    {open && createPortal(<Profile key={id} id={id} openChat={openChat} close={()=>setOpen(false)}/>,document.body)}
  </>;
}

function Profile({id,openChat,close}) {
  const [data,setData]=useState(null);
  const [term,setTerm]=useState('');
  const [query,setQuery]=useState('');
  const [revision,reload]=useState(0);
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    setBusy(true);
    setError('');
    api.customer(id,query).then(result=>{if(active)setData(result)})
      .catch(e=>{if(active){setData(null);setError(e.message)}})
      .finally(()=>{if(active)setBusy(false)});
    return ()=>{active=false};
  },[id,query,revision]);

  const anchor=data?.members.find(m=>m.id===id);
  const channels=new Map(data?.members.map(m=>[m.id,m.channel]));
  const channelCount=new Set(channels.values()).size;
  async function change(m,action) {
    const link=action==='link';
    const who=m.name||m.phone||'this conversation';
    const ok=await confirmAction(link ?
      'Confirm that '+who+' and '+(anchor.name||anchor.phone||'this customer')+' are the same person. Their histories will appear together.' :
      'Separate '+who+' from this customer? All messages and calls will be kept.',link?'Link':'Unlink');
    if(!ok)return;
    setBusy(true);
    try {
      await api.customerLink(id,m.id,action);
      setTerm(''); setQuery(''); reload(v=>v+1);
    } catch(e){setError(e.message);setBusy(false)}
  }
  async function older(){
    setBusy(true);
    try {
      const page=await api.customer(id,'',data.next);
      setData({...data,events:[...data.events,...page.events],next:page.next});
      setError('');
    } catch(e){setError(e.message)}
    finally{setBusy(false)}
  }
  function record(m,match=false){
    return <div className="cx-record" key={m.id}>
      <div className="cx-row"><ChannelChip type={m.channel}/><strong>{m.name||'Unnamed'}</strong>
        <span>{m.phone}</span></div>
      <small>{date(m.createdAt||m.lastAt)}{m.assignedName && ' · '+m.assignedName}
        {m.campaign && ' · '+m.campaign}</small>
      {m.summary && <p>{m.summary}</p>}
      {m.followupDueAt && <p>Follow-up · {date(m.followupDueAt)}</p>}
      <div className="cx-row">
        <button className="btn" onClick={()=>openChat(m.id)}>Open chat</button>
        {data.manage && m.id!==id && <button className="btn" disabled={busy}
          onClick={()=>change(m,match?'link':'unlink')}>{match?'Link':'Unlink'}</button>}
      </div>
    </div>;
  }
  return <Modal title="Customer 360°" onClose={close}>
    <div className="cx">
      {error && <div role="alert">{error} <button className="btn" onClick={()=>reload(v=>v+1)}>Refresh</button></div>}
      {!data && busy && <Loading label="Loading customer history…"/>}
      {anchor && <>
        <div className="cx-row"><Avatar name={anchor.name||anchor.phone} size="lg"/>
          <div><h3>{anchor.name||anchor.phone||'Customer'}</h3>
            <span>{channels.size} {channels.size===1?'conversation':'conversations'} · {channelCount} {channelCount===1?'channel':'channels'}</span></div>
          <button className="btn" disabled={busy} onClick={()=>reload(v=>v+1)}>Refresh</button>
        </div>
        {!data.manage && <small>Only conversations assigned to you are shown.</small>}
        {[anchor,...data.members.filter(m=>m.id!==id)].map(m=>record(m))}
        {data.manage && <div className="cx-find">
          <h3>Link another conversation</h3>
          <form className="cx-row" onSubmit={e=>{e.preventDefault();setQuery(term.trim());reload(v=>v+1)}}>
            <input className="input" aria-label="Find unlinked conversations" placeholder="Name or phone" maxLength={120}
              value={term} onChange={e=>setTerm(e.target.value)}/>
            <button className="btn" disabled={busy||term.trim().length<2}>Search</button>
            {query && <button type="button" className="btn" disabled={busy} onClick={()=>{setQuery('');setTerm('')}}>Clear</button>}
          </form>
          {query ? <small>{data.matches.length?'Unlinked results for ':'No unlinked conversations for '}“{query}”</small> :
            <small>{data.matches.length?'Same phone number. Verify the customer before linking.':'Search unlinked records using at least two characters.'}</small>}
          {data.matches.map(m=>record(m,true))}
        </div>}
        <h3>Customer timeline</h3>
        <ol>{data.events.map(e=><li key={e.sender+e.id}>
          <div className="cx-row"><ChannelChip type={channels.get(e.conversationId)}/>
            <b>{labels[e.sender]||e.sender}</b><small>{date(e.at)}</small></div>
          {e.sender!=='inquiry' && <p>{e.body||'Attachment'}</p>}
          {(e.sender==='call'||e.status==='failed') && <small>{e.status?.replaceAll('_',' ')}</small>}
        </li>)}</ol>
        {data.next && <button className="btn" disabled={busy} onClick={older}>Load older activity</button>}
      </>}
    </div>
  </Modal>;
}
