import React,{useCallback,useEffect,useRef,useState} from 'react';
import {api} from '../api/index.js';
import {confirmAction,Icon,Modal,Search} from '../components/ui.jsx';
import {csvCell} from '../lib/csv.js';
import {roles,money,cost,joined,monthName,percent,rate,payrollAllowed,summarizeTeam,visibleMembers} from '../lib/team.js';
import {Person,Badge,MemberForm,PaymentForm,Profile,AssignedLeads} from './TeamDrawers.jsx';
import './teams.css';

const TABS={members:['Team Members','users'],payroll:['Payroll','wallet'],performance:['Performance','chart']};
const HEADERS={
  members:{role:'Role',phone:'Phone',joining_date:'Joining date',account_status:'Account status',leads_assigned:'Assigned leads'},
  payroll:{monthly_salary:'Base salary',monthly_incentive:'Incentive',monthly_deductions:'Deductions',net:'Net monthly cost',payment_status:'Payment status'},
  performance:{role:'Role',leads_assigned:'Assigned leads',calls_made:'Calls made',leads_converted:'Converted leads',rate:'Conversion rate'}
};
const blank={q:'',role:'',status:'',sort:'',desc:false,page:0};
const pageSize=25;
const paths={
  wallet:'M20 7H5a2 2 0 0 1 0-4h13v4M3 5v14a2 2 0 0 0 2 2h15V7m0 5h-6v5h6',
  chart:'M4 21v-5m6 5v-9m6 9v-6m5 6V9M3 11l6-6 6 4 6-7',
  add:'M16 21v-2a5 5 0 0 0-5-5H6a5 5 0 0 0-5 5v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M19 6v8m-4-4h8',
  active:'M16 21v-2a5 5 0 0 0-5-5H6a5 5 0 0 0-5 5v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M16 9l2 2 5-5',
  branch:'M5 3v13a4 4 0 1 0 4 4M5 13c0-5 14 0 14-7M22 4a3 3 0 1 1-6 0 3 3 0 0 1 6 0M8 19a3 3 0 1 1-6 0 3 3 0 0 1 6 0'
};
function SymbolIcon({name}){
  return paths[name]?<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>:<Icon name={name}/>;
}

function TeamMetrics({stats:s,month,payroll}){
  const cards=[
    ['users','primary','Total members',s.total,'Owner, active, pending and inactive'],
    ['active','success','Active members',s.active,'Members with active accounts']
  ];
  if(payroll)cards.push(
    ['wallet','info','Monthly payroll',money(s.net),monthName(month)],
    ['checkCircle','teal','Paid this month',money(s.paid),money(s.pending)+' pending']
  );
  return <div className={'tm-metrics'+(!payroll?' tm-pair':'')}>
    {cards.map(([icon,color,title,value,detail])=><section key={icon} className="card">
      <div><span style={{'--accent':'var(--'+color+')'}}><SymbolIcon name={icon}/></span>{title}</div>
      <strong>{value}</strong><small>{detail}</small>
      {icon==='checkCircle'&&s.net>0&&<progress aria-label="Payroll completion" value={s.paid} max={s.net}/>}
    </section>)}
  </div>;
}

function Summary({tab,stats:s}){
  const pairs=tab==='payroll'?
    [['Base salary',money(s.monthly_salary)],['Total incentives',money(s.monthly_incentive)],['Total deductions',money(s.monthly_deductions)],['Net payroll',money(s.net)],['Pending payments',money(s.pending)]]:
    [['Assigned leads',s.leads_assigned],['Calls made',s.calls_made],['Converted leads',s.leads_converted],['Conversion rate',percent(s)]];
  return <div className="tm-summary">{pairs.map(([title,value])=><div key={title}><small>{title}</small><b>{value}</b></div>)}</div>;
}

function download(rows,tab){
  const fields={name:'Name',email:'Email',...HEADERS[tab]};
  const values=rows.map(m=>Object.keys(fields).map(k=>k==='role'?roles[m.role]:k==='rate'?percent(m):m[k]));
  const body=[Object.values(fields),...values].map(row=>row.map(csvCell).join(',')).join('\r\n');
  const href=URL.createObjectURL(new Blob(['\uFEFF'+body],{type:'text/csv;charset=utf-8'}));
  Object.assign(document.createElement('a'),{href,download:'team-'+tab+'.csv'}).click();
  setTimeout(()=>URL.revokeObjectURL(href),2000);
}

function ActionMenu({member,children}){
  const ref=useRef(null);
  const [position,place]=useState(null);
  useEffect(()=>{
    if(!position)return;
    const outside=e=>{if(!ref.current.contains(e.target))place(null)};
    const key=e=>{if(e.key==='Escape'){place(null);ref.current.firstChild.focus()}};
    const dismiss=()=>place(null);
    document.addEventListener('pointerdown',outside);
    document.addEventListener('keydown',key);
    window.addEventListener('resize',dismiss);
    document.addEventListener('scroll',outside,true);
    return ()=>{
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('keydown',key);
      window.removeEventListener('resize',dismiss);
      document.removeEventListener('scroll',outside,true);
    };
  },[position]);
  return <div ref={ref} className="tm-menu" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))place(null)}}>
    <button className="iconbtn" aria-expanded={!!position} aria-label={'Actions for '+member.name} title="Member actions" onClick={e=>{
      const rect=e.currentTarget.getBoundingClientRect();
      place(position?null:{right:Math.max(8,innerWidth-rect.right),...(rect.bottom+255>innerHeight?{bottom:innerHeight-rect.top+4}:{top:rect.bottom+4})});
    }}>•••</button>
    {position&&<div style={position} onClick={()=>place(null)}>{children}</div>}
  </div>;
}

function TeamTable({tab,rows,filter,change,open,actions}){
  const fields={name:'Team member',...HEADERS[tab]};
  const cell=(m,k)=>{
    switch(k){
      case 'name':return <button className="tm-name" onClick={()=>open('profile',m)}><Person member={m}/></button>;
      case 'role':case 'account_status':case 'payment_status':return <Badge value={m[k]}/>;
      case 'joining_date':return joined(m.joining_date);
      case 'phone':return m.phone||'—';
      case 'net':return <b>{money(cost(m))}</b>;
      case 'rate':return <span className="tm-rate">{rate(m)!=null&&<progress aria-label="Conversion rate" value={rate(m)} max="100"/>}{percent(m)}</span>;
      default:return tab==='payroll'?money(m[k]):m[k]||0;
    }
  };
  const sort=k=>change({sort:k,desc:filter.sort===k&&!filter.desc});
  return <table className={'tm-table tm-'+tab}>
    <thead><tr>{Object.entries(fields).map(([key,label])=>
      <th key={key} scope="col" aria-sort={filter.sort===key?filter.desc?'descending':'ascending':'none'}>
        <button title={'Sort by '+label} onClick={()=>sort(key)}>{label}{filter.sort===key?(filter.desc?' ↓':' ↑'):''}</button>
      </th>)}<th>Actions</th></tr></thead>
    <tbody>{rows.map(m=><tr key={m.id}>
      {Object.entries(fields).map(([key,label])=><td key={key} data-label={label}>{cell(m,key)}</td>)}
      <td><ActionMenu member={m}>{actions(m,false)}</ActionMenu></td>
    </tr>)}</tbody>
  </table>;
}

function Empty({title,description,children}){
  return <div className="tm-empty"><h3>{title}</h3>{description&&<p>{description}</p>}{children}</div>;
}

export default function Teams({me,say,go}){
  const owner=me.user.role==='owner';
  const [members,setMembers]=useState(null);
  const [month,setMonth]=useState(()=>new Date().toISOString().slice(0,7));
  const [current,switchTo]=useState('members');
  const [filters,setFilters]=useState({});
  const [error,fail]=useState('');
  const [panel,setPanel]=useState(null);
  const [busy,setBusy]=useState(false);
  const [invite,setInvite]=useState(null);
  const request=useRef(0);
  const refresh=useCallback(async()=>{
    const token=++request.current;
    try{
      const rows=await api.team(month);
      if(token===request.current){setMembers(rows);fail('')}
    }catch(e){if(token===request.current){setMembers(null);fail(e.message)}}
  },[month]);
  useEffect(()=>{
    refresh();
    const off=api.on('conversation',refresh);
    return ()=>{request.current++;off()};
  },[refresh]);
  const payroll=payrollAllowed(me.user.role,members||[]);
  const tab=current==='payroll'&&!payroll?'members':current;
  const filter=filters[tab]||blank;
  const change=patch=>setFilters(prev=>({...prev,[tab]:{...(prev[tab]||blank),page:0,...patch}}));
  const open=(kind,m)=>setPanel({kind,id:m?.id});
  const close=()=>setPanel(null);
  const complete=(message,result)=>{
    close();say(message);
    if(result?.inviteToken&&api.mode==='real'){
      setInvite({...result,url:location.origin+location.pathname+'#invite='+result.inviteToken});
    }
    refresh();
  };
  const account=async(m,action)=>{
    if(busy)return;
    setBusy(true);
    try{
      if(action==='invite'){
        const result=await api.resendTeamInvite(m.id);
        complete('New invitation created',result);
      }else{
        const word=action==='inactive'?'Deactivate':'Reactivate';
        if(!await confirmAction(word+' '+m.name+'?',word))return;
        if(action==='inactive')await api.removeMember(m.id);
        else await api.updateTeamMember(m.id,{account_status:'active'});
        complete(m.name+' '+word.toLowerCase()+'d');
      }
    }catch(e){close();say(e.message)}
    finally{setBusy(false)}
  };

  if(!members)return <div className="page tm-page"><h1>Teams</h1>{error?
    <div role="alert">{error} <button className="btn" onClick={()=>{fail('');refresh()}}>Retry</button></div>:
    <div className="tm-loading" role="status" aria-label="Loading team"><i/><i/><i/><i/></div>}</div>;
  const selected=members.find(m=>m.id===panel?.id);
  const stats=summarizeTeam(members,payroll);
  const filtered=visibleMembers(members,filter);
  const pages=Math.ceil(filtered.length/pageSize);
  const page=Math.max(0,Math.min(filter.page,pages-1));
  const canReset=!!(filter.q||filter.role||filter.status||filter.sort);
  const inviteButton=owner&&<button className="btn sun" onClick={()=>open('invite')}><SymbolIcon name="add"/>Invite member</button>;
  const actions=(m,profile)=><>
    {!profile&&<button className="btn" onClick={()=>open('profile',m)}>View profile</button>}
    {owner&&<button className="btn" onClick={()=>open('edit',m)}>Edit member</button>}
    <button className="btn" onClick={()=>open('leads',m)}>View assigned leads</button>
    {owner&&payroll&&(tab==='payroll'||profile)&&<button className="btn" onClick={()=>open('payment',m)}>Update payment</button>}
    {owner&&m.role!=='owner'&&<>
      {(m.account_status==='pending'||(m.account_status==='inactive'&&!m.invite_accepted))&&<button className="btn" disabled={busy} onClick={()=>account(m,'invite')}>New invitation link</button>}
      {m.account_status==='active'&&<button className="btn danger" disabled={busy} onClick={()=>account(m,'inactive')}>Deactivate</button>}
      {m.account_status==='inactive'&&m.invite_accepted&&<button className="btn" disabled={busy} onClick={()=>account(m,'active')}>Reactivate</button>}
    </>}
  </>;
  const selectors=<>
    <select className="select" aria-label="Filter by role" value={filter.role} onChange={e=>change({role:e.target.value})}>
      <option value="">All roles</option>{Object.entries(roles).map(([k,v])=><option key={k} value={k}>{v}</option>)}
    </select>
    <select className="select" aria-label="Filter by account status" value={filter.status} onChange={e=>change({status:e.target.value})}>
      <option value="">All accounts</option><option value="active">Active</option><option value="pending">Pending</option><option value="inactive">Inactive</option>
    </select>
  </>;
  const clear=<button className="link-btn" onClick={()=>change(blank)}>Clear filters</button>;
  const auto=me.business.settings?.teams?.auto_assign;
  const noPayroll=tab==='payroll'&&!members.some(m=>Number(m.monthly_salary)||Number(m.monthly_incentive)||Number(m.monthly_deductions)||m.payment_status==='paid'||m.payment_notes);
  const noPerformance=tab==='performance'&&!stats.leads_assigned&&!stats.calls_made&&!stats.leads_converted;
  const dialog={close,complete,member:selected,month};
  return <div className={'page tm-page '+(panel?.kind==='payment'?'tm-centered':'')}>
    <div className="pagehead">
      <div><h1>Teams</h1><p>{payroll?'Manage your team, roles, payroll and sales performance.':'View your team, roles and sales performance.'}</p></div>
      <div className="tools">
        <button className="btn" title="Export member directory" disabled={tab==='members'?!filtered.length:!members.length} onClick={()=>download(tab==='members'?filtered:members,'members')}><Icon name="download"/>Export CSV</button>
        {inviteButton}
      </div>
    </div>
    <TeamMetrics stats={stats} month={month} payroll={payroll}/>
    {owner&&invite&&<div className="card tm-link">
      <div><b>Invite link for {invite.name}</b><small>{invite.email} · Expires {new Date(invite.invite_expires_at).toLocaleString()}</small></div>
      <input className="input" readOnly aria-label="Invitation link" value={invite.url} onFocus={e=>e.target.select()}/>
      <button className="btn" onClick={async()=>{try{await navigator.clipboard.writeText(invite.url);say('Invitation link copied')}catch{say('Select the link and copy it manually')}}}><Icon name="copy"/>Copy link</button>
      <button className="iconbtn" aria-label="Dismiss invitation link" onClick={()=>setInvite(null)}><Icon name="x"/></button>
    </div>}
    <section className="card tm-manager">
      <div className="tm-tabs" role="group" aria-label="Team views">
        {Object.entries(TABS).filter(([id])=>id!=='payroll'||payroll).map(([id,[label,icon]])=>
          <button key={id} aria-pressed={tab===id} onClick={()=>switchTo(id)}><SymbolIcon name={icon}/>{label}{id==='members'&&<span>{members.length}</span>}</button>)}
      </div>
      {tab!=='members'&&<>
        <div className="tm-subhead">
          {tab==='payroll'?<>
            <div><h2>Payroll management</h2><p>Manage salaries, incentives, deductions and payments. Totals cover active members.</p></div>
            <input className="input" type="month" aria-label="Payroll month" value={month} onChange={e=>{if(e.target.value&&e.target.value!==month){setMembers(null);setMonth(e.target.value)}}}/>
            {api.mode==='real'&&<button className="btn" onClick={()=>api.exportTeamPayroll(month).catch(e=>say(e.message))}><Icon name="download"/>Export payroll CSV</button>}
          </>:<>
            <div><h2>Sales performance</h2><p>All time · Conversions count assigned leads marked booked or converted in CRM.</p></div>
            <button className="btn" disabled={!filtered.length} onClick={()=>download(filtered,'performance')}><Icon name="download"/>Export performance CSV</button>
          </>}
        </div>
        <Summary tab={tab} stats={stats}/>
      </>}
      <div className="tm-toolbar">
        <Search value={filter.q} onChange={q=>change({q})} placeholder="Search name, email or phone"/>
        <div className="tm-desktop">{selectors}</div>
        <button className="btn tm-mobile" onClick={()=>open('filters')}>Filters</button>
        {canReset&&clear}
      </div>
      {filtered.length?<TeamTable {...{tab,filter,change,actions,open}} rows={filtered.slice(page*pageSize,(page+1)*pageSize)}/>:
        <Empty title="No matching team members">{clear}</Empty>}
      {filtered.length>0&&tab==='members'&&members.length===1&&members[0].role==='owner'&&
        <Empty title="Grow your team" description="Invite your first team member to manage leads, handle conversations and track sales performance.">{inviteButton}</Empty>}
      {filtered.length>0&&noPayroll&&<Empty title="No payroll records for this month" description="Payroll details will appear when compensation information is available."/>}
      {filtered.length>0&&noPerformance&&<Empty title="No performance data yet" description="Team performance will appear as members start working on assigned leads."/>}
      {pages>1&&<div className="tm-footer">
        Page {page+1} of {pages}
        <button className="btn sm" disabled={!page} onClick={()=>change({page:page-1})}>Previous</button>
        <button className="btn sm" disabled={page+1===pages} onClick={()=>change({page:page+1})}>Next</button>
      </div>}
    </section>
    {tab==='members'&&<section className="card tm-assign">
      <SymbolIcon name="branch"/><div><h2>Lead assignment</h2>
      <p>When enabled, new leads rotate across active Sales Executives. {typeof auto==='boolean'&&<b>Automatic assignment is {auto?'on':'off'}.</b>}</p>
      {owner&&<button className="link-btn" onClick={()=>go('settings',null,'teams')}>Assignment settings</button>}</div>
      <div className="tools"><button className="btn" onClick={()=>go('leads')}>Open Leads</button><button className="btn" onClick={()=>go('positive-customers')}>Positive Customers</button></div>
    </section>}
    {panel?.kind==='filters'&&<Modal title="Team filters" onClose={close} footer={<>{clear}<button className="btn sun" onClick={close}>Show results</button></>}>
      <div className="tm-form">{selectors}<label>Sort by<select className="select" value={filter.sort} onChange={e=>change({sort:e.target.value})}>
        <option value="">Default</option><option value="name">Name</option>{Object.entries(HEADERS[tab]).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></label><label><input type="checkbox" checked={filter.desc} onChange={e=>change({desc:e.target.checked})}/> Descending</label></div>
    </Modal>}
    {owner&&(panel?.kind==='invite'||(selected&&panel?.kind==='edit'))&&<MemberForm {...dialog}/>}
    {selected&&panel.kind==='profile'&&<Profile {...dialog} payroll={payroll} actions={actions(selected,true)}/>}
    {selected&&panel.kind==='leads'&&<AssignedLeads {...dialog} go={go}/>}
    {owner&&selected&&panel.kind==='payment'&&<PaymentForm {...dialog}/>}
  </div>;
}
