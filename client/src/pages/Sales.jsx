import React,{useEffect,useState} from 'react';
import {api} from '../api/index.js';
import {Avatar,ChannelChip,Modal,Loading,Empty,Icon} from '../components/ui.jsx';
import './sales.css';

const tabs={ranked:'Lead scores',waiting:'Unattended',sequences:'Follow-ups',calendar:'Calendar',revenue:'Revenue'};
const titles={sequence:'Follow-up sequence',book:'Book meeting',sale:'Record sale',spend:'Campaign spend',
  meeting:'Update meeting',void:'Remove sale',attended:'Mark handled'};
const ist=value=>new Date(+new Date(value)+19800000).toISOString().slice(0,16);
const today=()=>ist(Date.now()).slice(0,10);
const when=value=>new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'});
const rupees=n=>Number(n).toLocaleString('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:0});
const percent=n=>n.toFixed(1)+'%';
const ratio=(n,d)=>d?percent(n/d*100):'—';
const roi=r=>r.spend>0?ratio(r.revenue-r.spend,+r.spend):'—';

export default function Sales({go,me,say}){
  const manage=['owner','manager'].includes(me.user.role);
  const [view,select]=useState('ranked'),[month,setMonth]=useState(today().slice(0,7));
  const [search,type]=useState(''),[offset,page]=useState(0);
  const [data,set]=useState(null),[error,fail]=useState(''),[revision,reload]=useState(0);
  const [edit,open]=useState(null);
  const dated=['revenue','calendar'].includes(view);
  const refresh=()=>reload(x=>x+1);
  useEffect(()=>{
    let live=true,sequence=0;
    const read=async()=>{
      const seq=++sequence;
      try{
        const result=await api.sales(dated?view:'leads',dated?{month}:{view,search:search.trim(),offset});
        if(live&&seq===sequence){
          if(offset&&!dated&&!result.rows.length){page(0);return}
          set(result);fail('');
        }
      }catch(e){if(live&&seq===sequence){fail(e.message);set(null)}}
    };
    set(null);fail('');
    const timer=setTimeout(read,search?220:0),poll=setInterval(read,60000);
    return ()=>{live=false;clearTimeout(timer);clearInterval(poll)};
  },[view,month,search,offset,revision]);
  function navigate(key){if(key!==view)set(null);select(key);type('');page(0)}
  const chat=id=>go('inbox',id);
  return <div className="page sales">
    <div className="pagehead"><div><h1>Sales</h1><p>{manage?'Team workspace':'Your assigned leads'} · All times in IST{api.mode==='demo'?' · Demo changes reset on reload':''}</p></div>
      <button className="btn" onClick={refresh}>Refresh</button></div>
    <div className="sx-tabs">{Object.entries(tabs).filter(([k])=>manage||k!=='revenue').map(([k,title])=>
      <button key={k} aria-pressed={view===k} onClick={()=>navigate(k)}>{title}</button>)}</div>
    <div className="sx-line">
      {dated?<input type="month" aria-label="Report month" className="input" value={month} min="2000-01" max="2099-12"
        onChange={e=>{if(e.target.value)setMonth(e.target.value)}}/>:
        <input type="search" aria-label="Search sales leads" className="input" placeholder="Search name, phone or campaign" value={search} maxLength={120}
          onChange={e=>{type(e.target.value);page(0)}}/>}
      {view==='calendar'&&<button className="btn sun" onClick={()=>navigate('ranked')}>Choose lead to book</button>}
      {view==='revenue'&&<button className="btn sun" onClick={()=>open({action:'spend'})}>Add campaign spend</button>}
      {!dated&&data&&<span>{data.total} leads</span>}
    </div>
    {error?<Empty retry={refresh}>{error}</Empty>:!data?<Loading label="Loading sales…"/>:
      view==='calendar'?<Calendar key={month} {...{month,data,open,chat}}/>:
      view==='revenue'?<Revenue {...{data,open}}/>:<>
        <p className="sx-note">{view==='waiting'?'Waiting at least 30 minutes for a human reply. A connected call, successful team reply or manual acknowledgment clears the flag.':
          view==='sequences'?'Internal reminders stop when the customer replies or the lead closes. Mark handled to clear the current reminder and keep later steps.':
          'Open leads rank first. Scores combine AI and team qualification, intent confidence, contact details and upcoming meetings. Expand a score to see its points.'}</p>
        {!data.rows.length&&<Empty>{search?'No matching leads.':view==='sequences'?'No active sequences. Start one from Lead scores.':view==='waiting'?'No overdue human responses.':'No leads yet.'}</Empty>}
        {data.rows.map(row=><Lead key={row.id} {...{row,open,chat,manage}}/>)}
        {(offset>0||data.total>25)&&<div className="sx-line"><button className="btn" disabled={!offset} onClick={()=>page(offset-25)}>Previous</button>
          {offset+1}–{offset+data.rows.length} of {data.total}
          <button className="btn" disabled={offset+25>=data.total} onClick={()=>page(offset+25)}>Next</button></div>}
      </>}
    {edit&&<Editor {...{edit,month}} close={()=>open(null)} saved={date=>{
      open(null);say('Sales updated');if(date){setMonth(date.slice(0,7));navigate('calendar')}refresh();
    }}/>}
  </div>;
}

function Lead({row:r,open,chat,manage}){
  const action=action=>open({action,row:r});
  return <article className="card sx-lead">
    <div className="sx-line"><Avatar name={r.name||r.phone}/><div className="sx-grow"><strong>{r.name||r.phone||'Customer'}</strong>
      <small>{[r.phone,r.assignee||'Unassigned',r.campaign].filter(Boolean).join(' · ')}</small></div>
      <ChannelChip type={r.channel}/>
      {r.closed&&<b>{r.sold?rupees(r.amount):'Closed'}</b>}
    </div>
    <details className="sx-score"><summary><b>{r.score}/100</b> <meter min="0" max="100" value={r.score}/> Score breakdown</summary>
      <div className="sx-line">{Object.entries(r.reasons).map(([k,v])=><span key={k}>{k} <b>+{v}</b></span>)}</div></details>
    {!r.closed&&<>
      {r.waiting&&<b className="sx-alert">Waiting since {when(r.waiting)}</b>}
      {r.due&&<b className="sx-alert">Follow-up due · {when(r.due)}</b>}
      {!!r.steps.length&&<small>Next reminder · {when(r.steps[0])} · {r.steps.length} remaining</small>}
    </>}
    <div className="sx-line">
      <button className="btn" onClick={()=>chat(r.id)}><Icon name="inbox"/>Open chat</button>
      {!r.closed&&(r.waiting||r.due)&&<button className="btn sun" onClick={()=>action('attended')}>Mark handled</button>}
      {!r.closed&&<button className="btn" onClick={()=>action('sequence')}>{r.steps.length||r.due?'Manage sequence':'Follow-up'}</button>}
      <button className="btn" onClick={()=>action('book')}>Book meeting</button>
      {manage&&<button className="btn" onClick={()=>action('sale')}>{r.sold?'Edit sale':'Record sale'}</button>}
      {manage&&r.sold&&<button className="btn" onClick={()=>action('void')}>Remove sale</button>}
    </div>
  </article>;
}

function Editor({edit,close,saved,month}){
  const {action,row={},meeting:m,status}=edit;
  const [error,set]=useState(''),[busy,lock]=useState(false);
  const submit=async e=>{
    e.preventDefault();if(busy)return;
    const fields=Object.fromEntries(new FormData(e.currentTarget));
    lock(true);set('');
    try{
      if(action==='spend')await api.spend({month,campaign:fields.campaign.trim(),amount:Number(fields.amount)});
      else{
        const body={action,...fields};
        if(action==='book')Object.assign(body,{meeting:m?.id,minutes:Number(fields.minutes),start:new Date(fields.start+':00+05:30').toISOString()});
        if(action==='meeting')Object.assign(body,{meeting:m.id,status});
        if(action==='sale')body.amount=Number(fields.amount);
        await api.salesAction(m?.lead||row.id,body);
      }
      saved(fields.start);
    }catch(err){set(err.message);lock(false)}
  };
  return <Modal title={action==='book'&&m?'Reschedule meeting':titles[action]} onClose={()=>{if(!busy)close()}}>
    <form className="sx-form" onSubmit={submit}>
      {action!=='spend'&&<strong>{m?.name||row.name||row.phone||'Customer'}</strong>}
      {action==='sequence'&&<>
        <label>Remind the team after<select className="input" name="plan">
          <option value="fast">1 hour, 1 day, 3 days</option><option value="steady">1 day, 3 days, 7 days</option>
          <option value="stop">Stop reminders</option></select></label>
        <p>Saving replaces this lead’s sequence starting now. These are internal reminders. No customer messages are sent.</p>
        {row.steps.map(t=><small key={t}>{when(t)}</small>)}
      </>}
      {action==='book'&&<>
        <label>Meeting title<input className="input" name="title" required maxLength={120} defaultValue={m?.title||'Consultation'}/></label>
        <label>Starts in IST<input className="input" type="datetime-local" name="start" required defaultValue={m?ist(m.start):ist(Date.now()+3600000)}/></label>
        <label>Duration in minutes<input className="input" type="number" name="minutes" required min="5" max="480" defaultValue={m?.minutes||30}/></label>
        <p>The assigned executive hosts the meeting. For unassigned leads, you host it. An in-app reminder appears 15 minutes before the meeting.</p>
      </>}
      {action==='spend'&&<label>Campaign · {month}<input className="input" name="campaign" required readOnly={!!row.campaign} maxLength={100} defaultValue={row.campaign}/></label>}
      {action==='sale'&&<><label>Sale date<input className="input" required type="date" name="date" max={today()} defaultValue={row.sold||today()}/></label>
        <p>One sale per lead. Recording a sale stops its reminder sequence.</p></>}
      {['sale','spend'].includes(action)&&<label>{action==='sale'?'Sale value':'Total monthly spend'} (₹)
        <input className="input" required name="amount" type="number" min={action==='sale'?'0.01':'0'} max="99999999999" step="0.01" defaultValue={row.amount??row.spend}/></label>}
      {action==='void'&&<p>Remove {rupees(row.amount)} from sales reporting? This will keep the conversation.</p>}
      {action==='attended'&&<p>Clear the current response flag and due reminder? Future reminders will stay scheduled.</p>}
      {action==='meeting'&&<p>Mark “{m.title}” as {status}?</p>}
      {error&&<p role="alert">{error}</p>}
      <button className="btn sun" disabled={busy}>{busy?'Saving…':'Confirm'}</button>
    </form>
  </Modal>;
}

function Calendar({month,data,open,chat}){
  const [day,pick]=useState('');
  const start=new Date(month+'-01T00:00:00Z');
  const days=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate();
  const items=data.filter(m=>!day||ist(m.start).startsWith(day));
  return <>
    <section className="card sx-calendar">
      {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d=><b key={d}>{d}</b>)}
      {Array.from({length:days},(_,i)=>{
        const value=month+'-'+String(i+1).padStart(2,'0');
        const count=data.filter(m=>m.status==='scheduled'&&ist(m.start).startsWith(value)).length;
        return <button key={value} style={i?{}:{gridColumnStart:start.getUTCDay()+1}}
          aria-current={value===today()?'date':undefined} aria-pressed={day===value}
          onClick={()=>pick(value===day?'':value)}>{i+1}{count>0&&<span>{count}</span>}</button>
      })}
    </section>
    <div className="sx-line"><h3>{day||'Monthly agenda'}</h3>{day&&<button className="btn" onClick={()=>pick('')}>Show month</button>}</div>
    {!items.length&&<Empty>No meetings in this period.</Empty>}
    {items.map(m=><article key={m.id} className="card sx-lead">
      <div className="sx-line"><strong>{m.title} · {m.name||'Customer'}</strong><ChannelChip type={m.channel}/><b>{m.status}</b></div>
      <span>{when(m.start)} · {m.minutes} min · {m.host||'Unassigned'}</span>
      <div className="sx-line"><button className="btn" onClick={()=>chat(m.lead)}>Open chat</button>
        {m.status==='scheduled'&&<>
          <button className="btn" onClick={()=>open({action:'book',meeting:m})}>Reschedule</button>
          <button className="btn" onClick={()=>open({action:'meeting',meeting:m,status:'completed'})}>Complete</button>
          <button className="btn" onClick={()=>open({action:'meeting',meeting:m,status:'cancelled'})}>Cancel meeting</button>
        </>}
      </div>
    </article>)}
  </>;
}

function Revenue({data,open}){
  const sum=k=>data.reduce((n,r)=>n+Number(r[k]),0);
  const revenue=sum('revenue'),spend=sum('spend');
  const incomplete=data.some(r=>r.spend==null);
  const metrics=[['Revenue',rupees(revenue)],['Sales',sum('sales')],['Lead conversion',ratio(sum('converted'),sum('leads'))],
    ['Recorded spend',rupees(spend)],['Marketing ROI',incomplete?'—':roi({revenue,spend})]];
  return <>
    <div className="sx-metrics">{metrics.map(([k,v])=><div key={k} className="card"><small>{k}</small><strong>{v}</strong></div>)}</div>
    <p className="sx-note">Revenue and sales use the close date. Conversion counts leads acquired this month that have a recorded sale to date. ROI is (revenue − spend) ÷ spend, before other costs.</p>
    {incomplete&&<p className="sx-note">Enter spend for every campaign, including ₹0 for unpaid sources, to calculate overall ROI. Zero total spend has no ROI percentage.</p>}
    {!data.length?<Empty>No sales or campaign activity for this month.</Empty>:<div className="card sx-table">
      <table><thead><tr>{['Campaign','Leads','Conversion','Sales','Revenue','Spend','ROI'].map(k=><th key={k}>{k}</th>)}</tr></thead>
        <tbody>{data.map(r=><tr key={r.campaign}><td>{r.campaign}</td><td>{r.leads}</td><td>{ratio(r.converted,r.leads)}</td>
          <td>{r.sales}</td><td>{rupees(r.revenue)}</td><td><button className="btn" onClick={()=>open({action:'spend',row:r})}>
            {r.spend==null?'Set spend':rupees(r.spend)}</button></td><td>{roi(r)}</td></tr>)}</tbody>
      </table>
    </div>}
  </>;
}
