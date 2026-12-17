import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';

export const callingReady = () => Boolean(
  /^AC[0-9a-f]{32}$/i.test(config.calling.twilioAccountSid) &&
  config.calling.twilioAuthToken &&
  /^\+[1-9]\d{7,14}$/.test(config.calling.twilioFromNumber) &&
  /^https:\/\//.test(config.publicUrl),
);

export function e164(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  return /^[1-9]\d{10,14}$/.test(digits) ? `+${digits}` : null;
}

export function twilioSignature(url, params, authToken = config.calling.twilioAuthToken) {
  const signed = url + Object.keys(params).sort().map(key => `${key}${params[key]}`).join('');
  return createHmac('sha1', authToken).update(signed).digest('base64');
}

export function verifyTwilioSignature(url, params, received) {
  if (!callingReady() || !received) return false;
  const expected = Buffer.from(twilioSignature(url, params));
  const actual = Buffer.from(received);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function callbackUrl(callId, leg) {
  return `${config.publicUrl.replace(/\/$/, '')}/webhooks/twilio/calls/${callId}?leg=${leg}`;
}

export async function placeOwnerFirstCall({ callId, ownerPhone, customerPhone }) {
  if (!callingReady()) throw new Error('Twilio calling is not configured');
  const owner = e164(ownerPhone), customer = e164(customerPhone);
  if (!owner || !customer) throw new Error('A valid owner and customer phone number are required');
  const account = config.calling.twilioAccountSid;
  const voice = `<Response><Dial answerOnBridge="true"><Number statusCallback="${callbackUrl(callId, 'customer').replaceAll('&', '&amp;')}" statusCallbackEvent="answered completed">${customer}</Number></Dial></Response>`;
  const form = new URLSearchParams({
    To: owner,
    From: config.calling.twilioFromNumber,
    Twiml: voice,
    StatusCallback: callbackUrl(callId, 'owner'),
    StatusCallbackEvent: 'completed',
    StatusCallbackMethod: 'POST',
  });
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${account}/Calls.json`, {
    method: 'POST',
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: `Basic ${Buffer.from(`${account}:${config.calling.twilioAuthToken}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.sid) throw new Error(result.message || `Twilio returned ${response.status}`);
  return result.sid;
}

export function outcomeFromCallback(leg, params) {
  const state = params.CallStatus;
  if (leg === 'customer') {
    if (state === 'in-progress') return { status: 'connected', duration: null, terminal: false };
    if (state === 'completed') return { status: 'connected', duration: Math.min(86400, Math.max(0, Number(params.CallDuration) || 0)), terminal: true };
    if (['busy', 'failed', 'no-answer', 'canceled'].includes(state)) return { status: 'no_answer', duration: null, terminal: true };
  } else if (leg === 'owner' && ['busy', 'failed', 'no-answer', 'canceled', 'completed'].includes(state)) {
    return { status: state === 'completed' ? 'no_answer' : 'missed', duration: null, terminal: true, owner: true };
  }
  return null;
}
