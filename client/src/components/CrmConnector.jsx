import React,{useEffect,useState} from 'react';
import {api} from '../api/index.js';

import {Empty,Loading} from '../components/ui.jsx';

export default function CrmConnector({owner,say,children}) {
  const [data,setData]=useState(null),[form,setForm]=useState(null),[rows,setRows]=useState([]);
  const [credential,setCredential]=useState(''),[clear,setClear]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [saved,setSaved]=useState(''),[preview,setPreview]=useState(null),[callback,setCallback]=useState(null),[catalog,setCatalog]=useState([]),[events,setEvents]=useState([]);
  const initialize=d=>{setData(d);setForm(d.config);setRows(Object.entries(d.config.field_mapping).map(([source,target])=>({source,target})));setSaved(JSON.stringify(d.config));};
  const [attempt,retry]=useState(0);
  const [updatesError,setUpdatesError]=useState('');
  const loadUpdates=async()=>{
    try{
      const [items,activity]=await Promise.all([api.crmCatalog(),api.crmEvents()]);
      setCatalog(items);setEvents(activity);setUpdatesError('');
    }catch(e){setUpdatesError(e.message)}
  };
  useEffect(()=>{
    if(api.mode!=='real'||!owner) return;
    api.crmConnection().then(initialize).catch(e=>setError(e.message));
    loadUpdates();
  },[owner,attempt]);
  if(api.mode!=='real') return <p className="note">CRM connectors are configured in the live app. The demo does not send data.</p>;
  if(!owner) return <p className="note">Only the business owner can configure CRM connections.</p>;
  if(!form) return error ? <Empty retry={()=>{setError('');retry(n=>n+1)}}>{error}</Empty> : <Loading label="Loading CRM connection…"/>;
  const current={...form,field_mapping:Object.fromEntries(rows.filter(r=>r.source&&r.target).map(r=>[r.source,r.target.trim()]))};
  const dirty=JSON.stringify(current)!==saved || !!credential || clear;
  const change=(key,value)=>{setForm(f=>({...f,[key]:value}));setPreview(null);};
  const run=async fn=>{setBusy(true);setError('');try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}};
  const save=()=>run(async()=>{
    if(new Set(rows.map(r=>r.source)).size!==rows.length) throw new Error('Map each source field once.');
    await api.saveCrmConnection({config:current,...(credential?{credential}:{}),clear_credential:clear});
    initialize(await api.crmConnection());setCredential('');setClear(false);say('CRM connection saved');
  });
  const choose=id=>{
    setForm(f=>({...f,connector:id,url:'',update_url:'',test_url:'',body_root:'',id_path:'id',auth_type:id==='hubspot'?'bearer':'none'}));setPreview(null);setCredential('');setClear(false);
    if(id==='hubspot') {change('auth_type','bearer');change('duplicate_key','phone');setRows([{source:'first_name',target:'firstname'},{source:'last_name',target:'lastname'},{source:'phone',target:'phone'},{source:'email',target:'email'}]);}
    else setRows([]);
  };
  const connector=data.connectors.find(c=>c.id===form.connector);
  const field=(key,label,hint,placeholder='')=><label className="field" key={key}><span>{label}</span><input className="input" value={form[key]} onChange={e=>change(key,e.target.value)} placeholder={placeholder}/>{hint&&<small className="muted">{hint}</small>}</label>;
  return <div className="crm-setup">
    <div className="kgrid">
      <label className="field"><span>CRM connector</span><select className="select" value={form.connector} onChange={e=>choose(e.target.value)}>{data.connectors.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label className="field"><span>Connection</span><select className="select" value={String(form.enabled)} onChange={e=>change('enabled',e.target.value==='true')}><option value="true">Enabled</option><option value="false">Paused</option></select></label>
    </div>
    <p className="note">{connector?.description} Status and catalog updates can return through a signed automation callback; native vendor webhook payloads need translation.</p>
    {form.connector!=='hubspot'&&field('url','Receiver / create URL','Must be a public HTTPS endpoint. Paste a receiver URL, not the CRM homepage.','https://…')}
    {form.connector==='custom_api'&&<div className="kgrid">
      {field('update_url','Update URL','Use {id} for the CRM record ID. Updates use PATCH.','https://crm.example/leads/{id}')}
      {field('id_path','Response record ID path','For example: id or data.id')}
      {field('body_root','JSON body root','Leave empty for a flat object; use properties or data if your API expects a wrapper.')}
    </div>}
    {form.connector!=='hubspot'&&field('test_url','Read-only test URL (optional)','A GET endpoint on the same origin. Leave empty to validate configuration without contacting the CRM.')}
    <div className="kgrid">
      <label className="field"><span>Authentication</span><select className="select" disabled={form.connector==='hubspot'} value={form.auth_type} onChange={e=>change('auth_type',e.target.value)}><option value="none">None / secret already in webhook URL</option><option value="bearer">Bearer token</option><option value="api_key">API key header</option></select></label>
      {form.auth_type==='api_key'&&field('auth_header','API key header name','For example: X-API-Key')}
      {(form.auth_type!=='none'||form.connector==='hubspot')&&<label className="field"><span>{form.connector==='hubspot'?'Private app access token':'Credential'}</span><input type="password" className="input" autoComplete="new-password" value={credential} onChange={e=>setCredential(e.target.value)} placeholder={data.has_credential&&data.config.connector===form.connector?'Saved securely; enter only to replace':'Enter a credential for this connector'}/><small className="muted">Credentials are encrypted and are not returned to the browser after saving.</small></label>}
    </div>
    {data.has_credential&&<label><input type="checkbox" checked={clear} onChange={e=>setClear(e.target.checked)}/> Remove the saved credential on save</label>}
    <p className="muted">Changes apply to future lead updates. Use Send lead to CRM below for an existing lead. Changing the destination or mapping cancels queued deliveries created with the old configuration.</p>
    <h3>Duplicate handling</h3>
    <div className="kgrid">
      <label className="field"><span>Identify a lead by</span><select className="select" value={form.duplicate_key} disabled={form.connector==='hubspot'} onChange={e=>change('duplicate_key',e.target.value)}><option value="phone">Phone number</option><option value="conversation_id">LeadSathi conversation ID</option></select></label>
      <label className="field"><span>When a record already exists</span><select className="select" value={form.duplicate_action} onChange={e=>change('duplicate_action',e.target.value)}><option value="update">Update its mapped details</option><option value="skip">Keep existing details</option></select></label>
    </div>
    <p className="muted">HubSpot searches contacts by phone. Custom API connections remember returned IDs for records created here. Automation receivers must enforce the supplied dedupe key and duplicate action.</p>
    <h3>Field mapping</h3>
    <p className="muted">Map business details to your CRM field names. HubSpot custom properties must already exist. Standard webhooks keep the original lead and include these values in mapped_fields.</p>
    {rows.map((row,index)=><div className="crm-map-row" key={index}>
      <select className="select" aria-label={`Source field ${index+1}`} value={row.source} onChange={e=>setRows(rs=>rs.map((r,i)=>i===index?{...r,source:e.target.value}:r))}>{data.sources.map(source=><option key={source} value={source}>{source}</option>)}</select>
      <input className="input" aria-label={`CRM field ${index+1}`} value={row.target} placeholder="CRM field name" onChange={e=>setRows(rs=>rs.map((r,i)=>i===index?{...r,target:e.target.value}:r))}/>
      <button className="btn sm" onClick={()=>setRows(rs=>rs.filter((_,i)=>i!==index))}>Remove</button>
    </div>)}
    <button className="btn sm" disabled={rows.length>=data.sources.length} onClick={()=>setRows(rs=>[...rs,{source:data.sources.find(s=>!rs.some(r=>r.source===s)),target:''}])}>Add mapping</button>
    <div className="row">
      <button className="btn sun" disabled={busy||(!dirty&&data.version!==0)} onClick={save}>{busy?'Working…':'Save connector'}</button>
      <button className="btn" disabled={busy||dirty} onClick={()=>run(async()=>{const r=await api.testCrmConnection();say(r.message);initialize(await api.crmConnection());})}>Test saved connection</button>
      <button className="btn ghost" disabled={busy} onClick={()=>run(async()=>setPreview(await api.previewCrm({config:current})))}>Preview mapping</button>
    </div>
    {dirty&&<p role="status">Save connector changes before testing or sending a lead.</p>}
    {data.last_test_at&&<p className="muted">Last test: {data.last_test_ok===true?'Read-only request passed':data.last_test_ok===false?'Failed':'Configuration checked; remote delivery unverified'} · {new Date(data.last_test_at).toLocaleString('en-IN')}</p>}
    {preview&&<pre className="kbpre">{JSON.stringify(preview,null,2)}</pre>}
    {error&&<p className="err" role="alert">{error}</p>}
    <h3>Receive CRM updates</h3>
    <p className="muted">Your automation can send lead stage/assignment updates and catalog items. Booked, lost and opted-out leads stop automated replies and follow-ups. Reopening in the CRM does not automatically resume AI.</p>
    <code className="crm-url">{data.callback_url}</code>
    <button className="btn" disabled={busy||dirty||data.version===0} onClick={()=>run(async()=>{setCallback(await api.rotateCrmCallback());setData(d=>({...d,callback_enabled:true}));})}>{data.callback_enabled?'Rotate callback signing secret':'Create callback signing secret'}</button>
    {callback&&<div className="note"><b>Copy this signing secret now. Rotating it invalidates the previous secret.</b><code className="crm-url">{callback.secret}</code></div>}
    <details><summary>Callback format and signature</summary><p>POST JSON to the URL above. Set X-LeadSathi-Timestamp to the current Unix time in seconds and X-LeadSathi-Signature to hex HMAC-SHA256(secret, timestamp + '.' + exact JSON body). Requests expire after five minutes; event_id must be unique.</p><pre className="kbpre">{JSON.stringify({event_id:'unique-event-id',type:'lead.updated',conversation_id:'LEADSATHI-CONVERSATION-UUID',data:{stage:'booked',assigned_to:'Sales agent'}},null,2)}</pre><pre className="kbpre">{JSON.stringify({event_id:'unique-catalog-event-id',type:'catalog.upsert',items:[{id:'item-1',name:'Product or project',price:'Confirmed starting price',availability:'Confirm with team',active:true}]},null,2)}</pre></details>
    {updatesError ? <p role="alert">Could not load CRM updates. {updatesError}</p> : <p className="muted">{catalog.length} catalog items shown · {events.length} recent accepted callback events. Catalog data is a last-synced snapshot, not live inventory.</p>}
    <button className="btn ghost" disabled={busy} onClick={()=>run(loadUpdates)}>Refresh CRM updates</button>
    {events.length>0&&<details><summary>Recent callback activity</summary>{events.map(event=><p key={event.event_id}>{event.kind} · {new Date(event.created_at).toLocaleString('en-IN')}</p>)}</details>}
    {catalog.length>0&&<details><summary>Synced catalog</summary>{catalog.map(item=><p key={item.external_id}>{item.content.name} · {item.content.price||'Price on request'} · {item.content.active?'Active':'Inactive'}</p>)}</details>}
    {React.cloneElement(children,{dirty})}
  </div>;
}
