import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMediaFile } from '../src/services/media-validation.js';

test('accepts files with supported MIME types and matching signatures', () => {
  assert.equal(validateMediaFile({ originalname: 'image.jpg', mimetype: 'image/jpeg', size: 3, buffer: Buffer.from([0xff, 0xd8, 0xff]) }).mediaType, 'image');
  const webp = Buffer.alloc(12);
  webp.write('RIFF', 0); webp.write('WEBP', 8);
  assert.equal(validateMediaFile({ originalname: 'image.webp', mimetype: 'image/webp', size: webp.length, buffer: webp }).mediaType, 'image');
  assert.equal(validateMediaFile({ originalname: 'clip.mp4', mimetype: 'video/mp4', size: 12, buffer: Buffer.from('0000ftypisom') }).mediaType, 'video');
  assert.equal(validateMediaFile({ originalname: 'catalog.pdf', mimetype: 'application/pdf', size: 5, buffer: Buffer.from('%PDF-') }).mediaType, 'document');
});

test('rejects MIME mismatches, disguised files, and media over channel limits', () => {
  assert.throws(() => validateMediaFile({ originalname: 'bad.jpg', mimetype: 'image/png', size: 3, buffer: Buffer.from('nope') }), /Unsupported file/);
  assert.throws(() => validateMediaFile({ originalname: 'bad.png', mimetype: 'image/png', size: 3, buffer: Buffer.from('nope') }), /contents do not match/);
  assert.throws(() => validateMediaFile({ originalname: 'large.mp4', mimetype: 'video/mp4', size: 16 * 1024 * 1024 + 1, buffer: Buffer.alloc(12) }), /16 MB limit/);
  const animatedWebp = Buffer.alloc(21);
  animatedWebp.write('RIFF', 0); animatedWebp.write('WEBP', 8); animatedWebp.write('VP8X', 12); animatedWebp[20] = 0x02;
  assert.throws(() => validateMediaFile({ originalname: 'animated.webp', mimetype: 'image/webp', size: animatedWebp.length, buffer: animatedWebp }), /static WebP/);
});
