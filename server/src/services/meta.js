// Everything that talks to Meta's Graph API lives here.
import crypto from 'node:crypto';
import { config } from '../config.js';

import { decryptToken } from './crypto.js';

const G = config.meta.graph;

export async function inspectToken(encryptedToken) {
  if (!config.meta.appId || !config.meta.appSecret) throw new Error('Meta app credentials are not configured.');
  const token = decryptToken(encryptedToken);
  if (!token) throw Object.assign(new Error('Channel token is missing'),{ meta:{ code:190 } });
  const url = new URL(`${G}/debug_token`);
  url.searchParams.set('input_token',token);
  const response = await fetch(url,{
    headers:{ Authorization:`Bearer ${config.meta.appId}|${config.meta.appSecret}` },
    signal:AbortSignal.timeout(10000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.error) {
    const error = new Error('Meta token check failed');
    error.meta = result.error || {};
    throw error;
  }
  return result.data || {};
}

async function graph(path, { method = 'GET', token, body, query = {} } = {}) {
  const actualToken = decryptToken(token);
  const url = new URL(G + path);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  if (actualToken && method === 'GET') url.searchParams.set('access_token', actualToken);
  const res = await fetch(url, {
    method,
    signal: AbortSignal.timeout(10000),
    headers: {
      'Content-Type': 'application/json',
      ...(actualToken && method !== 'GET' ? { Authorization: `Bearer ${actualToken}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const err = new Error(data?.error?.message || `Graph ${res.status}`);
    err.meta = data?.error;
    throw err;
  }
  return data;
}

/** Verifies X-Hub-Signature-256 so only Meta can post to the webhook. */
export function verifySignature(rawBody, header) {
  if (!config.meta.appSecret) return false; // fail closed until Meta is configured
  if (!header) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', config.meta.appSecret).update(rawBody).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(header);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------- Sending ----------

export async function sendWhatsAppText(channel, to, text) {
  return graph(`/${channel.phone_number_id}/messages`, {
    method: 'POST', token: channel.access_token,
    body: { messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { body: text, preview_url: false } },
  });
}

export async function sendWhatsAppMedia(channel, to, asset, caption = '') {
  const type = asset.media_type === 'document' ? 'document' : asset.media_type;
  const attachment = { link: asset.public_url };
  if (caption) attachment.caption = caption;
  if (type === 'document') attachment.filename = asset.original_name;
  return graph(`/${channel.phone_number_id}/messages`, {
    method: 'POST', token: channel.access_token,
    body: { messaging_product: 'whatsapp', recipient_type: 'individual', to, type, [type]: attachment },
  });
}

/** First message to a lead-form phone number must be an approved template (24-hour rule). */
export async function sendWhatsAppTemplate(channel, to, name, params = []) {
  return graph(`/${channel.phone_number_id}/messages`, {
    method: 'POST', token: channel.access_token,
    body: {
      messaging_product: 'whatsapp', to, type: 'template',
      template: {
        name: config.meta.waLeadTemplate,
        language: { code: config.meta.waTemplateLang },
        components: params.length ? [{ type: 'body', parameters: params.map(t => ({ type: 'text', text: String(t) })) }] : [],
      },
    },
  });
}

/** Messenger and Instagram DMs both go through the Page's Send API. */
export async function sendPageMessage(channel, recipientId, text) {
  return graph(`/me/messages`, {
    method: 'POST', token: channel.access_token,
    body: { recipient: { id: recipientId }, messaging_type: 'RESPONSE', message: { text } },
  });
}

export async function sendPageMedia(channel, recipientId, asset) {
  const type = asset.media_type === 'document' ? 'file' : asset.media_type;
  return graph(`/me/messages`, {
    method: 'POST', token: channel.access_token,
    body: {
      recipient: { id: recipientId },
      messaging_type: 'RESPONSE',
      message: { attachment: { type, payload: { url: asset.public_url, is_reusable: true } } },
    },
  });
}

export async function markWhatsAppRead(channel, messageId) {
  return graph(`/${channel.phone_number_id}/messages`, {
    method: 'POST', token: channel.access_token,
    body: { messaging_product: 'whatsapp', status: 'read', message_id: messageId },
  }).catch(() => {});
}

// ---------- Reading ----------

export async function getLead(leadgenId, pageToken) {
  const lead = await graph(`/${leadgenId}`, { token: pageToken, query: { fields: 'field_data,ad_id,ad_name,campaign_name,form_id,created_time' } });
  const fields = {};
  for (const f of lead.field_data || []) fields[f.name] = (f.values || [])[0];
  return { ...lead, fields };
}

export async function getProfileName(channel, userId) {
  try {
    const p = await graph(`/${userId}`, { token: channel.access_token, query: { fields: 'name' } });
    return p.name;
  } catch { return null; }
}

// ---------- Connecting a business (OAuth — no passwords) ----------

/** Embedded Signup returns a short-lived `code`; swap it for a business token. */
export async function exchangeCode(code) {
  const r = await graph(`/oauth/access_token`, {
    query: { client_id: config.meta.appId, client_secret: config.meta.appSecret, code },
  });
  return r.access_token;
}

/** Turns a short-lived user token (Facebook Login) into a 60-day one. */
export async function longLivedUserToken(shortToken) {
  const r = await graph(`/oauth/access_token`, {
    query: { grant_type: 'fb_exchange_token', client_id: config.meta.appId, client_secret: config.meta.appSecret, fb_exchange_token: shortToken },
  });
  return r.access_token;
}

export async function setupWhatsAppNumber({ token, wabaId, phoneNumberId }) {
  // 1) our app starts receiving this WABA's webhooks
  await graph(`/${wabaId}/subscribed_apps`, { method: 'POST', token });
  // 2) register the number on Cloud API (ignored if it is already registered)
  await graph(`/${phoneNumberId}/register`, {
    method: 'POST', token, body: { messaging_product: 'whatsapp', pin: config.meta.waRegisterPin },
  }).catch(e => { if (!/already registered/i.test(e.message)) throw e; });
  const info = await graph(`/${phoneNumberId}`, { token, query: { fields: 'display_phone_number,verified_name,quality_rating' } });
  return info;
}

export async function listPages(userToken) {
  const r = await graph(`/me/accounts`, { token: userToken, query: { fields: 'id,name,access_token,instagram_business_account{id,username}' } });
  return r.data || [];
}

export async function subscribePage(page) {
  // messages → Messenger & Instagram DMs, leadgen → Lead Ads forms
  await graph(`/${page.id}/subscribed_apps`, {
    method: 'POST', token: page.access_token,
    query: { subscribed_fields: 'messages,messaging_postbacks,leadgen' },
  });
}
