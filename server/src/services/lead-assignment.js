// The business row serializes picks across webhook workers and CSV imports.
export async function assignNewLead(db, businessId, conversationId) {
  const { rows:[business] } = await db.query('SELECT settings FROM businesses WHERE id=$1 FOR UPDATE',[businessId]);
  if (!business || business.settings?.teams?.auto_assign === false) return null;
  const { rows:[member] } = await db.query(`SELECT id FROM users
    WHERE business_id=$1 AND role='sales_executive' AND account_status='active'
    ORDER BY last_auto_assigned_at NULLS FIRST,id LIMIT 1`,[businessId]);
  if (!member) return null;
  const { rows:[assigned] } = await db.query(`UPDATE conversations SET assigned_to=$3
    WHERE id=$1 AND business_id=$2 AND assigned_to IS NULL RETURNING id`,[conversationId,businessId,member.id]);
  if (!assigned) return null;
  await db.query('UPDATE users SET last_auto_assigned_at=clock_timestamp() WHERE id=$1',[member.id]);
  return member.id;
}
