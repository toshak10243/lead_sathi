import { config } from '../config.js';

export function emailReady() {
  return Boolean(config.email.apiKey && config.email.from);
}

export async function sendAccountEmail(to, kind, token) {
  if (!emailReady()) throw Object.assign(new Error('Account email is not configured.'), { status: 503 });
  const url = new URL(config.clientUrl);
  url.hash = `${kind === 'verify_email' ? 'verify' : 'reset'}=${encodeURIComponent(token)}`;
  const action = kind === 'verify_email' ? 'Verify your email' : 'Reset your password';
  const expiry = kind === 'verify_email' ? '24 hours' : '1 hour';
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Bearer ${config.email.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: config.email.from, to: [to], subject: `LeadSathi: ${action}`,
      text: `${action}: ${url.toString()}\n\nThis link expires in ${expiry}. If you did not request it, ignore this email.` }),
  });
  if (!response.ok) throw Object.assign(new Error('Could not send account email. Please try again.'), { status: 503 });
}
