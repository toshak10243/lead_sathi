import { q } from '../db.js';

const AUTH_CODES = new Set([102,190]);
const PERMISSION_CODES = new Set([3,10]);

export function failureInfo(error) {
  const code = Number(error?.meta?.code ?? error?.code);
  if (AUTH_CODES.has(code)) return { code:'token_invalid', reason:'Meta access token is expired, revoked, or invalid. Reconnect this channel.' };
  if (PERMISSION_CODES.has(code) || (code >= 200 && code <= 299)) {
    return { code:'permission_denied', reason:'A required Meta permission is missing or revoked. Reconnect and approve access.' };
  }
  if ([4,17,341].includes(code)) return { code:'rate_limited', reason:'Meta rate limit reached. Retry after the limit resets.' };
  if (Number.isInteger(code) && code > 0) return { code:`meta_${code}`, reason:`Meta rejected the request (code ${code}). Check the channel and message.` };
  const message = String(error?.message || '');
  if (/channel is disconnected/i.test(message)) return { code:'disconnected', reason:'Channel is disconnected. Reconnect it before sending.' };
  if (/channel token missing/i.test(message)) return { code:'token_missing', reason:'Channel token is missing. Reconnect this channel.' };
  if (/messaging window closed/i.test(message)) return { code:'window_closed', reason:'The customer messaging window is closed. Use an approved template where available.' };
  if (/lead forms require/i.test(message)) return { code:'template_required', reason:'Lead forms require an approved WhatsApp template for the first message.' };
  return { code:'delivery_failed', reason:'Delivery failed. Check the channel and server logs.' };
}

export function webhookFailure(errors) {
  const first = Array.isArray(errors) ? errors[0] : null;
  const code = Number(first?.code);
  const info = failureInfo({ meta:{ code } });
  const title = String(first?.title || '').replace(/[\r\n\t]/g,' ')
    .replace(/Bearer\s+\S+/gi,'[credential]').replace(/\b\d{10,}\b/g,'[number]').slice(0,120);
  return { ...info, reason:title && Number.isInteger(code) && code > 0
    ? `Meta delivery failed (code ${code}): ${title}` : info.reason };
}

export async function recordChannelFailure(businessId, type, error) {
  const info = failureInfo(error);
  if (!['token_invalid','permission_denied','rate_limited','token_missing'].includes(info.code)) return info;
  await q(`UPDATE channels SET last_error_at=now(),last_error_code=$3,last_error_reason=$4
    WHERE business_id=$1 AND type=$2`,[businessId,type,info.code,info.reason]);
  return info;
}

export async function recordChannelSuccess(businessId, type) {
  await q(`UPDATE channels SET last_success_at=now(),last_error_at=NULL,last_error_code=NULL,last_error_reason=NULL
    WHERE business_id=$1 AND type=$2`,[businessId,type]);
}

export function channelHealth(row) {
  if (row.status !== 'connected') return { state:'disconnected', reason:'Reconnect this channel.' };
  if (row.type === 'website') return { state:'healthy', reason:'Website channel is connected.' };
  if (!row.has_token) return { state:'error', reason:'Channel token is missing. Reconnect.' };
  const expiry = [row.token_expires_at,row.data_access_expires_at].filter(Boolean).map(value => new Date(value).getTime());
  if (expiry.some(value => value <= Date.now())) return { state:'error', reason:'Token or data access has expired. Reconnect.' };
  if (row.last_error_code && ['token_invalid','permission_denied','token_missing'].includes(row.last_error_code)) {
    return { state:'error', reason:row.last_error_reason };
  }
  if (row.last_error_code) return { state:'warning', reason:row.last_error_reason };
  if (expiry.some(value => value <= Date.now()+7*86400000)) return { state:'warning', reason:'Token or data access expires within seven days.' };
  if (!row.health_checked_at && !row.last_success_at) return { state:'unknown', reason:'Check token health to verify this connection.' };
  return { state:'healthy', reason:'Token check or message delivery succeeded.' };
}
