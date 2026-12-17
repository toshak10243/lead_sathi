import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeIndianPhone, normalizeImportStatus, normalizeImportChannel } from '../src/lead-import.js';

test('normalizes valid Indian phone number formats', () => {
  assert.equal(normalizeIndianPhone('+91 98765-43210'), '9876543210');
  assert.equal(normalizeIndianPhone('098765 43210'), '9876543210');
  assert.equal(normalizeIndianPhone('9876543210'), '9876543210');
});

test('rejects invalid Indian phone numbers', () => {
  assert.equal(normalizeIndianPhone('1234567890'), null);
  assert.equal(normalizeIndianPhone('+1 202 555 0147'), null);
  assert.equal(normalizeIndianPhone(''), null);
});

test('normalizes blank, known, and invalid statuses', () => {
  assert.equal(normalizeImportStatus(''), 'new');
  assert.equal(normalizeImportStatus('Hot'), 'hot');
  assert.equal(normalizeImportStatus('Junk'), 'cold');
  assert.equal(normalizeImportStatus('qualified'), null);
});

test('preserves custom channels and canonicalizes known channels', () => {
  assert.equal(normalizeImportChannel(''), 'imported');
  assert.equal(normalizeImportChannel('WhatsApp'), 'whatsapp');
  assert.equal(normalizeImportChannel('Facebook'), 'messenger');
  assert.equal(normalizeImportChannel('Trade Show'), 'Trade Show');
});
