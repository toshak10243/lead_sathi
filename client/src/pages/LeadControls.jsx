import React,{useState} from 'react';
import {Icon,Modal,Search,CHANNELS} from '../components/ui.jsx';
import {statuses,periods,sorts,defaults,boundaries} from '../lib/leads.js';

const metrics=[
  ['all','Total','All captured leads','users','var(--primary)'],
  ['hot','Hot','High priority','fire','#ff8647'],
  ['warm','Warm','Potential opportunities','trend','var(--success)'],
  ['new','New','Awaiting qualification','person','var(--ld-purple)'],
  ['cold','Junk','Low-quality leads','ban','var(--danger)']
];
function SymbolIcon({name}){
  const path={
    trend:'M3 18l7-8 4 4 7-9m-7 0h7v7',
    person:'M3 21v-2a6 6 0 0 1 12 0v2M5 7a4 4 0 1 0 8 0 4 4 0 1 0-8 0M19 8v6m-3-3h6',
    ban:'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M6 6l12 12',
    table:'M3 4h18v16H3zM3 9h18M3 14h18M9 4v16',
    columns:'M3 4h18v16H3zM9 4v16m6-16v16',
    board:'M3 4h4v12H3zm7 0h4v16h-4zm7 0h4v9h-4z',
    filters:'M3 6h18M3 12h18M3 18h18M8 4v4m8 2v4M9 16v4'
  }[name];
  return path?<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={path}/></svg>:<Icon name={name}/>;
}
export function LeadMetrics({counts,tag,change}){
  return <div className="ld-metrics">
    {metrics.map(([key,label,hint,icon,color])=><button key={key} style={{'--accent':color}} aria-pressed={tag===key} onClick={()=>change({tag:key})}>
      <span><i><SymbolIcon name={icon}/></i>{label} leads</span>
      <strong>{counts?counts[key]?.toLocaleString():<span className="ld-skeleton"/>}</strong>
      <small>{hint}</small>
    </button>)}
  </div>;
}

function Select({label,value,options,change}){
  return <select className="select" aria-label={label} value={value} onChange={e=>change(e.target.value)}>
    {Object.entries(options).map(([key,title])=><option key={key} value={key}>{title}</option>)}
  </select>;
}

function FilterPanel({filters,change,close,owners,fields,sources}){
  const [draft,set]=useState(filters);
  const [error,fail]=useState('');
  const update=key=>value=>set({...draft,[key]:value});
  function apply(){
    try{boundaries(draft)}catch(e){fail(e.message);return}
    change(draft);close();
  }
  return <Modal title="Lead filters" onClose={close} footer={<>
    <button className="btn" onClick={()=>set({...defaults,q:draft.q})}>Reset</button>
    <button className="btn sun" onClick={apply}>Apply filters</button>
  </>}>
    <div className="ld-form">
      <label>Status<Select label="Status" value={draft.tag} options={{all:'All leads',...statuses}} change={update('tag')}/></label>
      <label>Source<input className="input" list="ld-sources" value={draft.channel} placeholder="All sources" onChange={e=>update('channel')(e.target.value)}/></label>
      <datalist id="ld-sources">{Object.keys(sources).filter(Boolean).map(k=><option key={k} value={k}>{sources[k]}</option>)}</datalist>
      {owners&&<label>Assigned to<Select label="Assigned to" value={draft.owner} options={owners} change={update('owner')}/></label>}
      <label>Date range<Select label="Date range" value={draft.period} options={periods} change={update('period')}/></label>
      {draft.period==='custom'&&['from','to'].map(key=><label key={key}>{key==='from'?'From':'To'}<input className="input" type="date" value={draft[key]} onChange={e=>update(key)(e.target.value)}/></label>)}
      <label>Sort by<Select label="Sort leads" value={draft.sort} options={sorts} change={update('sort')}/></label>
      {fields.map(([key,label])=><label key={key}>{label}<input className="input" value={draft.fields[key]||''} placeholder="Contains…" onChange={e=>{
        const values={...draft.fields,[key]:e.target.value};
        if(!e.target.value.trim())delete values[key];
        update('fields')(values);
      }}/></label>)}
    </div>
    {error&&<p role="alert">{error}</p>}
  </Modal>;
}

export function LeadToolbar({filters,change,team,channels,fields,board,switchView,total,prefs,configure,columns,visible}){
  const [panel,toggle]=useState('');
  const close=()=>toggle('');
  const [search,type]=useState(filters.q);
  React.useEffect(()=>{
    const timer=setTimeout(()=>{if(search.trim()!==filters.q)change({q:search.trim().slice(0,120)})},300);
    return ()=>clearTimeout(timer);
  },[search,filters]);
  React.useEffect(()=>{type(filters.q)},[filters.q]);
  const sources={'':'All sources',...Object.fromEntries(channels.map(k=>[k,k==='imported'?'CSV Import':CHANNELS[k]?.label||k]))};
  const owners=team&&{'':'All members',assigned:'Assigned',unassigned:'Unassigned',...Object.fromEntries(team.map(m=>[m.id,m.name]))};
  const advanced=[['@location','Location'],...fields];
  const chips=[
    ['q',filters.q],['tag',statuses[filters.tag]],['channel',filters.channel&&sources[filters.channel]],
    ['owner',filters.owner&&owners?.[filters.owner]],['period',filters.period==='custom'?(filters.from||'Start')+' – '+(filters.to||'Now'):filters.period!=='all'&&periods[filters.period]],
    ['sort',filters.sort!=='priority'&&sorts[filters.sort]],
    ...advanced.map(([k,label])=>['field:'+k,filters.fields[k]&&label+' · '+filters.fields[k]])
  ].filter(([,label])=>label);
  function remove(key){
    if(key.startsWith('field:')){
      const values={...filters.fields};delete values[key.slice(6)];change({fields:values});
    }else change({[key]:defaults[key]});
  }
  return <>
    <div className="ld-head">
      <h2>All leads <span>{total??'…'}</span></h2>
      <div className="ld-switch">{['Table','Board'].map((label,i)=><button key={label} aria-pressed={board===!!i} onClick={()=>switchView(!!i)}><SymbolIcon name={label.toLowerCase()}/>{label}</button>)}</div>
      {!board&&<>
        <button className="btn" onClick={()=>toggle('columns')}><SymbolIcon name="columns"/>Columns</button>
        <Select label="Table density" options={{compact:'Compact',comfortable:'Comfortable',spacious:'Spacious'}} value={prefs.density} change={density=>configure({...prefs,density})}/>
      </>}
    </div>
    <div className="ld-bar">
      <Search value={search} onChange={type} placeholder="Search name, phone or lead details"/>
      <Select label="Lead source" value={filters.channel} options={sources} change={channel=>change({channel})}/>
      {owners&&<Select label="Assigned to" value={filters.owner} options={owners} change={owner=>change({owner})}/>}
      <Select label="Date range" value={filters.period} options={periods} change={period=>period==='custom'?toggle('custom'):change({period})}/>
      <Select label="Sort leads" value={filters.sort} options={sorts} change={sort=>change({sort})}/>
      <button className="btn" onClick={()=>toggle('filters')} title="Advanced filters"><SymbolIcon name="filters"/>Filters</button>
    </div>
    {!!chips.length&&<div className="ld-chips">{chips.map(([k,label])=><button key={k} onClick={()=>remove(k)} title={'Remove '+label}>{label}<Icon name="x"/></button>)}<button className="link-btn" onClick={()=>change(defaults)}>Clear all</button></div>}
    {['filters','custom'].includes(panel)&&<FilterPanel filters={panel==='custom'?{...filters,period:'custom'}:filters} {...{change,close,owners,sources}} fields={advanced}/>}
    {panel==='columns'&&<Modal title="Table columns" onClose={close} footer={<><button className="btn" onClick={()=>configure({...prefs,columns:null})}>Reset to default</button><button className="btn sun" onClick={close}>Done</button></>}>
      <div className="ld-columns">{columns.map(([key,label])=><label key={key}><input type="checkbox" disabled={key==='name'} checked={visible(key)} onChange={()=>{
        const keys=columns.map(([k])=>k).filter(k=>k===key?!visible(k):visible(k));
        configure({...prefs,columns:keys});
      }}/>{label}</label>)}</div>
    </Modal>}
  </>;
}
