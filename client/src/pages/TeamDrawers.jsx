import React,{useEffect,useState} from 'react';
import {api} from '../api/index.js';
import {Icon,Modal,confirmAction,initials,Loading} from '../components/ui.jsx';
import {roles,payFields,money,cost,joined,monthName,modes,percent} from '../lib/team.js';

export function Person({member:m}){
  const color=['primary','info','success','teal','danger'][Array.from(m.id).reduce((n,c)=>n+c.charCodeAt(0),0)%5];
  return <span className="tm-person">
    <span className="av" style={{'--accent':'var(--'+color+')'}}>{initials(m.name)}</span>
    <span><b title={m.name}>{m.name}</b><small title={m.email}>{m.email}</small></span>
  </span>;
}
export function Badge({value}){
  return <span className={'tm-badge tm-'+(value==='manager'?'role-manager':value)}>{roles[value]||value?.replaceAll('_',' ')||'—'}</span>;
}
export function Facts({entries}){
  return <dl className="tm-facts">{entries.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}
function Compensation({values}){
  return <Facts entries={[...Object.entries(payFields).map(([k,label])=>[label,money(values[k])]),['Monthly cost',<b>{money(cost(values))}</b>]]}/>;
}
const defaults={name:'',email:'',phone:'',role:'sales_executive',joining_date:'',monthly_salary:'',monthly_incentive:'',monthly_deductions:''};
function initialForm(member){
  if(!member)return defaults;
  const fields=Object.fromEntries(Object.keys(defaults).map(key=>[key,member[key]??'']));
  if(member.role!=='owner'&&member.invite_accepted)fields.account_status=member.account_status;
  return fields;
}
export function MemberForm({member,close,complete}){
  const [initial]=useState(()=>initialForm(member));
  const [form,setForm]=useState(initial);
  const [busy,setBusy]=useState(false);
  const [error,fail]=useState('');
  const dirty=Object.keys(form).some(k=>String(initial[k])!==String(form[k]));
  const invalid=cost(form)<0;
  const cancel=async()=>{
    if(!busy&&(!dirty||await confirmAction('Discard unsaved member changes?','Discard')))close();
  };
  const field=key=>({value:form[key],onChange:e=>{setForm({...form,[key]:e.target.value});fail('')}});
  async function submit(event){
    event.preventDefault();
    if(busy||invalid)return;
    const body={...form,name:form.name.trim(),email:form.email.trim(),phone:form.phone.trim()};
    if(!body.name)return fail('Enter a full name.');
    if(!body.joining_date)delete body.joining_date;
    for(const key of Object.keys(payFields))body[key]=Number(form[key]||0);
    if(member){
      // Avoid revoking sessions when role and access did not change.
      for(const key of Object.keys(body))if(String(initial[key])===String(body[key]))delete body[key];
      if(member.role==='owner'){delete body.role;delete body.account_status}
      if(!Object.keys(body).length)return close();
      if(body.account_status==='inactive'&&!await confirmAction('Deactivate '+member.name+' and save changes?','Deactivate'))return;
    }
    setBusy(true);
    try{
      if(member){await api.updateTeamMember(member.id,body);complete('Team member updated')}
      else{
        const result=await api.addMember(body);
        complete(api.mode==='demo'?'Demo member added':'Invitation created',result);
      }
    }catch(e){fail(e.message);setBusy(false)}
  }
  return <Modal title={member?'Edit team member':'Invite team member'} onClose={cancel} footer={<>
    <button className="btn" onClick={cancel} disabled={busy}>Cancel</button>
    <button className="btn sun" form="tm-member" disabled={busy||invalid||!!member&&!dirty}>{busy?'Saving…':member?'Save changes':'Create invite'}</button>
  </>}>
    <form id="tm-member" className="tm-form" onSubmit={submit}>
      {!member&&<p>Add a new member to your workspace and configure their role and compensation.</p>}
      <fieldset><legend>Personal information</legend>
        <label>Full name *<input className="input" autoComplete="off" required maxLength={100} {...field('name')}/></label>
        <label>Email address *<input className="input" required type="email" maxLength={254} {...field('email')}/></label>
        <label>Phone number<input className="input" type="tel" maxLength={30} {...field('phone')}/></label>
      </fieldset>
      <fieldset><legend>Work information</legend>
        <label>Role *<select className="select" disabled={member?.role==='owner'} {...field('role')}>
          {Object.entries(roles).filter(([key])=>key!=='owner'||member?.role==='owner').map(([k,v])=><option key={k} value={k}>{v}</option>)}
        </select></label>
        <label>Joining date<input type="date" className="input" required={!!initial.joining_date} {...field('joining_date')}/></label>
        {member&&(form.account_status?<label>Account status<select className="select" {...field('account_status')}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>:<div>Account status <Badge value={member.account_status}/></div>)}
      </fieldset>
      <fieldset><legend>Compensation</legend>
        {Object.keys(payFields).map((key,i)=><label key={key}>{['Monthly salary','Monthly incentive / commission','Monthly deductions'][i]} (₹)
          <input className="input" type="number" min="0" max="1000000000" step="0.01" {...field(key)}/></label>)}
        {invalid?<p role="alert">Deductions cannot exceed salary plus incentives.</p>:<Compensation values={form}/>}
      </fieldset>
      {!member&&<p className="tm-info">{api.mode==='demo'?'Demo invitations are simulated.':'The member creates their password using a secure one-time invitation link. The link expires after 7 days.'}</p>}
      {error&&<p role="alert">{error}</p>}
    </form>
  </Modal>;
}

export function PaymentForm({member:m,month,close,complete}){
  const [form,setForm]=useState({status:m.payment_status||'pending',payment_date:m.payment_date||new Date().toISOString().slice(0,10),payment_mode:m.payment_mode||'bank_transfer',notes:m.payment_notes||''});
  const [busy,setBusy]=useState(false);
  const [error,fail]=useState('');
  const field=key=>({value:form[key],onChange:e=>setForm({...form,[key]:e.target.value})});
  const cancel=()=>{if(!busy)close()};
  async function submit(e){
    e.preventDefault();
    if(busy)return;
    setBusy(true);
    try{
      if(!await confirmAction('Record '+money(cost(m))+' as '+form.status+' for '+m.name+' in '+monthName(month)+'? No funds will be transferred.','Confirm'))return;
      await api.updateSalaryPayment(m.id,{...form,month,payment_date:form.status==='paid'?form.payment_date:null});
      complete('Payment record updated');
    }catch(error){fail(error.message)}
    finally{setBusy(false)}
  }
  return <Modal title="Update payment" onClose={cancel} footer={<>
    <button className="btn" disabled={busy} onClick={cancel}>Cancel</button>
    <button className="btn sun" form="tm-payment" disabled={busy}>{busy?'Saving…':'Save changes'}</button>
  </>}>
    <form className="tm-form" id="tm-payment" onSubmit={submit}>
      <Person member={m}/>
      <Facts entries={[['Payroll month',monthName(month)],['Net monthly cost',money(cost(m))],['Current status',<Badge value={m.payment_status}/>]]}/>
      <label>Payment status<select className="select" {...field('status')}><option value="pending">Pending</option><option value="paid">Paid</option></select></label>
      {form.status==='paid'&&<>
        <label>Payment date *<input required className="input" type="date" {...field('payment_date')}/></label>
        <label>Payment mode<select className="select" {...field('payment_mode')}>{Object.entries(modes).map(([key,v])=><option key={key} value={key}>{v}</option>)}</select></label>
      </>}
      <label>Notes<textarea className="textarea" maxLength={1000} {...field('notes')}/></label>
      {error&&<p role="alert">{error}</p>}
    </form>
  </Modal>;
}

export function Profile({member:m,month,payroll,actions,close}){
  return <Modal title="Member profile" onClose={close}>
    <div className="tm-form tm-profile">
      <Person member={m}/>
      <div className="tools"><Badge value={m.role}/><Badge value={m.account_status}/></div>
      <Facts entries={[['Email',m.email],['Phone',m.phone||'—'],['Joining date',joined(m.joining_date)]]}/>
      <h3>Sales performance</h3>
      <Facts entries={[['Assigned leads',m.leads_assigned||0],['Calls made',m.calls_made||0],['Converted leads',m.leads_converted||0],['Conversion rate',percent(m)]]}/>
      {payroll&&<>
        <h3>Compensation · {monthName(month)}</h3><Compensation values={m}/>
        <Facts entries={[['Status',<Badge value={m.payment_status}/>],['Payment date',joined(m.payment_date)],['Mode',modes[m.payment_mode]||'—'],['Notes',m.payment_notes||'—']]}/>
      </>}
      <div className="tools">{actions}</div>
    </div>
  </Modal>;
}

export function AssignedLeads({member,go,close}){
  const [rows,setRows]=useState([]);
  const [cursor,setCursor]=useState(null);
  const [busy,setBusy]=useState(true);
  const [error,fail]=useState('');
  useEffect(()=>{
    if(!busy)return;
    let live=true;
    async function load(){
      let next=cursor;
      const found=[];
      do{
        const page=await api.leadPage({limit:100,cursor:next});
        if(!live)return;
        found.push(...page.items.filter(c=>c.assignedTo===member.id));
        next=page.nextCursor;
      }while(next&&found.length<25);
      setRows(prev=>[...prev,...found]);setCursor(next);
    }
    load().catch(e=>{if(live)fail(e.message)}).finally(()=>{if(live)setBusy(false)});
    return ()=>{live=false};
  },[busy,member.id]);
  return <Modal title="Assigned leads" onClose={close}>
    <div className="tm-form"><Person member={member}/>
      {rows.map(row=><button key={row.id} className="btn" onClick={()=>go('inbox',row.id)}>{row.name} · {row.phone}</button>)}
      {busy?<Loading/>:error?<p role="alert">{error}</p>:!rows.length&&<p>No assigned leads.</p>}
      {!busy&&(cursor||error)&&<button className="btn" onClick={()=>{fail('');setBusy(true)}}>{error?'Retry':'Load more'}</button>}
    </div>
  </Modal>;
}
