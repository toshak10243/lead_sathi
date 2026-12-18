// ONE webhook URL for everything Meta sends:  {PUBLIC_URL}/webhooks/meta
// Put this URL + META_VERIFY_TOKEN in: Meta App → WhatsApp → Configuration  AND  Meta App → Webhooks (Page + Instagram).
import { Router } from '../middleware/router.js';
import { config } from '../config.js';
import * as meta from '../services/meta.js';
import { handleInbound, findChannel } from '../services/agent.js';
import { one, q } from '../db.js';
import express from 'express';
import { callbackUrl, outcomeFromCallback, verifyTwilioSignature } from '../services/calling.js';
import { publish } from '../services/events.js';
import { webhookFailure, recordChannelFailure } from '../services/channel-health.js';

const r = Router();

r.post('/twilio/calls/:id', express.urlencoded({ extended: false }), async (req, res) => {
  const leg = req.query.leg;
  if (!['owner', 'customer'].includes(leg) || !/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.sendStatus(400);
  if (!verifyTwilioSignature(callbackUrl(req.params.id, leg), req.body, req.get('x-twilio-signature'))) return res.sendStatus(401);
  const result = outcomeFromCallback(leg, req.body);
  if (!result) return res.sendStatus(200);
  const call = await one('SELECT id, business_id, conversation_id, provider_sid FROM call_logs WHERE id=$1 AND via=$2', [req.params.id, 'twilio']);
  if (!call) return res.sendStatus(404);
  if (leg === 'owner' && call.provider_sid !== req.body.CallSid) return res.sendStatus(403);
  if (leg === 'customer' && req.body.ParentCallSid && call.provider_sid !== req.body.ParentCallSid) return res.sendStatus(403);
  const changed = await one(`UPDATE call_logs SET status=$2, duration_seconds=$3,
      ended_at=CASE WHEN $4 THEN now() ELSE ended_at END, updated_at=now()
    WHERE id=$1 AND ($5::boolean=false OR status='initiated')
      AND (status<>'connected' OR $2='connected')
      AND ($5::boolean=true OR ended_at IS NULL OR $4::boolean=true)
    RETURNING id`, [call.id, result.status, result.duration, result.terminal, !!result.owner]);
  if (changed) publish(call.business_id, 'call-log', { conversationId: call.conversation_id, callId: call.id });
  res.sendStatus(200);
});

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
    const statusChannel = await findChannel('phone_number_id',v.metadata?.phone_number_id);
    for (const status of v.statuses || []) {
      if (!['sent','delivered','read','failed'].includes(status.status)) continue;
      const failure = status.status === 'failed' ? webhookFailure(status.errors) : null;
      const changed = await q(`UPDATE messages m SET status=$2,error=$3
        FROM conversations c WHERE m.conversation_id=c.id AND m.provider_id=$1 AND m.status<>'local'
          AND (m.status<>'read' OR $2='failed') AND (m.status<>'delivered' OR $2 IN ('read','failed'))
        RETURNING c.business_id,m.conversation_id`,[status.id,status.status,failure?.reason || null]);
      for (const row of changed.rows) publish(row.business_id,'message',{ conversationId:row.conversation_id });
      if (failure && statusChannel && ['token_invalid','permission_denied'].includes(failure.code)) {
        await recordChannelFailure(statusChannel.business_id,'whatsapp',{ meta:{ code:status.errors?.[0]?.code } });
      }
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
