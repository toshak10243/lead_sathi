import { createHash } from 'node:crypto';
import { one, q } from '../db.js';
import { failureInfo, recordChannelFailure } from './channel-health.js';
import { logger } from './logger.js';

async function inboundOwner(body) {
  const object = body?.object;
  let type, column, ids;
  if (object === 'whatsapp_business_account') {
    type='whatsapp'; column='phone_number_id';
    ids=(body.entry || []).flatMap(entry => (entry.changes || []).map(change => change.value?.metadata?.phone_number_id));
  } else if (object === 'page') {
    const entries=body.entry || [];
    const messaging=entries.some(entry => (entry.messaging || []).length);
    const leadform=entries.some(entry => (entry.changes || []).some(change => change.field==='leadgen'));
    type=messaging && leadform ? 'page' : messaging ? 'messenger' : leadform ? 'leadform' : 'page';
    column='page_id'; ids=entries.map(entry => entry.id);
  } else if (object === 'instagram') {
    type='instagram'; column='ig_user_id'; ids=(body.entry || []).map(entry => entry.id);
  } else return { businessId:null, sourceType:null };
  ids=[...new Set(ids.filter(Boolean))];
  if (!ids.length) return { businessId:null, sourceType:type };
  const rows=(await q(`SELECT DISTINCT business_id,${column} AS source_id FROM channels
    WHERE ${column}=ANY($1::text[]) AND status='connected'`,[ids])).rows;
  const owners=[...new Set(rows.map(row => row.business_id))];
  return { businessId:owners.length===1 && ids.every(id => rows.some(row => row.source_id===id)) ? owners[0] : null,
    sourceType:type };
}

export async function storeInbound(body) {
  const fingerprint = createHash('sha256').update(JSON.stringify(body)).digest('hex');
  const { businessId,sourceType } = await inboundOwner(body);
  return one(`INSERT INTO inbound_jobs(fingerprint,body,business_id,source_type) VALUES ($1,$2,$3,$4)
    ON CONFLICT(fingerprint) DO UPDATE SET business_id=COALESCE(inbound_jobs.business_id,EXCLUDED.business_id),
      source_type=COALESCE(inbound_jobs.source_type,EXCLUDED.source_type) RETURNING id`,
  [fingerprint,body,businessId,sourceType]);
}

export async function processInboundJob(handler) {
  const job = await one(`UPDATE inbound_jobs SET status='processing',locked_at=now(),attempts=attempts+1
    WHERE id=(SELECT id FROM inbound_jobs WHERE (status='pending' AND next_attempt_at<=now())
      OR (status='processing' AND locked_at<now()-interval '5 minutes')
      ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`);
  if (!job) return false;
  try {
    await handler(job.body);
    await q("UPDATE inbound_jobs SET status='done',body='{}',last_error=NULL WHERE id=$1",[job.id]);
  } catch (error) {
    const info = failureInfo(error);
    logger.warn('Inbound job attempt failed',{ jobId:job.id,attempt:job.attempts,
      reasonCode:info.code,systemCode:typeof error?.code==='string' ? error.code.slice(0,20) : null });
    const reason = info.code === 'delivery_failed' ? 'Inbound processing failed. Check server logs using the job ID.' : info.reason;
    await q(`UPDATE inbound_jobs SET status=$2,last_error=$4,
      next_attempt_at=now()+($3 * interval '1 second') WHERE id=$1`,
      [job.id,job.attempts >= 6 ? 'failed' : 'pending',Math.min(3600,30*2**(job.attempts-1)),reason]);
    if (job.business_id && ['whatsapp','instagram','messenger','leadform'].includes(job.source_type)) {
      await recordChannelFailure(job.business_id,job.source_type,error).catch(() => {});
    }
  }
  return true;
}

export function startInboundWorker(handler) {
  let active = 0;
  const timer = setInterval(() => {
    // Bounded concurrency; each conversation is separately serialized by the agent.
    while (active < 2) {
      active++;
      processInboundJob(handler).catch(() => console.error('[inbound] Worker unavailable; check database migrations.')).finally(() => active--);
    }
  }, 1000);
  timer.unref();
  return () => clearInterval(timer);
}
