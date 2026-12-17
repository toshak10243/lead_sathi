// Demo mode: the same interface as realApi, backed by in-memory sample data.
// AI replies use Claude when the page runs inside a Claude artifact, else a small offline brain.
import { localBrain } from './brain.js';
import { compileKb } from '../lib/knowledge.js';
import { withDefaults, merge } from '../lib/settings.js';

const now = Date.now();
const ago = m => new Date(now - m * 60000).toISOString();
let seq = 1;
const mid = () => 'm' + seq++;
const M = (sender, body, minsAgo) => ({ id: mid(), sender, body, at: ago(minsAgo) });

let structured = {
  about: { name: 'Surya Urja Solutions', description: 'Rooftop solar for homes and businesses in Rajasthan', area: 'Jaipur, Ajmer, Sikar, Alwar, Tonk, Dausa (up to 100 km)', hours: 'Mon–Sat, 10am–7pm. Sunday closed.', contact: 'Owner: Vikram ji' },
  products: [
    { name: '2 kW on-grid', price: '₹1,30,000', note: 'for monthly bill ₹1,200–2,000' },
    { name: '3 kW on-grid', price: '₹1,85,000', note: 'for bill ₹2,000–3,500, most popular' },
    { name: '5 kW on-grid', price: '₹2,90,000', note: 'for bill ₹3,500–6,000' },
    { name: 'Commercial 10 kW+', price: 'Quote after site visit', note: '' },
  ],
  faqs: [
    { q: 'How much subsidy?', a: 'PM Surya Ghar: 1 kW ₹30,000 · 2 kW ₹60,000 · 3 kW or more ₹78,000, paid directly to the bank account. We do all the paperwork.' },
    { q: 'Is EMI available?', a: 'Yes, 0% down payment, up to 5 years, through our partner bank.' },
    { q: 'Warranty?', a: 'Panels 25 years, inverter 8 years, installation 5 years.' },
    { q: 'How long does installation take?', a: '10–15 days after the order. Site survey is free within 48 hours.' },
    { q: 'Which panels?', a: 'Tier-1 brands: Waaree / Adani.' },
    { q: 'Can I install on a rented house?', a: 'Only with the landlord’s permission. A 3 kW system needs about 300 sq ft of shade-free roof.' },
  ],
  offers: [{ title: 'Free site survey', detail: 'Within 48 hours anywhere in our service area', valid: '' }],
  greeting: 'Greet with "Namaste", thank them for contacting Surya Urja Solutions, then ask their monthly electricity bill.',
  never: 'Do not give any discount or price that is not in the list. Do not promise a subsidy date. Do not talk about battery / off-grid systems; say the team will confirm.',
  notes: '',
};
let kb = compileKb(structured);

let business = { name: 'Surya Urja Solutions', industry: 'solar', city: 'Jaipur', owner_name: 'Vikram Singh', owner_phone: '+91 98290 00000', owner_email: 'owner@suryaurja.in', widget_key: '3f9a1c7be24d0a6f91c2', plan: 'pilot', settings: withDefaults({}) };
let team = [
  { id: 'u1', name: 'Vikram Singh', email: 'owner@suryaurja.in', role: 'owner', created_at: ago(60 * 24 * 20) },
  { id: 'u2', name: 'Pooja (sales)', email: 'pooja@suryaurja.in', role: 'staff', created_at: ago(60 * 24 * 6) },
];

let channels = [
  { type: 'website', status: 'connected', display_name: 'suryaurja.in' },
  { type: 'instagram', status: 'connected', display_name: '@suryaurja.jaipur' },
  { type: 'messenger', status: 'connected', display_name: 'Surya Urja Solutions' },
  { type: 'leadform', status: 'connected', display_name: 'Surya Urja Solutions · 2 forms' },
];

let convs = [
  { id: 'c1', name: 'Ramesh Sharma', phone: '+91 98290 41xxx', channel: 'whatsapp', tag: 'hot', ai: true, unread: false,
    adSource: { headline: '₹78,000 subsidy के साथ solar लगवाएँ', source: 'Click-to-WhatsApp ad' },
    summary: 'Own house in Mansarovar, bill ₹3,500. Wants 3 kW and asked for a site survey tomorrow at 11 am.',
    lead: { city: 'Jaipur (Mansarovar)', bill: '₹3,500', roof: 'Own roof', timeline: 'Within 1 month', capacity: '3 kW' },
    alert: 'Book the site survey: customer asked for tomorrow 11 am.',
    messages: [
      M('customer', 'Solar ka ad dekha. Ghar pe lagwana hai, kitna kharcha aayega?', 42),
      M('ai', 'नमस्ते! Surya Urja Solutions में आपका स्वागत है 🙏 खर्चा आपके बिजली बिल पर depend करता है। आपका महीने का बिल लगभग कितना आता है?', 42),
      M('customer', '3500 ke aas paas', 40),
      M('ai', 'उस हिसाब से 3 kW सही रहेगा: ₹1,85,000, और PM Surya Ghar subsidy ₹78,000 मिलेगी, यानी असल खर्च लगभग ₹1,07,000। आप किस area में रहते हैं, और छत अपनी है?', 40),
      M('customer', 'Mansarovar Jaipur, haan apna ghar hai. Agle mahine tak lagwana hai', 37),
      M('ai', 'बढ़िया! Free site survey 48 घंटे में हो जाता है। कौनसा time ठीक रहेगा?', 37),
      M('customer', 'Kal subah 11 baje', 35),
      M('ai', 'नोट कर लिया। हमारी team कल 11 बजे के survey को confirm करके आपको call करेगी 👍', 35),
    ] },
  { id: 'c2', name: 'Mahesh Kumawat', phone: '+91 94140 77xxx', channel: 'messenger', tag: 'hot', ai: true, unread: true,
    summary: '25 kW commercial system for a factory in Sikar. Needs a site visit for the quote.',
    lead: { city: 'Sikar (RIICO)', bill: '₹38,000', roof: 'Factory shed', timeline: 'This quarter', capacity: '25 kW' },
    alert: 'Commercial lead (25 kW). The owner should call personally.',
    messages: [
      M('customer', 'Factory ke liye solar chahiye, 25kw ka. Bill 38000 aata hai', 18),
      M('ai', 'नमस्ते Mahesh ji! Commercial (10 kW से ऊपर) का quote site visit के बाद बनता है, ताकि छत और load सही नापा जा सके। Factory किस शहर में है?', 18),
      M('customer', 'Sikar, RIICO area', 16),
      M('ai', 'धन्यवाद। मैंने Vikram ji को आपकी details भेज दी हैं, वो आज ही call करके visit fix करेंगे।', 16),
    ] },
  { id: 'c3', name: 'Priya Agarwal', phone: '—', channel: 'instagram', tag: 'warm', ai: true, unread: false,
    summary: 'Asked about subsidy, bill ₹1,800. Still exploring, will discuss with family.',
    lead: { city: 'Jaipur (Vaishali Nagar)', bill: '₹1,800', roof: 'Own roof', timeline: '', capacity: '2 kW' },
    messages: [
      M('customer', 'Hi, subsidy kitni milti hai solar pe?', 95),
      M('ai', 'Hi Priya! PM Surya Ghar में subsidy सीधे bank account में आती है: 2 kW पर ₹60,000 और 3 kW या ज़्यादा पर ₹78,000। आपका बिल कितना आता है?', 95),
      M('customer', '1800 approx. Vaishali Nagar me hai ghar', 90),
      M('ai', 'तो 2 kW ठीक रहेगा: ₹1,30,000 − ₹60,000 = लगभग ₹70,000। EMI भी है, 0% down payment पर। कब तक लगवाने का plan है?', 90),
      M('customer', 'Abhi soch rahe hain, ghar pe baat karke batati hu', 88),
    ] },
  { id: 'c4', name: 'Neha Saini', phone: '—', channel: 'website', tag: 'warm', ai: true, unread: false,
    summary: 'Interested in EMI. Alwar, bill ₹2,800. Has not shared a phone number yet.',
    lead: { city: 'Alwar', bill: '₹2,800', roof: '', timeline: '', capacity: '3 kW' },
    messages: [
      M('customer', 'EMI pe lag sakta hai kya?', 130),
      M('ai', 'हाँ जी! 0% down payment, 5 साल तक की EMI मिलती है। आपका शहर और महीने का बिल बता दीजिए।', 130),
      M('customer', 'Alwar, 2800 bill', 126),
      M('ai', '3 kW सही रहेगा: ₹1,85,000 − ₹78,000 subsidy। EMI plan भेजने के लिए आपका mobile number मिल सकता है?', 126),
    ] },
  { id: 'c5', name: 'Rajendra Gupta', phone: '+91 99280 5xxxx', channel: 'leadform', tag: 'warm', ai: true, unread: false,
    adSource: { headline: 'Lead form: "Free site survey"', source: 'Instant Form' },
    summary: 'Filled the form: Tonk, bill ₹4,200. Follow-up sent on WhatsApp.',
    lead: { city: 'Tonk', bill: '₹4,200', roof: '', timeline: '', capacity: '5 kW' },
    messages: [
      M('customer', '[Lead form] Name: Rajendra Gupta · City: Tonk · Monthly bill: 4200', 300),
      M('ai', 'नमस्ते Rajendra ji! आपने free site survey के लिए form भरा था। ₹4,200 बिल के लिए 5 kW सही रहेगा। छत अपनी है?', 299),
    ] },
  { id: 'c6', name: 'Imran Khan', phone: '+91 98871 30xxx', channel: 'whatsapp', tag: 'cold', ai: true, unread: false,
    summary: 'Lives in a rented flat; landlord will not allow it. Not a fit right now.',
    lead: { city: 'Ajmer', bill: '₹1,500', roof: 'Rented flat', timeline: '', capacity: '' },
    messages: [
      M('customer', 'Solar lagwana hai, rent pe rehta hu Ajmer me', 400),
      M('ai', 'नमस्ते Imran ji! किराये के घर में मकान-मालिक की permission ज़रूरी होती है। क्या owner से बात हो सकती है?', 400),
      M('customer', 'Nahi wo mana kar denge', 395),
      M('ai', 'समझ गया। जब भी अपना घर हो या owner मान जाएँ, बस यहाँ message कर दीजिए 🙏', 395),
    ] },
].map(c => ({ ...c, lastAt: c.messages.at(-1).at }));

let notifications = [
  { id: 'n1', kind: 'hot_lead', body: 'Hot lead: Ramesh Sharma, 3 kW, survey tomorrow 11 am', read: false, created_at: ago(35), conversation_id: 'c1' },
  { id: 'n2', kind: 'owner_needed', body: 'Mahesh Kumawat: 25 kW commercial, please call personally', read: false, created_at: ago(16), conversation_id: 'c2' },
];

const newLeadPool = [
  { name: 'Rahul Meena', channel: 'leadform', city: 'Dausa', first: '[Lead form] Name: Rahul Meena · City: Dausa · "Ghar pe solar lagwana hai"' },
  { name: 'Sunita Choudhary', channel: 'instagram', first: '3kw ka total kitna padega subsidy ke baad?' },
  { name: 'Vikas Jain', channel: 'whatsapp', city: 'Tonk', first: 'Mera bill 5000 aata hai, kitne kw lagega?' },
  { name: 'Anjali Rathore', channel: 'messenger', first: 'Kya EMI milti hai? Aur installation kitne din me hota hai?' },
  { name: 'Deepak Yadav', channel: 'website', first: 'Panels kaun si company ke hain? Warranty kitni hai?' },
];
let poolIdx = 0;

// ---------- events ----------
const listeners = {};
const emit = (type, payload) => (listeners[type] || []).forEach(fn => fn(payload));
const touch = c => { c.lastAt = c.messages.at(-1).at; emit('conversation', { conversationId: c.id }); };
const sys = (c, body) => c.messages.push({ id: mid(), sender: 'system', body, at: new Date().toISOString() });

// ---------- AI ----------
let samplePromise = null;
const getSample = () => (samplePromise ??= (async () => {
  try { return window.claude?.use ? await window.claude.use('sample') : null; } catch { return null; }
})());
let aiStatus = 'pending';
getSample().then(s => { aiStatus = s ? 'live' : 'offline'; emit('ai-status', aiStatus); });

const QUESTIONS = { city: 'city/area', bill: 'monthly electricity bill', roof: 'own roof or rented', timeline: 'when they want it', phone: 'phone number' };
const TONES = { friendly: 'warm and friendly', formal: 'polite and formal (use "aap", no emoji)', short: 'very short and to the point' };

function prompt(c) {
  const s = business.settings.ai;
  const convo = c.messages.filter(m => m.sender !== 'system').slice(-14)
    .map(m => (m.sender === 'customer' ? 'CUSTOMER' : m.sender === 'ai' ? 'AGENT' : 'OWNER') + ': ' + m.body).join('\n');
  return `You are "LeadSathi", the sales assistant replying on behalf of a business to people who messaged after its Meta ad. The owner is busy.

BUSINESS KNOWLEDGE (the ONLY source of facts — never invent prices, discounts or promises):
"""
${kb}
"""
RULES: Reply in the customer's language/style (Roman Hinglish → natural Hindi/Hinglish). 1–3 short sentences. Tone: ${TONES[s.tone] || TONES.friendly}. Answer first, then ask ONE missing question from: ${s.qualify.map(k => QUESTIONS[k]).join(', ')}. Unknown → team will confirm + owner_alert. Commercial >10 kW, visit/call request or ready to buy → owner_alert.

Lead so far: ${JSON.stringify({ name: c.name, phone: c.phone, ...c.lead })}
CONVERSATION:
${convo}

Reply with ONLY one JSON object:
{"reply":"","lead":{"city":"","bill":"","roof":"","timeline":"","capacity":"","phone":""},"tag":"hot|warm|cold","summary":"2 short sentences in ${s.summary_language} for the owner","owner_alert":"short reason in ${s.summary_language}, or empty"}
Keep previous lead values; add only what the customer said. bill like "₹3,500".`;
}

async function aiRespond(c) {
  emit('typing', { conversationId: c.id, on: true });
  const sample = await getSample();
  let reply = null;
  if (sample) {
    try {
      const r = await sample.json(prompt(c), { modelTier: 'quick', cache: false });
      if (!r?.reply) throw new Error('empty');
      reply = String(r.reply).trim();
      for (const k of ['city', 'bill', 'roof', 'timeline', 'capacity']) if (r.lead?.[k]) c.lead[k] = String(r.lead[k]);
      if (r.lead?.phone && (c.phone === '—' || !c.phone)) c.phone = String(r.lead.phone);
      if (['hot', 'warm', 'cold'].includes(r.tag)) {
        if (r.tag === 'hot' && c.tag !== 'hot') addNotif('hot_lead', `Hot lead: ${c.name}. ${r.summary || ''}`, c.id);
        c.tag = r.tag;
      }
      if (r.summary) c.summary = String(r.summary);
      if (r.owner_alert) { c.alert = String(r.owner_alert); addNotif('owner_needed', `${c.name}: ${c.alert}`, c.id); }
      if (aiStatus !== 'live') { aiStatus = 'live'; emit('ai-status', aiStatus); }
    } catch (e) {
      if (['not_granted', 'sampling_disabled', 'not_declared'].includes(e?.code)) { aiStatus = 'offline'; emit('ai-status', aiStatus); }
      reply = null;
    }
  }
  if (!reply) {
    await new Promise(r => setTimeout(r, 900));
    const before = c.tag;
    reply = localBrain(c, [...c.messages].reverse().find(m => m.sender === 'customer')?.body || '');
    if (c.tag === 'hot' && before !== 'hot') addNotif('hot_lead', `Hot lead: ${c.name}. ${c.summary}`, c.id);
  }
  c.messages.push({ id: mid(), sender: 'ai', body: reply, at: new Date().toISOString() });
  emit('typing', { conversationId: c.id, on: false });
  emit('message', { conversationId: c.id });
  touch(c);
}

function addNotif(kind, body, conversation_id) {
  const n = { id: 'n' + seq++, kind, body, read: false, created_at: new Date().toISOString(), conversation_id };
  notifications.unshift(n); emit('notification', n);
}

const clone = x => JSON.parse(JSON.stringify(x));
const wait = (ms = 120) => new Promise(r => setTimeout(r, ms));
const find = id => convs.find(c => c.id === id);
const summarize = c => {
  const last = c.messages.at(-1);
  const { messages, ...rest } = c;
  return { ...clone(rest), lastBody: last?.body, lastSender: last?.sender };
};

export const demoApi = {
  mode: 'demo',
  aiStatus: () => aiStatus,
  isLoggedIn: () => true,
  login: async () => ({ name: 'Vikram Singh' }),
  logout() {},
  async me() {
    await wait();
    const aiMsgs = convs.reduce((n, c) => n + c.messages.filter(m => m.sender === 'ai').length, 0);
    return { business: clone(business), user: { name: 'Vikram Singh', email: 'owner@suryaurja.in', role: 'owner' }, usage: { conversations: 184, ai_messages: 612 + aiMsgs }, publicUrl: 'https://api.leadsathi.in' };
  },
  async stats() {
    await wait();
    const days = [];
    const base = [[9, 4, 3, 5, 2], [11, 6, 2, 4, 3], [8, 5, 4, 6, 2], [14, 7, 3, 5, 4], [12, 8, 5, 7, 3], [16, 9, 4, 8, 5], [0, 0, 0, 0, 0]];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now - i * 864e5);
      const [whatsapp, instagram, messenger, leadform, website] = base[6 - i];
      days.push({ day: d.toISOString().slice(0, 10), whatsapp, instagram, messenger, leadform, website });
    }
    const t = days.at(-1);
    for (const c of convs) { if (Date.now() - new Date(c.messages[0].at) < 864e5) t[c.channel] = (t[c.channel] || 0) + 1; }
    t.whatsapp += 6; t.instagram += 4; t.leadform += 3;
    const today = ['whatsapp', 'instagram', 'messenger', 'leadform', 'website'].reduce((s, k) => s + (t[k] || 0), 0);
    const hot = convs.filter(c => c.tag === 'hot').length + 4;
    return {
      today, hot, total: 184, aiHandledPct: Math.round((convs.filter(c => c.ai).length / convs.length) * 94),
      avgReplySecs: 7, byDay: days,
      funnel: { inquiries: 184, qualified: 97, hot: 38, visits: 14 },
    };
  },
  async conversations(tag) {
    await wait(60);
    return convs.filter(c => !tag || tag === 'all' || c.tag === tag).sort((a, b) => new Date(b.lastAt) - new Date(a.lastAt)).map(summarize);
  },
  async conversation(id) { await wait(40); const c = find(id); c.unread = false; return clone(c); },
  async sendOwner(id, text) {
    const c = find(id); c.messages.push({ id: mid(), sender: 'owner', body: text, at: new Date().toISOString() });
    emit('message', { conversationId: id }); touch(c);
  },
  async update(id, { ai, tag }) {
    const c = find(id);
    if (typeof ai === 'boolean') {
      c.ai = ai;
      sys(c, ai ? 'AI agent took the chat back' : 'You took over this chat. AI is paused.');
      emit('message', { conversationId: id });
    }
    if (tag) c.tag = tag;
    touch(c);
  },
  /** Demo only: type as the customer to see the agent work. */
  async customerSay(id, text) {
    const c = find(id);
    c.messages.push({ id: mid(), sender: 'customer', body: text, at: new Date().toISOString() });
    emit('message', { conversationId: id }); touch(c);
    if (!c.ai) return;
    const s = business.settings.ai;
    const hit = s.handoff_keywords.find(k => k && text.toLowerCase().includes(k.toLowerCase()));
    if (hit && s.pause_on_handoff) {
      c.ai = false; c.alert = `Customer wrote "${hit}". Please reply yourself.`;
      sys(c, `AI paused: customer wrote "${hit}"`);
      addNotif('owner_needed', `${c.name}: ${c.alert}`, c.id);
      emit('message', { conversationId: id }); touch(c);
      return;
    }
    await aiRespond(c);
  },
  async newAdLead() {
    const p = newLeadPool[poolIdx++ % newLeadPool.length];
    const c = { id: 'c' + seq++, name: p.name, phone: p.channel === 'website' || p.channel === 'instagram' ? '—' : '+91 9' + String(Math.floor(1e8 + Math.random() * 9e8)).slice(0, 4) + ' xxxxx',
      channel: p.channel, tag: 'new', ai: true, unread: true, summary: '', alert: null,
      adSource: p.channel === 'leadform' ? { headline: 'Lead form: "Free site survey"', source: 'Instant Form' } : p.channel === 'whatsapp' ? { headline: '₹78,000 subsidy के साथ solar', source: 'Click-to-WhatsApp ad' } : null,
      lead: { city: p.city || '', bill: '', roof: '', timeline: '', capacity: '' },
      messages: [{ id: mid(), sender: 'customer', body: p.first, at: new Date().toISOString() }] };
    c.lastAt = c.messages[0].at;
    convs.unshift(c);
    addNotif('new_lead', `New inquiry (${p.channel}): ${p.name}`, c.id);
    emit('conversation', { conversationId: c.id });
    setTimeout(() => aiRespond(c), 300);
    return c.id;
  },
  /** Knowledge page tester */
  async testChat(text, history = []) {
    const c = { id: 'test', name: 'Test customer', phone: '—', channel: 'website', tag: 'new', ai: true, lead: {}, summary: '',
      messages: [...history, { id: mid(), sender: 'customer', body: text, at: new Date().toISOString() }] };
    await aiRespond(c);
    return { reply: c.messages.at(-1).body };
  },
  async knowledge() { await wait(); return { content: kb, structured: clone(structured) }; },
  async saveKnowledge(content, s) { kb = content; structured = clone(s); await wait(300); },
  async channels() { await wait(); return clone(channels); },
  async connectWhatsApp({ display }) {
    await wait(1200);
    channels = channels.filter(c => c.type !== 'whatsapp').concat({ type: 'whatsapp', status: 'connected', display_name: display });
    return channels.at(-1);
  },
  async pages() { await wait(900); return [{ id: 'p1', name: 'Surya Urja Solutions', instagram: { username: 'suryaurja.jaipur' } }, { id: 'p2', name: 'Vikram Singh (personal page)', instagram: null }]; },
  async connectPage(pageId, types) {
    await wait(1000);
    const page = pageId === 'p1' ? 'Surya Urja Solutions' : 'Vikram Singh';
    for (const t of types) {
      channels = channels.filter(c => c.type !== t).concat({ type: t, status: 'connected', display_name: t === 'instagram' ? '@suryaurja.jaipur' : page });
    }
  },
  async disconnect(type) { await wait(300); channels = channels.filter(c => c.type !== type); },
  async notifications() { await wait(); return clone(notifications); },
  async readNotifications() { notifications.forEach(n => (n.read = true)); },
  async saveSettings({ settings, ...fields }) {
    await wait(350);
    business = { ...business, ...fields, settings: withDefaults(merge(business.settings, settings || {})) };
    return clone(business);
  },
  async team() { await wait(); return clone(team); },
  async addMember({ name, email, role }) {
    await wait(400);
    if (team.some(t => t.email.toLowerCase() === email.toLowerCase())) throw new Error('This email is already registered');
    const u = { id: 'u' + seq++, name: name || email, email, role: role === 'owner' ? 'owner' : 'staff', created_at: new Date().toISOString() };
    team.push(u); return u;
  },
  async removeMember(id) { await wait(200); team = team.filter(t => t.id !== id); },
  async exportCsv() { throw new Error('CSV export works in the live app. The demo has no real data.'); },
  on(type, fn) { (listeners[type] ||= []).push(fn); return () => { listeners[type] = listeners[type].filter(f => f !== fn); }; },
};
