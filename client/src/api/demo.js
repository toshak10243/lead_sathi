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
let mediaItems = [];
let mediaSequence = 1;
let team = [
  { id: 'u1', name: 'Vikram Singh', email: 'owner@suryaurja.in', phone: '+91 98290 00000', role: 'owner', account_status: 'active', monthly_salary: 0, monthly_incentive: 0, monthly_deductions: 0, payment_status: 'pending', leads_assigned: 0, calls_made: 0, leads_converted: 0, created_at: ago(60 * 24 * 20) },
  { id: 'u2', name: 'Pooja (sales)', email: 'pooja@suryaurja.in', phone: '+91 98765 43210', role: 'sales_executive', account_status: 'active', monthly_salary: 28000, monthly_incentive: 2000, monthly_deductions: 500, payment_status: 'pending', leads_assigned: 0, calls_made: 0, leads_converted: 0, created_at: ago(60 * 24 * 6) },
];
let positiveItems = [];
let callItems = [];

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

function recordDemoIntent(c, message) {
  const text = message.toLowerCase();
  const config = business.settings.positive_customers;
  const patterns = [
    ['price-enquiry', /\b(price|cost|rate|discount|kitna|kharcha)\b/],
    ['call-requests', /\b(call|callback|phone|baat kar)\b/],
    ['site-visit', /\b(visit|appointment|book|meet|survey)\b/],
    ['ready-to-buy', /\b(buy|purchase|payment|availability|order|confirm)\b/],
  ];
  const matching = patterns.filter(([, pattern]) => pattern.test(text))
    .map(([id]) => config.themes.find(theme => theme.id === id && theme.enabled))
    .filter(Boolean);
  if (!matching.length) return;
  const trigger = c.messages.at(-1);
  for (const theme of matching) {
    positiveItems.unshift({
      id: mid(), conversation_id: c.id, theme_id: theme.id, theme_name: theme.name,
      reason: `Customer message matched ${theme.name.toLowerCase()}.`, confidence: 95,
      trigger_message: message, score: theme.points, total_score: 0, status: 'new',
      assigned_to: null, assigned_name: null, detected_at: trigger.at,
      channel: c.channel, name: c.name, phone: c.phone,
    });
  }
  for (const item of positiveItems) {
    item.total_score = positiveItems.filter(signal => signal.conversation_id === item.conversation_id)
      .reduce((sum, signal) => sum + signal.score, 0);
  }
  emit('positive-customer', { conversationId: c.id, added: matching.length });
}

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
  return { ...clone(rest), createdAt:messages[0]?.at, assignedTo: c.assigned_to || null, assignedName: team.find(member => member.id === c.assigned_to)?.name || null, lastBody: last?.body, lastSender: last?.sender };
};

import {platformDemo} from './platformDemo.js';
import {salesDemo} from './salesDemo.js';
const profiles = new Map();
const group = id => profiles.get(id) || id;
const membersOf = id => convs.filter(c=>group(c.id)===group(id));
const phoneKey = phone => String(phone||'').replace(/\D/g,'').replace(/^(91|0)(?=[6-9]\d{9}$)/,'');
export const demoApi = {
  ...platformDemo,
  ...salesDemo(()=>convs,()=>positiveItems),
  mode: 'demo',
  async customer(id,search='') {
    const linked=membersOf(id);
    const phones=linked.map(c=>phoneKey(c.phone)).filter(Boolean);
    const matches=convs.filter(c=>!linked.includes(c)&&membersOf(c.id).length===1&&
      (search.length>=2 ? [c.name,c.phone].some(v=>v?.toLowerCase().includes(search.toLowerCase())) :
        phones.includes(phoneKey(c.phone))));
    const events=linked.flatMap(c=>[
      {id:c.id,at:c.messages[0]?.at||c.lastAt,sender:'inquiry',body:'Inquiry received'},
      ...c.messages,
      ...callItems.filter(v=>v.conversation_id===c.id).map(v=>({id:v.id,at:v.started_at,
        sender:'call',body:v.caller_name+' · '+v.via,status:v.status}))
    ].map(e=>({...e,conversationId:c.id}))).sort((a,b)=>new Date(b.at)-new Date(a.at));
    return {members:linked.map(summarize),matches:matches.map(summarize),manage:true,events};
  },
  async customerLink(id,target,action) {
    profiles.set(target,action==='link'?group(id):'single-'+seq++);
  },
  aiStatus: () => aiStatus,
  isLoggedIn: () => true,
  login: async () => ({ name: 'Vikram Singh' }),
  logout() {},
  async me() {
    await wait();
    const aiMsgs = convs.reduce((n, c) => n + c.messages.filter(m => m.sender === 'ai').length, 0);
    return { superAdmin:true, business: clone(business), user: { name: 'Vikram Singh', email: 'owner@suryaurja.in', role: 'owner' }, usage: { conversations: 184, ai_messages: 612 + aiMsgs }, publicUrl: 'https://api.leadsathi.in' };
  },
  async overview(start,end) {
    return convs.flatMap(c=>{
      const date=new Date(c.messages[0]?.at || c.lastAt);
      const day=new Date(+date-date.getTimezoneOffset()*60000).toISOString().slice(0,10);
      if(day<start || day>end) return [];
      const times=c.messages.flatMap((m,i)=>{
        if(m.sender!=='customer') return [];
        const reply=c.messages.slice(i+1).find(r=>r.sender==='ai');
        return reply ? [(Date.parse(reply.at)-Date.parse(m.at))/1000] : [];
      });
      return [{day,channel:c.channel,n:1,qualified:+['hot','warm'].includes(c.tag),hot:+(c.tag==='hot'),
        handled:+c.messages.some(m=>m.sender==='ai'),seconds:times.reduce((a,b)=>a+b,0)/(times.length||1),timed:+!!times.length}];
    });
  },
  async workspaceCounts(){return {unread:convs.filter(c=>c.unread).length,failures:{}}},
  async workList({view,q,channel,filter,sort,page,limit,unread}){
    await wait(60);
    const due=c=>c.followupDueAt&&Date.parse(c.followupDueAt)<=Date.now();
    const matches=convs.filter(c=>{
      if(view==='queue'&&c.tag!=='hot'&&!due(c))return false;
      if(filter==='due'?!due(c):filter!=='all'&&c.tag!==filter)return false;
      if(channel&&channel!==c.channel)return false;
      return [c.name,c.phone,c.summary,c.channel,c.followupNote,...Object.values(c.lead||{}),
        ...(view==='inbox'?c.messages.map(m=>m.body):[])].join(' ').toLowerCase().includes(q.toLowerCase()) ||
        (/^[+\d -]+$/.test(q)&&/\d/.test(q)&&c.phone?.replace(/\D/g,'').includes(q.replace(/\D/g,'')));
    });
    const rows=matches.filter(c=>!unread||c.unread).sort((a,b)=>sort?
      String(a[sort]||'').localeCompare(String(b[sort]||'')):new Date(b.lastAt)-new Date(a.lastAt));
    return {items:rows.slice((page-1)*limit,page*limit).map(summarize),total:rows.length,unread:matches.filter(c=>c.unread).length};
  },
  async conversations(tag) {
    await wait(60);
    return convs.filter(c => !tag || tag === 'all' || c.tag === tag).sort((a, b) => new Date(b.lastAt) - new Date(a.lastAt)).map(summarize);
  },
  async leadPage({ channel, since, until, sort='priority', tag = 'all', q = '', limit = 25, cursor } = {}) {
    await wait(60);
    const counts = { all: convs.length, hot: 0, new: 0, warm: 0, cold: 0 };
    for (const conv of convs) counts[conv.tag] = (counts[conv.tag] || 0) + 1;
    const term = q.trim().toLowerCase();
    const order = { hot: 0, new: 1, warm: 2, cold: 3 };
    const filtered = convs.filter(conv => (!channel||channel===conv.channel) && (!since||conv.messages[0]?.at>=since) && (!until||conv.messages[0]?.at<until) && (tag === 'all' || conv.tag === tag) &&
      (!term || `${conv.name} ${conv.phone} ${conv.summary} ${Object.values(conv.lead || {}).join(' ')}`.toLowerCase().includes(term)))
      .sort((a, b) => (sort==='priority'?order[a.tag]-order[b.tag]:0) || (sort==='oldest'?-1:1)*(new Date(b.lastAt)-new Date(a.lastAt)) || b.id.localeCompare(a.id));
    const offset = Number(cursor || 0);
    return { items: filtered.slice(offset, offset + limit).map(summarize), total: filtered.length, counts,
      nextCursor: offset + limit < filtered.length ? String(offset + limit) : null };
  },
  async previewConversation(id) { return clone(find(id)); },
  async conversation(id) { await wait(40); const c = find(id); c.unread = false; return {...clone(c), ...summarize(c)}; },
  async dueFollowups() { await wait(); return clone(convs.filter(c => c.followupDueAt && new Date(c.followupDueAt)<=new Date())
    .map(c => ({ id:c.id,name:c.name,phone:c.phone,channel_type:c.channel,tag:c.tag,
      followup_due_at:c.followupDueAt,followup_note:c.followupNote || '',owner_name:team.find(u => u.id===c.assigned_to)?.name || 'Owner' }))); },
  async saveFollowup(id,due_at,note) { const c=find(id); c.followupDueAt=due_at; c.followupNote=note; emit('conversation',{conversationId:id}); return {followup_due_at:due_at,followup_note:note}; },
  async conversionReport(days=90) { await wait(); const groups=new Map(); for (const c of convs) {
    if (Date.now()-new Date(c.messages[0]?.at || c.lastAt)>days*864e5) continue;
    const campaign=c.adSource?.campaign || c.adSource?.headline || 'Unattributed';
    const key=`${c.channel}|${campaign}`; const row=groups.get(key) || {channel_type:c.channel,campaign,inquiries:0,converted:0};
    row.inquiries++; if (c.crmState?.stage==='booked' || c.crmState?.stage==='converted') row.converted++;
    groups.set(key,row);
  } return {days,rows:[...groups.values()]}; },
  async callLogs(id, offset = 0) { await wait(); return clone(callItems.filter(item => item.conversation_id === id).sort((a, b) => new Date(b.started_at) - new Date(a.started_at)).slice(offset, offset + 50)); },
  async createCallLog(id, via) {
    const c = find(id);
    if (!c.phone || c.phone === '—') throw new Error('This lead does not have a phone number');
    const item = { id: mid(), conversation_id: id, phone: c.phone, via: via === 'auto' ? 'whatsapp' : via, handoff: via === 'auto' ? 'whatsapp' : via, status: 'initiated', duration_seconds: null,
      started_at: new Date().toISOString(), ended_at: null, caller_name: 'Vikram Singh', initiated_by: 'u1' };
    callItems.unshift(item);
    emit('call-log', { conversationId: id, callId: item.id });
    return clone(item);
  },
  async updateCallLog(id, changes) {
    const item = callItems.find(entry => entry.id === id);
    if (!item) throw new Error('Call log not found');
    Object.assign(item, changes, { ended_at: new Date().toISOString() });
    emit('call-log', { conversationId: item.conversation_id, callId: item.id });
    return clone(item);
  },
  async positiveCustomerCount() { await wait(); return { count: positiveItems.filter(item => item.status === 'new').length }; },
  async positiveCustomers() { await wait(); return clone(positiveItems); },
  async positiveCustomerPage({ theme = 'all', status = 'all', score = 'all', q = '', limit = 25, cursor } = {}) {
    await wait();
    const threshold = business.settings.positive_customers.positive_score_threshold;
    const counts = { all: positiveItems.length, new: 0, positive: 0, themes: {} };
    for (const item of positiveItems) {
      if (item.status === 'new') counts.new++;
      if (item.total_score >= threshold) counts.positive++;
      counts.themes[item.theme_id] = (counts.themes[item.theme_id] || 0) + 1;
    }
    const term = q.trim().toLowerCase();
    const filtered = positiveItems.filter(item =>
      (theme === 'all' || item.theme_id === theme) && (status === 'all' || item.status === status) &&
      (score === 'all' || item.total_score >= threshold) &&
      (!term || `${item.name} ${item.phone} ${item.reason} ${item.trigger_message} ${item.theme_name}`.toLowerCase().includes(term)))
      .sort((a, b) => new Date(b.detected_at) - new Date(a.detected_at) || b.id.localeCompare(a.id));
    const offset = Number(cursor || 0);
    return { items: clone(filtered.slice(offset, offset + limit)), total: filtered.length, counts,
      nextCursor: offset + limit < filtered.length ? String(offset + limit) : null };
  },
  async updatePositiveCustomer(id, changes) {
    const item = positiveItems.find(signal => signal.id === id);
    if (!item) throw new Error('Positive customer not found');
    if (changes.theme_id) {
      const themes = business.settings.positive_customers.themes;
      const previous = themes.find(theme => theme.id === item.theme_id)?.points || 0;
      const next = themes.find(theme => theme.id === changes.theme_id)?.points || 0;
      const difference = next - previous;
      item.score = Math.max(0, item.score + difference);
      for (const signal of positiveItems.filter(signal => signal.conversation_id === item.conversation_id)) {
        signal.total_score = Math.max(0, signal.total_score + difference);
      }
    }
    Object.assign(item, changes);
    if (changes.theme_id) item.theme_name = business.settings.positive_customers.themes.find(theme => theme.id === changes.theme_id)?.name || item.theme_name;
    if (changes.assigned_to !== undefined) {
      item.assigned_name = team.find(member => member.id === changes.assigned_to)?.name || null;
      const conv = find(item.conversation_id);
      if (conv) conv.assigned_to = changes.assigned_to;
    }
    emit('positive-customer', { conversationId: item.conversation_id, updated: true });
    return clone(item);
  },
  async sendOwner(id, text) {
    const c = find(id); c.messages.push({ id: mid(), sender: 'owner', body: text, at: new Date().toISOString() });
    emit('message', { conversationId: id }); touch(c);
  },
  async update(id, changes) {
    const c = find(id);
    const { ai, tag, assigned_to } = changes;
    if (typeof ai === 'boolean') {
      c.ai = ai;
      sys(c, ai ? 'AI agent took the chat back' : 'You took over this chat. AI is paused.');
      emit('message', { conversationId: id });
    }
    if (tag) c.tag = tag;
    if ('assigned_to' in changes) {
      c.assigned_to = assigned_to;
      for (const item of positiveItems.filter(signal => signal.conversation_id === id)) {
        item.assigned_to = assigned_to;
        item.assigned_name = team.find(member => member.id === assigned_to)?.name || null;
      }
    }
    touch(c);
  },
  /** Demo only: type as the customer to see the agent work. */
  async customerSay(id, text) {
    const c = find(id);
    c.messages.push({ id: mid(), sender: 'customer', body: text, at: new Date().toISOString() });
    emit('message', { conversationId: id }); touch(c);
    recordDemoIntent(c, text);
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
    recordDemoIntent(c, p.first);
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
  async mediaCatalog() {
    await wait();
    const usedBytes = mediaItems.flatMap(item => item.media).reduce((sum, asset) => sum + asset.size_bytes, 0);
    return { items: clone(mediaItems), storage: { usedBytes, limitBytes: 512 * 1024 * 1024, configured: true } };
  },
  async createCatalogItem(item) {
    await wait(250);
    const created = { ...clone(item), id: `demo-item-${mediaSequence++}`, media: [], created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    mediaItems = [created, ...mediaItems];
    return clone(created);
  },
  async importCatalogItems(rows) {
    await wait(250);
    const result = { imported: 0, updated: 0, skipped: 0, errors: [] };
    for (const row of rows) {
      if (!row.name?.trim()) {
        result.skipped++;
        result.errors.push({ rowNumber: row.rowNumber, name: '', reason: 'Name is required.' });
        continue;
      }
      const existing = mediaItems.find(item => item.name.toLowerCase() === row.name.toLowerCase());
      if (existing) {
        Object.assign(existing, row, { media: existing.media, updated_at: new Date().toISOString() });
        result.updated++;
      } else {
        mediaItems.unshift({ ...row, id: `demo-item-${mediaSequence++}`, media: [], created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
        result.imported++;
      }
    }
    return result;
  },
  async updateCatalogItem(id, item) {
    await wait(200);
    mediaItems = mediaItems.map(current => current.id === id ? { ...current, ...clone(item), updated_at: new Date().toISOString() } : current);
    return clone(mediaItems.find(current => current.id === id));
  },
  async deleteCatalogItem(id) { await wait(200); mediaItems = mediaItems.filter(item => item.id !== id); },
  async uploadCatalogMedia(id, file) {
    await wait(350);
    const media_type = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : 'document';
    const asset = { id: `demo-media-${mediaSequence++}`, item_id: id, public_url: URL.createObjectURL(file), original_name: file.name, mime_type: file.type, media_type, size_bytes: file.size };
    mediaItems = mediaItems.map(item => item.id === id ? { ...item, media: [...item.media, asset] } : item);
    return clone(asset);
  },
  async deleteCatalogMedia(itemId, mediaId) {
    const item = mediaItems.find(current => current.id === itemId);
    const asset = item?.media.find(current => current.id === mediaId);
    if (asset?.public_url.startsWith('blob:')) URL.revokeObjectURL(asset.public_url);
    mediaItems = mediaItems.map(current => current.id === itemId ? { ...current, media: current.media.filter(media => media.id !== mediaId) } : current);
  },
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
  async addMember({ name, email, phone, role, joining_date, monthly_salary = 0, monthly_incentive = 0, monthly_deductions = 0 }) {
    await wait(400);
    if (team.some(t => t.email.toLowerCase() === email.toLowerCase())) throw new Error('This email is already registered');
    const u = { id: 'u' + seq++, name: name || email, email, phone, role, joining_date, account_status: 'pending', monthly_salary, monthly_incentive, monthly_deductions, payment_status: 'pending', leads_assigned: 0, calls_made: 0, leads_converted: 0, created_at: new Date().toISOString(), inviteToken: 'demo-invite-token' };
    team.push(u); return clone(u);
  },
  async updateTeamMember(id, changes) {
    await wait(200);
    const member = team.find(t => t.id === id);
    if (!member) throw new Error('Team member not found');
    Object.assign(member, changes);
    return clone(member);
  },
  async resendTeamInvite(id) {
    const member = team.find(t => t.id === id && t.account_status === 'pending');
    if (!member) throw new Error('Pending team member not found');
    member.inviteToken = 'demo-invite-token';
    return clone(member);
  },
  async updateSalaryPayment(id, payment) {
    const member = team.find(t => t.id === id);
    if (!member) throw new Error('Team member not found');
    Object.assign(member, { payment_status: payment.status, payment_date: payment.payment_date, payment_mode: payment.payment_mode, payment_notes: payment.notes });
    return clone(member);
  },
  async exportTeamPayroll() { throw new Error('Payroll CSV export works in the live app.'); },
  async inviteInfo() { throw new Error('Demo invitations are simulated and cannot be accepted.'); },
  async acceptInvite() { throw new Error('Demo invitations are simulated and cannot be accepted.'); },
  async removeMember(id) {
    const member = team.find(t => t.id === id);
    if (member) member.account_status = 'inactive';
  },
  async exportCsv() { throw new Error('CSV export works in the live app. The demo has no real data.'); },
  async importLeads() { throw new Error('CSV import works in the live app. The demo has no persistent database.'); },
  on(type, fn) { (listeners[type] ||= []).push(fn); return () => { listeners[type] = listeners[type].filter(f => f !== fn); }; },
};
