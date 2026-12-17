import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/index.js';
import { Icon, timeAgo } from '../components/ui.jsx';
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
  const [busyId, setBusyId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const themes = me?.business?.settings?.positive_customers?.themes.filter(item => item.enabled) || [];
  const threshold = me?.business?.settings?.positive_customers?.positive_score_threshold ?? 50;

  const refresh = useCallback(async () => {
    try {
      const rows = await api.positiveCustomers();
      setItems(rows);
      setError('');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    api.team().then(setTeam).catch(e => setError(e.message));
    return api.on('positive-customer', refresh);
  }, [refresh]);

  const visible = useMemo(() => items.filter(item =>
    (theme === 'all' || item.theme_id === theme) && (status === 'all' || item.status === status) &&
    (scoreFilter === 'all' || item.total_score >= threshold)
  ), [items, theme, status, scoreFilter, threshold]);
  const newCount = items.filter(item => item.status === 'new').length;
  const positiveCount = items.filter(item => item.total_score >= threshold).length;
  const update = async (item, changes) => {
    setBusyId(item.id);
    try {
      await api.updatePositiveCustomer(item.id, changes);
      await refresh();
      if (changes.theme_id) say('Customer moved to the selected theme');
    } catch (e) {
      say(e.message);
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="page positive-page">
      <div className="positive-toolbar">
        <div className="positive-themes" role="tablist" aria-label="Intent themes">
          <button className="btn" aria-pressed={theme === 'all'} onClick={() => setTheme('all')}>All <span>{items.length}</span></button>
          {themes.map(item => (
            <button key={item.id} className="btn" aria-pressed={theme === item.id} onClick={() => setTheme(item.id)}>
              {item.name} <span>{items.filter(signal => signal.theme_id === item.id).length}</span>
            </button>
          ))}
        </div>
        <div className="positive-status-filter" role="group" aria-label="Filter by status">
          {STATUSES.map(([key, label]) => <button key={key} aria-pressed={status === key} onClick={() => setStatus(key)}>{label}</button>)}
        </div>
        <div className="positive-status-filter" role="group" aria-label="Filter by score">
          <button aria-pressed={scoreFilter === 'all'} onClick={() => setScoreFilter('all')}>All signals</button>
          <button aria-pressed={scoreFilter === 'positive'} onClick={() => setScoreFilter('positive')}>Positive only</button>
        </div>
      </div>

      <div className="positive-summary">
        <span><b>{visible.length}</b> {visible.length === 1 ? 'customer' : 'customers'}</span>
        <span className="muted">{newCount} new · {positiveCount} positive · score threshold {threshold}</span>
      </div>

      {error && <div className="note error">{error}</div>}
      {loading ? <div className="card positive-empty"><p className="muted">Loading positive customers…</p></div> :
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
    </div>
  );
}
