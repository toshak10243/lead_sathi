import {useWorkList} from './useWorkList.js';
import React,{useState,useEffect} from 'react';
import {api} from '../api/index.js';
import {Icon,Avatar,Tag,CHANNELS,timeAgo,Search,Loading,Empty} from '../components/ui.jsx';

function day(offset){
  const d=new Date();
  d.setDate(d.getDate()+offset);
  return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
}
const label=iso=>new Date(iso+'T12:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'});
const source=k=>CHANNELS[k]?.label||k;
const colors=['orange','teal','purple','coral','green'].map(k=>'var(--chart-'+k+')');

export default function Home({me,go,say}){
  const [range,choose]=useState('7'),[from,startAt]=useState(day(-6)),[to,endAt]=useState(day(0));
  const [reportDays,setReportDays]=useState(90);
  const [data,set]=useState(null),[error,fail]=useState(''),[revision,reload]=useState(0);
  const start=range==='custom'?from:day(range==='yesterday'?-1:1-Number(range));
  const end=range==='custom'?to:day(range==='yesterday'?-1:0);
  useEffect(()=>{
    let live=true,seq=0;
    const load=async()=>{
      const id=++seq;
      try{
        if(!start||!end||end<start||Date.parse(end)-Date.parse(start)>365*864e5) throw Error('Choose a range of 1 to 366 days.');
        const [rows,report,stats]=await Promise.all([
          api.overview(start,end),api.conversionReport(reportDays),api.stats?.()
        ]);
        if(live&&id===seq){set({rows,report,stats,start,end});fail('')}
      }catch(e){if(live&&id===seq)fail(e.message)}
    };
    fail('');load();
    const off=api.on('conversation',load),timer=setInterval(load,60000);
    return ()=>{live=false;off();clearInterval(timer)};
  },[range,start,end,reportDays,revision]);
  const {report,stats}=data||{};
  return <div className="page overview">
    <div className="pagehead">
      <div><h1>Overview</h1><p>{me.business.name} · {api.mode==='demo'?'Demo':me.business.plan} workspace</p></div>
      <div className="tools">
        <label className="period"><Icon name="calendar"/><select aria-label="Inquiry period" value={range} onChange={e=>{set(null);choose(e.target.value)}}>
          <option value="1">Today</option><option value="yesterday">Yesterday</option>
          {[7,14,30].map(n=><option key={n} value={n}>Last {n} days</option>)}<option value="custom">Custom range</option>
        </select></label>
        {range==='custom'&&<><input className="input" type="date" aria-label="From" value={from} onChange={e=>{set(null);startAt(e.target.value)}}/>
          <input className="input" type="date" aria-label="To" value={to} onChange={e=>{set(null);endAt(e.target.value)}}/></>}
        {api.mode==='demo'?<button className="btn sun" onClick={async()=>go('inbox',await api.newAdLead())}>Simulate a new ad lead</button>:
          <button className="btn sun" title="Export all leads" onClick={()=>api.exportCsv().catch(e=>say(e.message))}><Icon name="download"/>Export CSV</button>}
      </div>
    </div>
    {me.setup && me.user?.role==='owner' && <Setup initial={me.setup} go={go}/>}
    {error?<Empty retry={()=>reload(x=>x+1)}>{error}</Empty>:!data?<Loading label="Loading overview…"/>:<>
      <Analytics rows={data.rows} start={data.start} end={data.end}/>
      <Queue go={go}/>
      {stats&&<details className="card fold"><summary>Sales funnel · All time</summary><div className="tools">
        {Object.entries(stats.funnel).map(([key,n])=><span key={key}>{key==='visits'?'Visit requests':key} <b>{n}</b></span>)}
      </div></details>}
      <section className="card">
        <div className="card-h"><h3>Conversions by channel and campaign</h3>
          <label className="muted">Period <select className="select" value={reportDays} onChange={e => setReportDays(Number(e.target.value))}>
            <option value={30}>30 days</option><option value={90}>90 days</option><option value={365}>365 days</option>
          </select></label></div>
        <p className="muted" style={{padding:'0 18px'}}>Conversion means a CRM stage of booked or converted, or a Positive Customer marked booked. Groups use the lead's first recorded campaign.</p>
        <div className="tablewrap"><table><thead><tr><th>Channel</th><th>Campaign</th><th>Inquiries</th><th>Converted</th><th>Rate</th></tr></thead>
          <tbody>{report.rows.map((row,index) => <tr key={`${row.channel_type}-${row.campaign}-${index}`}>
            <td>{CHANNELS[row.channel_type]?.label || row.channel_type}</td><td>{row.campaign}</td><td>{row.inquiries}</td><td>{row.converted}</td>
            <td>{row.inquiries ? Math.round(100*row.converted/row.inquiries) : 0}%</td></tr>)}
          {!report.rows.length && <tr><td colSpan={5} className="muted">No inquiries in this period.</td></tr>}</tbody></table></div>
      </section>
    </>}
  </div>
}

function Analytics({rows,start,end}){
  const days=new Map(),sources=new Map();
  for(let t=Date.parse(start);t<=Date.parse(end);t+=864e5){
    const date=new Date(t).toISOString().slice(0,10);
    days.set(date,{date,n:0,qualified:0});
  }
  for(const r of rows){
    const d=days.get(r.day);
    d.n+=r.n;d.qualified+=r.qualified;
    sources.set(r.channel,(sources.get(r.channel)||0)+r.n);
  }
  const sum=k=>rows.reduce((v,r)=>v+r[k],0);
  const total=sum('n'),timed=sum('timed');
  const metrics=[
    ['inbox','Total inquiries',total,sum('qualified')+' qualified'],
    ['fire','Hot leads',sum('hot'),'Marked hot'],
    ['bot','Handled by AI',total?Math.round(sum('handled')*100/total)+'%':'—',sum('handled')+' inquiries'],
    ['clock','Avg. reply time',timed?Math.round(sum('seconds')/timed)+' sec':'—',timed?'Across '+timed+' inquiries':'No timed replies']
  ];
  const entries=[...sources].sort((a,b)=>b[1]-a[1]);
  let angle=0;
  const stops=entries.map(([,n],i)=>{
    const at=angle;
    angle+=n*360/total;
    return colors[i%5]+' '+at+'deg '+angle+'deg';
  });
  return <>
    <section className="card metrics">{metrics.map(([icon,name,value,desc])=><div key={name}>
      <span><Icon name={icon}/>{name}</span><strong>{value}</strong><small>{desc}</small>
    </div>)}</section>
    <div className="analytics">
      <section className="card plot"><div className="tools"><h3>Inquiry activity</h3><span className="key">Inquiries</span><span className="key qualified">Qualified</span></div>
        {total?<Activity days={[...days.values()]}/>:<Empty>No inquiries in this period</Empty>}
      </section>
      <section className="card plot"><h3>Lead sources</h3>
        {total?<div className="sources"><div className="donut" style={{background:'conic-gradient('+stops.join(',')+')'}}><div><strong>{total}</strong>Inquiries</div></div>
          <div className="source-list">{entries.map(([name,n],i)=><div key={name} title={name+' · '+n}>
            <i style={{background:colors[i%5]}}/><span>{source(name)}</span><b>{Math.round(n*100/total)}%</b></div>)}</div>
        </div>:<Empty>No sources in this period</Empty>}
      </section>
    </div>
  </>
}

function Activity({days}){
  const [active,hover]=useState(null);
  const step=Math.max(1,Math.ceil(Math.max(...days.map(d=>d.n))/4));
  const chart=React.useRef(null);
  const [small,resize]=useState(false);
  useEffect(()=>{
    const observer=new ResizeObserver(([entry])=>resize(entry.contentRect.width<435));
    observer.observe(chart.current);
    return ()=>observer.disconnect();
  },[]);
  const span=small?268:520;
  const x=i=>32+(days.length===1?span/2:i*span/(days.length-1));
  const y=v=>154-v*35/step;
  const desc=d=>label(d.date)+' · '+d.n+' inquiries · '+d.qualified+' qualified';
  return <svg className="activity" ref={chart} viewBox={`0 0 ${span+60} 186`} onMouseLeave={()=>hover(null)} aria-label="Daily inquiries and qualified leads">
    <defs><linearGradient id="area" x2="0" y2="1"><stop stopColor="var(--chart-orange)" stopOpacity=".17"/><stop offset="1" stopColor="var(--chart-orange)" stopOpacity="0"/></linearGradient></defs>
    {[0,1,2,3,4].map(i=><g key={i}><text x="25" y={y(i*step)+4} textAnchor="end">{step*i}</text><path d={'M32 '+y(step*i)+'h'+span} stroke="var(--line-2)" strokeDasharray="4 4"/></g>)}
    {['n','qualified'].map((key,k)=>{
      const points=days.map((d,i)=>x(i)+','+y(d[key])).join(' ');
      return <g key={key} fill={colors[k]}>
        {!k&&days.length>1&&<polygon fill="url(#area)" points={'32,154 '+points+' '+(span+32)+',154'}/>}
        <polyline points={points} fill="none" stroke={colors[k]} strokeWidth="2.3"/>
        {days.map((d,i)=><circle key={i} cx={x(i)} cy={y(d[key])} r={days.length>31?1:3.5} stroke="var(--panel)"/>)}
      </g>
    })}
    {days.map((d,i)=>{
      const width=span/Math.max(days.length-1,1);
      return <g key={i}>
        {i%Math.ceil(days.length/(small?4:7))===0&&<text x={x(i)} y="180" textAnchor="middle">{label(d.date)}</text>}
        <rect x={Math.max(0,x(i)-width/2)} width={Math.min(span+60,x(i)+width/2)-Math.max(0,x(i)-width/2)} height="160" fill="transparent" tabIndex="0" aria-label={desc(d)}
          onFocus={()=>hover(i)} onBlur={()=>hover(null)} onPointerEnter={()=>hover(i)}/>
      </g>
    })}
    {days[active]&&<g pointerEvents="none" transform={'translate('+Math.min(span-220,Math.max(0,x(active)-120))+' 24)'}>
      <rect width="278" height="32" rx="6" fill="var(--surface-elevated)" stroke="var(--border-hover)"/>
      <text x="12" y="21" style={{fill:'var(--ink)'}}>{desc(days[active])}</text>
    </g>}
  </svg>
}

function Queue({go}){
  const [query,search]=useState(''),[filter,select]=useState('all'),[sort,order]=useState('');
  const {items,total,page,pages,setPage,error,loading,refresh}=useWorkList('queue',{filter,sort,q:query,limit:6},60000);
  const columns=[['Lead','name'],['Source','channel'],['Interest'],['Status','tag'],['Last contact','lastAt'],['Action']];
  return <section className="card queue">
    <div className="tools"><h3>Follow-up queue <span>{total}</span></h3>
      <Search value={query} onChange={v=>{search(v);setPage(1)}} placeholder="Search queue"/>
      <select className="select" aria-label="Queue filter" value={filter} onChange={e=>{select(e.target.value);setPage(1)}}>
        <option value="all">All leads</option><option value="hot">Hot leads</option><option value="due">Overdue</option>
      </select>
      <select className="select queue-sort" aria-label="Sort queue by" value={sort} onChange={e=>{order(e.target.value);setPage(1)}}>
        <option value="">Default order</option>
        {columns.filter(([,key])=>key).map(([title,key])=><option key={key} value={key}>{title} ↑</option>)}
      </select>
      <button className="link-btn" onClick={()=>go('inbox')}>Open inbox</button>
    </div>
    {loading?<Loading label="Loading follow-ups…"/>:error?<Empty retry={refresh}>{error}</Empty>:!items.length?<Empty>No hot leads or overdue follow-ups match this view.</Empty>:<div className="tablewrap"><table><thead><tr>
      {columns.map(([title,key])=><th key={title}>
        {key?<button className="sort" onClick={()=>{order(sort===key?'':key);setPage(1)}}>{title}{sort===key?' ↑':''}</button>:title}</th>)}
    </tr></thead><tbody>
      {items.map(c=>{
        const due=c.followupDueAt && Date.parse(c.followupDueAt)<=Date.now();
        const interest=c.lead?.looking_for||c.lead?.need||c.followupNote||c.summary||'—';
        return <tr key={c.id} onClick={()=>go('inbox',c.id)}>
          <td><div className="who"><Avatar name={c.name}/>{c.name}</div></td><td>{source(c.channel)}</td>
          <td title={interest}>{interest}</td><td>{due?<span className="tag due" title={new Date(c.followupDueAt).toLocaleString()}>Overdue</span>:<Tag tag={c.tag}/>}</td>
          <td>{c.lastAt?timeAgo(c.lastAt):'—'}</td><td><button className="link-btn" aria-label={'Review '+c.name}>Review</button></td>
        </tr>
      })}
    </tbody></table></div>}
    {pages>1&&<div className="tools"><button className="btn sm" disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button>
      {page} / {pages}<button className="btn sm" disabled={page===pages} onClick={()=>setPage(page+1)}>Next</button></div>}
  </section>
}

function Setup({initial,go}){
  const [setup,setSetup]=useState(initial);
  const [stale,setStale]=useState(false);
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    let active=true;
    api.me().then(result=>{
      if(active && result.setup){setSetup(result.setup);setStale(false)}
    }).catch(()=>{if(active)setStale(true)});
    return ()=>{active=false};
  },[attempt]);
  const steps=[
    ['knowledge','Add business knowledge','knowledge','Review knowledge'],
    ['channel','Connect a Meta channel','channels','Manage channels'],
    ['crm','Connect your CRM','settings','Manage CRM']
  ];
  const ready=steps.filter(([key])=>setup[key]).length+Number(setup.ai);
  return <details className="card fold setup-guide" open={ready<4}>
    <summary>Business setup · {ready} of 4 configured <progress aria-label="Setup progress" max="4" value={ready}/></summary>
    {stale && <p role="alert">Setup status may be outdated. <button className="link-btn" onClick={()=>retry(n=>n+1)}>Refresh</button></p>}
    <div className="tools">
      {steps.map(([key,name,route,manage])=><button className="btn" key={key} onClick={()=>go(route,null,key==='crm'?'integrations':'business')}>
        <Icon name={setup[key]?'checkCircle':'clock'}/>{setup[key]?manage:name}
      </button>)}
    </div>
    <p className="muted">{setup.ai?'AI provider configured. Test replies in AI Knowledge.':'Ask your server administrator to configure a Gemini or Anthropic API key.'}</p>
  </details>
}
