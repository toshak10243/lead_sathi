import https from 'node:https';
import dns from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const privateV4 = new BlockList();
const privateV6 = new BlockList();
for (const [ip, prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.168.0.0',16],['192.0.0.0',24],['192.0.2.0',24],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]]) privateV4.addSubnet(ip,prefix,'ipv4');
for (const [ip, prefix] of [['::',96],['::ffff:0:0',96],['64:ff9b::',96],['100::',64],['2001::',32],['2001:db8::',32],['2002::',16],['fc00::',7],['fe80::',10],['ff00::',8]]) privateV6.addSubnet(ip,prefix,'ipv6');

export function publicAddress(address) {
  const family = isIP(address);
  return !!family && !(family === 4 ? privateV4 : privateV6).check(address, family === 4 ? 'ipv4' : 'ipv6');
}

export async function webhookTarget(raw) {
  let url;
  try { url = new URL(raw); } catch { throw new Error('Enter a valid HTTPS webhook URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || url.hash) {
    throw new Error('Webhook must use HTTPS on port 443 without URL credentials or a fragment.');
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(hostname) ? [{ address: hostname, family: isIP(hostname) }] : await dns.lookup(hostname, { all: true });
  if (!addresses.length || addresses.some(a => !publicAddress(a.address))) throw new Error('Webhook must point to a public internet address.');
  return { url, ...addresses[0] };
}

// Pin the validated DNS address for this connection; never follow redirects.
export async function requestJson(raw, {method='POST',body:payload,headers={},eventId}={}) {
  const { url, address, family } = await webhookTarget(raw);
  const body = payload === undefined ? undefined : JSON.stringify(payload);
  return new Promise((resolve, reject) => {
    const request = https.request(url, {
      method, agent: false,
      lookup: (_host, options, callback) => options.all ? callback(null, [{ address, family }]) : callback(null, address, family),
      headers: { 'Content-Type': 'application/json', ...(body ? {'Content-Length':Buffer.byteLength(body)} : {}), ...(eventId ? {'X-LeadSathi-Event-Id':eventId,'Idempotency-Key':eventId} : {}), ...headers },
    }, response => {
      let text = '';
      response.on('data', chunk => { text += chunk.toString(); if (Buffer.byteLength(text)>1024*1024) request.destroy(new Error('CRM response too large')); });
      response.on('error', reject);
      response.on('end', () => {
        if (response.statusCode < 200 || response.statusCode >= 300) return reject(new Error(`CRM returned HTTP ${response.statusCode}`));
        let data = {};
        try { data = JSON.parse(text); } catch { /* generic webhooks may return plain text */ }
        if (data.ok === false || data.skipped || data.error) return reject(new Error('CRM did not accept this lead. Check its required fields.'));
        resolve({ status: response.statusCode, data });
      });
    });
    const timeout = setTimeout(() => request.destroy(new Error('CRM request timed out')), 10000);
    request.once('close', () => clearTimeout(timeout));
    request.once('error', reject);
    request.end(body);
  });
}

export async function postWebhook(raw,payload,eventId) {
  const result=await requestJson(raw,{body:payload,eventId});
  return {status:result.status,leadId:result.data.lead_id || null};
}
