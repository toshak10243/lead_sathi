import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/index.js';
import { leadFields } from '../lib/fields.js';
import { csvCell } from "../lib/csv.js";
import { CHANNELS, Tag, ChannelChip, Icon, timeAgo } from '../components/ui.jsx';
import ImportLeadsModal from '../components/ImportLeadsModal.jsx';
import { CallButton } from '../components/CallControls.jsx';

const IMPORT_FIELDS = [['looking_for', 'Looking for'], ['budget', 'Budget'], ['preferred_area', 'Preferred area']];

export default function Leads({ me, go, say }) {
  const [filters,setFilters]=useState({channel:'',since:'',until:'',sort:'priority'});
  const [picked,pick]=useState([]);
  const filter=key=>e=>{setFilters({...filters,[key]:e.target.value});resetPaging()};
  const boundary=(value,next=false)=>{
    if(!value)return '';
    const d=new Date(value+'T00:00');
    if(next)d.setDate(d.getDate()+1);
    return d.toISOString();
  };
  const [rows, setRows] = useState([]);
  const [f, setF] = useState('all');
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [hiddenColumns, setHiddenColumns] = useState([]);
  const [shownExtras, setShownExtras] = useState([]);
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const [cursors, setCursors] = useState([null]);
  const [nextCursor, setNextCursor] = useState(null);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({ all: 0, hot: 0, new: 0, warm: 0, cold: 0 });
  const [failure,fail]=useState("");
  const [loading, setLoading] = useState(true);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [density, setDensity] = useState('compact');
  const [team, setTeam] = useState([]);
  const canAssign = ['owner','manager'].includes(me?.user?.role);
  const resetPaging = useCallback(() => { setPage(1); setCursors([null]); }, []);
  const refresh = useCallback(() => { resetPaging(); setRefreshVersion(version => version + 1); }, [resetPaging]);
  useEffect(() => api.on('conversation', refresh), [refresh]);
  useEffect(() => { const timer = setTimeout(() => setDebouncedQ(q), 250); return () => clearTimeout(timer); }, [q]);
  useEffect(() => {
    let active = true;
    setLoading(true);fail("");pick([]);
    setRows([]);
    api.leadPage({ ...filters,since:boundary(filters.since),until:boundary(filters.until,true),tag: f, q: debouncedQ, limit: pageSize, cursor: cursors[page - 1] })
      .then(result => {
        if (!active) return;
        setRows(result.items); setTotal(result.total); setCounts(result.counts);
        setNextCursor(result.nextCursor); setLoading(false);
      }).catch(error => { if (active) { fail(error.message); setNextCursor(null);setLoading(false); } });
    return () => { active = false; };
  }, [filters,f, debouncedQ, pageSize, page, cursors, refreshVersion]);
  useEffect(() => {
    if (api.mode !== 'real' || !['sales_executive','support'].includes(me?.user?.role)) return undefined;
    const timer = setInterval(refresh, 15000);
    return () => clearInterval(timer);
  }, [me?.user?.role, refresh]);
  useEffect(() => {
    if (canAssign) api.team().then(setTeam).catch(e => say?.(e.message));
  }, [canAssign, say]);
  const primaryFields = leadFields(me?.business).slice(0, 3);
  const extraFields = IMPORT_FIELDS.filter(([key]) =>
    !primaryFields.some(([existing, label]) => existing === key ||
      (key === 'looking_for' && label.toLowerCase() === 'looking for') ||
      (key === 'preferred_area' && label.toLowerCase() === 'preferred area')));
  const cols = [...primaryFields, ...extraFields];
  const availableColumns = [
    ['name', 'Name'], ['phone', 'Phone'], ['status', 'Status'], ['channel', 'Channel'],
    ...(canAssign ? [['assignee', 'Assigned to']] : []),
    ...cols.map(([key, label]) => [`field:${key}`, label]),
    ['summary', 'AI summary'], ['last', 'Last'],
  ];
  const visible = key => key === 'name' || (!hiddenColumns.includes(key) &&
    !extraFields.some(([extra]) => key === `field:${extra}` && !shownExtras.includes(extra)));
  const toggleColumn = key => {
    const extra = extraFields.find(([field]) => key === `field:${field}`)?.[0];
    if (extra) setShownExtras(current => current.includes(extra) ? current.filter(value => value !== extra) : [...current, extra]);
    else setHiddenColumns(current => current.includes(key) ? current.filter(value => value !== key) : [...current, key]);
  };
  const fieldValue = (row, key) =>
    (key === 'config' || key === 'need' ? row.lead?.looking_for :
      key === 'location' || key === 'city' ? row.lead?.preferred_area : '') || row.lead?.[key];
  const exportSelected=()=>{
    const header=['name','phone','status','channel',...cols.map(([key])=>key),'notes'];
    const records=rows.filter(r=>picked.includes(r.id)).map(r=>[r.name,r.phone,r.tag,r.channel,...cols.map(([key])=>r.lead[key]),r.lead.notes||r.summary]);
    const url=URL.createObjectURL(new Blob(['\ufeff'+[header,...records].map(row=>row.map(csvCell).join(',')).join('\r\n')],{type:'text/csv'}));
    Object.assign(document.createElement('a'),{href:url,download:'selected-leads.csv'}).click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  const pageRows = rows;
  const label = (k, l) => `${l}${counts[k] ? ' · ' + counts[k] : ''}`;
  const assign = async (row, assigned_to) => {
    try {
      await api.update(row.id, { assigned_to: assigned_to || null });
      setRows(current => current.map(item => item.id === row.id ? {
        ...item,
        assignedTo: assigned_to || null,
        assignedName: team.find(member => member.id === assigned_to)?.name || null,
      } : item));
    } catch (e) { say?.(e.message); }
  };

  return (
    <div className={`page leads-page density-${density}`}>
      <div className="pagehead"><h1>Leads</h1><div className="tools">
        <input className="input" list="lead-sources" aria-label="Lead source" placeholder="All sources" value={filters.channel} onChange={filter('channel')}/>
        <datalist id="lead-sources">{Object.keys(CHANNELS).map(k=><option key={k} value={k}/>)}</datalist>
        <label>From <input className="input" type="date" value={filters.since} onChange={filter('since')}/></label>
        <label>To <input className="input" type="date" value={filters.until} onChange={filter('until')}/></label>
        <select className="select" aria-label="Sort leads" value={filters.sort} onChange={filter('sort')}>
          <option value="priority">Priority</option><option value="recent">Recent activity</option><option value="oldest">Oldest activity</option></select>
      </div></div>
      <div className="leads-toolbar">
        <div className="seg" role="group" aria-label="Filter">
          {[['all', 'All'], ['hot', 'Hot'], ['warm', 'Warm'], ['new', 'New'], ['cold', 'Junk']].map(([k, l]) =>
            <button key={k} aria-pressed={f === k} onClick={() => { setF(k); resetPaging(); }}>{k === 'all' ? `${l} · ${counts.all}` : label(k, l)}</button>)}
        </div>
        <label className="search"><Icon name="search" /><span className="sr">Search</span>
          <input placeholder="Search name, number or details" maxLength={120} value={q} onChange={e => { setQ(e.target.value); resetPaging(); }} /></label>
        {canAssign && <div className="leads-actions">
          <button className="btn" onClick={() => setImportOpen(true)}><Icon name="upload" />Import CSV</button>
          <button className="btn" onClick={() => picked.length?exportSelected():api.exportCsv().catch(e => say?.(e.message))}><Icon name="download" />{picked.length?`Export selected (${picked.length})`:"Export CSV"}</button>
        </div>}
      </div>

      <div className="card tablewrap leads-table-wrap">
        <table className="leads-table">
          <colgroup>{canAssign&&<col style={{width:36}}/>}
            {visible('name') && <col className="leads-col-name" />}
            {visible('phone') && <col className="leads-col-phone" />}
            {visible('status') && <col className="leads-col-status" />}
            {visible('channel') && <col className="leads-col-channel" />}
            {canAssign && visible('assignee') && <col className="leads-col-assignee" />}
            {cols.filter(([key]) => visible(`field:${key}`)).map(([key, label]) => {
              const labelText = label.toLowerCase();
              const kind = key === 'budget' || labelText === 'budget'
                ? 'budget'
                : key === 'preferred_area' || key === 'location' || labelText.includes('preferred area')
                  ? 'preferred'
                  : key === 'looking_for' || key === 'config' || labelText.includes('looking for')
                    ? 'looking'
                    : 'field';
              return <col key={key} className={`leads-col-${kind}`} />;
            })}
            {visible('summary') && <col className="leads-col-summary" />}
            {visible('last') && <col className="leads-col-last" />}
          </colgroup>
          <thead><tr>{canAssign&&<th><input aria-label="Select page" type="checkbox" checked={!!rows.length&&picked.length===rows.length} onChange={e=>pick(e.target.checked?rows.map(r=>r.id):[])}/></th>}{availableColumns.filter(([key]) => visible(key)).map(([key, label]) => <th key={key}>{label}</th>)}</tr></thead>
          <tbody>
            {pageRows.map(r => (
              <tr key={r.id} onClick={() => go('inbox', r.id)}>
                {canAssign&&<td onClick={e=>e.stopPropagation()}><input type="checkbox" aria-label={'Select '+r.name} checked={picked.includes(r.id)} onChange={e=>pick(e.target.checked?[...picked,r.id]:picked.filter(id=>id!==r.id))}/></td>}
                {visible('name') && <td><div className="who"><button className="sort" title={r.name} onClick={e=>{e.stopPropagation();go("inbox",r.id)}}>{r.name}</button><CallButton conversationId={r.id} phone={r.phone} name={r.name} say={say} compact /></div></td>}
                {visible('phone') && <td className="mono" title={r.phone && r.phone !== '—' ? r.phone : ''}>{r.phone && r.phone !== '—' ? r.phone : <span className="muted">Not shared</span>}</td>}
                {visible('status') && <td><Tag tag={r.tag} /></td>}
                {visible('channel') && <td title={r.channel || 'Imported'}><ChannelChip type={r.channel} /></td>}
                {canAssign && visible('assignee') && <td onClick={e => e.stopPropagation()}>
                  <select className="select leads-assignee" aria-label={`Assign ${r.name}`} value={r.assignedTo || ''} onChange={e => assign(r, e.target.value)}>
                    <option value="">Unassigned</option>
                    {team.filter(member => member.account_status === 'active' || member.id === r.assignedTo).map(member => (
                      <option key={member.id} value={member.id}>{member.name}{member.account_status === 'inactive' ? ' (inactive)' : ''}</option>
                    ))}
                  </select>
                </td>}
                {cols.filter(([key]) => visible(`field:${key}`)).map(([k]) => <td className="lead-value" key={k} title={fieldValue(r, k) || ''}>{fieldValue(r, k) || <span className="muted">—</span>}</td>)}
                {visible('summary') && <td className="sum" title={r.summary || ''}><div className="summary-clamp">{r.summary || <span className="muted">—</span>}</div></td>}
                {visible('last') && <td className="time">{timeAgo(r.lastAt)}</td>}
              </tr>
            ))}
            {!loading && rows.length === 0 && <tr><td colSpan={availableColumns.filter(([key]) => visible(key)).length+Number(canAssign)} className="muted" style={{ textAlign: 'center', padding: 28 }}>{failure?<span role="alert">{failure} <button className="btn sm" onClick={refresh}>Retry</button></span>:'No leads match this filter'}</td></tr>}
            {loading && <tr><td colSpan={availableColumns.filter(([key]) => visible(key)).length+Number(canAssign)} className="muted" style={{ textAlign: 'center', padding: 28 }}>Loading leads…</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="leads-table-controls">
        <details className="leads-column-menu"><summary className="btn sm">Columns</summary><div className="leads-column-options">
          {availableColumns.map(([key, title]) => <label key={key}><input type="checkbox" checked={visible(key)} disabled={key === 'name'} onChange={() => toggleColumn(key)} />{title}</label>)}
        </div></details>
        <label>Density <select className="select" value={density} onChange={e => setDensity(e.target.value)}><option value="compact">Compact</option><option value="comfortable">Comfortable</option></select></label>
        <label>Rows <select className="select" value={pageSize} onChange={e => { setPageSize(Number(e.target.value)); resetPaging(); }}><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option></select></label>
        <span className="leads-page-count">{total ? `${(page - 1) * pageSize + 1}–${Math.min((page - 1) * pageSize + rows.length, total)} of ${total}` : '0 leads'}</span>
        <button className="btn sm" disabled={page === 1 || loading} onClick={() => setPage(page - 1)}>Previous</button>
        <button className="btn sm" disabled={!nextCursor || loading} onClick={() => { setCursors([...cursors.slice(0, page), nextCursor]); setPage(page + 1); }}>Next</button>
      </div>
      {importOpen && canAssign && <ImportLeadsModal me={me} onClose={() => setImportOpen(false)} onImported={refresh} />}
    </div>
  );
}
