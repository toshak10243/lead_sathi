const normalizedHeader = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function autoMapping(headers, options) {
  const aliases = {
    name: 'name', fullname: 'name', customername: 'name',
    phone: 'phone', mobile: 'phone', mobilenumber: 'phone', phonenumber: 'phone', contactnumber: 'phone',
    status: 'status', tag: 'status',
    channel: 'channel', channeltype: 'channel', source: 'channel',
    lookingfor: 'looking_for', requirement: 'looking_for', need: 'looking_for',
    budget: 'budget',
    preferredarea: 'preferred_area', location: 'preferred_area', area: 'preferred_area',
    notes: 'notes', summary: 'notes',
  };
  const customKeys = new Map();
  const customLabels = new Map();
  for (const [value, label] of options) {
    if (!value.startsWith('lead:')) continue;
    customKeys.set(normalizedHeader(value.slice(5)), value);
    customLabels.set(normalizedHeader(label), value);
  }
  return headers.map(header => {
    const key = normalizedHeader(header);
    return customKeys.get(key) || aliases[key] || customLabels.get(key) || '';
  });
}

export function parseCsv(text) {
  const records = [];
  let record = [];
  let cell = '';
  let quoted = false;

  const finishRecord = () => {
    record.push(cell);
    if (record.some(value => value.trim())) records.push(record);
    record = [];
    cell = '';
  };

  const source = String(text ?? '').replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"' && !cell) {
      quoted = true;
    } else if (char === ',') {
      record.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      finishRecord();
      if (char === '\r' && source[i + 1] === '\n') i++;
    } else {
      cell += char;
    }
  }
  if (quoted) throw new Error('The CSV has an unclosed quoted field.');
  if (cell || record.length) finishRecord();

  if (!records.length) throw new Error('The CSV file is empty.');
  const headers = records[0].map((value, index) => value.trim().replace(/^\uFEFF/, '') || `Column ${index + 1}`);
  if (!headers.some(header => header.trim())) throw new Error('The CSV needs a header row.');

  return {
    headers,
    rows: records.slice(1).map((values, index) => ({
      rowNumber: index + 2,
      cells: headers.map((_, column) => values[column] ?? ''),
    })),
  };
}

export function normalizePreviewPhone(value) {
  let digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

export function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+@\-\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}
