export function normalizeIndianPhone(value) {
  let digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

export function normalizeImportStatus(value) {
  const status = String(value ?? '').trim().toLowerCase();
  if (!status) return 'new';
  if (status === 'junk') return 'cold';
  return ['new', 'hot', 'warm', 'cold'].includes(status) ? status : null;
}

export function normalizeImportChannel(value) {
  const channel = String(value ?? '').trim();
  if (!channel) return 'imported';
  const normalized = channel.toLowerCase().replace(/[\s_-]+/g, '');
  const known = {
    whatsapp: 'whatsapp',
    instagram: 'instagram',
    messenger: 'messenger',
    facebook: 'messenger',
    fb: 'messenger',
    leadform: 'leadform',
    leadgen: 'leadform',
    form: 'leadform',
    website: 'website',
    web: 'website',
    imported: 'imported',
  };
  return known[normalized] || channel.slice(0, 100);
}
