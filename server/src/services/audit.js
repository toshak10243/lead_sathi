import { q } from '../db.js';

/**
 * Record user/staff action in the enterprise audit log
 */
export async function logAudit(req, { action, entityType, entityId, details = {} }) {
  try {
    const businessId = req.businessId;
    const userId = req.user?.uid || null;
    const ip = req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress;

    if (!businessId || !action) return;

    await q(
      `INSERT INTO audit_logs (business_id, user_id, action, entity_type, entity_id, details, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [businessId, userId, action, entityType, String(entityId || ''), JSON.stringify(details), ip]
    );
  } catch (err) {
    // Non-blocking: audit failure should never disrupt the core user flow
    console.warn('[audit] Logging failed:', err.message);
  }
}
