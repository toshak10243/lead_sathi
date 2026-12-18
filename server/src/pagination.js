import { createHash } from 'node:crypto';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const bad = message => Object.assign(new Error(message), { status: 400 });

export function pageSize(value, fallback = 25, maximum = 1000) {
  if (value === undefined) return fallback;
  const size = Number(value);
  if (!Number.isInteger(size) || size < 1 || size > maximum) throw bad(`Limit must be between 1 and ${maximum}.`);
  return size;
}

export function searchText(value) {
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.trim().length > 120) throw bad('Search must be 120 characters or less.');
  return value.trim();
}

export function likePattern(value) {
  return `%${value.replace(/[\\%_]/g, '\\$&')}%`;
}

export function filterKey(filters) {
  return createHash('sha256').update(JSON.stringify(filters)).digest('hex').slice(0, 20);
}

export function encodeCursor({ at, id, rank, filter }) {
  return Buffer.from(JSON.stringify({ at, id, ...(rank === undefined ? {} : { rank }), filter })).toString('base64url');
}

export function decodeCursor(raw, filter, ranked = false) {
  if (!raw) return null;
  if (typeof raw !== 'string' || raw.length > 400 || !/^[A-Za-z0-9_-]+$/.test(raw)) throw bad('Invalid page cursor.');
  try {
    const cursor = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (cursor.filter !== filter || !uuid.test(cursor.id) || !timestamp.test(cursor.at) ||
      !Number.isFinite(Date.parse(cursor.at)) ||
      (ranked && (!Number.isInteger(cursor.rank) || cursor.rank < 0 || cursor.rank > 3))) {
      throw bad('Invalid page cursor.');
    }
    return cursor;
  } catch { throw bad('Invalid page cursor.'); }
}
