import { z } from 'zod';
import { Router } from '../middleware/router.js';
import { withTransaction } from '../db.js';
import { requireOwnerOrManager } from './auth.js';
import { normalizeIndianPhone } from '../lead-import.js';
import { searchText, likePattern, encodeCursor, decodeCursor, filterKey } from '../pagination.js';
import { logAudit } from '../services/audit.js';

const router = Router();
const uuid = z.string().uuid();
const joinContacts = `FROM conversations c JOIN contacts ct
  ON ct.id=c.contact_id AND ct.business_id=c.business_id`;
const fields = `c.id, ct.name, ct.phone, c.channel_type AS channel, c.tag,
  c.created_at AS "createdAt", c.last_message_at AS "lastAt", c.summary,
  c.followup_due_at AS "followupDueAt", c.ad_source->>'campaign' AS campaign`;

async function timeline(db, business, ids, cursor) {
  const filter = filterKey([business, ids]);
  const before = decodeCursor(cursor, filter);
  const { rows } = await db.query(`
    SELECT *, to_char(at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS stamp
    FROM (
      SELECT id, conversation_id AS "conversationId", created_at AS at, sender, body, status
      FROM messages WHERE conversation_id=ANY($1::uuid[])
      UNION ALL
      SELECT id, conversation_id, started_at, 'call', caller_name || ' · ' || via, status
      FROM call_logs WHERE conversation_id=ANY($1::uuid[]) AND business_id=$2
      UNION ALL
      SELECT id, id, created_at, 'inquiry', 'Inquiry received', NULL
      FROM conversations WHERE id=ANY($1::uuid[]) AND business_id=$2
    ) events WHERE ($3::timestamptz IS NULL OR (at,id)<($3,$4::uuid))
    ORDER BY at DESC,id DESC LIMIT 41`, [ids,business,before?.at,before?.id]);
  const last = rows[39];
  return { events: rows.slice(0,40), next: rows.length>40 ?
    encodeCursor({at:last.stamp,id:last.id,filter}) : null };
}

router.get('/:id', async (req,res) => {
  const { id } = req.params;
  if (!uuid.safeParse(id).success) return res.status(400).json({error:'Invalid conversation.'});
  const manage = ['owner','manager'].includes(req.user.role);
  const business = req.businessId;
  const search = searchText(req.query.search);
  const profile = await withTransaction(async db => {
    await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const { rows: members } = await db.query(`
      SELECT ${fields}, u.name AS "assignedName"
      ${joinContacts} LEFT JOIN users u ON u.id=c.assigned_to AND u.business_id=c.business_id
      WHERE c.business_id=$1 AND ($3::uuid IS NULL OR c.assigned_to=$3)
        AND ct.customer_id=(SELECT ct.customer_id ${joinContacts}
          WHERE c.business_id=$1 AND c.id=$2 AND ($3 IS NULL OR c.assigned_to=$3))
      ORDER BY c.id`, [business,id,manage ? null : req.user.uid]);
    if (!members.length) return null;
    const history = await timeline(db,business,members.map(m=>m.id),req.query.cursor);
    if (req.query.cursor) return history;
    let matches = [];
    const phones = members.map(m=>normalizeIndianPhone(m.phone)).filter(Boolean);
    if (manage && (phones.length || search.length>=2)) {
      // Only offer individual records. Never silently combine two whole groups.
      const digits = "regexp_replace(ct.phone,'[^0-9]','','g')";
      const condition = search.length>=2 ?
        "(ct.name ILIKE $3 OR ct.phone ILIKE $3)" :
        `(${digits} ~ '^(91|0)?[6-9][0-9]{9}$' AND right(${digits},10)=ANY($3::text[]))`;
      matches = (await db.query(`
        SELECT ${fields} ${joinContacts}
        WHERE c.business_id=$1 AND NOT (c.id=ANY($2::uuid[])) AND ${condition}
          AND NOT EXISTS (SELECT 1 FROM contacts other WHERE other.business_id=ct.business_id
            AND other.customer_id=ct.customer_id AND other.id<>ct.id)
        ORDER BY c.last_message_at DESC,c.id LIMIT 12`,
        [business,members.map(m=>m.id),search.length>=2 ? likePattern(search) : phones])).rows;
    }
    return {members,matches,manage,...history};
  });
  if (!profile) return res.status(404).json({error:'Conversation unavailable.'});
  res.json(profile);
});

router.post('/:id/links',requireOwnerOrManager,async (req,res) => {
  const parsed = z.object({target:uuid,action:z.enum(['link','unlink'])}).safeParse(req.body);
  if (!uuid.safeParse(req.params.id).success || !parsed.success)
    return res.status(400).json({error:'Invalid link request.'});
  const id = req.params.id.toLowerCase();
  const target = parsed.data.target.toLowerCase();
  const action = parsed.data.action;
  if (id===target) return res.status(400).json({error:'Choose a different conversation.'});
  const status = await withTransaction(async db => {
    // Serialize membership changes, including simultaneous links to a shared target.
    await db.query('SELECT id FROM businesses WHERE id=$1 FOR UPDATE',[req.businessId]);
    const {rows} = await db.query(`SELECT c.id,ct.customer_id,ct.id AS contact ${joinContacts}
      WHERE c.business_id=$1 AND c.id=ANY($2::uuid[]) ORDER BY ct.id FOR UPDATE OF ct`,
      [req.businessId,[id,target]]);
    if (rows.length!==2) return 404;
    const anchor = rows.find(m=>m.id===id);
    const other = rows.find(m=>m.id===target);
    const same = anchor.customer_id===other.customer_id;
    if (action==='link') {
      if (same || (await db.query(`SELECT 1 FROM contacts WHERE business_id=$1
        AND customer_id=$2 AND id<>$3 LIMIT 1`,[req.businessId,other.customer_id,other.contact])).rowCount) return 409;
    } else if (!same) return 409;
    await db.query(`UPDATE contacts SET customer_id=COALESCE($3::uuid,gen_random_uuid())
      WHERE business_id=$1 AND id=$2`,[req.businessId,other.contact,action==='link'?anchor.customer_id:null]);
    return 204;
  });
  if (status!==204) return res.status(status).json({error:status===404 ?
    'Conversation unavailable.' : 'Customer links changed. Refresh and try again.'});
  await logAudit(req,{action:'customer.'+action,entityType:'conversation',entityId:id,details:{target}});
  res.sendStatus(204);
});

export default router;
