import {z} from 'zod';
import {Router} from '../middleware/router.js';
import {many, q, withTransaction} from '../db.js';
import {searchText,likePattern} from '../pagination.js';
import {requireOwnerOrManager} from './auth.js';
import {logAudit} from '../services/audit.js';

const r=Router();
const manager=req=>['owner','manager'].includes(req.user.role);
const scope=req=>[req.businessId,manager(req)?null:req.user.uid];
const month=z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/);
const money=z.number().nonnegative().max(99999999999).multipleOf(0.01);
const uuid=z.string().uuid();
const bad=res=>res.status(400).json({error:'Check the dates and values and try again.'});

// Rank the entire filtered set before paging. AI qualification and intent are
// existing outputs, so opening Sales never sends customer data to a model.
r.get('/leads',async(req,res)=>{
  const view=req.query.view||'ranked';
  const offset=Number(req.query.offset||0);
  if(!['ranked','waiting','sequences'].includes(view)||!Number.isSafeInteger(offset)||offset<0)return bad(res);
  const search=searchText(req.query.search);
  const rows=await many(`
    WITH ranked AS (
      SELECT a.id,a.name,a.phone,a.channel_type AS channel,a.tag,a.campaign,
        a.closed,a.last_message_at,u.name AS assignee,a.reminder_steps AS steps,a.sales_due_at AS due,
        CASE WHEN NOT a.closed AND a.waiting_since<=now()-interval '30 minutes'
          THEN a.waiting_since END AS waiting,
        CASE WHEN $5 THEN a.sale_amount END AS amount,
        CASE WHEN $5 THEN to_char(a.sold_on,'YYYY-MM-DD') END AS sold,
        jsonb_build_object(
          'Qualification',CASE a.tag WHEN 'hot' THEN 30 WHEN 'warm' THEN 18 WHEN 'new' THEN 8 ELSE 0 END,
          'Phone',CASE WHEN length(regexp_replace(a.phone,'[^0-9]','','g'))>=10 THEN 10 ELSE 0 END,
          'Budget or bill',CASE WHEN coalesce(nullif(trim(a.lead_fields->>'budget'),''),nullif(trim(a.lead_fields->>'bill'),'')) IS NOT NULL THEN 15 ELSE 0 END,
          'Timeline',CASE WHEN nullif(trim(a.lead_fields->>'timeline'),'') IS NOT NULL THEN 10 ELSE 0 END,
          'Intent',coalesce((SELECT round(max(s.confidence)*0.20)::int FROM positive_customer_signals s
             WHERE s.conversation_id=a.id AND s.status IN ('new','done','booked')),0),
          'Meeting',CASE WHEN EXISTS(SELECT FROM sales_meetings m WHERE m.conversation_id=a.id
             AND m.status='scheduled' AND m.starts_at>=now()) THEN 15 ELSE 0 END
        ) AS reasons
      FROM sales_activity a LEFT JOIN users u ON u.id=a.assigned_to AND u.business_id=a.business_id
      WHERE a.business_id=$1 AND ($2::uuid IS NULL OR a.assigned_to=$2)
        AND ($3='%%' OR a.name ILIKE $3 OR a.phone ILIKE $3 OR a.campaign ILIKE $3)
    )
    SELECT *, (SELECT sum(value::int)::int FROM jsonb_each_text(reasons)) AS score,
      count(*) OVER()::int AS total
    FROM ranked WHERE ${view==='waiting'?'waiting IS NOT NULL':view==='sequences'?'(steps[1] IS NOT NULL OR due IS NOT NULL) AND NOT closed':'true'}
    ORDER BY ${view==='waiting'?'waiting,':view==='sequences'?'coalesce(due,steps[1]),':'closed,'} score DESC,last_message_at DESC,id
    LIMIT 25 OFFSET $4`,[...scope(req),likePattern(search),offset,manager(req)]);
  res.json({rows,total:rows[0]?.total||0});
});

r.get('/alerts',async(req,res)=>{
  res.json(await many(`SELECT n.id,n.kind,n.body,n.conversation_id,n.created_at FROM notifications n
    JOIN conversations c ON c.id=n.conversation_id AND c.business_id=n.business_id
    WHERE c.business_id=$1 AND c.assigned_to=$2 AND n.kind IN ('sales_reminder','meeting_due','lead_escalated')
      AND n.created_at>now()-interval '1 day' ORDER BY n.created_at DESC LIMIT 12`,[req.businessId,req.user.uid]));
});

r.get('/calendar',async(req,res)=>{
  if(!month.safeParse(req.query.month).success)return bad(res);
  const rows=await many(`
    SELECT m.id,m.title,m.minutes,m.starts_at AS start,m.status,c.id AS lead,ct.name,
      u.name AS host,c.channel_type AS channel
    FROM sales_meetings m JOIN conversations c ON c.id=m.conversation_id
    JOIN contacts ct ON ct.id=c.contact_id AND ct.business_id=c.business_id
    LEFT JOIN users u ON u.id=m.host_id AND u.business_id=c.business_id
    WHERE c.business_id=$1 AND ($2::uuid IS NULL OR c.assigned_to=$2)
      AND to_char(m.starts_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM')=$3
    ORDER BY m.starts_at,m.id`,[...scope(req),req.query.month]);
  res.json(rows);
});

r.get('/revenue',requireOwnerOrManager,async(req,res)=>{
  if(!month.safeParse(req.query.month).success)return bad(res);
  const rows=await many(`
    WITH period AS (SELECT $2::date AS lo,$2::date+interval '1 month' AS hi),
    performance AS (
      SELECT campaign,count(*) FILTER(WHERE acquired)::int AS leads,
        count(*) FILTER(WHERE acquired AND sold_on IS NOT NULL)::int AS converted,
        count(*) FILTER(WHERE won)::int AS sales,coalesce(sum(sale_amount) FILTER(WHERE won),0) AS revenue
      FROM (SELECT a.*, (created_at AT TIME ZONE 'Asia/Kolkata'>=lo AND created_at AT TIME ZONE 'Asia/Kolkata'<hi) acquired,
          (sold_on>=lo AND sold_on<hi) won FROM sales_activity a,period WHERE business_id=$1) stats
      WHERE acquired OR won GROUP BY campaign
    )
    SELECT campaign,coalesce(leads,0) AS leads,coalesce(converted,0) AS converted,
      coalesce(sales,0) AS sales,coalesce(revenue,0) AS revenue,amount AS spend
    FROM performance FULL JOIN (SELECT campaign,amount FROM campaign_spend WHERE business_id=$1 AND month=$2) cost
      USING(campaign) ORDER BY revenue DESC,campaign`,[req.businessId,req.query.month+'-01']);
  res.json(rows);
});

r.put('/spend',requireOwnerOrManager,async(req,res)=>{
  const valid=z.object({month,campaign:z.string().trim().min(1).max(100),amount:money}).safeParse(req.body);
  if(!valid.success)return bad(res);
  const v=valid.data;
  await q(`INSERT INTO campaign_spend(business_id,month,campaign,amount) VALUES($1,$2,$3,$4)
    ON CONFLICT(business_id,month,campaign) DO UPDATE SET amount=excluded.amount`,
    [req.businessId,v.month+'-01',v.campaign,v.amount]);
  await logAudit(req,{action:'sales.spend',entityType:'campaign',details:v});
  res.sendStatus(204);
});

const command=z.discriminatedUnion('action',[
  z.object({action:z.literal('sequence'),plan:z.enum(['fast','steady','stop'])}),
  z.object({action:z.literal('attended')}),
  z.object({action:z.literal('book'),title:z.string().trim().min(1).max(120),
    start:z.string().datetime(),minutes:z.number().int().min(5).max(480),meeting:uuid.optional()}),
  z.object({action:z.literal('meeting'),meeting:uuid,status:z.enum(['cancelled','completed'])}),
  z.object({action:z.literal('sale'),amount:money.positive(),date:z.string().date()}),
  z.object({action:z.literal('void')})
]);

r.post('/leads/:id',async(req,res)=>{
  const parsed=command.safeParse(req.body);
  if(!uuid.safeParse(req.params.id).success||!parsed.success)return bad(res);
  const v=parsed.data,id=req.params.id;
  if(['sale','void'].includes(v.action)&&!manager(req))return res.sendStatus(403);
  const result=await withTransaction(async db=>{
    const {rows:[lead]}=await db.query(`SELECT id,assigned_to FROM conversations WHERE business_id=$1
      AND ($2::uuid IS NULL OR assigned_to=$2) AND id=$3 FOR UPDATE`,[...scope(req),id]);
    if(!lead)return {status:404,error:'Lead unavailable.'};
    const conflict=error=>({status:409,error});
    switch(v.action){
      case 'attended':
        await db.query('UPDATE conversations SET attended_at=now(),sales_due_at=NULL WHERE id=$1',[id]);
        break;
      case 'sequence': {
        const hours={fast:[1,24,72],steady:[24,72,168],stop:[]}[v.plan];
        const updated=await db.query(`UPDATE conversations SET sales_due_at=NULL,reminder_steps=ARRAY(
            SELECT now()+h*interval '1 hour' FROM unnest($2::int[]) h ORDER BY h)
          WHERE id=$1 AND (cardinality($2::int[])=0 OR NOT (SELECT closed FROM sales_activity WHERE id=$1))`,[id,hours]);
        if(!updated.rowCount)return conflict('Closed leads cannot start reminders.');
        break;
      }
      case 'sale': {
        const updated=await db.query(`UPDATE conversations SET sale_amount=$2,sold_on=$3,reminder_steps='{}',sales_due_at=NULL
          WHERE id=$1 AND $3::date BETWEEN (created_at AT TIME ZONE 'Asia/Kolkata')::date
            AND (now() AT TIME ZONE 'Asia/Kolkata')::date`,[id,v.amount,v.date]);
        if(!updated.rowCount)return conflict('Choose a sale date between the inquiry and today.');
        break;
      }
      case 'void':
        await db.query('UPDATE conversations SET sold_on=NULL,sale_amount=NULL WHERE id=$1',[id]);
        break;
      case 'book': {
        if(Date.parse(v.start)<=Date.now())return conflict('Choose a future appointment.');
        const host=lead.assigned_to||req.user.uid;
        await db.query('SELECT id FROM users WHERE id=$1 AND business_id=$2 FOR UPDATE',[host,req.businessId]);
        const overlap=await db.query(`SELECT 1 FROM sales_meetings WHERE (host_id=$1 OR conversation_id=$5)
          AND status='scheduled' AND id IS DISTINCT FROM $4::uuid
          AND starts_at < $2::timestamptz+$3*interval '1 minute'
          AND starts_at+minutes*interval '1 minute'>$2::timestamptz LIMIT 1`,[host,v.start,v.minutes,v.meeting,id]);
        if(overlap.rowCount)return conflict('This host or lead already has a meeting at that time.');
        const values=[id,host,v.title,v.start,v.minutes];
        if(v.meeting){
          const updated=await db.query(`UPDATE sales_meetings SET host_id=$2,title=$3,starts_at=$4,
            minutes=$5,reminded_at=NULL WHERE id=$6 AND conversation_id=$1 AND status='scheduled'`,[...values,v.meeting]);
          if(!updated.rowCount)return conflict('Meeting unavailable.');
        }else await db.query(`INSERT INTO sales_meetings(conversation_id,host_id,title,starts_at,minutes)
          VALUES($1,$2,$3,$4,$5)`,values);
        break;
      }
      case 'meeting': {
        const updated=await db.query(`UPDATE sales_meetings SET status=$3
          WHERE id=$1 AND conversation_id=$2 AND status='scheduled'`,[v.meeting,id,v.status]);
        if(!updated.rowCount)return conflict('Meeting unavailable.');
        if(v.status==='completed')await db.query('UPDATE conversations SET attended_at=now() WHERE id=$1',[id]);
        break;
      }
    }
  });
  if(result)return res.status(result.status).json({error:result.error});
  await logAudit(req,{action:'sales.'+v.action,entityType:'conversation',entityId:id,
    details:v.action==='sale'?{amount:v.amount,date:v.date}:{}});
  res.sendStatus(204);
});

export default r;
