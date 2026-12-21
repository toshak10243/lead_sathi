import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/index.js';
import { Avatar, CHANNELS, Icon, Loading, Modal } from '../components/ui.jsx';
import { CallButton } from '../components/CallControls.jsx';
import { csvCell } from '../lib/csv.js';
import './opportunities.css';

const STATUS={all:'All',new:'New',done:'Done',booked:'Booked',not_interested:'Not interested'};
const METRICS=[
  ['all','Total signals','All detected signals','activity','primary'],
  ['price-enquiry','Price enquiries','Pricing interest','rupee','info'],
  ['call-requests','Call requests','Requested a call','phone','teal'],
  ['site-visit','Site visits','Visits and appointments','calendar','warning'],
  ['ready-to-buy','Ready to buy','Purchase intent','bag','success']
];
const DEFAULTS={theme:'all',status:'all',score:'all',q:'',period:'all',from:'',to:'',owner:'',channel:'',sort:''};
const tone=id=>({ '--tone':'var(--'+(METRICS.find(m=>m[0]===id)?.[4]||'primary')+')' });
const channel=id=>CHANNELS[id]?.label||id||'Unknown';
const date=value=>new Date(value).toLocaleString();
const activity=item=>item.last_message_at||item.detected_at;
const name=item=>item.name||item.phone||'Customer';
function relative(value){
  const minutes=Math.floor((Date.now()-Date.parse(value))/60000);
  if(minutes<1)return 'Just now';
  const [n,unit]=minutes<60?[minutes,'min']:minutes<1440?[Math.floor(minutes/60),'hour']:[Math.floor(minutes/1440),'day'];
  return n+' '+unit+(n!==1&&unit!=='min'?'s':'')+' ago';
}

// Only walk the cursor chain for a full export or filters the endpoint cannot apply.
async function collect(query,cancelled=()=>false){
  const rows=new Map();
  let cursor;
  do{
    const page=await api.positiveCustomerPage({...query,limit:100,cursor});
    if(cancelled())return [];
    for(const item of page.items)rows.set(item.id,item);
    cursor=page.nextCursor;
  }while(cursor);
  return [...rows.values()];
}

function byDate(items,filters){
  if(filters.period==='all')return items;
  const start=new Date();
  start.setHours(0,0,0,0);
  const end=new Date(start);
  end.setDate(end.getDate()+1);
  if(filters.period==='custom'){
    start.setTime(Date.parse(filters.from+'T00:00'));
    end.setTime(Date.parse(filters.to+'T00:00'));
    end.setDate(end.getDate()+1);
  }else start.setDate(start.getDate()+1-Number(filters.period));
  return items.filter(item=>Date.parse(item.detected_at)>=start&&Date.parse(item.detected_at)<end);
}

function saveCSV(items){
  const header=['Customer','Phone','Detected intent','Score','Confidence','Trigger message','Reason','Source','Status','Assigned to','Detected at','Last activity'];
  const rows=items.map(i=>[name(i),i.phone,i.theme_name,i.total_score,i.confidence,i.trigger_message,i.reason,channel(i.channel),STATUS[i.status],i.assigned_name,i.detected_at,activity(i)]);
  const url=URL.createObjectURL(new Blob(['\uFEFF'+[header,...rows].map(row=>row.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=url;link.download='customer-signals.csv';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function MetricIcon({icon}){
  const paths={activity:'M2 12h5l3-9 4 18 3-9h5',rupee:'M5 4h14M5 9h14M7 4h3a5 5 0 0 1 0 10H7l8 7',bag:'M4 8h16l1 13H3zM8 10V6a4 4 0 1 1 8 0v4'};
  return paths[icon]?<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d={paths[icon]}/></svg>:<Icon name={icon}/>;
}
function IntentMetrics({counts,theme,choose}){
  return <section className="intent-metrics" aria-label="Intent signals">
    {METRICS.map(([id,title,description,icon])=><button key={id} className="card" style={tone(id)} aria-pressed={theme===id} onClick={()=>choose(id)}>
      <span><MetricIcon icon={icon}/>{title}</span>
      <strong>{counts?(id==='all'?counts.all:counts.themes[id]||0):<i className="pc-placeholder"/>}</strong>
      <small>{description}</small>
    </button>)}
  </section>
}

export default function PositiveCustomers({me,go,say}){
  const settings=me.business.settings?.positive_customers;
  const themes=settings?.themes||[];
  const threshold=settings?.positive_score_threshold;
  const [filters,setFilters]=useState(DEFAULTS);
  const [search,type]=useState('');
  const [advanced,showAdvanced]=useState(false);
  const [size,setSize]=useState(25);
  const [page,setPage]=useState(0);
  const [cursors,setCursors]=useState([null]);
  const [data,setData]=useState(null);
  const [loading,setLoading]=useState(true);
  const [failure,fail]=useState('');
  const [version,reload]=useState(0);
  const [selected,select]=useState(null);
  const [team,setTeam]=useState([]);
  const [teamError,setTeamError]=useState('');
  const [exporting,setExporting]=useState(false);
  const reset=()=>{setPage(0);setCursors([null])};
  const change=patch=>{reset();setFilters(old=>({...old,...patch}))};
  const clear=()=>{type('');change(DEFAULTS);showAdvanced(false)};
  const refresh=()=>{reset();reload(n=>n+1)};
  const active=!!search||Object.keys(DEFAULTS).some(k=>filters[k]!==DEFAULTS[k]);
  const {theme,status,score,q,period,from,to,channel:source,owner,sort}=filters;
  const invalid=period==='custom'&&(!from||!to||from>to);
  const local=!!(source||owner||sort||period!=='all');
  const snapshot=useRef(null);
  const cursor=local?null:cursors[page];
  const query={theme,status,score,q};
  useEffect(()=>{
    if(search.trim()===q)return;
    const timer=setTimeout(()=>change({q:search.trim()}),250);
    return ()=>clearTimeout(timer);
  },[search,q]);
  useEffect(()=>api.on('positive-customer',refresh),[]);
  useEffect(()=>{
    let live=true;
    api.team().then(rows=>{if(live){setTeam(rows);setTeamError('')}}).catch(e=>{if(live)setTeamError(e.message)});
    return ()=>{live=false};
  },[version]);
  useEffect(()=>{
    let live=true;
    if(invalid){setLoading(false);fail('Choose a valid start and end date.');return}
    setLoading(true);fail('');
    async function load(){
      if(!local)return api.positiveCustomerPage({...query,limit:size,cursor});
      if(snapshot.current?.version!==version){
        const all=await collect({},()=>!live);
        if(!live)return;
        snapshot.current={version,all};
      }
      const items=byDate(snapshot.current.all,filters);
      const counts={all:items.length,positive:items.filter(i=>i.total_score>=threshold).length,themes:{}};
      for(const item of items)counts.themes[item.theme_id]=(counts.themes[item.theme_id]||0)+1;
      const matched=items.filter(i=>(!source||source===i.channel)&&(!owner||owner===(i.assigned_to||'none'))&&
        (theme==='all'||theme===i.theme_id)&&(score==='all'||i.total_score>=threshold)&&
        (!q||[i.name,i.phone,i.reason,i.theme_name,i.trigger_message].some(v=>v?.toLowerCase().includes(q.toLowerCase()))));
      const statuses={all:matched.length};
      for(const item of matched)statuses[item.status]=(statuses[item.status]||0)+1;
      const rows=matched.filter(i=>status==='all'||i.status===status);
      if(sort)rows.sort((a,b)=>sort==='score'?b.total_score-a.total_score:Date.parse(activity(b))-Date.parse(activity(a)));
      return {items:rows,total:rows.length,counts,statuses};
    }
    load().then(result=>{if(live)setData(result)}).catch(e=>{if(live)fail(e.message)}).finally(()=>{if(live)setLoading(false)});
    return ()=>{live=false};
  },[filters,version,size,cursor,threshold,invalid]);
  const busy=loading||search.trim()!==q;
  const total=data?.total||0;
  const pages=Math.ceil(total/size);
  const rows=local?data?.items.slice(page*size,(page+1)*size):data?.items;
  const unique=new Set((local?data?.items:rows)?.map(i=>i.conversation_id)).size;
  const counts=busy||failure?null:data?.counts;
  const statuses=data?.statuses||(!q&&theme==='all'&&score==='all'?{all:counts?.all,new:counts?.new}:{});
  const exportRows=async()=>{
    setExporting(true);
    try{saveCSV(local||total===rows.length?data.items:await collect(query))}
    catch(e){say(e.message)}finally{setExporting(false)}
  };
  const paginate=index=>{
    if(!local&&index===cursors.length)setCursors([...cursors,data.nextCursor]);
    setPage(index);
  };
  const availablePages=local?pages:Math.min(pages,cursors.length+Number(!!data?.nextCursor));
  const config=me.user.role==='owner'?()=>go('settings',null,'positive-customers'):null;
  const intentOptions=new Map([...METRICS.slice(1).map(([id,label])=>[id,label]),...themes.map(t=>[t.id,t.name])]);
  const controls=<>
    <select className="select" aria-label="Detected intent" value={theme} onChange={e=>change({theme:e.target.value})}>
      <option value="all">All intents</option>{[...intentOptions].map(([id,label])=><option key={id} value={id}>{label}</option>)}
    </select>
    <button className="btn pc-toggle" aria-pressed={score==='positive'} title="Restrict results to signals at or above the score threshold" onClick={()=>change({score:score==='all'?'positive':'all'})}>
      <i/>{score==='positive'?'Positive only':'All signals'}
    </button>
    <select className="select" aria-label="Channel" value={source} onChange={e=>change({channel:e.target.value})}>
      <option value="">All channels</option>{Object.keys(CHANNELS).map(id=><option key={id} value={id}>{channel(id)}</option>)}
    </select>
  </>;
  return <div className="page pc-page">
    <div className="pagehead">
      <div><h1>{settings?.label||'Positive Customers'}</h1><p>Track buying intent, prioritize opportunities and manage customer follow-ups.</p></div>
      <div className="tools">
        <label className="period"><Icon name="calendar"/><select aria-label="Detection period" value={period} onChange={e=>change({period:e.target.value,from:'',to:''})}>
          <option value="all">All time</option><option value="1">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="custom">Custom range</option>
        </select></label>
        {period==='custom'&&<><input type="date" className="input" aria-label="From" value={from} onChange={e=>change({from:e.target.value})}/><input type="date" className="input" aria-label="To" value={to} onChange={e=>change({to:e.target.value})}/></>}
        <button className="btn sun" disabled={busy||!!failure||!total||exporting} onClick={exportRows}><Icon name="download"/>{exporting?'Exporting…':'Export CSV'}</button>
        <button className="iconbtn" title="Refresh" aria-label="Refresh" disabled={loading} onClick={refresh}><Icon name="refresh"/></button>
      </div>
    </div>
    <IntentMetrics counts={counts} theme={theme} choose={theme=>change({theme})}/>
    <section className="card pc-manager">
      <div className="pc-heading">
        <h2>Customer opportunities {counts&&<span>{unique} {unique===1?'customer':'customers'}{!local&&pages>1?' on page':''}</span>}</h2>
        {counts&&<small>{total} matching {total===1?'signal':'signals'}{counts.positive!=null&&!owner&&!source&&!q&&status==='all'&&theme==='all'&&score==='all'&&total>0?' · '+counts.positive+' positive':''}</small>}
        {threshold!=null&&<span className="pc-threshold" tabIndex={0} title="Positive when the sum of the highest score for each intent in a conversation reaches this threshold.">Score threshold · {threshold}</span>}
      </div>
      <div className="pc-tabs" role="group" aria-label="Signal status">{Object.entries(STATUS).map(([key,label])=>
        <button key={key} aria-pressed={status===key} onClick={()=>change({status:key})}>{label}{counts&&(statuses[key]!=null||data.statuses)&&<small>{statuses[key]||0}</small>}</button>)}</div>
      <div className="pc-toolbar">
        <label className="search"><Icon name="search"/><input type="search" aria-label="Search customers" placeholder="Search name, phone or message" maxLength={120} value={search} onChange={e=>type(e.target.value)}/></label>
        <div className="pc-inline">{controls}</div>
        <button className="btn" aria-label="Advanced filters" onClick={()=>showAdvanced(true)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 6h18M6 12h12M9 18h6"/></svg>Filters{owner||sort?' •':''}</button>
        {active&&<button className="link-btn" onClick={clear}>Clear filters</button>}
      </div>
      {advanced&&<Modal title="Advanced filters" onClose={()=>showAdvanced(false)} footer={<><button className="btn" onClick={clear}>Clear filters</button><button className="btn sun" onClick={()=>showAdvanced(false)}>Show results</button></>}>
        <div className="pc-form"><div className="pc-mobile">{controls}</div>
          <label>Assigned to<select className="select" value={owner} onChange={e=>change({owner:e.target.value})}>
            <option value="">All team members</option><option value="none">Unassigned</option>{team.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
          </select></label>
          <label>Sort by<select className="select" value={sort} onChange={e=>change({sort:e.target.value})}><option value="">Newest signal</option><option value="score">Highest score</option><option value="activity">Latest activity</option></select></label>
        </div>
      </Modal>}
      {teamError&&<p role="alert">Team unavailable. {teamError} <button className="link-btn" onClick={refresh}>Retry</button></p>}
      {!themes.some(t=>t.enabled)&&<p className="pc-warning">No active intent themes. {config&&<button className="link-btn" onClick={config}>Review intent settings</button>}</p>}
      <CustomerTable key={page} {...{busy,failure,invalid,rows,threshold,select,go,say,active,clear,config,refresh}}/>
      {counts&&total>0&&<footer className="pc-footer">
        <span>Showing {page*size+1}–{page*size+rows.length} of {total} signals</span>
        <label>Rows per page <select className="select" value={size} onChange={e=>{reset();setSize(+e.target.value)}}>{[25,50,100].map(n=><option key={n}>{n}</option>)}</select></label>
        <button className="btn sm" disabled={!page} onClick={()=>paginate(page-1)}>Previous</button>
        {Array.from({length:Math.min(3,availablePages)},(_,i)=>Math.max(0,Math.min(page-1,availablePages-3))+i).map(n=>
          <button className="btn sm" key={n} aria-current={page===n?'page':undefined} onClick={()=>paginate(n)}>{n+1}</button>)}
        <button className="btn sm" disabled={local?page+1>=pages:!data.nextCursor} onClick={()=>paginate(page+1)}>Next</button>
      </footer>}
    </section>
    {selected&&<CustomerDetails item={selected} {...{threshold,themes,team,go,say,refresh}} close={()=>select(null)}/>}
  </div>;
}

function Identity({item}){
  return <div className="pc-identity"><Avatar name={name(item)} channel={item.channel}/>
    <div><b title={name(item)}>{name(item)}</b><small>{item.phone||channel(item.channel)}</small></div></div>;
}
function Badge({item,status=false}){
  return <span className={'pc-badge '+(status?'pc-'+item.status:'')} style={status?{}:tone(item.theme_id)} title={status?STATUS[item.status]:item.theme_name}>
    {status?STATUS[item.status]:item.theme_name}
  </span>;
}
function CustomerTable({busy,failure,invalid,rows,threshold,select,go,say,active,clear,config,refresh}){
  const headers=['Customer','Detected intent','Lead score','Trigger message','Source','Status','Last activity','Actions'];
  return <div className="pc-grid" aria-busy={busy}>
    <div className="pc-columns" role="table" aria-label="Customer signals">
      <div className="pc-row pc-labels" role="row">{headers.map(h=><span key={h} role="columnheader">{h}</span>)}</div>
      {busy?Array.from({length:4},(_,i)=><div key={i} className="pc-row pc-skeleton" role="row">{headers.map(h=><i key={h} className="pc-placeholder" role="cell"/>)}</div>):
        !failure&&rows?.map(item=><div key={item.id} role="row" className="pc-row pc-item" onClick={()=>select(item)}>
          <div role="cell"><button className="pc-open" onClick={()=>select(item)}><Identity item={item}/></button></div>
          <div role="cell"><Badge item={item}/></div>
          <div role="cell" className="pc-score" title={item.total_score>=threshold?'Positive':'Building score'}>{item.total_score} {item.total_score>=threshold&&<Icon name="checkCircle"/>}</div>
          <div role="cell" className="pc-trigger" title={item.trigger_message}>{item.trigger_message}</div>
          <div role="cell" className="pc-source"><Icon name={CHANNELS[item.channel]?.icon||'globe'} style={{color:CHANNELS[item.channel]?.color}}/>{channel(item.channel)}</div>
          <div role="cell"><Badge item={item} status/></div>
          <div role="cell" title={date(activity(item))}>{relative(activity(item))}</div>
          <div role="cell" className="pc-actions" onClick={e=>e.stopPropagation()}>
            <button className="iconbtn" title="Open Inbox" aria-label={'Open chat with '+name(item)} onClick={()=>go('inbox',item.conversation_id)}><Icon name="inbox"/></button>
            <CallButton compact conversationId={item.conversation_id} phone={item.phone} name={item.name} say={say}/>
            <button className="iconbtn" title="Details and actions" aria-label={'View details for '+name(item)} onClick={()=>select(item)}><Icon name="arrow"/></button>
          </div>
        </div>)}
    </div>
    {!busy&&(failure||!rows?.length)&&<div className="pc-empty" role={failure?'alert':'status'}>
      <span><Icon name={failure?'alert':active?'search':'users'}/></span>
      <h3>{failure?invalid?'Check the date range':'Unable to load signals':active?'No matching customers':'No positive customers yet'}</h3>
      <p>{failure||(active?'Try adjusting your search or filters to find more customers.':'Customers will appear here when your AI detects pricing enquiries, call requests, booking interest or purchase intent in their messages.')}</p>
      <div className="tools">{failure&&!invalid?<button className="btn sun" onClick={refresh}>Retry</button>:active?<button className="btn sun" onClick={clear}>Clear filters</button>:<>
        <button className="btn sun" onClick={()=>go('inbox')}><Icon name="inbox"/>Open Inbox</button>
        {config&&<button className="btn" onClick={config}>Review intent settings</button>}
      </>}</div>
    </div>}
  </div>;
}

function CustomerDetails({item,threshold,themes,team,go,say,refresh,close}){
  const [conv,setConv]=useState(null);
  const [error,fail]=useState('');
  const [retry,reload]=useState(0);
  const [busy,setBusy]=useState(false);
  const [notice,notify]=useState('');
  const [due,setDue]=useState('');
  const [note,setNote]=useState('');
  useEffect(()=>{
    let active=true;
    fail('');
    api.previewConversation(item.conversation_id).then(c=>{
      if(!active)return;
      setConv(c);
      if(c.followupDueAt){
        const d=new Date(c.followupDueAt);
        setDue(new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16));
      }
      setNote(c.followupNote||'');
    }).catch(e=>{if(active)fail(e.message)});
    return ()=>{active=false};
  },[retry,item.conversation_id]);
  async function save(action,message){
    setBusy(true);notify('');
    try{await action();refresh();close();say(message)}
    catch(e){notify(e.message)}
    finally{setBusy(false)}
  }
  const update=(changes,message)=>save(()=>api.updatePositiveCustomer(item.id,changes),message);
  return <Modal title="Customer details" onClose={close} footer={<>
    <CallButton conversationId={item.conversation_id} phone={item.phone} name={item.name} say={say}/>
    <button className="btn sun" onClick={()=>go('inbox',item.conversation_id)}><Icon name="inbox"/>Open Inbox</button>
  </>}>
    <div className="pc-detail pc-form">
      <div className="pc-profile"><Identity item={item}/><Badge item={item} status/></div>
      <small>{channel(item.channel)} · Detected {date(item.detected_at)}</small>
      <section><h3>AI qualification</h3>
        <div className="tools"><Badge item={item}/><span><b>{item.total_score} pts</b> · {item.total_score>=threshold?'Positive':'Building score'}</span></div>
        {item.confidence!=null&&<p>AI confidence · {item.confidence}%</p>}
        <p>{item.reason}</p>
        <h4>Trigger message</h4><blockquote>{item.trigger_message}</blockquote>
        {item.summary&&<><h4>AI summary</h4><p>{item.summary}</p></>}
      </section>
      <section>
        <h3>Manage opportunity</h3>
        <label>Detected intent<select className="select" disabled={busy} value={item.theme_id} onChange={e=>update({theme_id:e.target.value},'Intent updated')}>
          {!themes.some(t=>t.id===item.theme_id&&t.enabled)&&<option value={item.theme_id}>{item.theme_name}</option>}
          {themes.filter(t=>t.enabled).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
        </select></label>
        <label>Assigned to<select className="select" disabled={busy} value={item.assigned_to||''} onChange={e=>update({assigned_to:e.target.value||null},'Assignment updated')}>
          <option value="">Unassigned</option>
          {item.assigned_to&&!team.some(m=>m.id===item.assigned_to&&m.account_status==='active')&&<option value={item.assigned_to}>{item.assigned_name||'Current assignee'}</option>}
          {team.filter(m=>m.account_status==='active').map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
        </select></label>
        <div className="tools">{['done','booked','not_interested'].filter(k=>item.status!==k).map(k=>
          <button className="btn sm" key={k} disabled={busy} onClick={()=>update({status:k},'Status updated to '+STATUS[k])}>{STATUS[k]}</button>)}</div>
      </section>
      {error?<div role="alert">{error} <button className="link-btn" onClick={()=>reload(n=>n+1)}>Retry</button></div>:!conv?<Loading label="Loading activity…"/>:<>
        <form onSubmit={e=>{e.preventDefault();save(()=>api.saveFollowup(item.conversation_id,new Date(due).toISOString(),note),'Follow-up scheduled')}}>
          <h3>Follow-up</h3>
          {conv.followupRemindedAt&&<small>Last reminder · {date(conv.followupRemindedAt)}</small>}
          <label>Due date and time<input className="input" required type="datetime-local" value={due} onChange={e=>setDue(e.target.value)}/></label>
          <label>Note<textarea className="textarea" maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/></label>
          <button className="btn" disabled={busy}><Icon name="calendar"/>Save follow-up</button>
        </form>
        <RelatedSignals item={item}/>
        <section><h3>Recent activity</h3>
          {conv.lead?.notes&&<p>Notes · {conv.lead.notes}</p>}
          {conv.messages?.slice(-5).map(m=><div key={m.id}><small>{m.sender} · {date(m.at)}</small><p>{m.body||'Attachment'}</p></div>)}
          {!conv.messages?.length&&<p>No recent messages.</p>}
        </section>
      </>}
      {notice&&<div role="alert">{notice}</div>}
    </div>
  </Modal>;
}
function RelatedSignals({item}){
  const [rows,setRows]=useState(null);
  const [failure,fail]=useState('');
  const [retry,reload]=useState(0);
  const term=item.name||item.phone;
  useEffect(()=>{
    if(!term)return;
    let active=true;
    fail('');
    collect({q:term.slice(0,120)},()=>!active).then(results=>{
      if(active)setRows(results.filter(r=>r.conversation_id===item.conversation_id&&r.id!==item.id));
    }).catch(error=>{if(active)fail(error.message)});
    return ()=>{active=false};
  },[item,term,retry]);
  if(!term||rows?.length===0)return null;
  return <section><h3>Other signals in this conversation</h3>
    {failure?<p role="alert">{failure} <button className="link-btn" onClick={()=>reload(n=>n+1)}>Retry</button></p>:
      rows?rows.map(row=><div key={row.id}><Badge item={row}/> <small>{date(row.detected_at)}</small><p>{row.trigger_message}</p></div>):<i className="pc-placeholder"/>}
  </section>;
}
