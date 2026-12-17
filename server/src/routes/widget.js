// Public endpoints for the website chat bubble (no login — identified by the business's widget key).
import { Router } from '../middleware/router.js';
import { one, many } from '../db.js';
import { handleInbound } from '../services/agent.js';

const r = Router();

async function channelFor(key) {
  return one(`SELECT ch.* FROM channels ch JOIN businesses b ON b.id = ch.business_id
              WHERE b.widget_key = $1 AND ch.type = 'website' AND ch.status = 'connected'`, [key]);
}

r.get('/:key/config', async (req, res) => {
  const b = await one(`SELECT name FROM businesses WHERE widget_key = $1`, [req.params.key]);
  if (!b) return res.sendStatus(404);
  res.json({ name: b.name, greeting: `Namaste! Welcome to ${b.name}. How can we help you?` });
});

import { validate, widgetMessageSchema } from '../middleware/validator.js';

r.post('/:key/messages', validate(widgetMessageSchema), async (req, res) => {
  const channel = await channelFor(req.params.key);
  if (!channel) return res.sendStatus(404);
  const { visitorId, text, name } = req.body || {};
  if (!visitorId || !text) return res.status(400).json({ error: 'visitorId and text required' });
  const out = await handleInbound({ channel, externalId: String(visitorId).slice(0, 64), name, text: String(text).slice(0, 2000) });
  res.json({ reply: out?.reply || null });
});

/** The widget polls this to pick up owner replies. */
r.get('/:key/messages', async (req, res) => {
  const channel = await channelFor(req.params.key);
  if (!channel) return res.sendStatus(404);
  const rows = await many(
    `SELECT m.id,m.sender,m.body,m.created_at FROM messages m
     JOIN conversations c ON c.id = m.conversation_id JOIN contacts ct ON ct.id = c.contact_id
     WHERE ct.business_id = $1 AND ct.channel_type = 'website' AND ct.external_id = $2 AND m.sender <> 'system'
       AND (($4::uuid IS NOT NULL AND (m.created_at,m.id) > (SELECT cursor.created_at,cursor.id FROM messages cursor WHERE cursor.id=$4 AND cursor.conversation_id=m.conversation_id))
         OR ($4::uuid IS NULL AND m.created_at > coalesce($3::timestamptz,'epoch')))
       AND m.status <> 'failed' ORDER BY m.created_at,m.id LIMIT 100`,
    [channel.business_id, String(req.query.visitorId || ''), req.query.since || null,req.query.afterId || null]);
  res.json(rows);
});

export default r;
