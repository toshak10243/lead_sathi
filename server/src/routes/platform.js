import {Router} from '../middleware/router.js';
import {many,one,withTransaction} from '../db.js';
import {plans} from '../services/plan-usage.js';
import {searchText,likePattern,pageSize} from '../pagination.js';
import {z} from 'zod';

export function isSuperAdmin(user){
  const ids=(process.env.SUPER_ADMIN_USER_IDS||'').split(',').map(s=>s.trim()).filter(Boolean);
  return user.role==='owner' && ids.includes(user.uid);
}

const admin=Router();
admin.use((req,res,next)=>{
  if(!isSuperAdmin(req.user))return res.status(403).json({error:'Platform access required.'});
  next();
});

const period="date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'";
admin.get('/',async(req,res)=>{
  const search=searchText(req.query.q);
  const filter=req.query.filter||'all';
  if(!['all','pending',...plans.map(p=>p.id)].includes(filter))return res.sendStatus(400);
  const page=pageSize(req.query.page,1,Math.floor(Number.MAX_SAFE_INTEGER/20));
  const params=[search?likePattern(search):null,filter];
  const scope=`FROM businesses b LEFT JOIN plan_requests r ON r.business_id=b.id
    WHERE ($1::text IS NULL OR b.name ILIKE $1 OR b.id::text ILIKE $1)
    AND ($2='all' OR ($2='pending' AND r.business_id IS NOT NULL) OR b.plan=$2)`;
  const [summary,matched,items]=await Promise.all([
    one(`SELECT (SELECT count(*)::int FROM businesses) AS businesses,
      (SELECT count(*)::int FROM plan_requests) AS pending,
      (SELECT count(*)::int FROM conversations WHERE created_at>=${period}) AS conversations,
      (SELECT coalesce(sum(amount_paise),0)::text FROM manual_receipts WHERE recorded_at>=${period}) AS received,
      count(*)::int AS calls,count(estimated_usd)::int AS priced,sum(estimated_usd)::float8 AS usd
      FROM ai_usage_events WHERE created_at>=${period}`),
    one('SELECT count(*)::int AS total '+scope,params),
    many(`WITH selected AS (
      SELECT b.id,b.name,b.plan,r.plan AS requested,r.request_id,r.requested_at ${scope}
      ORDER BY r.requested_at ASC NULLS LAST,b.name,b.id LIMIT 20 OFFSET $3)
      SELECT s.*,a.calls,a.usd,a.priced,
        (SELECT count(*)::int FROM conversations WHERE business_id=s.id AND created_at>=${period}) AS conversations,
        (SELECT coalesce(sum(amount_paise),0)::text FROM manual_receipts WHERE business_id=s.id AND recorded_at>=${period}) AS received
      FROM selected s CROSS JOIN LATERAL (
        SELECT count(*)::int AS calls,count(estimated_usd)::int AS priced,sum(estimated_usd)::float8 AS usd
        FROM ai_usage_events WHERE business_id=s.id AND created_at>=${period}
      ) a ORDER BY s.requested_at ASC NULLS LAST,s.name,s.id`,[...params,(page-1)*20])
  ]);
  res.json({summary,items,total:matched.total,plans});
});

admin.get('/:id/history',async(req,res)=>{
  const [decisions,receipts]=await Promise.all([
    many(`SELECT requested_plan,previous_plan,approved,decided_at FROM plan_decisions
      WHERE business_id=$1 ORDER BY decided_at DESC LIMIT 10`,[req.params.id]),
    many(`SELECT reference,amount_paise,recorded_at FROM manual_receipts
      WHERE business_id=$1 ORDER BY recorded_at DESC LIMIT 10`,[req.params.id])
  ]);
  res.json({decisions,receipts});
});

admin.post('/:id/decision',async(req,res)=>{
  const parsed=z.object({requestId:z.string().uuid(),approve:z.boolean()}).strict().safeParse(req.body);
  if(!parsed.success)return res.sendStatus(400);
  const {requestId,approve}=parsed.data;
  const saved=await withTransaction(async db=>{
    // A cancellation or replacement invalidates any open review dialog.
    const {rows:[request]}=await db.query(`DELETE FROM plan_requests
      WHERE business_id=$1 AND request_id=$2 RETURNING plan`,[req.params.id,requestId]);
    if(!request)return false;
    const {rows:[business]}=await db.query('SELECT plan FROM businesses WHERE id=$1 FOR UPDATE',[req.params.id]);
    if(approve)await db.query('UPDATE businesses SET plan=$2 WHERE id=$1',[req.params.id,request.plan]);
    await db.query(`INSERT INTO plan_decisions
      (request_id,business_id,actor_id,previous_plan,requested_plan,approved)
      VALUES ($1,$2,$3,$4,$5,$6)`,[requestId,req.params.id,req.user.uid,business.plan,request.plan,approve]);
    return true;
  });
  if(!saved)return res.status(409).json({error:'Request changed or was already reviewed. Refresh the list.'});
  res.sendStatus(204);
});

admin.post('/:id/receipts',async(req,res)=>{
  const parsed=z.object({
    reference:z.string().trim().regex(/^[a-zA-Z0-9_.-]{3,80}$/),
    amountPaise:z.number().int().positive().max(99999999999)
  }).strict().safeParse(req.body);
  if(!parsed.success)return res.status(400).json({error:'Enter a positive amount and a valid receipt reference.'});
  const {reference,amountPaise}=parsed.data;
  const receipt=await one(`INSERT INTO manual_receipts(business_id,actor_id,reference,amount_paise)
    SELECT id,$2,$3,$4 FROM businesses WHERE id=$1 ON CONFLICT DO NOTHING RETURNING id`,
    [req.params.id,req.user.uid,reference,amountPaise]);
  if(!receipt)return res.status(409).json({error:'Reference already recorded or business unavailable.'});
  res.status(201).json(receipt);
});
export default admin;
