import React, { useEffect, useState } from 'react';
import { api } from '../api/index.js';
import { Icon, Avatar, Tag, CHANNELS, timeAgo } from '../components/ui.jsx';

const CH_ORDER = ['whatsapp', 'instagram', 'messenger', 'leadform', 'website'];
const dayLabel = d => new Date(d).toLocaleDateString('en-IN', { weekday: 'short' });
const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

export default function Home({ me, go }) {
  const [s, setS] = useState(null);
  const [hot, setHot] = useState([]);
  const [due, setDue] = useState([]);
  const [report, setReport] = useState({ days:90, rows:[] });
  const [reportDays, setReportDays] = useState(90);
  const load = () => { api.stats().then(setS); api.conversations('hot').then(setHot);
    api.dueFollowups().then(setDue); api.conversionReport(reportDays).then(setReport); };
  useEffect(() => { load(); const off=api.on('conversation',load); const timer=setInterval(load,60000);
    return () => { off(); clearInterval(timer); }; }, [reportDays]);

  if (!s) return <div className="page"><p className="muted">Loading…</p></div>;
  const totals = s.byDay.map(d => CH_ORDER.reduce((a, k) => a + (d[k] || 0), 0));
  const first = (me?.business?.owner_name || 'Owner').split(' ')[0];

  return (
    <div className="page">
      <section className="hello">
        <Rays />
        <div className="eyebrow">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        <h2>{greet()}, {first}. You received <em>{s.today} inquiries</em> today</h2>
        <p>{s.hot} hot leads are waiting for your call. Average AI reply time is {s.avgReplySecs ?? '—'} seconds.</p>
        <div className="row">
          <button className="btn sun" onClick={() => go('inbox')}><Icon name="inbox" />Open Inbox</button>
          {api.mode === 'demo' && <button className="btn" onClick={async () => { const id = await api.newAdLead(); go('inbox', id); }}><Icon name="megaphone" />Simulate a new ad lead</button>}
        </div>
      </section>

      {api.mode === 'real' && me?.setup && <section className="card">
        <div className="card-h"><h3>Business setup</h3><span className="muted">{Object.values(me.setup).filter(Boolean).length} of 4 ready</span></div>
        <div className="card-b row">{[['knowledge','Add business knowledge','knowledge'],['ai','Configure AI provider','settings'],['channel','Connect a customer channel','channels'],['crm','Save CRM webhook','settings']].map(([key,label,page]) =>
          <button key={key} className="btn" onClick={() => go(page)}>{me.setup[key] ? '? ' : '? '}{label}</button>)}</div>
        <p className="muted" style={{padding:'0 18px 16px'}}>Configured does not mean tested. Verify a real inquiry and check CRM delivery history before going live.</p>
      </section>}
      <section className="kpis">
        <Kpi label="Inquiries today" value={s.today} spark={totals}  />
        <Kpi label="Hot leads" value={s.hot} spark={[3, 4, 3, 6, 5, 7, s.hot]} color="var(--hot)" />
        <Kpi label="Handled by AI" value={s.aiHandledPct + '%'} spark={[88, 90, 86, 92, 91, 93, s.aiHandledPct]} />
        <Kpi label="Avg. reply time" value={(s.avgReplySecs ?? '—') + ' sec'} spark={[12, 9, 10, 8, 7, 8, s.avgReplySecs || 7]} delta="40× faster than the team" />
      </section>

      <section className="grid2">
        <div className="card chart">
          <div className="card-h"><h3>Inquiries, last 7 days</h3><span className="muted">by channel</span></div>
          <div className="card-b">
            <StackedBars data={s.byDay} />
            <div className="legend">{CH_ORDER.map(k => <span key={k} className="chip"><i style={{ background: CHANNELS[k].color }} />{CHANNELS[k].label}</span>)}</div>
          </div>
        </div>
        <div className="card">
          <div className="card-h"><h3>From ad to deal</h3><span className="muted">all time</span></div>
          <div className="card-b funnel">
            {[['Inquiries', s.funnel.inquiries], ['Qualified (hot + warm)', s.funnel.qualified], ['Hot leads', s.funnel.hot], ['Visit requests', s.funnel.visits]].map(([l, v]) => (
              <div className="fstep" key={l}><span>{l}</span><b className="num">{v}</b><div className="fbar"><i style={{ width: `${Math.max(4, (v / s.funnel.inquiries) * 100)}%` }} /></div></div>
            ))}
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-h"><h3>Overdue follow-ups</h3><span className="muted">{due.length} waiting</span></div>
        <div className="hotlist" style={{ marginTop: 10 }}>
          {!due.length && <p className="muted" style={{ padding:'0 18px 16px' }}>No overdue follow-ups.</p>}
          {due.slice(0,10).map(item => <button className="hotrow" key={item.id} onClick={() => go('inbox',item.id)}>
            <Avatar name={item.name || item.phone || 'Customer'} channel={item.channel_type} />
            <div style={{minWidth:0}}><b>{item.name || item.phone || 'Customer'}</b><div className="s">{item.followup_note || `Owner: ${item.owner_name}`}</div></div>
            <span className="time">Due {new Date(item.followup_due_at).toLocaleString('en-IN',{dateStyle:'short',timeStyle:'short'})}</span>
          </button>)}
        </div>
      </section>

      <section className="card">
        <div className="card-h"><h3>Conversions by channel and campaign</h3>
          <label className="muted">Period <select className="select" value={reportDays} onChange={e => setReportDays(Number(e.target.value))}>
            <option value={30}>30 days</option><option value={90}>90 days</option><option value={365}>365 days</option>
          </select></label></div>
        <p className="muted" style={{padding:'0 18px'}}>Conversion means a CRM stage of booked or converted, or a Positive Customer marked booked. Groups use the lead's first recorded campaign.</p>
        <div className="tablewrap"><table><thead><tr><th>Channel</th><th>Campaign</th><th>Inquiries</th><th>Converted</th><th>Rate</th></tr></thead>
          <tbody>{report.rows.map((row,index) => <tr key={`${row.channel_type}-${row.campaign}-${index}`}>
            <td>{CHANNELS[row.channel_type]?.label || row.channel_type}</td><td>{row.campaign}</td><td>{row.inquiries}</td><td>{row.converted}</td>
            <td>{row.inquiries ? Math.round(100*row.converted/row.inquiries) : 0}%</td></tr>)}
          {!report.rows.length && <tr><td colSpan={5} className="muted">No inquiries in this period.</td></tr>}</tbody></table></div>
      </section>

      <section className="card">
        <div className="card-h"><h3>Call these now</h3><span className="muted">marked hot by the AI</span></div>
        <div className="hotlist" style={{ marginTop: 10 }}>
          {hot.length === 0 && <p className="muted" style={{ padding: '0 18px 16px' }}>No hot leads right now.</p>}
          {hot.map(c => (
            <button key={c.id} className="hotrow" onClick={() => go('inbox', c.id)}>
              <Avatar name={c.name} channel={c.channel} />
              <div style={{ minWidth: 0 }}><b>{c.name} <span className="phone">{c.phone}</span></b><div className="s">{c.summary}</div></div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><Tag tag={c.tag} /><span className="time">{timeAgo(c.lastAt)}</span></div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

function Kpi({ label, value, spark, color = 'var(--sun)', delta }) {
  const max = Math.max(...spark, 1), min = Math.min(...spark);
  const pts = spark.map((v, i) => [(i / (spark.length - 1)) * 100, 30 - ((v - min) / (max - min || 1)) * 26]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const last = pts.at(-1);
  return (
    <div className="card kpi">
      <span className="eyebrow">{label}</span>
      <b className="num">{value}</b>
      {delta && <span className="delta">{delta}</span>}
      <svg className="spark" viewBox="0 0 100 34" preserveAspectRatio="none" aria-hidden="true">
        <path d={d + ' L100 34 L0 34 Z'} fill={color} opacity=".1" />
        <path d={d} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
        <circle cx={last[0]} cy={last[1]} r="2.6" fill={color} vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
}

function StackedBars({ data }) {
  const W = 560, H = 220, padL = 34, padB = 26, padT = 14;
  const totals = data.map(d => CH_ORDER.reduce((a, k) => a + (d[k] || 0), 0));
  const max = Math.max(10, Math.ceil(Math.max(...totals) / 10) * 10);
  const bw = (W - padL) / data.length;
  const y = v => padT + (H - padT - padB) * (1 - v / max);
  const ticks = [0, max / 2, max];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Inquiries per day by channel">
      {ticks.map(t => <g key={t}><line x1={padL} x2={W} y1={y(t)} y2={y(t)} stroke="var(--line)" /><text x={padL - 6} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
      {data.map((d, i) => {
        let acc = 0; const x = padL + i * bw + bw * 0.22, w = bw * 0.56;
        return (
          <g key={d.day}>
            {CH_ORDER.map(k => {
              const v = d[k] || 0; if (!v) return null;
              const top = y(acc + v), h = y(acc) - top; acc += v;
              return <rect key={k} x={x} y={top} width={w} height={Math.max(0, h - 1.5)} rx="3" fill={CHANNELS[k].color}><title>{`${CHANNELS[k].label}: ${v}`}</title></rect>;
            })}
            <text x={x + w / 2} y={H - 8} textAnchor="middle">{i === data.length - 1 ? 'Today' : dayLabel(d.day)}</text>
            <text x={x + w / 2} y={y(totals[i]) - 5} textAnchor="middle" style={{ fill: 'var(--ink-2)' }}>{totals[i]}</text>
          </g>
        );
      })}
    </svg>
  );
}

function Rays() {
  return (
    <svg className="rays" viewBox="0 0 100 100" aria-hidden="true">
      {Array.from({ length: 18 }, (_, i) => <line key={i} x1="50" y1="50" x2={50 + 50 * Math.cos((i / 18) * 2 * Math.PI)} y2={50 + 50 * Math.sin((i / 18) * 2 * Math.PI)} stroke="#FFB020" strokeWidth=".6" />)}
    </svg>
  );
}
