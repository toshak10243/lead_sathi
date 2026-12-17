// Same list as server/src/fields.js: what the AI collects, per industry.
export const PRESETS = {
  solar: [['city', 'City / area', 'City / area'], ['bill', 'Electricity bill', 'Monthly electricity bill'], ['roof', 'Roof', 'Own roof or rented'], ['timeline', 'Timeline', 'When they want it'], ['capacity', 'Suggested system', null]],
  real_estate: [['config', 'Looking for', 'Configuration (2/3/4 BHK)'], ['budget', 'Budget', 'Budget'], ['location', 'Preferred area', 'Preferred area / project'], ['purpose', 'Purpose', 'Self use or investment'], ['timeline', 'Timeline', 'When they plan to buy'], ['visit', 'Site visit', 'Site visit day & time']],
  general: [['need', 'Requirement', 'What they need'], ['city', 'City', 'City'], ['budget', 'Budget', 'Budget'], ['timeline', 'Timeline', 'When they need it']],
};
export const presetKey = industry => (/real\s*estate|realty|builder|property/i.test(industry || '') ? 'real_estate' : /solar/i.test(industry || '') ? 'solar' : 'general');
export const fieldsFor = industry => PRESETS[presetKey(industry)];
/** [key,label] pairs for a business object (server sends lead_fields; demo falls back on industry). */
export const leadFields = business => business?.lead_fields?.length ? business.lead_fields.map(f => [f.key, f.label]) : fieldsFor(business?.industry).map(f => [f[0], f[1]]);
