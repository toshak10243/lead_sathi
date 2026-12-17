// Offline fallback used only in demo mode when Claude isn't available.
// The real product uses server/src/services/ai.js.
export function localBrain(c, text) {
  const t = text.toLowerCase(); let reply;
  const phone = (text.replace(/\s/g, '').match(/\d{10}/) || [])[0];
  const num = (text.match(/\d[\d,]{2,5}/) || [])[0];
  if (phone) c.phone = '+91 ' + phone.slice(0, 5) + ' ' + phone.slice(5);
  const alertIt = a => { c.alert = a; };

  if (num && !phone && /bill|बिल|aata|आता|\d{4}/.test(t)) {
    const n = parseInt(num.replace(/,/g, ''));
    const kw = n <= 2000 ? 2 : n <= 3500 ? 3 : 5;
    const price = { 2: 130000, 3: 185000, 5: 290000 }[kw], sub = kw >= 3 ? 78000 : 60000;
    c.lead.bill = '₹' + n.toLocaleString('en-IN'); c.lead.capacity = kw + ' kW';
    reply = `₹${n.toLocaleString('en-IN')} के बिल के लिए ${kw} kW सही रहेगा: ₹${price.toLocaleString('en-IN')} − ₹${sub.toLocaleString('en-IN')} subsidy = लगभग ₹${(price - sub).toLocaleString('en-IN')}। आप किस शहर में हैं, और छत अपनी है?`;
  } else if (/subsid|सब्सिडी/.test(t)) {
    reply = 'PM Surya Ghar में subsidy सीधे bank account में आती है: 2 kW पर ₹60,000, 3 kW या ज़्यादा पर ₹78,000। Paperwork हम खुद करते हैं। आपका महीने का बिल कितना आता है?';
  } else if (/emi|loan|किस्त/.test(t)) {
    reply = 'हाँ जी, 0% down payment पर 5 साल तक की EMI मिलती है। आपका शहर और बिजली बिल बता दीजिए, सही plan बना देता हूँ।';
  } else if (/discount|offer|छूट|kam kar/.test(t)) {
    reply = 'Discount के बारे में हमारे owner Vikram ji खुद confirm करेंगे, मैंने उन्हें बता दिया है। तब तक बताइए, आपका बिल कितना आता है?';
    alertIt('Customer is asking for a discount. Not in the price list.');
  } else if (/batter|बैटरी|off.?grid/.test(t)) {
    reply = 'Battery वाले system की जानकारी हमारी team confirm करके बताएगी। हमारे standard packages on-grid हैं। आपका शहर कौनसा है?';
    alertIt('Asked about a battery / off-grid system. Not in the list.');
  } else if (/3\s?kw|kitna|कितना|price|kharcha|खर्च|rate|padega/.test(t)) {
    reply = '3 kW system ₹1,85,000 का है, subsidy ₹78,000 के बाद असल खर्च लगभग ₹1,07,000। ये ₹2,000–3,500 बिल वालों के लिए सही है। आपका बिल कितना आता है?';
    c.lead.capacity ||= '3 kW';
  } else if (/warrant|company|brand|panel/.test(t)) {
    reply = 'हम Tier-1 brands (Waaree / Adani) के panels लगाते हैं। Warranty: panels 25 साल, inverter 8 साल। आपका शहर कौनसा है?';
  } else if (/din|days|दिन|install|kab|कब/.test(t)) {
    reply = 'Order के 10–15 दिन में installation हो जाता है, और free site survey 48 घंटे में। आप कब तक लगवाना चाहते हैं?';
  } else if (/rent|kiray|किराय/.test(t)) {
    reply = 'किराये के घर में मकान-मालिक की permission ज़रूरी होती है। क्या owner से बात हो सकती है?'; c.lead.roof = 'Rented house';
  } else if (/apna|अपना|own|haan|हाँ/.test(t) && !c.lead.roof) {
    reply = 'बढ़िया! Free site survey 48 घंटे में हो जाता है। कब तक लगवाने का plan है?'; c.lead.roof = 'Own roof';
  } else {
    const city = ['jaipur', 'ajmer', 'sikar', 'alwar', 'tonk', 'dausa'].find(x => t.includes(x));
    if (city) { c.lead.city = city[0].toUpperCase() + city.slice(1); reply = `${c.lead.city} में हम service देते हैं 👍 आपका महीने का बिजली बिल लगभग कितना आता है?`; }
    else reply = 'ज़रूर, मैं मदद करता हूँ! सही system बताने के लिए: आपका महीने का बिजली बिल लगभग कितना आता है?';
  }
  const filled = ['city', 'bill', 'roof'].filter(k => c.lead[k]).length;
  c.tag = /rent/i.test(c.lead.roof || '') ? 'cold' : filled >= 2 ? 'hot' : 'warm';
  c.summary = [c.lead.city && 'City: ' + c.lead.city, c.lead.bill && 'bill ' + c.lead.bill, c.lead.capacity && 'interested in ' + c.lead.capacity, c.lead.roof].filter(Boolean).join(', ') + '.';
  return reply;
}
