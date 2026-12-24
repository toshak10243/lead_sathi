import React,{useState,useEffect} from 'react';
import {api} from '../api/index.js';
import {Modal,Loading,Empty,Search,Icon} from '../components/ui.jsx';
import './platform.css';

const money=paise=>'₹'+(Number(paise)/100).toLocaleString('en-IN',{minimumFractionDigits:2});
const cost=usd=>usd==null?'—':'$'+usd.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:6});
const date=value=>new Date(value).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'});

export default function Platform({say,setMe}){
  const [filter,choose]=useState('all'),[q,search]=useState(''),[page,go]=useState(1);
  const [revision,bump]=useState(0),[data,setData]=useState(null),[error,fail]=useState('');
  const [selected,select]=useState(null),[loading,load]=useState(true);
  const refresh=()=>bump(n=>n+1);
  useEffect(()=>{
    let active=true;
    load(true);fail('');
    const timer=setTimeout(async()=>{
      try{
        const result=await api.platform({filter,q,page});
        if(!active)return;
        if(page>1&&!result.items.length){go(1);return}
        setData(result);
      }catch(e){if(active){fail(e.message);setData(null)}}
      finally{if(active)load(false)}
    },q?220:0);
    return ()=>{active=false;clearTimeout(timer)};
  },[q,filter,page,revision]);
  const summary=data?.summary;
  const plan=id=>data.plans.find(p=>p.id===id)?.name||id;
  const pages=Math.ceil((data?.total||0)/20);
  function saved(message,approved){
    if(approved&&api.mode==='real')setMe(me=>me.business.id===selected.id?
      {...me,business:{...me.business,plan:selected.requested}}:me);
    select(null);say(message);refresh();
  }
  return <div className="page platform">
    <div className="pagehead">
      <div><h1>Super Admin</h1><p>All businesses · Usage and receipts this month · IST</p></div>
      <button className="btn" disabled={loading} onClick={refresh}><Icon name="refresh"/>Refresh</button>
    </div>
    {api.mode==='demo'&&<div className="note">Sample businesses only. Reload to reset changes.</div>}
    {summary&&<div className="platform-metrics">
      <section className="card">Businesses<b>{summary.businesses}</b><small>{summary.conversations.toLocaleString('en-IN')} new conversations</small></section>
      <button className="card" onClick={()=>{choose('pending');search('');go(1)}}>Plan requests<b>{summary.pending}</b><small>Review pending requests →</small></button>
      <section className="card">Receipts recorded<b>{money(summary.received)}</b><small>Manual entries · INR</small></section>
      <section className="card">Estimated AI cost<b>{cost(summary.usd)}</b><small>{summary.priced} of {summary.calls} responses priced</small></section>
    </div>}
    <section className="card platform-directory">
      <div className="tools"><h3>Businesses {data&&'· '+data.total}</h3>
        <Search placeholder="Business name or ID" value={q} onChange={value=>{search(value);go(1)}}/>
        <select className="select" aria-label="Business filter" value={filter} onChange={e=>{choose(e.target.value);go(1)}}>
          <option value="all">All plans</option><option value="pending">Pending requests</option>
          {data?.plans.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      {error?<Empty retry={refresh}>{error}</Empty>:loading?<Loading label="Loading businesses…"/>:
        !data?.total?<Empty>No matching businesses.<button className="btn sm" onClick={()=>{choose('all');search('')}}>Clear filters</button></Empty>:
        <>
          <div className="platform-row platform-label"><span>Business</span><span>Plan</span><span>Conversations</span><span>AI cost</span><span>Receipts</span><span>Actions</span></div>
          {data.items.map(b=>{
            const limit=data.plans.find(p=>p.id===b.plan)?.conversations;
            return <div className="platform-row" key={b.id}>
              <div><strong>{b.name}</strong><small>{b.id.slice(0,8)}</small></div>
              <div>{plan(b.plan)}{b.requested&&<small className="platform-pending">→ {plan(b.requested)}</small>}</div>
              <div><small>Conversations</small>{b.conversations}{limit?' / '+limit:''}</div>
              <div><small>AI cost</small>{cost(b.usd)}<small>{b.priced}/{b.calls} priced</small></div>
              <div><small>Receipts</small>{money(b.received)}</div>
              <button className={'btn sm'+(b.requested?' sun':'')} onClick={()=>select(b)}>{b.requested?'Review':'Manage'}</button>
            </div>
          })}
          {pages>1&&<nav className="work-pages"><button className="btn sm" disabled={page===1} onClick={()=>go(page-1)}>Previous</button>{page} / {pages}<button className="btn sm" disabled={page===pages} onClick={()=>go(page+1)}>Next</button></nav>}
        </>}
    </section>
    {selected&&<Review business={selected} plan={plan} close={()=>select(null)} saved={saved}/>}
  </div>
}

function Review({business:b,plan,close,saved}){
  const [history,setHistory]=useState(null),[error,fail]=useState(''),[busy,wait]=useState(false);
  const [action,choose]=useState(''),[amount,setAmount]=useState(''),[reference,setReference]=useState('');
  useEffect(()=>{
    let active=true;
    api.platformHistory(b.id).then(result=>{if(active)setHistory(result)}).catch(e=>{if(active)fail(e.message)});
    return ()=>{active=false};
  },[b.id]);
  const paise=Math.round(Number(amount)*100);
  async function submit(){
    wait(true);fail('');
    try{
      if(action==='receipt'){
        await api.recordReceipt(b.id,{reference:reference.trim(),amountPaise:paise});
        saved('Receipt recorded');
      }else{
        const approve=action==='approve';
        await api.decidePlan(b.id,{requestId:b.request_id,approve});
        saved(approve?'Plan updated':'Request declined',approve);
      }
    }catch(e){fail(e.message);wait(false)}
  }
  return <Modal title={b.name} onClose={()=>{if(!busy)close()}}>
    <div className="platform-review">
      <small>{b.id}</small>
      <h3>Current plan · {plan(b.plan)}</h3>
      {error&&<p className="err" role="alert">{error}</p>}
      {!history&&!error&&<Loading label="Loading history…"/>}
      {history&&<>
        {b.requested&&<section className="note">
          <b>{plan(b.requested)} requested · {date(b.requested_at)}</b>
          <p>Approval changes the plan immediately. No payment is collected.</p>
          <div className="tools"><button disabled={busy} className="btn sun" onClick={()=>choose('approve')}>Approve</button>
            <button disabled={busy} className="btn" onClick={()=>choose('decline')}>Decline</button></div>
        </section>}
        <form onSubmit={e=>{e.preventDefault();choose('receipt')}} onChange={()=>choose('')}>
          <h3>Record a payment received</h3>
          <p className="muted">Enter a receipt reference only. Keep card and bank details out of this form.</p>
          <label className="field">Amount in INR<input className="input" required type="number" min="0.01" max="999999999.99" step="0.01" value={amount} disabled={busy} onChange={e=>setAmount(e.target.value)}/></label>
          <label className="field">Receipt reference<input className="input" required minLength={3} maxLength={80} pattern="[a-zA-Z0-9_.\-]{3,80}" value={reference} disabled={busy} onChange={e=>setReference(e.target.value)}/></label>
          <button className="btn" disabled={busy}>Review receipt</button>
        </form>
        {action&&<section className="note" role="status">
          <p>{action==='receipt'?'Record '+money(paise)+' for '+b.name+' with reference '+reference+'?':
            (action==='approve'?'Approve ':'Decline ')+plan(b.requested)+' for '+b.name+'?'}</p>
          <div className="tools"><button className="btn sun" disabled={busy} onClick={submit}>{busy?'Saving…':'Confirm'}</button>
            <button className="btn" disabled={busy} onClick={()=>choose('')}>Cancel</button></div>
        </section>}
        <h3>Recent decisions</h3>
        {!history.decisions.length&&<small>No plan decisions yet.</small>}
        {history.decisions.map((d,i)=><div key={i}>{date(d.decided_at)} · {plan(d.requested_plan)} {d.approved?'approved':'declined'}</div>)}
        <h3>Recent receipts</h3>
        {!history.receipts.length&&<small>No manual receipts yet.</small>}
        {history.receipts.map(r=><div key={r.reference}>{date(r.recorded_at)} · {r.reference} · {money(r.amount_paise)}</div>)}
      </>}
    </div>
  </Modal>
}
