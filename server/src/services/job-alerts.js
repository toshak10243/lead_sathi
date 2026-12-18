import { one, q } from '../db.js';
import { logger } from './logger.js';
import { aiQueue } from './queue.js';

const durableJobs = [
  ['inbound', 'inbound_jobs'],
  ['intent', 'intent_jobs'],
  ['crm', 'crm_deliveries'],
];

export async function pollJobAlerts(send = fetch, webhookUrl = process.env.ALERT_WEBHOOK_URL) {
  if (!webhookUrl) return;
  const url = new URL(webhookUrl);
  if (!['https:', 'http:'].includes(url.protocol) ||
    (process.env.NODE_ENV === 'production' && url.protocol !== 'https:')) {
    throw new Error('ALERT_WEBHOOK_URL must use HTTPS in production.');
  }
  const counts = [];
  for (const [kind, table] of durableJobs) {
    const row = await one(`SELECT count(*)::int AS n FROM ${table} WHERE status='failed'`);
    counts.push([kind, row.n]);
  }
  counts.push(['ai', aiQueue.getMetrics().failed]);
  for (const [kind, count] of counts) {
    const state = await one('SELECT last_count,last_sent_at FROM ops_alert_state WHERE job_type=$1', [kind]);
    if (count === 0) {
      if (state?.last_count) await q(`INSERT INTO ops_alert_state(job_type,last_count) VALUES ($1,0)
        ON CONFLICT(job_type) DO UPDATE SET last_count=0`, [kind]);
      continue;
    }
    const age = state?.last_sent_at ? Date.now() - new Date(state.last_sent_at).getTime() : Infinity;
    if (state && count === state.last_count && age < 60 * 60 * 1000) continue;
    const response = await send(webhookUrl, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: `LeadSathi: ${count} failed ${kind} job${count === 1 ? '' : 's'}. Check the job table and retry or repair the cause.`,
        service: 'leadsathi', job_type: kind, failed_count: count }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Job alert webhook returned ${response.status}`);
    await q(`INSERT INTO ops_alert_state(job_type,last_count,last_sent_at) VALUES ($1,$2,now())
      ON CONFLICT(job_type) DO UPDATE SET last_count=$2,last_sent_at=now()`, [kind, count]);
  }
}

export function startJobAlerts() {
  if (!process.env.ALERT_WEBHOOK_URL) return () => {};
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await pollJobAlerts(); }
    catch (error) { logger.error('Job alert check failed', { error: error.message }); }
    finally { running = false; }
  };
  const timer = setInterval(tick, 60000);
  timer.unref();
  void tick();
  return () => clearInterval(timer);
}
