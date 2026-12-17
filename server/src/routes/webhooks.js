// ONE webhook URL for everything Meta sends:  {PUBLIC_URL}/webhooks/meta
// Put this URL + META_VERIFY_TOKEN in: Meta App → WhatsApp → Configuration  AND  Meta App → Webhooks (Page + Instagram).
import { Router } from '../middleware/router.js';
import { config } from '../config.js';
import * as meta from '../services/meta.js';
import { handleInbound, findChannel } from '../services/agent.js';
import { one, q } from '../db.js';

const r = Router();

// 1) Meta checks the URL once when you save it
r.get('/meta', (req, res) => {
  const ok = req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === config.meta.verifyToken;
  return ok ? res.status(200).send(req.query['hub.challenge']) : res.sendStatus(403);
});

import { storeInbound } from '../services/inbound.js';

export async function processMetaBody(body) {
  if (body.object === 'whatsapp_business_account') await onWhatsApp(body);
  else if (body.object === 'page') await onPage(body);
  else if (body.object === 'instagram') await onInstagram(body);
}

r.post('/meta', async (req,res) => {
  if (!meta.verifySignature(req.rawBody,req.get('x-hub-signature-256'))) return res.sendStatus(401);
  if (!req.body || !['whatsapp_business_account','page','instagram'].includes(req.body.object)) return res.sendStatus(400);
  // Acknowledge only after the event is durably committed, never before.
  await storeInbound(req.body);
  res.sendStatus(200);
});

async function onWhatsApp(body) {
  for (const entry of body.entry || []) for (const ch of entry.changes || []) {
    const v = ch.value || {};
    for (const status of v.statuses || []) {
      if (!['sent','delivered','read','failed'].includes(status.status)) continue;
      await q(`UPDATE messages SET status=$2,error=CASE WHEN $2='failed' THEN 'Provider reported delivery failure' ELSE NULL END
        WHERE provider_id=$1 AND status<>'local' AND (status<>'read' OR $2='failed') AND (status<>'delivered' OR $2 IN ('read','failed'))`,[status.id,status.status]);
    }
    if (!v.messages) continue;
    const channel = await findChannel('phone_number_id', v.metadata?.phone_number_id);
    if (!channel) continue;
    const names = Object.fromEntries((v.contacts || []).map(c => [c.wa_id, c.profile?.name]));
    for (const m of v.messages) {
      const text = m.text?.body || m.button?.text || m.interactive?.button_reply?.title || m.interactive?.list_reply?.title
        || (m.type === 'image' ? '[Photo]' : m.type === 'audio' ? '[Voice note]' : m.type === 'location' ? '[Location]' : `[${m.type}]`);
      // Click-to-WhatsApp ads put the ad info in `referral`
      const adSource = m.referral ? { ad_id: m.referral.source_id, headline: m.referral.headline, source: m.referral.source_type } : null;
      meta.markWhatsAppRead(channel, m.id);
      await handleInbound({ awaitReply: true, channel, externalId: m.from, name: names[m.from], phone: m.from, text, externalMsgId: m.id, adSource });
    }
  }
}

async function onPage(body) {
  for (const entry of body.entry || []) {
    // Messenger DMs
    for (const ev of entry.messaging || []) {
      if (!ev.message || ev.message.is_echo) continue;
      const channel = await findChannelForPage(entry.id, 'messenger');
      if (!channel) continue;
      const name = await meta.getProfileName(channel, ev.sender.id);
      await handleInbound({ awaitReply: true,
        channel, externalId: ev.sender.id, name, text: ev.message.text || '[Attachment]', externalMsgId: ev.message.mid,
        adSource: ev.message.referral || ev.referral ? { ad_id: (ev.message.referral || ev.referral).ad_id } : null,
      });
    }
    // Lead Ads forms
    for (const ch of entry.changes || []) {
      if (ch.field !== 'leadgen') continue;
      const channel = await findChannelForPage(ch.value.page_id, 'leadform');
      if (!channel) continue;
      await onLeadForm(channel, ch.value.leadgen_id);
    }
  }
}

async function onInstagram(body) {
  for (const entry of body.entry || []) for (const ev of entry.messaging || []) {
    if (!ev.message || ev.message.is_echo) continue;
    const channel = await findChannel('ig_user_id', entry.id);
    if (!channel) continue;
    await handleInbound({ awaitReply: true, channel, externalId: ev.sender.id, text: ev.message.text || '[Attachment]', externalMsgId: ev.message.mid });
  }
}

async function findChannelForPage(pageId, type) {
  return one(`SELECT * FROM channels WHERE page_id = $1 AND type = $2 AND status = 'connected'`, [pageId, type]);
}

async function onLeadForm(channel, leadgenId) {
  const lead = await meta.getLead(leadgenId, channel.access_token);
  const f = lead.fields;
  const name = f.full_name || f.name || [f.first_name, f.last_name].filter(Boolean).join(' ');
  const phone = (f.phone_number || f.phone || '').replace(/\D/g, '');
  const summaryLine = Object.entries(f).map(([k, v]) => `${k}: ${v}`).join(' · ');
  const result = await handleInbound({ awaitReply: true,
    channel, externalId: leadgenId, name, phone, text: `[Lead form] ${summaryLine}`, externalMsgId: `lead_${leadgenId}`,
    adSource: { ad_id: lead.ad_id, ad_name: lead.ad_name, campaign: lead.campaign_name },
  });
  // Outside the 24-hour window, WhatsApp only allows an approved template as the first message.
  const wa = await one(`SELECT * FROM channels WHERE business_id = $1 AND type = 'whatsapp' AND status = 'connected'`, [channel.business_id]);
  if (result && !result.duplicate && wa && phone && config.meta.waLeadTemplate) {
    await meta.sendWhatsAppTemplate(wa, phone, config.meta.waLeadTemplate, [name || 'जी']).catch(e => console.error('[template]', e.message));
  }
  return result;
}

export default r;
