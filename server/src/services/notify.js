import { enqueueCrmSync } from './crm.js';
// Owner alerts: saved for the dashboard bell, pushed live, and (per Settings → Alerts)
// sent to the owner's WhatsApp and to an outside webhook (Zapier / Make / Google Sheets / CRM).
import { one } from '../db.js';
import { publish } from './events.js';
import * as meta from './meta.js';
import { settingsOf } from '../settings.js';

const WA_TOGGLE = { hot_lead: 'hot_whatsapp', owner_needed: 'owner_needed_whatsapp', new_lead: 'new_lead_whatsapp' };

export async function notifyOwner(businessId, conversationId, kind, body) {
  const n = await one(
    `INSERT INTO notifications (business_id, conversation_id, kind, body) VALUES ($1,$2,$3,$4) RETURNING *`,
    [businessId, conversationId, kind, body]);
  publish(businessId, 'notification', n);

  const b = await one(`SELECT * FROM businesses WHERE id = $1`, [businessId]);
  const s = settingsOf(b);

  if (s.alerts[WA_TOGGLE[kind]] && b?.owner_phone) {
    const wa = await one(`SELECT * FROM channels WHERE business_id = $1 AND type = 'whatsapp' AND status = 'connected'`, [businessId]);
    // Free-form text works only if the owner messaged this number in the last 24 h; otherwise use an approved template.
    if (wa) meta.sendWhatsAppText(wa, b.owner_phone.replace(/\D/g, ''), `LeadSathi: ${body}`).catch(() => {});
  }

  if (conversationId && ['new_lead','hot_lead'].includes(kind)) await enqueueCrmSync(businessId,conversationId,kind);
  return n;
}
