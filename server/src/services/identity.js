const placeholders = /^(test customer|customer|sample customer|unknown)$/i;
export function customerName(current, extracted) {
  const value = typeof extracted === 'string' ? extracted.trim().slice(0,100) : '';
  if (!value || placeholders.test(value)) return current && !placeholders.test(current) ? current : null;
  return value;
}
export function customerPhone(value) {
  if (typeof value !== 'string') return null;
  const digits = value.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}
