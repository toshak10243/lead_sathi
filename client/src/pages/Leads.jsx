import React, { useEffect, useState } from 'react';
import { api } from '../api/index.js';
import { leadFields } from '../lib/fields.js';
import { Avatar, Tag, ChannelChip, Icon, timeAgo } from '../components/ui.jsx';

const ORDER = { hot: 0, new: 1, warm: 2, cold: 3 };

export default function Leads({ me, go, say }) {
  const cols = leadFields(me?.business).slice(0, 3);
  const [rows, setRows] = useState([]);
  const [f, setF] = useState('all');
  const [q, setQ] = useState('');
  useEffect(() => { const l = () => api.conversations('all').then(setRows); l(); return api.on('conversation', l); }, []);
  const counts = rows.reduce((a, r) => ({ ...a, [r.tag]: (a[r.tag] || 0) + 1 }), {});
  const shown = rows
    .filter(r => f === 'all' || r.tag === f)
    .filter(r => !q || `${r.name} ${r.phone} ${Object.values(r.lead || {}).join(' ')}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => ORDER[a.tag] - ORDER[b.tag] || new Date(b.lastAt) - new Date(a.lastAt));
  const label = (k, l) => `${l}${counts[k] ? ' · ' + counts[k] : ''}`;

  return (
    <div className="page">
      <div className="pagehead">
        <div style={{ flex: 1 }}>
          <h2>Every inquiry, sorted</h2>
          <p>The AI pulls the name, number and key details out of each chat and fills this table. Click a row to open the chat.</p>
        </div>
        <button className="btn" onClick={() => api.exportCsv().catch(e => say?.(e.message))}><Icon name="download" />Export CSV</button>
      </div>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="seg" role="group" aria-label="Filter">
          {[['all', 'All'], ['hot', 'Hot'], ['warm', 'Warm'], ['new', 'New'], ['cold', 'Junk']].map(([k, l]) =>
            <button key={k} aria-pressed={f === k} onClick={() => setF(k)}>{k === 'all' ? `${l} · ${rows.length}` : label(k, l)}</button>)}
        </div>
        <label className="search" style={{ flex: '1 1 220px', maxWidth: 340 }}><Icon name="search" /><span className="sr">Search</span>
          <input placeholder="Search name, number or details" value={q} onChange={e => setQ(e.target.value)} /></label>
      </div>

      <div className="card tablewrap">
        <table>
          <thead><tr><th>Name</th><th>Phone</th><th>Status</th><th>Channel</th>{cols.map(([k, l]) => <th key={k}>{l}</th>)}<th>AI summary</th><th>Last</th></tr></thead>
          <tbody>
            {shown.map(r => (
              <tr key={r.id} onClick={() => go('inbox', r.id)}>
                <td><div className="who"><Avatar name={r.name} channel={r.channel} /><b>{r.name}</b></div></td>
                <td className="mono" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{r.phone && r.phone !== '—' ? r.phone : <span className="muted">Not shared</span>}</td>
                <td><Tag tag={r.tag} /></td>
                <td><ChannelChip type={r.channel} /></td>
                {cols.map(([k]) => <td key={k} style={{ whiteSpace: 'nowrap' }}>{r.lead?.[k] || <span className="muted">—</span>}</td>)}
                <td className="sum">{r.summary || <span className="muted">—</span>}</td>
                <td className="time">{timeAgo(r.lastAt)}</td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={9} className="muted" style={{ textAlign: 'center', padding: 28 }}>No leads match this filter</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
