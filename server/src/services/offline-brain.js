// Used only when ANTHROPIC_API_KEY is not set, so the product can be tried end to end on a laptop.
// Returns the same shape as the Claude reply: {reply, lead, tag, summary, owner_alert}.
import { presetKey } from '../fields.js';

const inr = n => '₹' + Number(n).toLocaleString('en-IN');

function solar(t, lead) {
  const phone = (t.replace(/\s/g, '').match(/\d{10}/) || [])[0];
  const num = (t.match(/\d[\d,]{2,5}/) || [])[0];
  let reply, alert = '';
  if (phone) lead.phone = phone;
  if (num && !phone && /bill|बिल|aata|आता|\d{4}/.test(t)) {
    const n = parseInt(num.replace(/,/g, ''));
    const kw = n <= 2000 ? 2 : n <= 3500 ? 3 : 5;
    const price = { 2: 130000, 3: 185000, 5: 290000 }[kw], sub = kw >= 3 ? 78000 : 60000;
    lead.bill = inr(n); lead.capacity = kw + ' kW';
    reply = `${inr(n)} के बिल के लिए ${kw} kW सही रहेगा: ${inr(price)} − ${inr(sub)} subsidy = लगभग ${inr(price - sub)}। आप किस शहर में हैं, और छत अपनी है?`;
  } else if (/subsid|सब्सिडी/.test(t)) reply = 'PM Surya Ghar में subsidy सीधे bank account में आती है: 2 kW पर ₹60,000, 3 kW या ज़्यादा पर ₹78,000। आपका महीने का बिल कितना आता है?';
  else if (/emi|loan|किस्त/.test(t)) reply = 'हाँ जी, 0% down payment पर 5 साल तक की EMI मिलती है। आपका शहर और बिजली बिल बता दीजिए।';
  else if (/discount|offer|छूट|kam kar/.test(t)) { reply = 'Discount के बारे में owner खुद confirm करेंगे, मैंने उन्हें बता दिया है। तब तक बताइए, आपका बिल कितना आता है?'; alert = 'Customer is asking for a discount.'; }
  else if (/batter|बैटरी|off.?grid/.test(t)) { reply = 'Battery वाले system की जानकारी हमारी team confirm करके बताएगी। आपका शहर कौनसा है?'; alert = 'Asked about a battery / off-grid system.'; }
  else if (/kw|kitna|कितना|price|kharcha|खर्च|rate|padega/.test(t)) { reply = '3 kW system ₹1,85,000 का है, subsidy ₹78,000 के बाद लगभग ₹1,07,000। आपका बिल कितना आता है?'; lead.capacity ||= '3 kW'; }
  else if (/manager|call|baat karni/.test(t)) { reply = 'ज़रूर, मैंने owner को बता दिया है, वो जल्दी call करेंगे 🙏'; alert = 'Customer wants a call.'; }
  else if (/rent|kiray|किराय/.test(t)) { reply = 'किराये के घर में मकान-मालिक की permission ज़रूरी होती है। क्या owner से बात हो सकती है?'; lead.roof = 'Rented house'; }
  else if (/apna|अपना|own|haan|हाँ/.test(t) && !lead.roof) { reply = 'बढ़िया! Free site survey 48 घंटे में हो जाता है। कब तक लगवाने का plan है?'; lead.roof = 'Own roof'; }
  else {
    const city = ['jaipur', 'ajmer', 'sikar', 'alwar', 'tonk', 'dausa'].find(x => t.includes(x));
    if (city) { lead.city = city[0].toUpperCase() + city.slice(1); reply = `${lead.city} में हम service देते हैं 👍 आपका महीने का बिजली बिल कितना आता है?`; }
    else reply = 'नमस्ते! सही system बताने के लिए: आपका महीने का बिजली बिल लगभग कितना आता है?';
  }
  const filled = ['city', 'bill', 'roof'].filter(k => lead[k]).length;
  const tag = /rent/i.test(lead.roof || '') ? 'cold' : filled >= 2 ? 'hot' : 'warm';
  const summary = [lead.city && 'City: ' + lead.city, lead.bill && 'bill ' + lead.bill, lead.capacity && 'interested in ' + lead.capacity, lead.roof].filter(Boolean).join(', ');
  return { reply, lead, tag, summary, owner_alert: alert };
}

function realEstate(t, lead) {
  let reply, alert = '';
  const bhk = t.match(/([234])\s*bhk/); const budget = t.match(/(\d+(\.\d+)?)\s*(l|lakh|lac|cr|crore)/);
  if (bhk) lead.config = bhk[1] + ' BHK';
  if (budget) lead.budget = '₹' + budget[1] + (/c/.test(budget[3]) ? ' Cr' : ' L');
  if (/invest/.test(t)) lead.purpose = 'Investment'; else if (/rehne|self|khud|family|apne liye/.test(t)) lead.purpose = 'Self use';
  if (/visit|dekhn|site|kal|tomorrow|sunday|saturday/.test(t)) { lead.visit = 'Requested'; reply = 'ज़रूर! Site visit के लिए हमारी team आपको call करके time confirm करेगी 🙏'; alert = 'Customer wants a site visit.'; }
  else if (!lead.config) reply = 'नमस्ते! आप कितने BHK का flat देख रहे हैं: 2, 3 या 4 BHK?';
  else if (!lead.budget) reply = `${lead.config} के लिए आपका budget लगभग कितना है?`;
  else if (!lead.purpose) reply = 'खुद रहने के लिए ले रहे हैं या investment के लिए?';
  else reply = 'बढ़िया! Site visit कब करना चाहेंगे? Weekend पर भी visit हो जाती है।';
  const tag = lead.visit ? 'hot' : lead.config && lead.budget ? 'warm' : 'warm';
  const summary = ['config', 'budget', 'purpose', 'visit'].filter(k => lead[k]).map(k => `${k}: ${lead[k]}`).join(', ');
  return { reply, lead, tag, summary, owner_alert: alert };
}

export function offlineReply({ business, lead, history }) {
  const last = [...history].reverse().find(m => m.sender === 'customer');
  const t = String(last?.body || '').toLowerCase();
  const l = { ...(lead || {}) };
  const out = presetKey(business?.industry) === 'real_estate' ? realEstate(t, l) : solar(t, l);
  return { ...out, reply: out.reply + '\n\n(offline AI — add ANTHROPIC_API_KEY in server/.env for real AI replies)' };
}
