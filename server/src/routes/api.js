import { Router } from '../middleware/router.js';
import { one, many, q } from '../db.js';
import { config } from '../config.js';
import { requireAuth, requireOwner } from './auth.js';
import * as meta from '../services/meta.js';
import { subscribe } from '../services/events.js';
import { saveMessage, deliver, handleInbound } from '../services/agent.js';
import { publish } from '../services/events.js';
import { settingsOf, merge } from '../settings.js';
import { fieldsFor, presetKey } from '../fields.js';
import bcrypt from 'bcryptjs';
import { logAudit } from '../services/audit.js';

import { integrations } from './integrations.js';
import { loadConnection,connectionTarget } from '../services/connectors.js';
import { enqueueCrmSync } from '../services/crm.js';
import { webhookTarget } from '../services/webhook-http.js';
import { settingsSchema } from '../middleware/validator.js';

const r = Router();
r.use(requireAuth);
r.use('/integrations',integrations);

const CONV_SELECT = `
  SELECT c.id, c.channel_type, c.ai_enabled, c.tag, c.summary, c.lead_fields, c.owner_alert, c.ad_source,
         c.unread, c.last_message_at, c.created_at, c.crm_state,
         ct.name, ct.phone, (ct.external_id LIKE 'sample-%' OR ct.external_id LIKE 'test-%') AS is_test,
         (SELECT body FROM messages m WHERE m.conversation_id = c.id ORDER BY created_at DESC LIMIT 1) AS last_body,
         (SELECT sender FROM messages m WHERE m.conversation_id = c.id ORDER BY created_at DESC LIMIT 1) AS last_sender
  FROM conversations c JOIN contacts ct ON ct.id = c.contact_id`;

// ---------- Live updates (Server-Sent Events) ----------
r.get('/events', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.flushHeaders();
  res.write('event: ready\ndata: {}\n\n');
  const off = subscribe(req.businessId, res);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => { off(); clearInterval(ping); });
});

// ---------- Business ----------
const BIZ_FIELDS = 'id, name, industry, city, owner_name, owner_phone, owner_email, widget_key, plan, settings, created_at';

r.get('/me', async (req, res) => {
  const business = await one(`SELECT ${BIZ_FIELDS} FROM businesses WHERE id = $1`, [req.businessId]);
  business.settings = settingsOf(business);
  business.lead_fields = fieldsFor(business).map(([key, label]) => ({ key, label }));
  business.preset = presetKey(business.industry);
  const user = await one(`SELECT id, name, email, role FROM users WHERE id = $1`, [req.user.uid]);
  const usage = await one(`SELECT count(*)::int AS conversations,
      (SELECT count(*)::int FROM messages m JOIN conversations c2 ON c2.id = m.conversation_id WHERE c2.business_id = $1 AND m.sender = 'ai' AND m.created_at > date_trunc('month', now())) AS ai_messages
    FROM conversations WHERE business_id = $1 AND created_at > date_trunc('month', now())`, [req.businessId]);
  const knowledge = await one('SELECT length(trim(content))>0 AS ready FROM knowledge_base WHERE business_id=$1',[req.businessId]);
  const customerChannel = await one("SELECT 1 FROM channels WHERE business_id=$1 AND status='connected' AND type<>'website'",[req.businessId]);
  const crmConnection=await loadConnection(req.businessId);
  const setup = { knowledge: !!knowledge?.ready, ai: !!(config.gemini.apiKey || config.anthropic.apiKey), channel: !!customerChannel, crm: crmConnection.config.enabled && !!connectionTarget(crmConnection.config) };
  if (req.user.role!=='owner') business.settings.integrations={crm:business.settings.integrations.crm};
  res.json({ business, user, usage, setup, ai: { configured: !!(config.gemini.apiKey || config.anthropic.apiKey) }, meta: { appId: config.meta.appId, waConfigId: config.meta.waConfigId, graphVersion: config.meta.graph.split('/').pop() }, publicUrl: config.publicUrl });
});

/** Business profile + any part of the settings object (merged, so partial updates are fine). */
r.put('/settings', requireOwner, async (req, res) => {
  const { name, city, industry, owner_name, owner_phone, owner_email, settings } = req.body || {};
  const cur = await one(`SELECT settings FROM businesses WHERE id = $1`, [req.businessId]);
  const parsed = settingsSchema.safeParse(merge(settingsOf({ settings: cur.settings }), settings || {}));
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map(i => i.message).join(', ') });
  const next = parsed.data;
  if (next.integrations.webhook_url) {
    try { await webhookTarget(next.integrations.webhook_url); }
    catch (e) { return res.status(400).json({ error: e.message }); }
  }
  const b = await one(
    `UPDATE businesses SET name = COALESCE($2,name), city = COALESCE($3,city), industry = COALESCE($4,industry),
       owner_name = COALESCE($5,owner_name), owner_phone = COALESCE($6,owner_phone), owner_email = COALESCE($7,owner_email),
       settings = $8, ai_tone = COALESCE($9, ai_tone)
     WHERE id = $1 RETURNING ${BIZ_FIELDS}`,
    [req.businessId, name, city, industry, owner_name, owner_phone, owner_email, next, next.ai?.tone]);
  b.settings = settingsOf(b);
  b.lead_fields = fieldsFor(b).map(([key, label]) => ({ key, label }));
  b.preset = presetKey(b.industry);
  logAudit(req, { action: 'update_settings', entityType: 'business', entityId: req.businessId, details: { name, city, industry } });
  res.json(b);
});

// ---------- Team ----------
r.get('/team', async (req, res) => {
  res.json(await many(`SELECT id, name, email, role, created_at FROM users WHERE business_id = $1 ORDER BY created_at`, [req.businessId]));
});
r.post('/team', async (req, res) => {
  if (req.user.role !== 'owner') return res.status(403).json({ error: 'Only the owner can add team members' });
  const { name, email, role = 'staff', password } = req.body || {};
  if (!email || !password || password.length < 6) return res.status(400).json({ error: 'Email and a password of 6+ characters are required' });
  if (await one(`SELECT 1 FROM users WHERE lower(email) = lower($1)`, [email])) return res.status(409).json({ error: 'This email is already registered' });
  const u = await one(`INSERT INTO users (business_id, name, email, password_hash, role) VALUES ($1,$2,$3,$4,$5) RETURNING id, name, email, role, created_at`,
    [req.businessId, name || email, email, await bcrypt.hash(password, 10), role === 'owner' ? 'owner' : 'staff']);
  res.json(u);
});
r.delete('/team/:id', async (req, res) => {
  if (req.user.role !== 'owner') return res.status(403).json({ error: 'Only the owner can remove team members' });
  if (req.params.id === req.user.uid) return res.status(400).json({ error: 'You cannot remove yourself' });
  await q(`DELETE FROM users WHERE id = $1 AND business_id = $2`, [req.params.id, req.businessId]);
  res.sendStatus(204);
});

// ---------- Export ----------
r.get('/export.csv', async (req, res) => {
  const biz = await one(`SELECT industry FROM businesses WHERE id = $1`, [req.businessId]);
  const keys = fieldsFor(biz).map(f => f[0]);
  const raw = await many(`
    SELECT ct.name, ct.phone, c.channel_type, c.tag, c.lead_fields, c.summary, c.created_at, c.last_message_at
    FROM conversations c JOIN contacts ct ON ct.id = c.contact_id WHERE c.business_id = $1 ORDER BY c.created_at DESC`, [req.businessId]);
  const rows = raw.map(r => ({ ...r, ...Object.fromEntries(keys.map(k => [k, r.lead_fields?.[k]])) }));
  const cols = ['name', 'phone', 'channel_type', 'tag', ...keys, 'summary', 'created_at', 'last_message_at'];
  const esc = v => { let text = String(v ?? ''); if (/^[=+@\-\t\r]/.test(text)) text = "'" + text; return `"${text.replace(/"/g, '""')}"`; };
  const csv = '﻿' + [cols.join(','), ...rows.map(r => cols.map(c => esc(r[c] instanceof Date ? r[c].toISOString() : r[c])).join(','))].join('\n');
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="leads.csv"' }).send(csv);
});

// ---------- Dashboard numbers ----------
r.get('/stats', async (req, res) => {
  const b = req.businessId;
  const totals = await one(`
    SELECT count(*) FILTER (WHERE created_at > now() - interval '1 day')::int AS today,
           count(*) FILTER (WHERE tag = 'hot')::int AS hot,
           count(*) FILTER (WHERE tag IN ('hot','warm'))::int AS qualified,
           count(*)::int AS total,
           count(*) FILTER (WHERE EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id=conversations.id AND m.sender='ai' AND m.status IN ('sent','delivered','read','available')))::int AS ai_handled,
           count(*) FILTER (WHERE lead_fields ? 'visit')::int AS visits
    FROM conversations WHERE business_id = $1`, [b]);
  const byDay = await many(`
    SELECT to_char(d::date, 'YYYY-MM-DD') AS day, coalesce(c.channel_type, '') AS channel, count(c.id)::int AS n
    FROM generate_series(current_date - 6, current_date, interval '1 day') d
    LEFT JOIN conversations c ON c.business_id = $1 AND c.created_at::date = d::date
    GROUP BY 1, 2 ORDER BY 1`, [b]);
  const reply = await one(`
    SELECT round(avg(extract(epoch FROM a.created_at - cm.created_at)))::int AS secs
    FROM messages cm
    JOIN LATERAL (SELECT created_at FROM messages x WHERE x.conversation_id = cm.conversation_id AND x.sender = 'ai' AND x.created_at > cm.created_at ORDER BY created_at LIMIT 1) a ON true
    JOIN conversations c ON c.id = cm.conversation_id
    WHERE c.business_id = $1 AND cm.sender = 'customer' AND cm.created_at > now() - interval '7 days'`, [b]);
  res.json({ ...totals, avgReplySecs: reply?.secs ?? null, byDay });
});

// ---------- Conversations ----------
r.get('/conversations', async (req, res) => {
  const { tag } = req.query;
  const rows = await many(`${CONV_SELECT} WHERE c.business_id = $1 ${tag && tag !== 'all' ? 'AND c.tag = $2' : ''} ORDER BY c.last_message_at DESC LIMIT 200`,
    tag && tag !== 'all' ? [req.businessId, tag] : [req.businessId]);
  res.json(rows);
});

r.get('/conversations/:id', async (req, res) => {
  const conv = await one(`${CONV_SELECT} WHERE c.id = $1 AND c.business_id = $2`, [req.params.id, req.businessId]);
  if (!conv) return res.sendStatus(404);
  const messages = await many(`SELECT id, sender, body, status, error, created_at FROM messages WHERE conversation_id = $1 ORDER BY created_at`, [conv.id]);
  await q(`UPDATE conversations SET unread = false WHERE id = $1`, [conv.id]);
  res.json({ ...conv, messages });
});

import { validate, updateConversationSchema, sendMessageSchema } from '../middleware/validator.js';

/** Owner types a reply (AI is paused for this chat). */
r.post('/conversations/:id/messages', validate(sendMessageSchema), async (req, res) => {
  const conv = await one(`SELECT c.*, ct.external_id FROM conversations c JOIN contacts ct ON ct.id = c.contact_id WHERE c.id = $1 AND c.business_id = $2`, [req.params.id, req.businessId]);
  if (!conv) return res.sendStatus(404);
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Message is empty' });
  if (['whatsapp', 'instagram', 'messenger'].includes(conv.channel_type) && conv.last_customer_at && Date.now() - new Date(conv.last_customer_at) > 24 * 3600e3) {
    return res.status(409).json({ error: 'The 24-hour window has closed. Only an approved template can be sent now.' });
  }
  await q('UPDATE conversations SET ai_enabled=false,automation_version=automation_version+1 WHERE id=$1',[conv.id]);
  let delivery;
  try { delivery = await deliver(null, conv, text); }
  catch { delivery = { status: 'failed', error: 'Message delivery failed. Check channel connection and messaging window.' }; }
  const msg = await saveMessage(conv.id, 'owner', text, null, delivery);
  publish(req.businessId, 'message', { conversationId: conv.id, message: msg });
  publish(req.businessId, 'conversation', { conversationId: conv.id });
  if (delivery.status === 'failed') return res.status(502).json({ error: delivery.error });
  res.json(msg);
});

r.patch('/conversations/:id', validate(updateConversationSchema), async (req, res) => {
  const { ai_enabled, tag } = req.body || {};
  const updates = [];
  const vals = [req.params.id, req.businessId];

  if (ai_enabled===true) {
    const current=await one('SELECT crm_state FROM conversations WHERE id=$1 AND business_id=$2',[req.params.id,req.businessId]);
    if (['booked','lost','opted_out'].includes(current?.crm_state?.stage)) return res.status(409).json({error:'Reopen this lead in the CRM before resuming AI.'});
  }
  if (typeof ai_enabled === 'boolean') {
    vals.push(ai_enabled);
    updates.push(`ai_enabled = $${vals.length}, automation_version = automation_version + 1`);
  }
  if (typeof tag === 'string') {
    vals.push(tag);
    updates.push(`tag = $${vals.length}`);
  }

  if (!updates.length) return res.status(400).json({ error: 'No fields to update' });

  const conv = await one(
    `UPDATE conversations SET ${updates.join(', ')} WHERE id = $1 AND business_id = $2 RETURNING *`,
    vals
  );
  if (!conv) return res.sendStatus(404);
  if (typeof ai_enabled === 'boolean') {
    const m = await saveMessage(conv.id, 'system', ai_enabled ? 'AI agent took the chat back' : 'You took over this chat. AI is paused.');
    publish(req.businessId, 'message', { conversationId: conv.id, message: m });
  }
  logAudit(req, { action: 'update_conversation', entityType: 'conversation', entityId: conv.id, details: { ai_enabled, tag } });
  await enqueueCrmSync(req.businessId,conv.id,'tag_updated');
  publish(req.businessId,'conversation',{conversationId:conv.id});
  res.json(conv);
});

/** Sample / test chats only: type as the customer to see the AI reply (real chats come from Meta). */
r.post('/conversations/:id/customer', async (req, res) => {
  const conv = await one(`SELECT c.*, ct.external_id, ct.name, ct.phone FROM conversations c JOIN contacts ct ON ct.id = c.contact_id WHERE c.id = $1 AND c.business_id = $2`, [req.params.id, req.businessId]);
  if (!conv) return res.sendStatus(404);
  if (!/^(sample|test)-/.test(conv.external_id)) return res.status(403).json({ error: 'Only sample or test chats can be simulated' });
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Message is empty' });
  const out = await handleInbound({ channel: { business_id: req.businessId, type: conv.channel_type, status: 'test' }, externalId: conv.external_id, name: conv.name, phone: conv.phone, text });
  res.json({ reply: out?.reply || null });
});

/** "Test karo" — chat with your own agent from the dashboard before connecting anything. */
r.post('/test-chat', async (req, res) => {
  const channel = await one(`SELECT * FROM channels WHERE business_id = $1 AND type = 'website'`, [req.businessId]);
  const text = String(req.body?.text || '').trim();
  if (!text || text.length > 2000) return res.status(400).json({ error: 'Enter a message between 1 and 2000 characters.' });
  if (!channel) return res.status(409).json({ error: 'Website channel is missing.' });
  const out = await handleInbound({ channel: { ...channel, status: 'test' }, externalId: `test-${req.user.uid}`, text });
  res.json(out);
});

// ---------- Knowledge ----------
// `structured` = the sections the owner fills (products, FAQs, offers…); `content` = the text the AI reads,
// compiled from those sections by the dashboard so both always match.
r.get('/knowledge', async (req, res) => {
  res.json(await one(`SELECT content, structured, updated_at FROM knowledge_base WHERE business_id = $1`, [req.businessId]) || { content: '', structured: {} });
});
r.put('/knowledge', requireOwner, async (req, res) => {
  const row = await one(
    `INSERT INTO knowledge_base (business_id, content, structured, updated_at) VALUES ($1,$2,$3,now())
     ON CONFLICT (business_id) DO UPDATE SET content = EXCLUDED.content, structured = EXCLUDED.structured, updated_at = now()
     RETURNING content, structured, updated_at`,
    [req.businessId, String(req.body?.content || ''), req.body?.structured || {}]);
  res.json(row);
});

// ---------- Notifications ----------
r.get('/notifications', async (req, res) => {
  res.json(await many(`SELECT * FROM notifications WHERE business_id = $1 ORDER BY created_at DESC LIMIT 50`, [req.businessId]));
});
r.post('/notifications/read', async (req, res) => {
  await q(`UPDATE notifications SET read = true WHERE business_id = $1`, [req.businessId]);
  res.sendStatus(204);
});

// ---------- CRM delivery status ----------
r.get('/integrations/deliveries', requireOwner, async (req,res) => {
  const rows = await many(`SELECT d.id,d.conversation_id,d.status,d.attempts,d.last_error,d.response_status,d.remote_lead_id,
    d.created_at,d.delivered_at,ct.name,ct.phone FROM crm_deliveries d
    JOIN conversations c ON c.id=d.conversation_id JOIN contacts ct ON ct.id=c.contact_id
    WHERE d.business_id=$1 ORDER BY d.created_at DESC LIMIT 30`,[req.businessId]);
  res.json(rows);
});
r.post('/integrations/deliveries/:id/retry', requireOwner, async (req,res) => {
  const current=await loadConnection(req.businessId);
  const existing=await one('SELECT connection_version FROM crm_deliveries WHERE id=$1 AND business_id=$2',[req.params.id,req.businessId]);
  if(existing && existing.connection_version!==current.version) return res.status(409).json({error:'Connector settings changed. Send this lead to CRM again using the saved connection.'});
  const job = await one(`UPDATE crm_deliveries SET status='pending',attempts=0,next_attempt_at=now(),last_error=NULL
    WHERE id=$1 AND business_id=$2 AND status='failed' RETURNING id`,[req.params.id,req.businessId]);
  if (!job) return res.status(404).json({ error: 'Failed delivery not found' });
  res.json(job);
});
r.post('/integrations/sync/:id', requireOwner, async (req,res) => {
  const conv = await one(`SELECT c.id,ct.phone,b.settings FROM conversations c JOIN contacts ct ON ct.id=c.contact_id
    JOIN businesses b ON b.id=c.business_id WHERE c.id=$1 AND c.business_id=$2`,[req.params.id,req.businessId]);
  if (!conv) return res.sendStatus(404);
  if (!conv.phone) return res.status(400).json({ error: 'Collect a phone number before sending this lead.' });
  const connection=await loadConnection(req.businessId);
  if (!connection.config.enabled || !connectionTarget(connection.config)) return res.status(400).json({ error: 'Save an enabled CRM connector first.' });
  const id = await enqueueCrmSync(req.businessId,conv.id,'manual_sync');
  res.status(202).json({ id, message: id ? 'Lead queued for CRM delivery' : 'These details are already queued or synced. Retry a failed delivery below.' });
});

// ---------- Channels ----------
r.get('/channels', async (req, res) => {
  res.json(await many(`SELECT id, type, status, display_name, page_id, phone_number_id, waba_id, ig_user_id, meta, created_at FROM channels WHERE business_id = $1`, [req.businessId]));
});

/**
 * WhatsApp — Embedded Signup.
 * The browser runs FB.login({config_id}) → the owner logs into THEIR Facebook, picks/creates
 * a WhatsApp Business Account, enters the phone number and the OTP. We only receive a code + ids.
 */
import { encryptToken } from '../services/crypto.js';

r.post('/channels/whatsapp/connect', requireOwner, async (req, res) => {
  const { code, waba_id, phone_number_id } = req.body || {};
  if (!code || !waba_id || !phone_number_id) return res.status(400).json({ error: 'code, waba_id and phone_number_id are required' });
  try {
    const token = await meta.exchangeCode(code);
    const info = await meta.setupWhatsAppNumber({ token, wabaId: waba_id, phoneNumberId: phone_number_id });
    const encryptedToken = encryptToken(token);
    const ch = await one(
      `INSERT INTO channels (business_id, type, status, display_name, waba_id, phone_number_id, access_token, meta)
       VALUES ($1,'whatsapp','connected',$2,$3,$4,$5,$6)
       ON CONFLICT (business_id, type) DO UPDATE SET status='connected', display_name=EXCLUDED.display_name, waba_id=EXCLUDED.waba_id,
         phone_number_id=EXCLUDED.phone_number_id, access_token=EXCLUDED.access_token, meta=EXCLUDED.meta
       RETURNING id, type, status, display_name`,
      [req.businessId, info.display_phone_number, waba_id, phone_number_id, encryptedToken, { verified_name: info.verified_name, quality: info.quality_rating }]);
    res.json(ch);
  } catch (e) {
    res.status(502).json({ error: 'WhatsApp could not be connected: ' + e.message });
  }
});

/** Step 1 for Instagram / Messenger / Lead Ads: Facebook Login gives a user token → list their Pages. */
r.post('/channels/pages', requireOwner, async (req, res) => {
  try {
    const long = await meta.longLivedUserToken(req.body?.userAccessToken);
    const pages = await meta.listPages(long);
    res.json(pages.map(p => ({ id: p.id, name: p.name, instagram: p.instagram_business_account || null })));
    // Page tokens are fetched again in step 2 so they never travel to the browser.
    pendingTokens.set(req.businessId, { long, at: Date.now() });
  } catch (e) {
    res.status(502).json({ error: 'Could not load Facebook pages: ' + e.message });
  }
});
const pendingTokens = new Map();

/** Step 2: owner picks the Page; we subscribe it and save Messenger / Instagram / Lead Ads channels. */
r.post('/channels/pages/connect', requireOwner, async (req, res) => {
  const { pageId, types = ['messenger', 'instagram', 'leadform'] } = req.body || {};
  const pending = pendingTokens.get(req.businessId);
  if (!Array.isArray(types) || !types.length || types.some(t => !['messenger','instagram','leadform'].includes(t))) return res.status(400).json({ error: 'Choose valid page channels' });
  if (!pending || Date.now()-pending.at > 10*60e3) return res.status(400).json({ error: 'Log in with Facebook first' });
  try {
    const page = (await meta.listPages(pending.long)).find(p => p.id === pageId);
    if (!page) return res.status(404).json({ error: 'Page not found' });
    await meta.subscribePage(page);
    const saved = [];
    for (const type of types) {
      if (type === 'instagram' && !page.instagram_business_account) continue;
      const display = type === 'instagram' ? '@' + page.instagram_business_account.username : page.name;
      const encryptedToken = encryptToken(page.access_token);
      saved.push(await one(
        `INSERT INTO channels (business_id, type, status, display_name, page_id, ig_user_id, access_token)
         VALUES ($1,$2,'connected',$3,$4,$5,$6)
         ON CONFLICT (business_id, type) DO UPDATE SET status='connected', display_name=EXCLUDED.display_name, page_id=EXCLUDED.page_id,
           ig_user_id=EXCLUDED.ig_user_id, access_token=EXCLUDED.access_token
         RETURNING id, type, status, display_name`,
        [req.businessId, type, display, page.id, page.instagram_business_account?.id || null, encryptedToken]));
    }
    pendingTokens.delete(req.businessId);
    res.json(saved);
  } catch (e) {
    res.status(502).json({ error: 'Page could not be connected: ' + e.message });
  }
});

r.post('/channels/website/connect', requireOwner, async (req,res) => {
  const channel = await one(`INSERT INTO channels (business_id,type,status,display_name) VALUES ($1,'website','connected','Website chat') ON CONFLICT (business_id,type) DO UPDATE SET status='connected' RETURNING id,type,status`,[req.businessId]);
  res.json(channel);
});

r.delete('/channels/:type', requireOwner, async (req, res) => {
  await q(`UPDATE channels SET status = 'disconnected', access_token = NULL WHERE business_id = $1 AND type = $2`, [req.businessId, req.params.type]);
  res.sendStatus(204);
});

export default r;
