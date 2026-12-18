// Mirrors server/src/settings.js so the dashboard always has every key.
export const DEFAULT_SETTINGS = {
  ai: {
    tone: 'friendly', reply_delay_sec: 4, summary_language: 'English',
    qualify: [], max_ai_replies: 25,
    handoff_keywords: ['call me', 'manager', 'complaint', 'refund', 'baat karni hai'], pause_on_handoff: true,
    after_hours_note: 'Our team is offline right now and will call you in the morning.',
  },
  media_catalog: { max_images_per_reply: 3, share_prices: true },
  teams: { manager_can_view_payroll: false, auto_assign: true },
  privacy: { customer_days: 0, audit_days: 0, failed_job_days: 30 },
  positive_customers: {
    label: 'Positive Customers',
    positive_score_threshold: 50,
    score_rules: { budget_shared: 20 },
    themes: [
      { id: 'price-enquiry', name: 'Price Enquiry', description: 'Asked about price, rates, cost, or a discount.', enabled: true, confidence_threshold: 70, points: 20 },
      { id: 'call-requests', name: 'Call Requests', description: 'Asked for a call or callback, or shared a time to call.', enabled: true, confidence_threshold: 70, points: 30 },
      { id: 'site-visit', name: 'Site Visit / Appointment / Booking', description: 'Wants to visit, book, or meet.', enabled: true, confidence_threshold: 70, points: 40 },
      { id: 'ready-to-buy', name: 'Ready to Buy', description: 'Confirmed a requirement or asked about payment or availability.', enabled: true, confidence_threshold: 70, points: 30 },
    ],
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
