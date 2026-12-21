import React, { useEffect, useMemo, useRef, useState } from 'react';
import { presetKey } from '../lib/fields.js';
import { api } from '../api/index.js';
import { Icon, ScoreRing } from '../components/ui.jsx';
import { normalizeKb, compileKb, kbScore } from '../lib/knowledge.js';
import MediaCatalog from '../components/MediaCatalog.jsx';

const TRY = ['5kW ka kitna?', 'Battery backup milega?', 'Sikar me service hai?', 'Kitne din me lag jayega?'];
const SUGGESTED_Q = ['Is there a government subsidy?', 'Is EMI available?', 'What is the warranty?', 'How long does installation take?', 'Do you serve my city?', 'Which brand of panels?', 'Is maintenance included?', 'What documents are needed?'];

export default function Knowledge({ say, me }) {
  const [failure,fail]=useState('');
  const [kb, setKb] = useState(null);
  const [savedText, setSavedText] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const [activeTab, setActiveTab] = useState('knowledge');
  const load=()=>api.knowledge().then(r => { const k = normalizeKb(r.structured, r.content); setKb(k); setSavedText(JSON.stringify(k));fail(""); }).catch(e=>fail(e.message));
  useEffect(()=>{load()},[]);
  const compiled = useMemo(() => (kb ? compileKb(kb) : ''), [kb]);
  if (failure) return <div className="page" role="alert">{failure}<button className="btn" onClick={load}>Retry</button></div>;
  if (!kb) return <div className="page"><p className="muted">Loading…</p></div>;

  const dirty = JSON.stringify(kb) !== savedText;
  const score = kbScore(kb);
  const set = (path, value) => setKb(k => { const n = structuredClone(k); let o = n; const p = path.split('.'); p.slice(0, -1).forEach(x => (o = o[x])); o[p.at(-1)] = value; return n; });
  const save = async () => { setBusy(true); try { await api.saveKnowledge(compiled, kb); setSavedText(JSON.stringify(kb)); say('Saved. The AI will use the new information from the next message.'); } catch (e) { say(e.message); } setBusy(false); };

  const checklist = [
    ['Business profile', !!kb.about.name && !!kb.about.description],
    ['Service area', !!kb.about.area],
    ['At least 2 products with prices', kb.products.filter(p => p.name && p.price).length >= 2],
    ['At least 3 FAQs', kb.faqs.filter(f => f.q && f.a).length >= 3],
    ['A current offer', kb.offers.length > 0],
    ['Things the AI must never say', !!kb.never],
  ];

  return (
    <div className="page">
      <div className="pagehead">
        <div style={{ flex: 1 }}>
          <h2>{activeTab === 'knowledge' ? 'AI Knowledge' : 'Media & Catalog'}</h2>
          <p>{activeTab === 'knowledge'
            ? 'Fill in what customers usually ask about. The AI answers only from this, and alerts you when a question isn’t covered.'
            : 'Manage products, prices, stock, photos, videos, and catalogs the AI can share.'}</p>
        </div>
        {activeTab === 'knowledge' && <button className="btn sun" disabled={!dirty || busy} onClick={save}>{busy ? 'Saving…' : dirty ? 'Save changes' : 'Saved'}</button>}
      </div>

      <div className="knowledge-tabs" role="tablist" aria-label="AI Knowledge sections">
        <button role="tab" aria-selected={activeTab === 'knowledge'} onClick={() => setActiveTab('knowledge')}>Business knowledge</button>
        <button role="tab" aria-selected={activeTab === 'media'} onClick={() => setActiveTab('media')}>Media & Catalog</button>
      </div>

      {activeTab === 'knowledge' ? <section className="kb">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
          <Section icon="home" title="Business profile" hint="Who you are and where you work">
            <div className="kgrid">
              <Field id="k-name" label="Business name" value={kb.about.name} onChange={v => set('about.name', v)} />
              <Field id="k-contact" label="Contact person" value={kb.about.contact} onChange={v => set('about.contact', v)} placeholder="Owner: Vikram ji" />
            </div>
            <Field id="k-desc" label="What you do, in one line" value={kb.about.description} onChange={v => set('about.description', v)} placeholder="Rooftop solar for homes and businesses" />
            <div className="kgrid">
              <Field id="k-area" label="Service area" value={kb.about.area} onChange={v => set('about.area', v)} placeholder="Jaipur and 100 km around" />
              <Field id="k-hours" label="Working hours" value={kb.about.hours} onChange={v => set('about.hours', v)} placeholder="Mon–Sat, 10am–7pm" />
            </div>
          </Section>

          <Section icon="card" title="Products & prices" hint="The AI quotes only these prices">
            <Rows rows={kb.products} onChange={v => set('products', v)} empty={{ name: '', price: '', note: '' }} addLabel="Add product"
              cols={[['name', 'Product / package', '3 kW on-grid', 2], ['price', 'Price', '₹1,85,000', 1], ['note', 'Note', 'for bill ₹2,000–3,500', 2]]} />
          </Section>

          <Section icon="spark" title="Offers" hint="Discounts, free survey, festival deals">
            <Rows rows={kb.offers} onChange={v => set('offers', v)} empty={{ title: '', detail: '', valid: '' }} addLabel="Add offer"
              cols={[['title', 'Offer', 'Diwali offer', 2], ['detail', 'Details', '₹5,000 off on 5 kW', 2], ['valid', 'Valid till', '31 Oct', 1]]} />
          </Section>

          <Section icon="inbox" title="Frequently asked questions" hint={`${kb.faqs.filter(f => f.q && f.a).length} answered`}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {kb.faqs.map((f, i) => (
                <div key={i} className="faq">
                  <div className="faq-q">
                    <label className="sr" htmlFor={`fq${i}`}>Question</label>
                    <input id={`fq${i}`} className="input" placeholder="Question" value={f.q} onChange={e => set('faqs', kb.faqs.map((x, j) => j === i ? { ...x, q: e.target.value } : x))} />
                    <button className="iconbtn" aria-label="Remove question" onClick={() => set('faqs', kb.faqs.filter((_, j) => j !== i))}><Icon name="trash" /></button>
                  </div>
                  <label className="sr" htmlFor={`fa${i}`}>Answer</label>
                  <textarea id={`fa${i}`} className="textarea" rows={2} placeholder="Answer the way you would on the phone" value={f.a} onChange={e => set('faqs', kb.faqs.map((x, j) => j === i ? { ...x, a: e.target.value } : x))} />
                </div>
              ))}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <button className="btn sm" onClick={() => set('faqs', [...kb.faqs, { q: '', a: '' }])}><Icon name="plus" />Add question</button>
                {SUGGESTED_Q.filter(q => !kb.faqs.some(f => f.q === q)).slice(0, 4).map(q => (
                  <button key={q} className="chipbtn" onClick={() => set('faqs', [...kb.faqs, { q, a: '' }])}>+ {q}</button>
                ))}
              </div>
            </div>
          </Section>

          <Section icon="shield" title="Rules for the AI" hint="How it should talk, and what it must not do">
            <Field id="k-greet" label="How to start a new chat" textarea value={kb.greeting} onChange={v => set('greeting', v)} placeholder='Greet with "Namaste", thank them, then ask their monthly bill.' />
            <Field id="k-never" label="Never say or promise" textarea value={kb.never} onChange={v => set('never', v)} placeholder="No discounts outside the list. No subsidy dates." />
          </Section>

          <Section icon="brain" title="Anything else" hint="Free text: policies, process, team names">
            <Field id="k-notes" label="Other notes" textarea rows={5} value={kb.notes} onChange={v => set('notes', v)} />
          </Section>
        </div>

        <aside className="kside">
          <div className="card">
            <div className="card-b" style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
              <ScoreRing value={score} />
              <div><b style={{ display: 'block' }}>Knowledge score</b><span className="muted" style={{ fontSize: 13 }}>More detail means fewer “team will confirm” replies.</span></div>
            </div>
            <ul className="list-check" style={{ padding: '0 18px 18px' }}>
              {checklist.map(([t, ok]) => <li key={t} style={{ color: ok ? 'var(--ink)' : 'var(--ink-3)' }}><Icon name={ok ? 'checkCircle' : 'clock'} style={{ color: ok ? 'var(--ok)' : 'var(--ink-3)' }} />{t}</li>)}
            </ul>
          </div>
          <Tester dirty={dirty} industry={me?.business?.industry} />
          <div className="card">
            <button className="card-h btn ghost" style={{ width: '100%', justifyContent: 'space-between', padding: '14px 18px' }} onClick={() => setPreview(p => !p)} aria-expanded={preview}>
              <span style={{ fontWeight: 650 }}>What the AI reads</span><span className="muted">{preview ? 'Hide' : 'Show'}</span>
            </button>
            {preview && <pre className="kbpre">{compiled || '(empty)'}</pre>}
          </div>
        </aside>
      </section> : <MediaCatalog me={me} say={say} />}
    </div>
  );
}

function Section({ icon, title, hint, children }) {
  return (
    <div className="card">
      <div className="card-h"><span className="secicon"><Icon name={icon} /></span><h3>{title}</h3><span className="muted" style={{ fontSize: 13, marginLeft: 'auto' }}>{hint}</span></div>
      <div className="card-b" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>{children}</div>
    </div>
  );
}

function Field({ id, label, value, onChange, placeholder, textarea, rows = 3 }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {textarea
        ? <textarea id={id} className="textarea" rows={rows} value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)} />
        : <input id={id} className="input" value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)} />}
    </div>
  );
}

function Rows({ rows, onChange, cols, empty, addLabel }) {
  const tpl = cols.map(c => `${c[3]}fr`).join(' ') + ' 38px';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {rows.length > 0 && <div className="rowhead" style={{ gridTemplateColumns: tpl }}>{cols.map(c => <span key={c[0]}>{c[1]}</span>)}<span /></div>}
      {rows.map((r, i) => (
        <div key={i} className="editrow" style={{ gridTemplateColumns: tpl }}>
          {cols.map(([k, l, ph]) => (
            <input key={k} aria-label={l} className="input" placeholder={ph} value={r[k] || ''} onChange={e => onChange(rows.map((x, j) => j === i ? { ...x, [k]: e.target.value } : x))} />
          ))}
          <button className="iconbtn" aria-label="Remove row" onClick={() => onChange(rows.filter((_, j) => j !== i))}><Icon name="trash" /></button>
        </div>
      ))}
      <div><button className="btn sm" onClick={() => onChange([...rows, { ...empty }])}><Icon name="plus" />{addLabel}</button></div>
    </div>
  );
}

function Tester({ dirty, industry }) {
  const prompts = presetKey(industry) === 'real_estate' ? ['Kaunse projects hain?', '3 BHK ka price kya hai?', 'Site visit karni hai', 'Possession kab hai?'] : presetKey(industry) === 'solar' ? TRY : ['Aap kya services dete hain?', 'Price kya hai?', 'Team se baat karni hai'];
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef(null);
  useEffect(() => { box.current && (box.current.scrollTop = box.current.scrollHeight); }, [msgs, busy]);
  const send = async (t = text) => {
    t = t.trim(); if (!t || busy) return;
    setMsgs(m => [...m, { id: 'u' + Date.now(), sender: 'customer', body: t }]); setText(''); setBusy(true);
    try {
      const r = await api.testChat(t, msgs);
      setMsgs(m => [...m, { id: 'a' + Date.now(), sender: 'ai', body: r?.reply || '(The AI is paused for this chat)' }]);
    } catch (e) { setMsgs(m => [...m, { id: 'e' + Date.now(), sender: 'system', body: e.message }]); }
    setBusy(false);
  };
  return (
    <div className="card tester" style={{ height: 440 }}>
      <div className="card-h"><h3>Test your agent</h3><span className="muted" style={{ fontSize: 13 }}>{dirty ? 'Save first to test new info' : 'Ask like a customer'}</span></div>
      <div className="msgs" ref={box} style={{ marginTop: 12 }}>
        {msgs.length === 0 && <div className="sysmsg">Ask anything a customer would</div>}
        {msgs.map(m => m.sender === 'system' ? <div key={m.id} className="sysmsg">{m.body}</div> :
          <div key={m.id} className={'bub ' + m.sender}><span className="by">{m.sender === 'ai' ? <><Icon name="spark" />AI Agent</> : 'Customer'}</span>{m.body}</div>)}
        {busy && <div className="typing">AI is typing <i /><i /><i /></div>}
      </div>
      <div className="composer">
        <div className="quick">{prompts.map(t => <button key={t} onClick={() => send(t)} disabled={busy}>{t}</button>)}</div>
        <form className="sendrow" onSubmit={e => { e.preventDefault(); send(); }}>
          <label className="sr" htmlFor="tst">Test message</label>
          <input id="tst" className="input" value={text} onChange={e => setText(e.target.value)} placeholder="Type a test message…" />
          <button className="btn sun" aria-label="Send" disabled={busy || !text.trim()}><Icon name="send" /></button>
        </form>
      </div>
    </div>
  );
}
