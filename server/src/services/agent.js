import { pool, one, many, q, withTransaction } from '../db.js';
import { analyzeIntentSignals, generateReply } from './ai.js';
import * as meta from './meta.js';
import { publish } from './events.js';
import { notifyOwner } from './notify.js';
import { failureInfo, recordChannelFailure, recordChannelSuccess } from './channel-health.js';
import { settingsOf } from '../settings.js';
import { fieldsFor } from '../fields.js';
import { aiQueue } from './queue.js';

import { enqueueCrmSync } from './crm.js';
import { customerName, customerPhone } from './identity.js';
import { assignNewLead } from './lead-assignment.js';
import { formatCatalogKnowledge, rankCatalogForKnowledge, sanitizeCatalogReply, selectCatalogMedia } from './catalog-matching.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function findChannel(where, value) {
  return one(`SELECT * FROM channels WHERE ${where} = $1 AND status = 'connected' LIMIT 1`, [value]);
}

async function upsertConversation({ businessId, channelType, externalId, name, phone, adSource }) {
  return await withTransaction(async (client) => {
    const contactRes = await client.query(
      `INSERT INTO contacts (business_id, channel_type, external_id, name, phone)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (business_id, channel_type, external_id)
       DO UPDATE SET name = COALESCE(contacts.name, EXCLUDED.name), phone = COALESCE(contacts.phone, EXCLUDED.phone)
       RETURNING *`,
      [businessId, channelType, externalId, name || null, phone || null]);
    const contact = contactRes.rows[0];

    const convRes = await client.query(
      `INSERT INTO conversations (business_id, contact_id, channel_type, ad_source)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (contact_id) DO UPDATE SET ad_source = COALESCE(conversations.ad_source, EXCLUDED.ad_source)
       RETURNING *, (xmax = 0) AS inserted`,
      [businessId, contact.id, channelType, adSource || null]);
    const conv = convRes.rows[0];
    if (conv.inserted) conv.assigned_to=await assignNewLead(client,businessId,conv.id);

    return { contact, conv };
  });
}

export async function saveMessage(conversationId, sender, body, externalId = null, delivery = {}, db = null) {
  if (!db) return withTransaction(client => saveMessage(conversationId, sender, body, externalId, delivery, client));
  const { rows: [msg] } = await db.query(
    `INSERT INTO messages (conversation_id, sender, body, external_id, status, provider_id, error, media) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT DO NOTHING RETURNING *`,
    [conversationId, sender, body, externalId, delivery.status || 'sent', delivery.providerId || null, delivery.error || null, JSON.stringify(delivery.media || [])]);
  if (!msg) return null; // duplicate webhook delivery
  if (sender === 'customer') {
    await db.query(`INSERT INTO intent_jobs(message_id,business_id,conversation_id)
      SELECT $1,c.business_id,c.id FROM conversations c WHERE c.id=$2
      ON CONFLICT (message_id) DO NOTHING`, [msg.id,conversationId]);
  }
  await db.query(
    `UPDATE conversations SET last_message_at = now(),
       unread = CASE WHEN $2 = 'customer' THEN true ELSE unread END,
       last_customer_at = CASE WHEN $2 = 'customer' THEN now() ELSE last_customer_at END,
       reminder_steps = CASE WHEN $2 = 'customer' THEN '{}' ELSE reminder_steps END,
       sales_due_at = CASE WHEN $2 IN ('customer','owner') AND $3 <> 'failed' THEN NULL ELSE sales_due_at END,
       followups = CASE WHEN $2 = 'customer' THEN 0 ELSE followups END
     WHERE id = $1`, [conversationId, sender, msg.status]);
  return msg;
}

async function pauseAI(conv, reason) {
  await q(`UPDATE conversations SET ai_enabled = false, automation_version = automation_version + 1, owner_alert = $2 WHERE id = $1`, [conv.id, reason]);
  const m = await saveMessage(conv.id, 'system', `AI paused: ${reason}`);
  publish(conv.business_id, 'message', { conversationId: conv.id, message: m });
  await notifyOwner(conv.business_id, conv.id, 'owner_needed', reason);
}

/** Called by every webhook (WhatsApp, Instagram, Messenger, website widget). */
export async function handleInbound({ channel, externalId, name, phone, text, externalMsgId, adSource, awaitReply = false }) {
  if (!channel) throw new Error('Channel not found');
  const { contact, conv } = await upsertConversation({
    businessId: channel.business_id, channelType: channel.type, externalId, name, phone, adSource,
  });
  const msg = await saveMessage(conv.id, 'customer', text, externalMsgId);
  const duplicate = !msg;
  if (msg) publish(channel.business_id, 'message', { conversationId: conv.id, message: msg });

  const { n } = await one(`SELECT count(*)::int AS n FROM messages WHERE conversation_id = $1`, [conv.id]);
  if (n === 1 && !duplicate) {
    await notifyOwner(channel.business_id, conv.id, 'new_lead', `New inquiry (${channel.type}): ${name || contact.phone || 'Customer'}: "${text.slice(0, 80)}"`);
  }
  if (!conv.ai_enabled) {
    return { conv, reply: null };
  }

  // Hand-over rules from Settings → AI agent
  const business = await one(`SELECT * FROM businesses WHERE id = $1`, [conv.business_id]);
  const s = settingsOf(business);
  const lower = text.toLowerCase();
  const hit = s.ai.handoff_keywords.find(k => k && lower.includes(k.toLowerCase()));
  if (hit && s.ai.pause_on_handoff) {
    await pauseAI(conv, `Customer wrote "${hit}". Please reply yourself.`);
    return { conv, reply: null };
  }
  if (conv.ai_replies >= s.ai.max_ai_replies) {
    await pauseAI(conv, `AI has replied ${conv.ai_replies} times. A human should take over.`);
    return { conv, reply: null };
  }

  if (s.ai.reply_delay_sec > 0) await sleep(Math.min(30, s.ai.reply_delay_sec) * 1000);

  // For website widget: synchronous resolution; for Meta (WhatsApp/Instagram): queued
  if (awaitReply || channel.type === 'website' || channel.status === 'test') {
    return { conv, duplicate, reply: await processAiReply(conv.id, channel) };
  } else {
    aiQueue.add({ conversationId: conv.id, channel });
    return { conv, reply: null };
  }
}

/** Generate + send the AI reply for a conversation. Also used for follow-ups and queue worker. */
export async function aiRespond(conversationId, channel) {
  return await processAiReply(conversationId, channel, true);
}

// Serialize each conversation across workers/instances, including follow-ups.
aiQueue.process(({ data }) => processAiReply(data.conversationId, data.channel));

export async function processIntentOnly(conversationId, messageId) {
  const conv = await one(`SELECT c.id, c.business_id, ct.name AS contact_name, ct.phone AS contact_phone
    FROM conversations c JOIN contacts ct ON ct.id=c.contact_id WHERE c.id=$1`, [conversationId]);
  if (!conv) return;
  const trigger = await one(`SELECT id, sender, body, created_at FROM messages
    WHERE id=$1 AND conversation_id=$2`, [messageId, conversationId]);
  if (!trigger || trigger.sender !== 'customer') return;
  const business = await one('SELECT * FROM businesses WHERE id=$1', [conv.business_id]);
  const history = await many(`SELECT id, sender, body, created_at FROM messages
    WHERE conversation_id=$1 AND sender<>'system' AND (created_at,id)<=($2,$3)
    ORDER BY created_at DESC,id DESC LIMIT 20`, [conversationId, trigger.created_at, trigger.id]);
  history.reverse();
  const signals = await analyzeIntentSignals({ business, history });
  let inserted = 0;
  await withTransaction(async db => {
    inserted = await storeIntentSignals(db, business, conversationId, trigger, signals);
  });
  if (inserted) publish(conv.business_id, 'positive-customer', { conversationId, added: inserted });
}

async function storeIntentSignals(db, business, conversationId, trigger, signals) {
  const settings = settingsOf(business).positive_customers;
  let inserted = 0;
  let bonusApplied = false;
  for (const signal of signals) {
    const theme = settings.themes.find(item => item.id === signal.theme_id && item.enabled);
    if (!theme || signal.confidence < theme.confidence_threshold) continue;
    const bonus = bonusApplied ? 0 : [...new Set(signal.score_keys || [])]
      .reduce((sum, key) => sum + (settings.score_rules[key] || 0), 0);
    if (bonus) bonusApplied = true;
    const { rowCount } = await db.query(`INSERT INTO positive_customer_signals
        (business_id, conversation_id, theme_id, theme_name, reason, confidence,
        trigger_message_id, trigger_message, score, theme_points)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      ON CONFLICT (business_id, conversation_id, trigger_message_id, theme_id) DO NOTHING`,
    [business.id, conversationId, theme.id, theme.name, signal.reason, signal.confidence,
      trigger.id, trigger.body, theme.points + bonus, theme.points]);
    inserted += rowCount;
  }
  return inserted;
}

const waiting = [];
let activeGenerations = 0;
async function processAiReply(conversationId, channel, followup = false) {
  // Reserve pool capacity for requests/transactions while advisory locks are held.
  if (activeGenerations >= 4) await new Promise(resolve => waiting.push(resolve));
  else activeGenerations++;
  let lock;
  try {
    lock = await pool.connect();
    await lock.query('SELECT pg_advisory_lock(hashtextextended($1,0))', [conversationId]);
    return await generateAndSend(conversationId, channel, followup);
  } finally {
    if (lock) {
      await lock.query('SELECT pg_advisory_unlock(hashtextextended($1,0))', [conversationId]).catch(() => {});
      lock.release();
    }
    if (waiting.length) waiting.shift()();
    else activeGenerations--;
  }
}

async function generateAndSend(conversationId, channel, followup) {
  const conv = await one(`SELECT c.*, ct.external_id, ct.name AS contact_name, ct.phone AS contact_phone
                          FROM conversations c JOIN contacts ct ON ct.id = c.contact_id WHERE c.id = $1`, [conversationId]);
  if (!conv || !conv.ai_enabled || ['booked','lost','opted_out'].includes(conv.crm_state?.stage)) return null;
  if (followup && (conv.sold_on || conv.crm_state?.stage==='converted')) return null;
  const business = await one(`SELECT * FROM businesses WHERE id = $1`, [conv.business_id]);
  const settings = settingsOf(business);
  if (conv.ai_replies >= settings.ai.max_ai_replies) { await pauseAI(conv, 'Maximum AI replies reached. Please take over.'); return null; }
  if (followup && (!settings.followups.enabled || conv.followups >= settings.followups.max || Date.now() - new Date(conv.last_message_at) < settings.followups.after_hours * 3600e3)) return null;
  const kb = await one(`SELECT content FROM knowledge_base WHERE business_id = $1`, [conv.business_id]);
  const catalog = await many(`SELECT i.id, i.name, i.category, i.collection, i.price_min, i.price_max, i.description, i.tags, i.stock_status,
      COALESCE((SELECT json_agg(json_build_object('id',m.id,'public_url',m.public_url,'original_name',m.original_name,
        'mime_type',m.mime_type,'media_type',m.media_type,'size_bytes',m.size_bytes) ORDER BY m.created_at)
        FROM catalog_media m WHERE m.business_id=i.business_id AND m.item_id=i.id), '[]'::json) AS media
    FROM catalog_items i WHERE i.business_id=$1 ORDER BY i.updated_at DESC`, [conv.business_id]);
  const crmCatalog = await many("SELECT content,updated_at FROM crm_catalog WHERE business_id=$1 AND content->>'active'='true' ORDER BY updated_at DESC LIMIT 50",[conv.business_id]);
  const history = await many(`SELECT * FROM (SELECT id, sender, body, created_at FROM messages WHERE conversation_id = $1 AND sender <> 'system' ORDER BY created_at DESC,id DESC LIMIT 20) recent ORDER BY created_at,id`, [conversationId]);
  if (!history.length || (!followup && history.at(-1).sender !== 'customer')) return null;
  const catalogSelection = selectCatalogMedia(history.at(-1)?.body, catalog, settings.media_catalog);
  const rankedCatalog = rankCatalogForKnowledge(history.at(-1)?.body, catalog);
  for (const { item } of catalogSelection) {
    if (!rankedCatalog.some(candidate => candidate.id === item.id)) rankedCatalog.unshift(item);
  }
  const catalogKnowledge = catalog.length
    ? `\nMEDIA CATALOG (stock status is authoritative; never offer out-of-stock items):\n${formatCatalogKnowledge(rankedCatalog.slice(0, 50), settings.media_catalog.share_prices)}`
    : '';
  const crmCatalogKnowledge = crmCatalog.length
    ? '\nCRM CATALOG SNAPSHOT (not a live availability guarantee):\n' + crmCatalog.map(r => JSON.stringify({ ...r.content, last_synced: r.updated_at })).join('\n').slice(0, 20000)
    : '';
  publish(conv.business_id, 'typing', { conversationId, on: true });
  let out;
  try {
    out = await generateReply({
      business, knowledge: (kb?.content || '') + catalogKnowledge + crmCatalogKnowledge,
      lead: { name: conv.contact_name, phone: conv.contact_phone, ...conv.lead_fields }, history,
    });
  } catch (e) {
    console.error('[ai]', e.message);
    publish(conv.business_id, 'typing', { conversationId, on: false });
    await notifyOwner(conv.business_id, conv.id, 'owner_needed', `AI could not reply (${e.message}). Please reply yourself.`);
    return null;
  }

  publish(conv.business_id,'ai-status',out.degraded ? 'offline' : 'configured');
  const reply = sanitizeCatalogReply(
    String(out.reply || '').trim(), catalog, settings.media_catalog.share_prices,
    `${kb?.content || ''}\n${crmCatalogKnowledge}`,
  );
  const lead = { ...conv.lead_fields };
  for (const [k] of [...fieldsFor(business),['email'],['project']]) {
    const value = out.lead?.[k];
    if (!value) continue;
    if (k==='email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) continue;
    if (k === 'visit' && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) || isNaN(new Date(value)))) continue;
    lead[k] = String(value).slice(0,2000);
  }
  const name = customerName(conv.contact_name, out.lead?.name);
  const phone = customerPhone(out.lead?.phone) || conv.contact_phone;
  const tag = ['hot', 'warm', 'cold'].includes(out.tag) ? out.tag : conv.tag;
  let saved, accepted = false, intentCount = 0;
  try {
    await withTransaction(async db => {
      const { rows: [fresh] } = await db.query('SELECT * FROM conversations WHERE id=$1 FOR UPDATE',[conv.id]);
      if (!fresh.ai_enabled || fresh.automation_version !== conv.automation_version) return;
      if (followup && fresh.sold_on) return;
      const { rows: [latest] } = await db.query("SELECT id FROM messages WHERE conversation_id=$1 AND sender<>'system' ORDER BY created_at DESC,id DESC LIMIT 1",[conv.id]);
      if (latest?.id !== history.at(-1).id) return;
      intentCount = await storeIntentSignals(db, business, conv.id, history.at(-1), out.intent_signals || []);
      await db.query('UPDATE contacts SET name=$2,phone=$3 WHERE id=$1',[conv.contact_id,name,phone]);
      await db.query(`UPDATE conversations SET lead_fields=$2,tag=$3,summary=COALESCE(NULLIF($4,''),summary),
        owner_alert=COALESCE(NULLIF($5,''),owner_alert) WHERE id=$1`,[conv.id,lead,tag,out.summary || '',out.owner_alert || '']);
      await enqueueCrmSync(conv.business_id, conv.id, 'lead_updated', db);
      accepted = true;
      if (reply && conv.channel_type !== 'leadform') {
        let delivery;
        try { delivery = await deliver(channel, conv, reply); }
        catch (error) { delivery = { status:'failed', error:failureInfo(error).reason }; }
        if (delivery.status !== 'failed' && catalogSelection.length) {
          try {
            const mediaDelivery = await deliverCatalogMedia(channel, conv, catalogSelection, settings.media_catalog.share_prices);
            delivery = { ...delivery, media: mediaDelivery.media, error: mediaDelivery.error };
          } catch (error) {
            console.error('[media] catalog media delivery failed:', error.message);
            delivery = { ...delivery, error:`Reply sent, but product media could not be sent: ${failureInfo(error).reason}` };
          }
        }
        saved = await saveMessage(conv.id, 'ai', reply, null, delivery, db);
        if (delivery.status !== 'failed') await db.query(`UPDATE conversations SET ai_replies=ai_replies+1,
          followups=followups+$2 WHERE id=$1`,[conv.id,followup ? 1 : 0]);
      }
    });
  } finally { publish(conv.business_id, 'typing', { conversationId, on: false }); }
  if (!accepted) return null;
  if (intentCount) publish(conv.business_id, 'positive-customer', { conversationId: conv.id, added: intentCount });
  if (saved) publish(conv.business_id, 'message', { conversationId, message: saved });
  if (saved?.status === 'failed') await notifyOwner(conv.business_id,conv.id,'owner_needed',saved.error);
  if (out.degraded) await pauseAI(conv, 'AI provider unavailable. Please reply yourself.');
  else {
    if (tag === 'hot' && conv.tag !== 'hot') await notifyOwner(conv.business_id, conv.id, 'hot_lead', `Hot lead: ${name || 'Customer'}. ${out.summary || ''}`);
    if (out.owner_alert) await notifyOwner(conv.business_id, conv.id, 'owner_needed', out.owner_alert);
  }

  publish(conv.business_id, 'conversation', { conversationId: conv.id });
  return saved && saved.status !== 'failed' ? reply : null;
}

/** Sends text out through the right channel. Website replies are picked up by the widget's poll. */
export async function deliver(channel, conv, text) {
  if (/^(sample|test)-/.test(conv.external_id || '')) return { status: 'local' };
  if (!channel || channel.id) channel = await one(`SELECT * FROM channels WHERE business_id=$1 AND type=$2`, [conv.business_id,conv.channel_type]);
  if (!channel || channel.status !== 'connected') throw new Error('Channel is disconnected');
  if (conv.channel_type === 'website') return { status: 'available' };
  if (conv.channel_type === 'leadform') throw new Error('Lead forms require an approved WhatsApp template; wait for the customer to reply.');
  if (!channel.access_token) throw new Error('Channel token missing');
  if (!conv.last_customer_at || Date.now()-new Date(conv.last_customer_at) >= 24*3600e3) throw new Error('Messaging window closed');
  const to = conv.external_id || (await one('SELECT external_id FROM contacts WHERE id=$1',[conv.contact_id]))?.external_id;
  let result;
  try {
    result = conv.channel_type === 'whatsapp' ? await meta.sendWhatsAppText(channel,to,text) : await meta.sendPageMessage(channel,to,text);
    await recordChannelSuccess(conv.business_id,conv.channel_type);
  } catch (error) {
    await recordChannelFailure(conv.business_id,conv.channel_type,error).catch(() => {});
    throw error;
  }
  return { status: 'sent', providerId: result.messages?.[0]?.id || result.message_id || null };
}

async function deliverCatalogMedia(channel, conv, selection, sharePrices) {
  if (/^(sample|test)-/.test(conv.external_id || '') || conv.channel_type === 'website') return { media: [] };
  if (!channel || channel.id) channel = await one(`SELECT * FROM channels WHERE business_id=$1 AND type=$2`, [conv.business_id, conv.channel_type]);
  if (!channel || channel.status !== 'connected') throw new Error('Channel is disconnected');
  if (!channel.access_token) throw new Error('Channel token missing');
  if (!conv.last_customer_at || Date.now() - new Date(conv.last_customer_at) >= 24 * 3600e3) throw new Error('Messaging window closed');
  const to = conv.external_id || (await one('SELECT external_id FROM contacts WHERE id=$1', [conv.contact_id]))?.external_id;
  const media = [];
  const errors = [];
  for (const { item, media: assets } of selection) {
    const price = item.price_min == null ? '' : item.price_max != null && Number(item.price_max) !== Number(item.price_min)
      ? `${item.price_min}–${item.price_max}` : String(item.price_min);
    const caption = [item.name, sharePrices && price ? `₹${price}` : ''].filter(Boolean).join(' · ');
    for (const asset of assets) {
      if (conv.channel_type === 'instagram') {
        const tooLarge = Number(asset.size_bytes) > 25 * 1024 * 1024;
        const unsupportedImage = asset.media_type === 'image' && !['image/jpeg', 'image/png'].includes(asset.mime_type);
        if (tooLarge || unsupportedImage) {
          errors.push(`${item.name}: ${tooLarge ? 'file exceeds Instagram’s 25 MB media limit' : 'Instagram messaging accepts JPEG/PNG images, not WebP'}.`);
          continue;
        }
      }
      try {
        const result = conv.channel_type === 'whatsapp'
          ? await meta.sendWhatsAppMedia(channel, to, asset, caption)
          : await meta.sendPageMedia(channel, to, asset);
        media.push({
          id: asset.id, url: asset.public_url, type: asset.media_type, name: asset.original_name,
          caption, item_name: item.name, provider_id: result.messages?.[0]?.id || result.message_id || null,
        });
      } catch (error) {
        await recordChannelFailure(conv.business_id,conv.channel_type,error).catch(() => {});
        errors.push(`${item.name}: ${failureInfo(error).reason}`);
      }
    }
  }
  return { media, error: errors.length ? `Some catalog media could not be sent: ${errors.join('; ')}`.slice(0, 1800) : null };
}
