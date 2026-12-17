// The owner fills sections; the AI reads one plain-text document compiled from them.
export const EMPTY_KB = {
  about: { name: '', description: '', area: '', hours: '', contact: '' },
  products: [],      // { name, price, note }
  faqs: [],          // { q, a }
  offers: [],        // { title, detail, valid }
  greeting: '',
  never: '',         // things the AI must never say or promise
  notes: '',
};

export function normalizeKb(s, fallbackText = '') {
  const kb = { ...EMPTY_KB, ...(s || {}) };
  kb.about = { ...EMPTY_KB.about, ...(kb.about || {}) };
  for (const k of ['products', 'faqs', 'offers']) kb[k] = Array.isArray(kb[k]) ? kb[k] : [];
  const empty = !kb.about.name && !kb.products.length && !kb.faqs.length && !kb.notes;
  if (empty && fallbackText) kb.notes = fallbackText; // older plain-text knowledge
  return kb;
}

export function compileKb(kb) {
  const L = [];
  const a = kb.about;
  if (a.name || a.description) L.push(`BUSINESS: ${[a.name, a.description].filter(Boolean).join(' — ')}`);
  if (a.area) L.push(`SERVICE AREA: ${a.area}`);
  if (a.hours) L.push(`HOURS: ${a.hours}`);
  if (a.contact) L.push(`CONTACT: ${a.contact}`);
  const products = kb.products.filter(p => p.name);
  if (products.length) {
    L.push('', 'PRODUCTS & PRICES (quote only these):');
    for (const p of products) L.push(`- ${p.name}${p.price ? `: ${p.price}` : ''}${p.note ? ` (${p.note})` : ''}`);
  }
  const offers = kb.offers.filter(o => o.title);
  if (offers.length) {
    L.push('', 'CURRENT OFFERS:');
    for (const o of offers) L.push(`- ${o.title}${o.detail ? `: ${o.detail}` : ''}${o.valid ? ` (valid till ${o.valid})` : ''}`);
  }
  const faqs = kb.faqs.filter(f => f.q && f.a);
  if (faqs.length) {
    L.push('', 'FREQUENTLY ASKED QUESTIONS:');
    for (const f of faqs) L.push(`Q: ${f.q}`, `A: ${f.a}`);
  }
  if (kb.greeting) L.push('', `FIRST MESSAGE STYLE: ${kb.greeting}`);
  if (kb.never) L.push('', `NEVER SAY OR PROMISE: ${kb.never}`);
  if (kb.notes) L.push('', 'OTHER NOTES:', kb.notes);
  return L.join('\n').trim();
}

export function kbScore(kb) {
  const checks = [!!kb.about.name && !!kb.about.description, !!kb.about.area, kb.products.filter(p => p.name && p.price).length >= 2,
    kb.faqs.filter(f => f.q && f.a).length >= 3, kb.offers.length > 0, !!kb.never];
  return checks.filter(Boolean).length / checks.length;
}
