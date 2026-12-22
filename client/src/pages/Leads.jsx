import React,{useEffect,useState} from 'react';
import {api} from '../api/index.js';
import {Icon,Modal,CHANNELS} from '../components/ui.jsx';
import ImportLeadsModal from '../components/ImportLeadsModal.jsx';
import {leadFields} from '../lib/fields.js';
import {defaults,imported,collect,downloadLeads,statuses} from '../lib/leads.js';
import {useLeadResults} from './useLeadResults.js';
import {LeadMetrics,LeadToolbar} from './LeadControls.jsx';
import {LeadTable,LeadBoard,Pagination} from './LeadViews.jsx';
import {AssignmentPicker,LeadDetails} from './LeadDetails.jsx';
import './leads.css';

function ExportDialog({result,tag,selected,columns,fields,legacy,close}){
  const [scope,choose]=useState(selected.length?'selected':'all');
  const [visible,limit]=useState(false);
  const [busy,wait]=useState(false);
  const [error,fail]=useState('');
  async function download(){
    wait(true);
    try{
      if(scope==='all'&&!visible)await api.exportCsv();
      else{
        const rows=scope==='selected'?selected:scope==='all'?await collect(api.leadPage,{}):
          result.all||await collect(api.leadPage,{...result.query,tag});
        downloadLeads(rows,fields,scope,visible?columns.map(([k])=>k.replace(/^field:/,'')):scope==='selected'?legacy:undefined);
      }
      close();
    }catch(e){fail(e.message)}finally{wait(false)}
  }
  return <Modal title="Export CSV" onClose={()=>!busy&&close()} footer={<button disabled={busy} className="btn sun" onClick={download}><Icon name="download"/>{busy?'Exporting…':'Download CSV'}</button>}>
    <div className="ld-columns">
      {[['all','All leads'],['filtered','Filtered leads ('+result.total+')'],['selected','Selected on this page ('+selected.length+')']].map(([key,label])=>
        <label key={key}><input type="radio" checked={scope===key} disabled={busy||key==='selected'&&!selected.length} onChange={()=>choose(key)}/>{label}</label>)}
      <label><input type="checkbox" disabled={busy} checked={visible} onChange={()=>limit(!visible)}/>Only visible table columns</label>
    </div>
    {error&&<p role="alert">{error}</p>}
  </Modal>;
}

export default function Leads({me,go,say}){
  const canManage=['owner','manager'].includes(me.user.role);
  const [filters,setFilters]=useState(defaults);
  const [board,switchTo]=useState(false);
  const [size,resize]=useState(25);
  const [ids,pick]=useState([]);
  const [detail,open]=useState(null);
  const [assigning,assign]=useState(null);
  const [team,setTeam]=useState([]);
  const [teamError,fail]=useState('');
  const [busy,wait]=useState(false);
  const [modal,show]=useState('');
  const [channels,record]=useState(Object.keys(CHANNELS));
  const key='leads:'+me.business.id+':'+me.user.id;
  const [prefs,configure]=useState(()=>{
    try{return JSON.parse(localStorage.getItem(key))||{density:'comfortable'}}catch{return {density:'comfortable'}}
  });
  useEffect(()=>{try{localStorage.setItem(key,JSON.stringify(prefs))}catch{}},[key,prefs]);
  const {result,error,pending,page,move,reset,refresh}=useLeadResults(filters,board,size,!canManage);
  useEffect(()=>{
    if(canManage)api.team().then(setTeam).catch(e=>fail(e.message));
  },[canManage]);
  useEffect(()=>{
    pick([]);
    if(result){
      const rows=result.all||[...result.items,...(result.lanes||[]).flatMap(l=>l.items)];
      record(prev=>Array.from(new Set([...prev,...rows.map(r=>r.channel).filter(Boolean)])));
    }
  },[result]);
  const change=updates=>{
    if(updates.channel)record(prev=>Array.from(new Set([...prev,updates.channel])));
    reset();setFilters(old=>({...old,...updates}));
  };
  const business=leadFields(me.business);
  const primary=business.slice(0,3);
  // Retain the previous selected-row CSV header and order.
  const extras=imported.filter(([key,label])=>!primary.some(([k,l])=>k===key||l.toLowerCase()===label.toLowerCase()));
  const legacy=['name','phone','status','channel',...[...primary,...extras].map(([k])=>k),'notes'];
  const fields=[...business,...imported.filter(([key])=>!business.some(([k])=>k===key))
    .map(([k,label])=>[k,business.some(([,l])=>l.toLowerCase()===label.toLowerCase())?label+' (CSV)':label])];
  const columns=[['name','Lead'],['phone','Phone'],['status','Status'],['channel','Source'],...(canManage?[['assigned_to','Assigned to']]:[]),
    ['display_location','Location'],['ai_summary','AI summary'],['last_activity','Last activity'],...fields.map(([k,l])=>['field:'+k,l])];
  const visible=k=>k==='name'||(prefs.columns?prefs.columns.includes(k):!k.startsWith('field:'));
  const active=columns.filter(([k])=>visible(k));
  const selected=result?.items.filter(r=>ids.includes(r.id))||[];
  const ready=!pending&&!error&&result;
  const filtered=filters.tag!=='all'||filters.q||filters.channel||filters.owner||filters.period!=='all'||Object.keys(filters.fields).length;
  const close=()=>show('');

  async function save(rows,changes){
    if(!rows){refresh();return}
    wait(true);
    const failures=[];
    try{
      // Limit concurrent writes while retaining individual failures.
      for(let start=0;start<rows.length;start+=4){
        await Promise.all(rows.slice(start,start+4).map(async row=>{
          try{
            await api.update(row.id,changes);
            const patch=changes.tag?changes:{assignedTo:changes.assigned_to,assignedName:team.find(m=>m.id===changes.assigned_to)?.name};
            open(current=>current?.id===row.id?{...current,...patch}:current);
          }catch(e){failures.push(e.message)}
        }));
      }
      if(failures.length)throw Error((rows.length>1?failures.length+' of '+rows.length+' failed. ':'')+failures[0]);
      say(changes.tag?'Status updated':'Assignment updated');
    }finally{wait(false);refresh()}
  }
  const ctx={assign:canManage?assign:null,open,columns:active,visible,go,say};
  const upload=<button className="btn" onClick={()=>show('import')}><Icon name="upload"/>Import CSV</button>;
  return <div className={'page ld-page ld-'+prefs.density}>
    <div className="pagehead">
      <div><h1>Leads</h1><p>Manage, qualify and follow up with your sales leads.</p></div>
      {canManage&&<div className="tools">{upload}<button className="btn sun" disabled={!ready} onClick={()=>show('export')}><Icon name="download"/>Export CSV</button></div>}
    </div>
    <LeadMetrics counts={ready?result.counts:null} tag={filters.tag} change={change}/>
    <div className="card ld-panel">
      <LeadToolbar {...{filters,change,channels,fields,board,prefs,configure,columns,visible}} team={canManage?team:null}
        switchView={value=>{if(board!==value){reset();pick([]);switchTo(value)}}} total={ready?result.total:null}/>
      {ready&&!board&&selected.length>0&&canManage&&<div className="ld-bulk">
        <b>{selected.length} selected on this page</b>
        <button className="btn" disabled={busy} onClick={()=>assign(selected)}>Assign member</button>
        <select className="select" value="" aria-label="Bulk status" disabled={busy} onChange={e=>save(selected,{tag:e.target.value}).catch(e=>say(e.message))}>
          <option disabled value="">Change status</option>{Object.entries(statuses).map(([k,l])=><option key={k} value={k}>{l}</option>)}
        </select>
        <button className="btn" onClick={()=>show('export')}>Export selected</button>
        <button className="link-btn" onClick={()=>pick([])}>Clear selection</button>
      </div>}
      {error?<div className="ld-empty" role="alert">{error}<button className="btn" onClick={refresh}>Retry</button></div>:
        pending?<div className="ld-empty" role="status" aria-label="Loading leads">{[1,2,3,4,5].map(i=><span key={i} className="ld-skeleton"/>)}</div>:
        !result?.total?<div className="ld-empty">
          <Icon name="users"/><h3>{filtered?'No matching leads':'No leads yet'}</h3>
          <p>{filtered?'Try adjusting your search or filters.':'Your leads will appear here when customers contact your connected channels or you import a CSV file.'}</p>
          {filtered?<button className="btn" onClick={()=>change(defaults)}>Clear filters</button>:canManage&&<div className="tools">{upload}<button className="btn sun" onClick={()=>go('channels')}>Connect channel</button></div>}
        </div>:board?<LeadBoard {...{result,ctx,size,save}}/>:<>
          <LeadTable rows={result.items} ctx={ctx} selected={ids} pick={pick}/>
          <Pagination {...{page,result,size,move}} resize={n=>{reset();resize(n)}}/>
        </>}
    </div>
    {canManage&&modal==='import'&&<ImportLeadsModal me={me} onClose={close} onImported={refresh}/>}
    {canManage&&modal==='export'&&result&&<ExportDialog {...{result,selected,close,fields,legacy}} tag={filters.tag} columns={active}/>}
    {detail&&<LeadDetails row={detail} {...{canManage,fields,assign,save,go,say}} close={()=>open(null)}/>}
    {canManage&&assigning&&<AssignmentPicker rows={assigning} {...{team,teamError}} close={()=>assign(null)} save={assigned_to=>save(assigning,{assigned_to})}/>}
  </div>;
}
