import { createHash } from 'node:crypto';
import { one, many, q, withTransaction } from '../db.js';
import { settingsOf } from '../settings.js';
import { logger } from './logger.js';
import { normalizeIndianPhone } from '../lead-import.js';

const customerIds = async (db, businessId, conversationId) => {
  const found = (await db.query(`SELECT ct.id,ct.phone FROM contacts ct JOIN conversations c ON c.contact_id=ct.id
    WHERE c.id=$1 AND c.business_id=$2 FOR UPDATE OF ct`, [conversationId,businessId])).rows[0];
  if (!found) return null;
  const phone = normalizeIndianPhone(found.phone);
  if (!phone) return [found.id];
  return (await db.query(`SELECT id FROM contacts WHERE business_id=$1 AND phone IS NOT NULL
    AND right(regexp_replace(phone,'[^0-9]','','g'),10)=$2
    AND (length(regexp_replace(phone,'[^0-9]','','g'))=10
      OR (length(regexp_replace(phone,'[^0-9]','','g'))=12 AND left(regexp_replace(phone,'[^0-9]','','g'),2)='91')
      OR (length(regexp_replace(phone,'[^0-9]','','g'))=11 AND left(regexp_replace(phone,'[^0-9]','','g'),1)='0'))
    ORDER BY id FOR UPDATE`,[businessId,phone])).rows.map(row => row.id);
};

async function customerRecords(db, businessId, contactIds) {
  const conversations = (await db.query('SELECT * FROM conversations WHERE business_id=$1 AND contact_id=ANY($2::uuid[]) ORDER BY created_at,id',
    [businessId,contactIds])).rows;
  const ids = conversations.map(row => row.id);
  const queries = [
    db.query('SELECT id,channel_type,external_id,name,phone,created_at FROM contacts WHERE business_id=$1 AND id=ANY($2::uuid[]) ORDER BY created_at,id', [businessId,contactIds]),
    db.query('SELECT m.* FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.business_id=$1 AND c.id=ANY($2::uuid[]) ORDER BY m.created_at,m.id', [businessId,ids]),
    db.query('SELECT id,conversation_id,caller_name,phone,via,status,duration_seconds,started_at,ended_at FROM call_logs WHERE business_id=$1 AND conversation_id=ANY($2::uuid[]) ORDER BY started_at,id', [businessId,ids]),
    db.query('SELECT id,conversation_id,theme_id,theme_name,reason,confidence,trigger_message,score,status,detected_at FROM positive_customer_signals WHERE business_id=$1 AND conversation_id=ANY($2::uuid[]) ORDER BY detected_at,id', [businessId,ids]),
    db.query('SELECT id,conversation_id,kind,body,created_at FROM notifications WHERE business_id=$1 AND conversation_id=ANY($2::uuid[]) ORDER BY created_at,id', [businessId,ids]),
    db.query('SELECT id,conversation_id,status,attempts,last_error,response_status,remote_lead_id,created_at,delivered_at FROM crm_deliveries WHERE business_id=$1 AND conversation_id=ANY($2::uuid[]) ORDER BY created_at,id', [businessId,ids]),
  ];
  const [contacts,messages,calls,intentSignals,notifications,crmDeliveries] = await Promise.all(queries);
  const meetings=(await db.query('SELECT id,conversation_id,title,starts_at,minutes,status FROM sales_meetings WHERE conversation_id=ANY($1::uuid[])',[ids])).rows;
  return { contacts:contacts.rows, conversations, messages:messages.rows, calls:calls.rows, meetings,
    intentSignals:intentSignals.rows, notifications:notifications.rows, crmDeliveries:crmDeliveries.rows };
}

export async function exportCustomer(businessId, conversationId) {
  return withTransaction(async db => {
    const ids = await customerIds(db,businessId,conversationId);
    if (!ids) return null;
    return { exported_at:new Date().toISOString(), ...await customerRecords(db,businessId,ids) };
  });
}

export async function deleteCustomer(businessId, conversationId, { olderThanDays = 0 } = {}) {
  return withTransaction(async db => {
    const ids = await customerIds(db,businessId,conversationId);
    if (!ids) return null;
    const conversations = (await db.query(`SELECT id,last_message_at FROM conversations
      WHERE business_id=$1 AND contact_id=ANY($2::uuid[])`,[businessId,ids])).rows;
    const convIds = conversations.map(row => row.id);
    if (olderThanDays && conversations.some(row =>
      Date.now() - new Date(row.last_message_at).getTime() <= olderThanDays * 86400000)) return { skipped:true };
    const active = (await db.query(`SELECT 1 FROM intent_jobs WHERE conversation_id=ANY($1::uuid[]) AND status='processing' LIMIT 1`,[convIds])).rowCount;
    if (active) return { blocked:true };
    await db.query(`UPDATE crm_deliveries SET status='cancelled' WHERE conversation_id=ANY($1::uuid[]) AND status='pending'`,[convIds]);
    const remoteIds = (await db.query(`SELECT remote_lead_id FROM crm_deliveries WHERE business_id=$1
      AND conversation_id=ANY($2::uuid[]) AND remote_lead_id IS NOT NULL`,[businessId,convIds])).rows.map(row=>row.remote_lead_id);
    if (remoteIds.length) await db.query('DELETE FROM crm_record_links WHERE business_id=$1 AND remote_id=ANY($2::text[])',[businessId,remoteIds]);
    await db.query(`DELETE FROM audit_logs WHERE business_id=$1 AND (
      entity_id=ANY($2::text[])
      OR entity_id IN (SELECT id::text FROM call_logs WHERE business_id=$1 AND conversation_id=ANY($3::uuid[]))
      OR entity_id IN (SELECT id::text FROM positive_customer_signals WHERE business_id=$1 AND conversation_id=ANY($3::uuid[]))
      OR entity_id IN (SELECT id::text FROM crm_deliveries WHERE business_id=$1 AND conversation_id=ANY($3::uuid[])))`,
    [businessId,[...ids,...convIds],convIds]);
    await db.query('DELETE FROM contacts WHERE business_id=$1 AND id=ANY($2::uuid[])',[businessId,ids]);
    return { deleted_contacts:ids.length, deleted_conversations:convIds.length, deleted_ids:convIds,
      receipt:createHash('sha256').update(`${businessId}:${conversationId}`).digest('hex').slice(0,16) };
  });
}

export async function runRetention() {
  // Process small batches so regular traffic is not held behind a long purge transaction.
  const businesses = await many('SELECT id,settings FROM businesses');
  for (const business of businesses) {
    const { customer_days, audit_days, failed_job_days } = settingsOf(business).privacy;
    if (customer_days) {
      const stale = await many(`SELECT c.id FROM conversations c WHERE c.business_id=$1
        AND c.last_message_at < now() - ($2::int * interval '1 day')
        AND NOT EXISTS (SELECT 1 FROM intent_jobs j WHERE j.conversation_id=c.id AND j.status IN ('pending','processing'))
        AND NOT EXISTS (SELECT 1 FROM crm_deliveries d WHERE d.conversation_id=c.id AND d.status='pending')
        ORDER BY c.last_message_at LIMIT 100`,[business.id,customer_days]);
      for (const row of stale) {
        await deleteCustomer(business.id,row.id,{ olderThanDays:customer_days });
      }
    }
    if (audit_days) await q(`DELETE FROM audit_logs WHERE business_id=$1 AND created_at < now() - ($2::int * interval '1 day')`,
      [business.id,audit_days]);
    // Failed inbound payloads have no business_id. Their global lifetime uses the shortest
    // configured limit so raw webhook bodies do not stay indefinitely after terminal failure.
    if (failed_job_days) await q(`UPDATE inbound_jobs SET body='{}'::jsonb WHERE status='failed'
      AND body <> '{}'::jsonb AND created_at < now() - ($1::int * interval '1 day')`,[failed_job_days]);
  }
}

export function startRetention() {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await runRetention(); } catch (error) { logger.error('Retention cleanup failed',{ error:error.message }); }
    finally { running = false; }
  };
  const timer = setInterval(tick,60*60*1000);
  timer.unref();
  return () => clearInterval(timer);
}
