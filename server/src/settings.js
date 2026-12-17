// Every business gets these defaults; whatever they change in Settings is merged on top.
export const DEFAULT_SETTINGS = {
  ai: {
    tone: 'friendly',              // friendly | formal | short
    reply_delay_sec: 4,            // small pause so replies feel human
    summary_language: 'English',   // language of summaries & alerts for the owner
    qualify: [],                   // keys from fields.js to ask about; empty = all for the industry, plus phone
    max_ai_replies: 25,            // after this many replies in one chat, hand over to a human
    handoff_keywords: ['call me', 'manager', 'complaint', 'refund', 'baat karni hai'],
    pause_on_handoff: true,        // stop AI in that chat when a keyword appears
    after_hours_note: 'Our team is offline right now and will call you in the morning.',
  },
  hours: { start: '10:00', end: '19:00', days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'] },
  followups: { enabled: true, after_hours: 4, max: 2 },
  alerts: { hot_whatsapp: true, owner_needed_whatsapp: true, new_lead_whatsapp: false, daily_summary: true, daily_summary_time: '09:00', email: '' },
  integrations: { webhook_url: '', google_sheet_url: '', crm: 'none' },
};

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
export function merge(base, over) {
  if (!isObj(over)) return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) if (!['__proto__','constructor','prototype'].includes(k)) out[k] = isObj(v) && isObj(base[k]) ? merge(base[k], v) : v;
  return out;
}
export const settingsOf = business => merge(DEFAULT_SETTINGS, business?.settings || {});

/** Is the office open right now (India time)? */
export function isOpen(s, now = new Date()) {
  const ist = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const day = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][ist.getDay()];
  const hm = ist.toTimeString().slice(0, 5);
  return s.hours.days.includes(day) && hm >= s.hours.start && hm < s.hours.end;
}
