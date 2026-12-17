import test from 'node:test';
import assert from 'node:assert/strict';
import { autoMapping, csvCell, normalizePreviewPhone, parseCsv } from './csv.js';

test('maps exported columns and preserves industry fields on re-import', () => {
  const headers = ['name', 'phone', 'status', 'channel', 'looking_for', 'budget', 'preferred_area', 'notes', 'config', 'location'];
  const options = [['name', 'Name'], ['phone', 'Phone'], ['status', 'Status'], ['channel', 'Channel'],
    ['looking_for', 'Looking for'], ['budget', 'Budget'], ['preferred_area', 'Preferred area'], ['notes', 'Notes'],
    ['lead:config', 'Looking for'], ['lead:location', 'Preferred area']];
  assert.deepEqual(autoMapping(headers, options),
    ['name', 'phone', 'status', 'channel', 'looking_for', 'budget', 'preferred_area', 'notes', 'lead:config', 'lead:location']);
});

test('parses BOM, quoted commas, escaped quotes, and multiline values', () => {
  const parsed = parseCsv('\uFEFFname,phone,notes\r\nAsha,+91 98765-43210,"Asked, follow up"\r\nRavi,9876543210,"Said ""yes""\nplease call"');
  assert.deepEqual(parsed.headers, ['name', 'phone', 'notes']);
  assert.deepEqual(parsed.rows[0], { rowNumber: 2, cells: ['Asha', '+91 98765-43210', 'Asked, follow up'] });
  assert.equal(parsed.rows[1].cells[2], 'Said "yes"\nplease call');
});

test('rejects unclosed quoted CSV fields', () => {
  assert.throws(() => parseCsv('name,notes\nAsha,"not closed'), /unclosed quoted field/);
});

test('normalizes Indian phone previews and escapes spreadsheet formulas', () => {
  assert.equal(normalizePreviewPhone('+91 98765-43210'), '9876543210');
  assert.equal(normalizePreviewPhone('1234'), null);
  assert.equal(csvCell('=1+1'), '"\'=1+1"');
  assert.equal(csvCell('safe "text"'), '"safe ""text"""');
});
