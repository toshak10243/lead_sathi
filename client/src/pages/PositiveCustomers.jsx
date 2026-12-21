import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/index.js';
import { Loading, Icon, timeAgo } from '../components/ui.jsx';
import { CallButton } from '../components/CallControls.jsx';

const STATUSES = [
  ['all', 'All'],
  ['new', 'New'],
  ['done', 'Done'],
  ['booked', 'Booked'],
  ['not_interested', 'Not interested'],
];

const STATUS_LABELS = { new: 'New', done: 'Done', booked: 'Booked', not_interested: 'Not interested' };

export default function PositiveCustomers({ me, go, say }) {
  const [items, setItems] = useState([]);
  const [team, setTeam] = useState([]);
  const [theme, setTheme] = useState('all');
  const [status, setStatus] = useState('all');
  const [scoreFilter, setScoreFilter] = useState('all');
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const [cursors, setCursors] = useState([null]);
  const [nextCursor, setNextCursor] = useState(null);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({ all: 0, new: 0, positive: 0, themes: {} });
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [busyId, setBusyId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const themes = me?.business?.settings?.positive_customers?.themes.filter(item => item.enabled) || [];
  const threshold = me?.business?.settings?.positive_customers?.positive_score_threshold ?? 50;

  const resetPaging = useCallback(() => { setPage(1); setCursors([null]); }, []);
  const refresh = useCallback(() => { resetPaging(); setRefreshVersion(version => version + 1); }, [resetPaging]);
  useEffect(() => { const timer = setTimeout(() => setDebouncedQ(q), 250); return () => clearTimeout(timer); }, [q]);
  useEffect(() => {
    let active = true;
    setLoading(true); setItems([]);
    api.positiveCustomerPage({ theme, status, score: scoreFilter, q: debouncedQ, limit: pageSize, cursor: cursors[page - 1] })
      .then(result => {
        if (!active) return;
        setItems(result.items); setTotal(result.total); setCounts(result.counts);
        setNextCursor(result.nextCursor); setError(''); setLoading(false);
      }).catch(error => { if (active) { setError(error.message); setLoading(false); } });
    return () => { active = false; };
  }, [theme, status, scoreFilter, debouncedQ, pageSize, page, cursors, refreshVersion]);

  useEffect(() => {
    api.team().then(setTeam).catch(e => setError(e.message));
    return api.on('positive-customer', refresh);
  }, [refresh]);

  const visible = items;
  const newCount = counts.new;
  const positiveCount = counts.positive;
  const update = async (item, changes) => {
    setBusyId(item.id);
    try {
      await api.updatePositiveCustomer(item.id, changes);
      refresh();
      if (changes.theme_id) say('Customer moved to the selected theme');
    } catch (e) {
      say(e.message);
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="page positive-page"><div className="pagehead"><h1>{me.business.settings?.positive_customers?.label||"Positive Customers"}</h1><span className="muted">{total} matching signals</span></div>
      <div className="positive-toolbar">
        <div className="positive-themes" role="tablist" aria-label="Intent themes">
          <button className="btn" aria-pressed={theme === 'all'} onClick={() => { setTheme('all'); resetPaging(); }}>All <span>{counts.all}</span></button>
          {themes.map(item => (
            <button key={item.id} className="btn" aria-pressed={theme === item.id} onClick={() => { setTheme(item.id); resetPaging(); }}>
              {item.name} <span>{counts.themes[item.id] || 0}</span>
            </button>
          ))}
        </div>
        <div className="positive-status-filter" role="group" aria-label="Filter by status">
          {STATUSES.map(([key, label]) => <button key={key} aria-pressed={status === key} onClick={() => { setStatus(key); resetPaging(); }}>{label}</button>)}
        </div>
        <div className="positive-status-filter" role="group" aria-label="Filter by score">
          <button aria-pressed={scoreFilter === 'all'} onClick={() => { setScoreFilter('all'); resetPaging(); }}>All signals</button>
          <button aria-pressed={scoreFilter === 'positive'} onClick={() => { setScoreFilter('positive'); resetPaging(); }}>Positive only</button>
        </div>
        <label className="search"><Icon name="search" /><span className="sr">Search customers</span><input value={q} maxLength={120} placeholder="Search name, phone or message" onChange={event => { setQ(event.target.value); resetPaging(); }} /></label>
      </div>

      <div className="positive-summary">
        <span><b>{total}</b> {total === 1 ? 'customer' : 'customers'}</span>
        <span className="muted">{newCount} new · {positiveCount} positive · score threshold {threshold}</span>
      </div>

      {error && <div className="note error">{error}</div>}
      {loading ? <div className="card positive-empty"><Loading/></div> :
        visible.length === 0 ? <div className="card positive-empty">
          <span className="positive-empty-icon"><Icon name="spark" /></span>
          <h2>No matching customers yet</h2>
          <p className="muted">When the AI detects a configured intent in an incoming customer message, it will appear here with the reason and message that triggered it.</p>
        </div> :
          <div className="positive-list">
            {visible.map(item => (
              <article className="card positive-card" key={item.id}>
                <div className="positive-card-head">
                  <div className="positive-customer">
                    <div className="av">{(item.name || item.phone || 'C').slice(0, 1).toUpperCase()}</div>
                    <div className="positive-customer-meta">
                      <b>{item.name || item.phone || 'Customer'}</b>
                      <span>{item.phone || 'Phone not available'} · {item.channel}</span>
                    </div>
                  </div>
                  <span className={`positive-status ${item.status}`}>{STATUS_LABELS[item.status] || item.status}</span>
                </div>

                <div className="positive-card-content">
                  <div className="positive-intent-row">
                    <span className="intent-chip">{item.theme_name}</span>
                    <span className="positive-score">{item.total_score} pts {item.total_score >= threshold ? '· Positive' : '· Building score'}</span>
                    <span className="muted">AI confidence {item.confidence}%</span>
                    <span className="muted" title={new Date(item.detected_at).toLocaleString()}>{timeAgo(item.detected_at)}</span>
                  </div>
                  <p className="positive-reason">{item.reason}</p>
                  {item.summary&&<details><summary>AI summary</summary>{item.summary}</details>}
                  <div className="muted">{item.last_message_at&&'Last contact · '+timeAgo(item.last_message_at)} {item.followup_due_at&&' · Follow-up '+new Date(item.followup_due_at).toLocaleString()}</div>
                  <blockquote className="positive-trigger">“{item.trigger_message}”</blockquote>
                  <div className="positive-controls">
                    <label className="positive-select">
                      <span>Theme</span>
                      <select className="select" value={item.theme_id} disabled={busyId === item.id} onChange={e => update(item, { theme_id: e.target.value })}>
                        {themes.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
                      </select>
                    </label>
                    <label className="positive-select">
                      <span>Assigned to</span>
                      <select className="select" value={item.assigned_to || ''} disabled={busyId === item.id} onChange={e => update(item, { assigned_to: e.target.value || null })}>
                        <option value="">Unassigned</option>
                        {team.filter(member => member.account_status === 'active').map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
                      </select>
                    </label>
                    <div className="positive-actions">
                      <button className="btn" onClick={() => go('inbox', item.conversation_id)}><Icon name="inbox" />Open chat</button>
                      <CallButton conversationId={item.conversation_id} phone={item.phone} name={item.name} say={say} />
                      {item.status !== 'done' && <button className="btn" disabled={busyId === item.id} onClick={() => update(item, { status: 'done' })}>Done</button>}
                      {item.status !== 'booked' && <button className="btn" disabled={busyId === item.id} onClick={() => update(item, { status: 'booked' })}>Booked</button>}
                      {item.status !== 'not_interested' && <button className="btn" disabled={busyId === item.id} onClick={() => update(item, { status: 'not_interested' })}>Not interested</button>}
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>}
      <div className="leads-table-controls">
        <label>Rows <select className="select" value={pageSize} onChange={event => { setPageSize(Number(event.target.value)); resetPaging(); }}><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option></select></label>
        <span className="leads-page-count">{total ? `${(page - 1) * pageSize + 1}–${Math.min((page - 1) * pageSize + items.length, total)} of ${total}` : '0 customers'}</span>
        <button className="btn sm" disabled={page === 1 || loading} onClick={() => setPage(page - 1)}>Previous</button>
        <button className="btn sm" disabled={!nextCursor || loading} onClick={() => { setCursors([...cursors.slice(0, page), nextCursor]); setPage(page + 1); }}>Next</button>
      </div>
    </div>
  );
}
