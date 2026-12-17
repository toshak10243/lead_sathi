import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCatalogKnowledge, rankCatalogForKnowledge, requestedMaxPrice, sanitizeCatalogReply, selectCatalogMedia } from '../src/services/catalog-matching.js';

const items = [
  { id: 'silk', name: 'Red Banarasi Silk Saree', category: 'Saree', price_min: 4200, price_max: 4800, description: 'Wedding collection', tags: ['red', 'silk'], stock_status: 'in_stock', media: [{ media_type: 'image', public_url: 'https://example.test/silk.jpg' }] },
  { id: 'cotton', name: 'Cotton Saree', category: 'Saree', price_min: 1200, price_max: 1500, description: 'Daily wear', tags: ['cotton'], stock_status: 'in_stock', media: [{ media_type: 'image', public_url: 'https://example.test/cotton.jpg' }] },
  { id: 'sold', name: 'Red silk saree', category: 'Saree', price_min: 3000, price_max: 4000, description: '', tags: ['red', 'silk'], stock_status: 'out_of_stock', media: [{ media_type: 'image', public_url: 'https://example.test/sold.jpg' }] },
];

test('selects only in-stock matching products within the requested budget', () => {
  const selected = selectCatalogMedia('Show me red silk sarees under 5000', items);
  assert.deepEqual(selected.map(result => result.item.id), ['silk']);
});

test('honors the configured image limit and requires a media request', () => {
  assert.deepEqual(selectCatalogMedia('What red silk sarees do you have?', items), []);
  const selected = selectCatalogMedia('Send red silk photos', [{
    ...items[0],
    media: Array.from({ length: 4 }, (_, i) => ({ id: String(i), media_type: 'image' })),
  }], { max_images_per_reply: 2 });
  assert.equal(selected[0].media.length, 2);
});

test('sends an in-stock catalog PDF for a catalog-only request', () => {
  const catalog = { id: 'catalog', name: 'Wedding collection catalog', stock_status: 'in_stock', media: [
    { media_type: 'image', id: 'cover' }, { media_type: 'document', id: 'pdf' },
  ] };
  const selected = selectCatalogMedia('Send me the catalog PDF', [catalog, items[2]]);
  assert.deepEqual(selected.map(result => result.media.map(asset => asset.id)), [['pdf']]);
  assert.deepEqual(selectCatalogMedia('Show me the catalog PDF', [{ ...catalog, stock_status: 'out_of_stock' }]), []);
});

test('finds a relevant item beyond the first 50 catalog entries', () => {
  const many = Array.from({ length: 75 }, (_, index) => ({ name: `Cotton item ${index}`, category: 'Cotton', stock_status: 'in_stock', media: [] }));
  many.push(items[0]);
  assert.equal(rankCatalogForKnowledge('red silk saree', many)[0].name, items[0].name);
  assert.equal(selectCatalogMedia('Show red silk saree photos', many)[0].item.name, items[0].name);
});

test('parses common Indian budget shorthand and hides disallowed prices', () => {
  assert.equal(requestedMaxPrice('Show sarees under 5k'), 5000);
  assert.equal(requestedMaxPrice('photos ₹4,500 ke neeche'), 4500);
  assert.match(formatCatalogKnowledge(items, false), /price: do not disclose/);
  assert.doesNotMatch(formatCatalogKnowledge(items, false), /4200/);
  assert.match(formatCatalogKnowledge(items, false), /OUT OF STOCK — never offer/);
});

test('prevents generated replies from offering unavailable items or disclosing disabled prices', () => {
  assert.match(sanitizeCatalogReply('The Red silk saree is available for ₹4,000.', items), /currently out of stock/);
  assert.match(sanitizeCatalogReply('Our red silk option is available.', items), /currently out of stock/);
  assert.equal(sanitizeCatalogReply('This is ₹4,000 or Rs. 3,500.', items, false), 'This is the price or the price.');
  assert.equal(sanitizeCatalogReply('The offer costs 4200.', items, false), 'The offer costs the price.');
  assert.equal(sanitizeCatalogReply('3 kW costs 185000.', [], false, '3 kW price ₹1,85,000'), '3 kW costs the price.');
});
