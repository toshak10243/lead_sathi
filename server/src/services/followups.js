// Every 10 minutes: if a customer went quiet after the AI's last message, send a gentle follow-up.
// Respects Settings → Follow-ups, and only inside Meta's 24-hour window (no template needed).
import { many, q } from '../db.js';
import { aiRespond } from './agent.js';
import { settingsOf } from '../settings.js';
import { notifyOwner } from './notify.js';

export async function remindDueFollowups() {
  const rows=await many(`UPDATE conversations c SET followup_reminded_at=now()
    WHERE c.id IN (SELECT id FROM conversations WHERE followup_due_at<=now()
      AND followup_reminded_at IS NULL ORDER BY followup_due_at LIMIT 50 FOR UPDATE SKIP LOCKED)
    RETURNING c.id,c.business_id,c.followup_due_at,c.assigned_to`);
  for (const row of rows) {
    try {
      await notifyOwner(row.business_id,row.id,'followup_overdue',
        `Follow-up overdue for lead ${row.id}. Open the lead to contact the customer.`);
    } catch {
      await q('UPDATE conversations SET followup_reminded_at=NULL WHERE id=$1 AND followup_due_at=$2',
        [row.id,row.followup_due_at]);
    }
  }
  return rows.length;
}

async function tick() {
  const rows = await many(`
    SELECT c.id AS conv_id, c.followups, c.last_message_at, b.settings,
           ch.business_id, ch.status, ch.type, ch.phone_number_id, ch.page_id, ch.ig_user_id, ch.access_token
    FROM conversations c
    JOIN businesses b ON b.id = c.business_id
    JOIN channels ch ON ch.business_id = c.business_id AND ch.type = c.channel_type AND ch.status = 'connected'
    WHERE c.channel_type IN ('whatsapp','instagram','messenger') AND c.ai_enabled AND c.tag IN ('new','warm','hot')
      AND c.last_customer_at > now() - interval '23 hours'
      AND (SELECT sender FROM messages m WHERE m.conversation_id = c.id AND m.sender <> 'system' ORDER BY created_at DESC LIMIT 1) = 'ai'`);
  for (const r of rows) {
    const s = settingsOf({ settings: r.settings }).followups;
    if (!s.enabled || r.followups >= s.max) continue;
    if (Date.now() - new Date(r.last_message_at) < s.after_hours * 3600e3) continue;
    const { conv_id, followups, last_message_at, settings, ...channel } = r;
    await aiRespond(conv_id, channel);

  }
}

export function startFollowups() {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try { await remindDueFollowups(); await tick(); } catch { console.error('[followups] Worker failed'); }
    finally { running = false; }
  }, 10 * 60 * 1000);
  timer.unref();
  return () => clearInterval(timer);
}
