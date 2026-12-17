import { createHash } from 'node:crypto';
import { one, q } from '../db.js';

export async function storeInbound(body) {
  const fingerprint = createHash('sha256').update(JSON.stringify(body)).digest('hex');
  return one(`INSERT INTO inbound_jobs(fingerprint,body) VALUES ($1,$2)
    ON CONFLICT(fingerprint) DO UPDATE SET fingerprint=EXCLUDED.fingerprint RETURNING id`,[fingerprint,body]);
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
  } catch {
    await q(`UPDATE inbound_jobs SET status=$2,last_error='Inbound processing failed',
      next_attempt_at=now()+($3 * interval '1 second') WHERE id=$1`,
      [job.id,job.attempts >= 6 ? 'failed' : 'pending',Math.min(3600,30*2**(job.attempts-1))]);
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
