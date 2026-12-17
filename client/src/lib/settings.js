// Mirrors server/src/settings.js so the dashboard always has every key.
export const DEFAULT_SETTINGS = {
  ai: {
    tone: 'friendly', reply_delay_sec: 4, summary_language: 'English',
    qualify: [], max_ai_replies: 25,
    handoff_keywords: ['call me', 'manager', 'complaint', 'refund', 'baat karni hai'], pause_on_handoff: true,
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
  for (const [k, v] of Object.entries(over)) out[k] = isObj(v) && isObj(base[k]) ? merge(base[k], v) : v;
  return out;
}
export const withDefaults = s => merge(DEFAULT_SETTINGS, s || {});
