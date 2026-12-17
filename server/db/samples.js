// Adds sample leads + knowledge so a fresh install has something to look at.
// Safe to run any time: it only adds them when the business has no conversations yet.
//   node db/samples.js
import { pool, one, q } from '../src/db.js';

const STRUCTURED = {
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

const C = (name, phone, channel, tag, summary, lead, alert, msgs, unread = false) => ({ name, phone, channel, tag, summary, lead, alert, msgs, unread });
const LEADS = [
  C('Ramesh Sharma', '+91 98290 41234', 'whatsapp', 'hot', 'Own house in Mansarovar, bill ₹3,500. Wants 3 kW and asked for a site survey tomorrow at 11 am.',
    { city: 'Jaipur (Mansarovar)', bill: '₹3,500', roof: 'Own roof', timeline: 'Within 1 month', capacity: '3 kW' }, 'Book the site survey: customer asked for tomorrow 11 am.', [
      ['customer', 'Solar ka ad dekha. Ghar pe lagwana hai, kitna kharcha aayega?', 42],
      ['ai', 'नमस्ते! Surya Urja Solutions में आपका स्वागत है 🙏 खर्चा आपके बिजली बिल पर depend करता है। आपका महीने का बिल लगभग कितना आता है?', 42],
      ['customer', '3500 ke aas paas', 40],
      ['ai', 'उस हिसाब से 3 kW सही रहेगा: ₹1,85,000, और PM Surya Ghar subsidy ₹78,000 मिलेगी, यानी असल खर्च लगभग ₹1,07,000। आप किस area में रहते हैं, और छत अपनी है?', 40],
      ['customer', 'Mansarovar Jaipur, haan apna ghar hai. Agle mahine tak lagwana hai', 37],
      ['ai', 'बढ़िया! Free site survey 48 घंटे में हो जाता है। कौनसा time ठीक रहेगा?', 37],
      ['customer', 'Kal subah 11 baje', 35],
      ['ai', 'नोट कर लिया। हमारी team कल 11 बजे के survey को confirm करके आपको call करेगी 👍', 35],
    ]),
  C('Mahesh Kumawat', '+91 94140 77321', 'messenger', 'hot', '25 kW commercial system for a factory in Sikar. Needs a site visit for the quote.',
    { city: 'Sikar (RIICO)', bill: '₹38,000', roof: 'Factory shed', timeline: 'This quarter', capacity: '25 kW' }, 'Commercial lead (25 kW). The owner should call personally.', [
      ['customer', 'Factory ke liye solar chahiye, 25kw ka. Bill 38000 aata hai', 18],
      ['ai', 'नमस्ते Mahesh ji! Commercial (10 kW से ऊपर) का quote site visit के बाद बनता है, ताकि छत और load सही नापा जा सके। Factory किस शहर में है?', 18],
      ['customer', 'Sikar, RIICO area', 16],
      ['ai', 'धन्यवाद। मैंने Vikram ji को आपकी details भेज दी हैं, वो आज ही call करके visit fix करेंगे।', 16],
    ], true),
  C('Priya Agarwal', null, 'instagram', 'warm', 'Asked about subsidy, bill ₹1,800. Still exploring, will discuss with family.',
    { city: 'Jaipur (Vaishali Nagar)', bill: '₹1,800', roof: 'Own roof', timeline: '', capacity: '2 kW' }, null, [
      ['customer', 'Hi, subsidy kitni milti hai solar pe?', 95],
      ['ai', 'Hi Priya! PM Surya Ghar में subsidy सीधे bank account में आती है: 2 kW पर ₹60,000 और 3 kW या ज़्यादा पर ₹78,000। आपका बिल कितना आता है?', 95],
      ['customer', '1800 approx. Vaishali Nagar me hai ghar', 90],
      ['ai', 'तो 2 kW ठीक रहेगा: ₹1,30,000 − ₹60,000 = लगभग ₹70,000। EMI भी है, 0% down payment पर। कब तक लगवाने का plan है?', 90],
      ['customer', 'Abhi soch rahe hain, ghar pe baat karke batati hu', 88],
    ]),
  C('Neha Saini', null, 'website', 'warm', 'Interested in EMI. Alwar, bill ₹2,800. Has not shared a phone number yet.',
    { city: 'Alwar', bill: '₹2,800', roof: '', timeline: '', capacity: '3 kW' }, null, [
      ['customer', 'EMI pe lag sakta hai kya?', 130],
      ['ai', 'हाँ जी! 0% down payment, 5 साल तक की EMI मिलती है। आपका शहर और महीने का बिल बता दीजिए।', 130],
      ['customer', 'Alwar, 2800 bill', 126],
      ['ai', '3 kW सही रहेगा: ₹1,85,000 − ₹78,000 subsidy। EMI plan भेजने के लिए आपका mobile number मिल सकता है?', 126],
    ]),
  C('Rajendra Gupta', '+91 99280 51234', 'leadform', 'warm', 'Filled the form: Tonk, bill ₹4,200. Follow-up sent on WhatsApp.',
    { city: 'Tonk', bill: '₹4,200', roof: '', timeline: '', capacity: '5 kW' }, null, [
      ['customer', '[Lead form] Name: Rajendra Gupta · City: Tonk · Monthly bill: 4200', 300],
      ['ai', 'नमस्ते Rajendra ji! आपने free site survey के लिए form भरा था। ₹4,200 बिल के लिए 5 kW सही रहेगा। छत अपनी है?', 299],
    ]),
  C('Imran Khan', '+91 98871 30456', 'whatsapp', 'cold', 'Lives in a rented flat; landlord will not allow it. Not a fit right now.',
    { city: 'Ajmer', bill: '₹1,500', roof: 'Rented flat', timeline: '', capacity: '' }, null, [
      ['customer', 'Solar lagwana hai, rent pe rehta hu Ajmer me', 400],
      ['ai', 'नमस्ते Imran ji! किराये के घर में मकान-मालिक की permission ज़रूरी होती है। क्या owner से बात हो सकती है?', 400],
      ['customer', 'Nahi wo mana kar denge', 395],
      ['ai', 'समझ गया। जब भी अपना घर हो या owner मान जाएँ, बस यहाँ message कर दीजिए 🙏', 395],
    ]),
];

export async function addSamples() {
  const biz = await one(`SELECT b.id FROM businesses b JOIN users u ON u.business_id = b.id WHERE u.email = 'owner@suryaurja.in'`);
  if (!biz) return console.log('  (sample business not found, skipping samples)');
  const kb = await one(`SELECT structured FROM knowledge_base WHERE business_id = $1`, [biz.id]);
  if (kb && !Object.keys(kb.structured || {}).length) await q(`UPDATE knowledge_base SET structured = $2 WHERE business_id = $1`, [biz.id, STRUCTURED]);
  const { n } = await one(`SELECT count(*)::int AS n FROM conversations WHERE business_id = $1`, [biz.id]);
  if (n > 0) return console.log(`  ✓ ${n} leads already in the database`);
  const at = m => new Date(Date.now() - m * 60000);
  for (const [i, L] of LEADS.entries()) {
    const ct = await one(`INSERT INTO contacts (business_id, channel_type, external_id, name, phone) VALUES ($1,$2,$3,$4,$5)
                          ON CONFLICT (business_id, channel_type, external_id) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [biz.id, L.channel, `sample-${i + 1}`, L.name, L.phone]);
    const lastAt = at(L.msgs.at(-1)[2]);
    const lastCust = [...L.msgs].reverse().find(m => m[0] === 'customer');
    const cv = await one(`INSERT INTO conversations (business_id, contact_id, channel_type, tag, summary, lead_fields, owner_alert, unread, last_message_at, last_customer_at, created_at, ai_replies)
                          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [biz.id, ct.id, L.channel, L.tag, L.summary, L.lead, L.alert, L.unread, lastAt, lastCust ? at(lastCust[2]) : null, at(L.msgs[0][2]), L.msgs.filter(m => m[0] === 'ai').length]);
    for (const [k, [sender, body, mins]] of L.msgs.entries())
      await q(`INSERT INTO messages (conversation_id, sender, body, created_at) VALUES ($1,$2,$3,$4)`, [cv.id, sender, body, new Date(at(mins).getTime() + k * 1000)]);
    if (L.tag === 'hot') await q(`INSERT INTO notifications (business_id, conversation_id, kind, body) VALUES ($1,$2,$3,$4)`,
      [biz.id, cv.id, L.alert ? 'owner_needed' : 'hot_lead', `${L.name}: ${L.alert || L.summary}`]);
  }
  console.log(`  ✓ Added ${LEADS.length} sample leads`);
}

if (import.meta.url === `file://${process.argv[1]}`) { await addSamples(); await pool.end(); }
