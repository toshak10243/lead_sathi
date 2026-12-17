import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../src/settings.js';
import { settingsSchema } from '../src/middleware/validator.js';

test('media sharing settings have safe defaults and enforce supported limits', () => {
  assert.equal(DEFAULT_SETTINGS.media_catalog.max_images_per_reply, 3);
  assert.equal(DEFAULT_SETTINGS.media_catalog.share_prices, true);
  assert.equal(settingsSchema.safeParse(DEFAULT_SETTINGS).success, true);
  assert.equal(settingsSchema.safeParse({
    ...DEFAULT_SETTINGS,
    media_catalog: { max_images_per_reply: 11, share_prices: false },
  }).success, false);
});

test('positive customer themes validate thresholds, scores, and unique identifiers', () => {
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.positive_customers.themes[0].confidence_threshold = 101;
  assert.equal(settingsSchema.safeParse(settings).success, false);

  const duplicate = structuredClone(DEFAULT_SETTINGS);
  duplicate.positive_customers.themes[1].id = duplicate.positive_customers.themes[0].id;
  assert.equal(settingsSchema.safeParse(duplicate).success, false);
  assert.equal(settingsSchema.safeParse(DEFAULT_SETTINGS).success, true);
});
