import { createHash } from 'node:crypto';
import { one, q, withTransaction } from '../db.js';
import { loadConnection,connectionTarget,deliverConnector,dedupeKey } from './connectors.js';

export async function enqueueCrmSync(businessId, conversationId, event = 'lead_updated', db = { query: q }) {
  const result = await db.query(`SELECT c.id, c.channel_type, c.tag, c.summary, c.lead_fields,
    ct.name, ct.phone, b.name AS business, b.settings
    FROM conversations c JOIN contacts ct ON ct.id=c.contact_id JOIN businesses b ON b.id=c.business_id
    WHERE c.id=$1 AND c.business_id=$2`, [conversationId, businessId]);
  const row = result.rows[0];
  if (!row || !row.phone) return null;
  const connection=await loadConnection(businessId,db);
  const target=connectionTarget(connection.config);
  if (!connection.config.enabled || !target) return null;
  const { business, settings, ...lead } = row;
  // Nivaas understands new_lead/hot_lead; retain those names for every update.
  const payload = { event: row.tag === 'hot' ? 'hot_lead' : 'new_lead', reason: event, business, lead };
  const fingerprint = createHash('sha256').update(JSON.stringify({ target, version:connection.version, payload: { ...payload, reason: undefined } })).digest('hex');
  const out = await db.query(`INSERT INTO crm_deliveries (business_id,conversation_id,target_url,payload,fingerprint,connection_version)
    VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (business_id,fingerprint) DO NOTHING RETURNING id`,
    [businessId, conversationId, target, payload, fingerprint,connection.version]);
  return out.rows[0]?.id || null;
}

export async function processCrmDelivery(send) {
  return withTransaction(async db => {
    // One ordered dispatcher across instances. Network request has a ten-second deadline.
    const lock = await db.query('SELECT pg_try_advisory_xact_lock(72409123) AS acquired');
    if (!lock.rows[0].acquired) return false;
    const { rows: [job] } = await db.query(`SELECT * FROM crm_deliveries
      WHERE status='pending' AND next_attempt_at<=now() AND NOT EXISTS (SELECT 1 FROM crm_connections cc WHERE cc.business_id=crm_deliveries.business_id AND cc.config->>'enabled'='false') ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED`);
    if (!job) return false;
    const connection=await loadConnection(job.business_id,db);
    if (!connection.config.enabled) return false;
    if (connectionTarget(connection.config)!==job.target_url || connection.version!==job.connection_version) {
      await db.query("UPDATE crm_deliveries SET status='cancelled',last_error='Webhook configuration changed' WHERE id=$1",[job.id]);
      return true;
    }
    // Latest snapshot prevents an old retry overwriting a newer customer name/budget.
    const { rows: [lead] } = await db.query(`SELECT c.id,c.channel_type,c.tag,c.summary,c.lead_fields,ct.name,ct.phone
      FROM conversations c JOIN contacts ct ON ct.id=c.contact_id WHERE c.id=$1`,[job.conversation_id]);
    const payload = { ...job.payload, event: lead.tag === 'hot' ? 'hot_lead' : 'new_lead', lead, event_id: job.id, at: job.created_at };
    try {
      const key=createHash('sha256').update(JSON.stringify([connection.config.connector,job.target_url,connection.config.duplicate_key])).digest('hex')+':'+dedupeKey(connection.config,payload);
      const {rows:[link]}=await db.query('SELECT remote_id FROM crm_record_links WHERE business_id=$1 AND connection_version=0 AND dedupe_key=$2',[job.business_id,key]);
      const result=send?await send(job.target_url,payload,job.id):await deliverConnector(connection,payload,job.id,link?.remote_id);
      if(result.leadId) await db.query(`INSERT INTO crm_record_links(business_id,connection_version,dedupe_key,remote_id) VALUES ($1,0,$2,$3)
        ON CONFLICT(business_id,connection_version,dedupe_key) DO UPDATE SET remote_id=EXCLUDED.remote_id,updated_at=now()`,[job.business_id,key,result.leadId]);
      await db.query(`UPDATE crm_deliveries SET status='delivered',attempts=attempts+1,delivered_at=now(),last_error=NULL,
        response_status=$2,remote_lead_id=$3 WHERE id=$1`, [job.id, result.status, result.leadId]);
    } catch (err) {
      const attempts = job.attempts + 1;
      // Only controlled transport messages are exposed; never persist a secret-bearing URL.
      const error = /^CRM |^Webhook |^Enter a valid/.test(err.message) ? err.message.slice(0,200) : 'CRM connection failed';
      await db.query(`UPDATE crm_deliveries SET attempts=$2,status=$3,last_error=$4,
        next_attempt_at=now()+($5 * interval '1 second') WHERE id=$1`,
        [job.id, attempts, attempts >= 6 ? 'failed' : 'pending', error, Math.min(3600, 30 * 2 ** (attempts - 1))]);
    }
    return true;
  });
}

export function startCrmWorker() {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try { await processCrmDelivery(); } catch { console.error('[crm] Worker unavailable; check database migrations.'); }
    finally { running = false; }
  }, 3000);
  timer.unref();
  return () => clearInterval(timer);
}
