import React,{useEffect,useState} from 'react';
import {api} from '../api/index.js';
import {Empty,Loading} from '../components/ui.jsx';

const number=n=>n==null?'—':n.toLocaleString('en-IN');

export default function Plan({me,biz}){
  const [data,setData]=useState(null);
  const [error,fail]=useState('');
  const [busy,setBusy]=useState(false);
  const [revision,reload]=useState(0);
  const demo=api.mode==='demo';
  useEffect(()=>{
    let active=true;
    fail('');
    const request=demo?Promise.resolve({plan:biz.plan,usage:me.usage,plans:[
      {id:'pilot',name:'Free pilot',monthlyInr:0,conversations:500},
      {id:'starter',name:'Starter',monthlyInr:7999,conversations:300},
      {id:'growth',name:'Growth',monthlyInr:14999,conversations:null}
    ]}):api.plan();
    request.then(result=>{if(active)setData(result)}).catch(e=>{if(active)fail(e.message)});
    return ()=>{active=false};
  },[revision,demo,biz.plan,me.usage]);
  async function change(plan){
    setBusy(true);fail('');
    try{setData(await api.requestPlan(plan))}
    catch(e){fail(e.message)}
    finally{setBusy(false)}
  }
  if(!data)return error?<Empty retry={()=>reload(n=>n+1)}>{error}</Empty>:<Loading label="Loading plan and usage…"/>;
  const {plans,usage,status,requested}=data;
  const current=plans.find(p=>p.id===data.plan);
  const pending=plans.find(p=>p.id===requested);
  const limit=current?.conversations;
  const used=usage.conversations;
  return <section className="card plan-summary">
    <div className="card-h"><h3>Plan & usage</h3><span className="muted">{demo?'Demo usage':'This month · IST'}</span></div>
    <div className="card-b">
      <div className="planhero">
        <div><span className="eyebrow">Current plan</span><b>{current?.name||data.plan}</b></div>
        <div className="usage">New conversations
          <b>{number(used)}{limit?' / '+number(limit):current?' · Unlimited':''}</b>
          {limit&&<div className="fbar"><i style={{width:Math.min(100,100*used/limit)+'%'}}/></div>}
        </div>
        <div className="usage">AI messages<b>{number(usage.ai_messages)}</b></div>
      </div>
      {limit&&<p className={['near','reached'].includes(status)?'note':'muted'} role="status">
        {used>=limit?'Monthly allowance reached.':number(limit-used)+' conversations remaining this month.'} Messages and lead capture stay active at the limit.
      </p>}
      {!demo&&<div>
        <h3>AI usage</h3>
        {!usage.calls?<p className="muted">Token tracking starts with the next AI response.</p>:<>
          <div className="plans">
            <div className="plancard">Provider responses<b>{number(usage.calls)}</b><small>{number(usage.intent_calls)} intent checks</small></div>
            <div className="plancard">Input / output tokens<b>{number(usage.input_tokens)} / {number(usage.output_tokens)}</b></div>
            <div className="plancard">Estimated cost (USD)<b>{usage.estimated_usd==null?'Unavailable':'$'+usage.estimated_usd.toFixed(6)}</b>
              <small>{number(usage.calls-usage.unpriced)} of {number(usage.calls)} responses priced</small></div>
          </div>
          {usage.unpriced>0&&<p className="muted">Unpriced responses are excluded. Check model rates and token reports with your administrator.</p>}
        </>}
      </div>}
      <h3>Monthly plans</h3>
      <div className="plans">{plans.filter(p=>p.monthlyInr).map(p=>
        <div className="plancard" key={p.id}><b>{p.name}</b>
          <span className="price">₹{number(p.monthlyInr)}<small>/month</small></span>
          <span className="muted">{p.conversations?number(p.conversations):'Unlimited'} conversations</span>
          {p.id===data.plan?<b>Current plan</b>:!demo&&!pending&&
            <button className="btn" disabled={busy} onClick={()=>change(p.id)}>Request {p.name}</button>}
        </div>)}</div>
      {pending&&<div className="note" role="status">{pending.name} request saved for manual review.
        <button className="btn sm" disabled={busy} onClick={()=>change(null)}>Cancel request</button></div>}
      <p className="muted">Requests are stored in this workspace. Changing plans requires manual approval. No payment is collected here.</p>
      {error&&<p role="alert" className="err">{error}</p>}
      <div className="note">Website widget key <b className="mono">{biz.widget_key}</b></div>
    </div>
  </section>;
}
