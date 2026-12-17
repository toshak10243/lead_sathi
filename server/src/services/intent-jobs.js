import { one, q } from '../db.js';
import { processIntentOnly } from './agent.js';

export async function processIntentJob() {
  const job = await one(`UPDATE intent_jobs SET status='processing',locked_at=now(),attempts=attempts+1
    WHERE message_id=(SELECT message_id FROM intent_jobs
      WHERE (status='pending' AND next_attempt_at<=now())
        OR (status='processing' AND locked_at<now()-interval '40 seconds')
      ORDER BY created_at,message_id LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING *`);
  if (!job) return false;
  try {
    await processIntentOnly(job.conversation_id, job.message_id);
    await q("UPDATE intent_jobs SET status='done',last_error=NULL,locked_at=NULL WHERE message_id=$1", [job.message_id]);
  } catch (error) {
    await q(`UPDATE intent_jobs SET status=$2,last_error=$3,locked_at=NULL,
      next_attempt_at=now()+($4 * interval '1 second') WHERE message_id=$1`,
    [job.message_id,job.attempts >= 6 ? 'failed' : 'pending',String(error.message || error).slice(0,500),Math.min(60,2**job.attempts)]);
  }
  return true;
}

export function startIntentWorker() {
  let active = 0;
  const timer = setInterval(() => {
    while (active < 2) {
      active++;
      processIntentJob().catch(error => console.error('[intent] Worker unavailable:',error.message))
        .finally(() => { active--; });
    }
  }, 500);
  timer.unref();
  return () => clearInterval(timer);
}
