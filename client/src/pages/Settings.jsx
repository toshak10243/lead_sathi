import {useWorkList} from './useWorkList.js';
import React, { useEffect, useState } from 'react';
import Plan from './Plan.jsx';
import CrmConnector from '../components/CrmConnector.jsx';
import { api } from '../api/index.js';
import { Icon, Switch, setTheme, Loading } from '../components/ui.jsx';
import { withDefaults } from '../lib/settings.js';
import { fieldsFor } from '../lib/fields.js';

const TABS = [
  ['business', 'Business', 'home'], ['ai', 'AI agent', 'spark'], ['hours', 'Working hours', 'clock'], ['followups', 'Follow-ups', 'refresh'],
  ['alerts', 'Alerts', 'bell'], ['positive-customers', 'Positive Customers', 'spark'], ['teams', 'Teams', 'users'],
  ['appearance','Appearance','sun'], ['privacy', 'Privacy', 'shield'],
  ['integrations', 'Integrations', 'link'], ['plan', 'Plan & usage', 'card'],
];
const DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
const INDUSTRIES = ['solar', 'real estate', 'clinic', 'coaching', 'interior design', 'other'];

export default function Settings({ me, setMe, say, initialTab='business' }) {
  const [appearance,setAppearance]=useState(document.documentElement.dataset.theme);
  useEffect(()=>{
    const sync=()=>setAppearance(document.documentElement.dataset.theme);
    window.addEventListener('themechange',sync);
    return ()=>window.removeEventListener('themechange',sync);
  },[]);
  const [tab, setTab] = useState(initialTab);
  useEffect(()=>setTab(initialTab),[initialTab]);
  const [biz, setBiz] = useState(null);
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (me) { const b = { ...me.business, settings: withDefaults(me.business.settings) }; setBiz(b); setSaved(JSON.stringify(b)); } }, [me]);
  const [saveError, setSaveError] = useState('');
  if (!biz) return <div className="page"><Loading label="Loading settings…"/></div>;

  const s = biz.settings;
  const dirty = JSON.stringify(biz) !== saved;
  const setB = (k, v) => setBiz(b => ({ ...b, [k]: v }));
  const setS = (group, k, v) => setBiz(b => ({ ...b, settings: { ...b.settings, [group]: { ...b.settings[group], [k]: v } } }));
  const updateTheme = (id, changes) => setS('positive_customers', 'themes', s.positive_customers.themes.map(theme => theme.id === id ? { ...theme, ...changes } : theme));
  const addTheme = () => {
    const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setS('positive_customers', 'themes', [...s.positive_customers.themes, {
      id, name: 'New theme', description: 'Describe the customer intent the AI should recognize.',
      enabled: true, confidence_threshold: 70, points: 20,
    }]);
  };
  const save = async () => {
    setSaveError('');
    setBusy(true);
    try {
      const { name, city, industry, owner_name, owner_phone, owner_email, settings } = biz;
      const r = await api.saveSettings({ name, city, industry, owner_name, owner_phone, owner_email, settings });
      const next = { ...biz, ...r, settings: withDefaults(r.settings) };
      setBiz(next); setSaved(JSON.stringify(next)); setMe({ ...me, business: next }); say('Settings saved');
    } catch (e) { setSaveError(e.message); }
    setBusy(false);
  };
  const savable = !['plan','integrations','appearance'].includes(tab);

  return (
    <div className="page settings">
      <label className="section-picker">Settings section
        <select className="select" value={tab} onChange={e=>setTab(e.target.value)}>
          {TABS.map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <nav className="settabs" aria-label="Settings sections">
        {TABS.map(([k, l, ic]) => <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}><Icon name={ic} />{l}</button>)}
      </nav>

      <div className="setbody">
        <h1>Settings</h1>
        {tab==='appearance'&&<Panel title="Appearance" desc="Saved in this browser.">
          <Row label="Theme"><select aria-label="Theme" className="select" value={appearance} onChange={e=>setTheme(e.target.value)}>
            <option value="dark">Dark</option><option value="light">Light</option></select></Row></Panel>}
        {tab === 'business' && <Panel title="Business" desc="Shown to customers and used in AI replies.">
          <div className="kgrid">
            <Text id="s-name" label="Business name" value={biz.name} onChange={v => setB('name', v)} />
            <div className="field"><label htmlFor="s-ind">Industry</label>
              <select id="s-ind" className="select" value={biz.industry} onChange={e => setB('industry', e.target.value)}>{INDUSTRIES.map(i => <option key={i} value={i}>{i[0].toUpperCase() + i.slice(1)}</option>)}</select></div>
            <Text id="s-city" label="City" value={biz.city} onChange={v => setB('city', v)} />
            <Text id="s-owner" label="Owner name" value={biz.owner_name} onChange={v => setB('owner_name', v)} />
            <Text id="s-email" label="Owner email" type="email" value={biz.owner_email} onChange={v => setB('owner_email', v)} />
            <Text id="s-phone" label="Owner WhatsApp number" value={biz.owner_phone} onChange={v => setB('owner_phone', v)} hint="Alerts go to this number" />
          </div>
        </Panel>}

        {tab === 'ai' && <Panel title="AI agent" desc="How the agent talks and when it hands a chat to a person.">
          <Row label="Tone" desc="How formal the replies are">
            <Seg value={s.ai.tone} onChange={v => setS('ai', 'tone', v)} options={[['friendly', 'Friendly'], ['formal', 'Formal'], ['short', 'Short & direct']]} />
          </Row>
          <Row label="Summaries & alerts in" desc="Language the AI uses when writing to you. Customers always get their own language.">
            <Seg value={s.ai.summary_language} onChange={v => setS('ai', 'summary_language', v)} options={[['English', 'English'], ['Hindi', 'Hindi']]} />
          </Row>
          <Row label="Reply delay" desc="A short pause makes replies feel human">
            <div className="range"><input type="range" min="0" max="20" value={s.ai.reply_delay_sec} onChange={e => setS('ai', 'reply_delay_sec', Number(e.target.value))} aria-label="Reply delay in seconds" /><b className="num">{s.ai.reply_delay_sec}s</b></div>
          </Row>
          <Row label="Questions to qualify a lead" desc="The AI asks these one at a time">
            <div className="checks">{(() => {
              const opts = [...fieldsFor(biz.industry).filter(f => f[2]).map(f => [f[0], f[2]]), ['phone', 'Phone number']];
              const on = s.ai.qualify.length ? s.ai.qualify : opts.map(o => o[0]);
              return opts.map(([k, l]) => (
                <label key={k}><input type="checkbox" checked={on.includes(k)} onChange={() => setS('ai', 'qualify', on.includes(k) ? on.filter(x => x !== k) : [...on, k])} />{l}</label>
              ));
            })()}</div>
          </Row>
          <Row label="Hand over when the customer says" desc="The AI pauses and alerts you">
            <Keywords value={s.ai.handoff_keywords} onChange={v => setS('ai', 'handoff_keywords', v)} />
          </Row>
          <Row label="Pause AI on these words" desc="Off = alert you but keep replying"><Switch on={s.ai.pause_on_handoff} label="Pause on handoff" onChange={v => setS('ai', 'pause_on_handoff', v)} /></Row>
          <Row label="Max AI replies per chat" desc="After this, a person takes over">
            <input className="input" style={{ width: 90 }} type="number" min="3" max="100" value={s.ai.max_ai_replies} onChange={e => setS('ai', 'max_ai_replies', Number(e.target.value))} aria-label="Max AI replies" />
          </Row>
          <Row label="After-hours message" desc="Used when someone wants a call while the office is closed" wide>
            <textarea className="textarea" rows={2} value={s.ai.after_hours_note} onChange={e => setS('ai', 'after_hours_note', e.target.value)} aria-label="After-hours message" />
          </Row>
        </Panel>}

        {tab === 'hours' && <Panel title="Working hours" desc="The AI replies 24×7. Hours decide what it promises about calls and visits.">
          <Row label="Working days">
            <div className="days">{DAYS.map(([k, l]) => (
              <button key={k} aria-pressed={s.hours.days.includes(k)} onClick={() => setS('hours', 'days', s.hours.days.includes(k) ? s.hours.days.filter(d => d !== k) : [...s.hours.days, k])}>{l}</button>
            ))}</div>
          </Row>
          <Row label="Opens"><input type="time" className="input" style={{ width: 140 }} value={s.hours.start} onChange={e => setS('hours', 'start', e.target.value)} aria-label="Opens at" /></Row>
          <Row label="Closes"><input type="time" className="input" style={{ width: 140 }} value={s.hours.end} onChange={e => setS('hours', 'end', e.target.value)} aria-label="Closes at" /></Row>
          <div className="note">Outside these hours, the AI keeps answering questions but tells callers: “{s.ai.after_hours_note}”</div>
        </Panel>}

        {tab === 'followups' && <Panel title="Follow-ups" desc="If a customer goes quiet, the AI sends a gentle reminder.">
          <Row label="Automatic follow-ups"><Switch on={s.followups.enabled} label="Automatic follow-ups" onChange={v => setS('followups', 'enabled', v)} /></Row>
          <Row label="Send after" desc="Time since the AI’s last message">
            <Seg value={String(s.followups.after_hours)} onChange={v => setS('followups', 'after_hours', Number(v))} options={[['1', '1 h'], ['2', '2 h'], ['4', '4 h'], ['8', '8 h'], ['12', '12 h']]} />
          </Row>
          <Row label="Max follow-ups per lead">
            <Seg value={String(s.followups.max)} onChange={v => setS('followups', 'max', Number(v))} options={[['1', '1'], ['2', '2'], ['3', '3']]} />
          </Row>
          <div className="note">WhatsApp, Instagram and Messenger allow free messages only within 24 hours of the customer’s last message, so follow-ups stop after that.</div>
        </Panel>}

        {tab === 'alerts' && <Panel title="Alerts" desc={`Where we tell you what needs attention. WhatsApp alerts go to ${biz.owner_phone || 'the owner number'}.`}>
          <Row label="Hot lead" desc="A customer is ready to buy or asked for a visit"><Switch on={s.alerts.hot_whatsapp} label="Hot lead alerts" onChange={v => setS('alerts', 'hot_whatsapp', v)} /></Row>
          <Row label="AI needs help" desc="A question the AI can’t answer, or a handover"><Switch on={s.alerts.owner_needed_whatsapp} label="AI needs help alerts" onChange={v => setS('alerts', 'owner_needed_whatsapp', v)} /></Row>
          <Row label="Every new inquiry" desc="Can be a lot of messages on busy days"><Switch on={s.alerts.new_lead_whatsapp} label="New inquiry alerts" onChange={v => setS('alerts', 'new_lead_whatsapp', v)} /></Row>
          {/* Summary/email transport will be enabled when a delivery service is configured. */}
          {false && <><Row label="Daily summary" desc="Yesterday’s leads and who to call first"><Switch on={s.alerts.daily_summary} label="Daily summary" onChange={v => setS('alerts', 'daily_summary', v)} /></Row>
          {s.alerts.daily_summary && <Row label="Send summary at"><input type="time" className="input" style={{ width: 140 }} value={s.alerts.daily_summary_time} onChange={e => setS('alerts', 'daily_summary_time', e.target.value)} aria-label="Summary time" /></Row>}
          <Row label="Also email alerts to" desc="Optional" wide><input type="email" className="input" placeholder="sales@yourbusiness.in" value={s.alerts.email} onChange={e => setS('alerts', 'email', e.target.value)} aria-label="Alert email" /></Row></>}
          <div className="note">Daily summaries and email delivery are not available yet. Dashboard alerts remain available.</div>
        </Panel>}

        {tab === 'positive-customers' && <Panel title="Positive Customers" desc="The AI checks each new customer message for these intent themes, including when chat replies are paused.">
          <Row label="Sidebar name" desc="Choose the label your team prefers">
            <Seg value={s.positive_customers.label} onChange={v => setS('positive_customers', 'label', v)} options={[[ 'Positive Customers', 'Positive Customers' ], [ 'Bookings', 'Bookings' ]]} />
          </Row>
          <Row label="Positive score threshold" desc="Score at or above this value is marked positive">
            <input className="input" style={{ width: 90 }} type="number" min="0" max="1000" value={s.positive_customers.positive_score_threshold} onChange={e => setS('positive_customers', 'positive_score_threshold', Number(e.target.value))} aria-label="Positive score threshold" />
          </Row>
          <Row label="Budget shared score bonus" desc="Added when a customer explicitly shares a budget">
            <input className="input" style={{ width: 90 }} type="number" min="0" max="500" value={s.positive_customers.score_rules.budget_shared} onChange={e => setS('positive_customers', 'score_rules', { ...s.positive_customers.score_rules, budget_shared: Number(e.target.value) })} aria-label="Budget shared score bonus" />
          </Row>
          {s.positive_customers.themes.map(theme => (
            <section className="intent-theme-settings" key={theme.id}>
              <div className="intent-theme-head">
                <Switch on={theme.enabled} label={`Enable ${theme.name}`} onChange={enabled => updateTheme(theme.id, { enabled })} />
                {theme.id.startsWith('custom-') && <button className="iconbtn" aria-label={`Remove ${theme.name}`} onClick={() => setS('positive_customers', 'themes', s.positive_customers.themes.filter(item => item.id !== theme.id))}><Icon name="trash" /></button>}
              </div>
              <div className="kgrid">
                <Text id={`intent-name-${theme.id}`} label="Theme name" value={theme.name} onChange={name => updateTheme(theme.id, { name })} />
                <div className="field"><label htmlFor={`intent-description-${theme.id}`}>Description / keywords for AI</label><textarea id={`intent-description-${theme.id}`} className="textarea" rows={2} value={theme.description} onChange={e => updateTheme(theme.id, { description: e.target.value })} /></div>
                <div className="field"><label htmlFor={`intent-threshold-${theme.id}`}>AI confidence threshold (%)</label><input id={`intent-threshold-${theme.id}`} className="input" type="number" min="0" max="100" value={theme.confidence_threshold} onChange={e => updateTheme(theme.id, { confidence_threshold: Number(e.target.value) })} /></div>
                <div className="field"><label htmlFor={`intent-points-${theme.id}`}>Score points</label><input id={`intent-points-${theme.id}`} className="input" type="number" min="0" max="500" value={theme.points} onChange={e => updateTheme(theme.id, { points: Number(e.target.value) })} /></div>
              </div>
            </section>
          ))}
          <div className="intent-add"><button className="btn" onClick={addTheme}><Icon name="plus" />Add custom theme</button></div>
        </Panel>}

        {tab === 'teams' && <Panel title="Teams" desc="Set lead assignment and payroll access.">
          <Row label="Assign new leads automatically" desc="New inquiries and imported leads rotate across active Sales Executives. If none are active, they stay unassigned.">
            <Switch on={s.teams.auto_assign} label="Automatically assign new leads" onChange={value => setS('teams', 'auto_assign', value)} />
          </Row>
          <Row label="Manager payroll access" desc="Managers can see salaries, payment status, and export payroll when enabled.">
            <Switch on={s.teams.manager_can_view_payroll} label="Allow managers to view payroll" onChange={value => setS('teams', 'manager_can_view_payroll', value)} />
          </Row>
        </Panel>}


        {tab === 'integrations' && <Panel title="CRM connections" desc="Connect your CRM directly or through an automation workflow.">
          <CrmConnector owner={me?.user?.role==='owner'} say={say}>
            <CrmDeliveries dirty={false} say={say} owner={me?.user?.role==='owner'} />
          </CrmConnector>
          <Row label="Export all leads" desc="Download your data as CSV"><button className="btn" onClick={()=>api.exportCsv().catch(e=>say(e.message))}>Download CSV</button></Row>
        </Panel>}

        {tab === 'privacy' && <Panel title="Privacy and retention" desc="Choose how long LeadSathi keeps inactive customer records. Zero disables automatic removal.">
          <Row label="Customer records" desc="Days since the last message; linked chats with the same phone number are removed together.">
            <input className="input" type="number" min="0" max="3650" value={s.privacy.customer_days} onChange={e => setS('privacy','customer_days',Number(e.target.value))} aria-label="Customer retention days" />
          </Row>
          <Row label="Audit activity" desc="Days to keep activity logs; zero keeps them until manually removed.">
            <input className="input" type="number" min="0" max="3650" value={s.privacy.audit_days} onChange={e => setS('privacy','audit_days',Number(e.target.value))} aria-label="Audit retention days" />
          </Row>
          <Row label="Failed webhook payloads" desc="Days to keep failed inbound bodies. The shortest period across businesses applies to the shared queue.">
            <input className="input" type="number" min="1" max="365" value={s.privacy.failed_job_days} onChange={e => setS('privacy','failed_job_days',Number(e.target.value))} aria-label="Failed webhook retention days" />
          </Row>
          <p className="muted">Retention runs hourly. Export or delete a customer from their lead card. External CRMs, Meta, backups, and catalog files need separate handling.</p>
        </Panel>}

        {tab === 'plan' && <Plan me={me} biz={biz} />}

        {(savable || dirty) && <div className="savebar">
          {saveError && dirty ? <span role="alert" className="err">{saveError}</span> :
            <span className="muted">{dirty ? 'You have unsaved changes' : 'All changes saved'}</span>}
          <button className="btn sun" disabled={!dirty || busy} onClick={save}>{busy ? 'Saving…' : 'Save changes'}</button>
        </div>}
      </div>
    </div>
  );
}

function Panel({ title, desc, children }) {
  return (
    <section className="card">
      <div className="card-h" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}><h3 style={{ fontSize: 18 }}>{title}</h3>{desc && <span className="muted" style={{ fontSize: 14 }}>{desc}</span>}</div>
      <div className="card-b setlist">{children}</div>
    </section>
  );
}
function Row({ label, desc, children, wide }) {
  return (
    <div className={'setrow' + (wide ? ' wide' : '')}>
      <div><b>{label}</b>{desc && <span>{desc}</span>}</div>
      <div className="ctl">{children}</div>
    </div>
  );
}
function Text({ id, label, value, onChange, hint, type = 'text' }) {
  return <div className="field"><label htmlFor={id}>{label}</label><input id={id} type={type} className="input" value={value || ''} onChange={e => onChange(e.target.value)} />{hint && <span className="hint">{hint}</span>}</div>;
}
function Seg({ value, onChange, options }) {
  return <div className="seg" role="group">{options.map(([k, l]) => <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>)}</div>;
}
function Keywords({ value, onChange }) {
  const [t, setT] = useState('');
  const add = () => { const v = t.trim(); if (v && !value.includes(v)) onChange([...value, v]); setT(''); };
  return (
    <div className="kw">
      {value.map(k => <span key={k} className="kwchip">{k}<button aria-label={`Remove ${k}`} onClick={() => onChange(value.filter(x => x !== k))}><Icon name="x" /></button></span>)}
      <input aria-label="Add a word" placeholder="Add word…" value={t} onChange={e => setT(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} onBlur={add} />
    </div>
  );
}

function CrmDeliveries({ dirty, say, owner }) {
  const [rows, setRows] = useState(null);
  const [historyPage,showHistoryPage]=useState(1);
  const [failedOnly,showFailed]=useState(false);
  const request=React.useRef(0);
  const [query,search]=useState('');
  const {items:leads,error:leadError,loading,page,pages,setPage,refresh:loadLeads}=useWorkList('crm',{q:query});
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const refresh = async () => {
    const id=++request.current;
    try {
      const data=await api.deliveries(historyPage,failedOnly);
      if(id!==request.current)return;
      setRows(data);setError('');
    } catch(e) { if(id===request.current)setError(e.message); }
  };
  useEffect(() => {
    if (api.mode !== 'real' || !owner) return;
    setRows(null);setError('');refresh();
    const timer = setInterval(refresh, 10000);
    return () => {request.current++;clearInterval(timer)};
  }, [owner,historyPage,failedOnly]);
  if (api.mode !== 'real' || !owner) return null;
  const visibleSelection=leads.some(lead=>lead.id===selected)?selected:'';
  const action = async fn => {
    setBusy(true);
    try { const r = await fn(); say(r.message || 'Delivery queued'); await refresh(); }
    catch(e) { say(e.message); }
    finally { setBusy(false); }
  };
  return <div className="crm-history">
    <h3>CRM delivery history</h3>
    <p className="muted">Send an existing lead to verify the connection. This creates or updates a record in your CRM. A delivered status means the receiver accepted it.</p>
    {dirty && <p role="status">Save your settings before testing the connection.</p>}
    <div className="row">
      <input className="input" type="search" aria-label="Search CRM leads" placeholder="Search by name or phone" maxLength={120}
        value={query} onChange={e=>{setSelected('');search(e.target.value)}}/>
      <select className="select" aria-label="Lead to send to CRM" disabled={loading||!leads.length} value={visibleSelection} onChange={e => setSelected(e.target.value)}>
        <option value="">{loading?'Finding leads…':leads.length?'Choose a lead with a phone number':'No matching leads with a phone number'}</option>
        {leads.filter(l => l.phone && l.phone !== '?' && l.phone !== '—').map(l => <option key={l.id} value={l.id}>{l.name} · {l.phone}</option>)}
      </select>
      <button className="btn" disabled={dirty || busy || !visibleSelection} onClick={() => action(() => api.syncLead(selected))}>Send lead to CRM</button>
      <button className="btn ghost" onClick={()=>{refresh();loadLeads()}}>Refresh</button>
    </div>
    {pages>1 && <nav className="work-pages" aria-label="CRM lead pages">
      <button className="btn sm" disabled={page===1} onClick={()=>{setSelected('');setPage(page-1)}}>Previous</button>
      {page} / {pages}
      <button className="btn sm" disabled={page===pages} onClick={()=>{setSelected('');setPage(page+1)}}>Next</button>
    </nav>}
    {leadError && <p className="err" role="alert">Could not load leads. {leadError}</p>}
    {error && <p className="err" role="alert">{error}</p>}
    <label><input type="checkbox" checked={failedOnly} disabled={busy}
      onChange={e=>{showFailed(e.target.checked);showHistoryPage(1)}}/> Failed deliveries only</label>
    {!rows && !error && <Loading label="Loading delivery history…"/>}
    {rows?.length>0 && <div className="tablewrap"><table>
      <thead><tr><th>Lead</th><th>Status</th><th>Attempts</th><th>Result</th><th /></tr></thead>
      <tbody>{rows?.map(r => <tr key={r.id}>
        <td data-label="Lead">{r.name || r.phone}<small style={{display:'block'}}>{new Date(r.created_at).toLocaleString('en-IN')}</small></td>
        <td data-label="Status">{r.status}</td><td data-label="Attempts">{r.attempts}</td><td data-label="Result">{r.last_error || (r.delivered_at ? 'Accepted by CRM' : 'Waiting for delivery')}</td>
        <td>{r.status === 'failed' && <button className="btn sm" disabled={busy || dirty} onClick={() => action(() => api.retryDelivery(r.id))}>Retry</button>}</td>
      </tr>)}</tbody>
    </table></div>}
    {rows?.length===0 && !error && <p className="muted">{historyPage>1?'No more deliveries.':failedOnly?'No failed deliveries.':'No deliveries yet. Save a CRM connection and select a lead with a phone number to send your first record.'}</p>}
    {(historyPage>1||rows?.length===30)&&<nav className="work-pages" aria-label="Delivery history pages">
      <button className="btn sm" disabled={busy||historyPage===1} onClick={()=>showHistoryPage(historyPage-1)}>Newer</button>
      Page {historyPage}
      <button className="btn sm" disabled={busy||rows?.length!==30} onClick={()=>showHistoryPage(historyPage+1)}>Older</button>
    </nav>}
  </div>;
}
