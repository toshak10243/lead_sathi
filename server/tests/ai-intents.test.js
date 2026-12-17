import test from 'node:test';
import assert from 'node:assert/strict';
import { parseJson } from '../src/services/ai.js';

test('AI reply parsing normalizes fractional intent confidence and preserves the reply', () => {
  const parsed = parseJson(JSON.stringify({
    reply: 'Thanks for asking.',
    intent_signals: [{ theme_id: 'price-enquiry', confidence: 0.94, reason: 'Asked about price.', score_keys: [] }],
  }));
  assert.equal(parsed.reply, 'Thanks for asking.');
  assert.equal(parsed.intent_signals[0].confidence, 94);
});

test('invalid optional intent output does not discard an otherwise valid AI reply', () => {
  const parsed = parseJson(JSON.stringify({
    reply: 'The team will confirm.',
    intent_signals: [{ theme_id: 'price-enquiry', confidence: 120, reason: 'invalid confidence' }],
  }));
  assert.equal(parsed.reply, 'The team will confirm.');
  assert.deepEqual(parsed.intent_signals, []);
});
