import { config } from '../config.js';

const storageUrl = path => `${config.media.supabaseUrl}/storage/v1/object/${encodeURIComponent(config.media.supabaseBucket)}/${path.split('/').map(encodeURIComponent).join('/')}`;

export function isMediaStorageConfigured() {
  return !!(config.media.supabaseUrl && config.media.supabaseServiceRoleKey);
}

export function publicMediaUrl(path) {
  return `${config.media.supabaseUrl}/storage/v1/object/public/${encodeURIComponent(config.media.supabaseBucket)}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

async function request(path, options) {
  if (!isMediaStorageConfigured()) {
    const error = new Error('Media storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on the server.');
    error.status = 503;
    throw error;
  }
  const response = await fetch(storageUrl(path), {
    ...options,
    signal: AbortSignal.timeout(30000),
    headers: {
      apikey: config.media.supabaseServiceRoleKey,
      Authorization: `Bearer ${config.media.supabaseServiceRoleKey}`,
      ...options.headers,
    },
  });
  if (!response.ok) {
    const detail = await response.text();
    const error = new Error(`Supabase Storage request failed (${response.status}): ${detail.slice(0, 300)}`);
    error.status = 502;
    throw error;
  }
}

export async function uploadMediaObject(path, file) {
  await request(path, {
    method: 'POST',
    headers: { 'Content-Type': file.mimetype, 'x-upsert': 'false', 'cache-control': 'public, max-age=31536000, immutable' },
    body: file.buffer,
  });
  return publicMediaUrl(path);
}

export async function deleteMediaObject(path) {
  await request(path, { method: 'DELETE' });
}
