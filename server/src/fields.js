// What the AI should find out, per industry. Keys are what lands in conversations.lead_fields
// (and in the webhook payload, e.g. for Nivaas). Same list lives in client/src/lib/fields.js.
export const PRESETS = {
  solar: [
    ['city', 'City / area', 'city or area'], ['bill', 'Electricity bill', 'monthly electricity bill'], ['roof', 'Roof', 'own roof or rented'],
    ['timeline', 'Timeline', 'when they want it'], ['capacity', 'Suggested system', null],
  ],
  real_estate: [
    ['config', 'Looking for', 'configuration (2/3/4 BHK)'], ['budget', 'Budget', 'budget'], ['location', 'Preferred area', 'preferred area or project'],
    ['purpose', 'Purpose', 'self use or investment'], ['timeline', 'Timeline', 'when they plan to buy'], ['visit', 'Site visit', 'a day and time for a site visit (store as ISO 8601 date-time)'],
  ],
  general: [
    ['need', 'Requirement', 'what they need'], ['city', 'City', 'city'], ['budget', 'Budget', 'budget'], ['timeline', 'Timeline', 'when they need it'],
  ],
};
export const presetKey = industry => (/real\s*estate|realty|builder|property/i.test(industry || '') ? 'real_estate' : /solar/i.test(industry || '') ? 'solar' : 'general');
export const fieldsFor = business => PRESETS[presetKey(business?.industry)];
