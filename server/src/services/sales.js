import {withTransaction} from '../db.js';
import {publish} from './events.js';

// Claim and persist each alert together. Concurrent workers skip claimed rows.
export async function salesAlerts(){
  const alerts=await withTransaction(async db=>{
    const pending=await db.query(`
      SELECT c.id,c.business_id,a.name,a.closed,a.waiting_since,
        c.reminder_steps[1]<=now() AS due,
        a.waiting_since BETWEEN now()-interval '1 day' AND now()-interval '30 minutes' AND
          (c.escalated_at IS NULL OR c.escalated_at<a.waiting_since) AND NOT a.closed AS late
      FROM conversations c JOIN sales_activity a ON a.id=c.id
      WHERE c.reminder_steps[1]<=now() OR
        (a.waiting_since BETWEEN now()-interval '1 day' AND now()-interval '30 minutes' AND
          (c.escalated_at IS NULL OR c.escalated_at<a.waiting_since) AND NOT a.closed)
      ORDER BY c.reminder_steps[1],c.id LIMIT 100 FOR UPDATE OF c SKIP LOCKED`);
    const appointments=await db.query(`
      UPDATE sales_meetings SET reminded_at=now() WHERE id IN (
        SELECT id FROM sales_meetings WHERE status='scheduled' AND reminded_at IS NULL
          AND starts_at BETWEEN now() AND now()+interval '15 minutes'
        ORDER BY starts_at LIMIT 100 FOR UPDATE SKIP LOCKED)
      RETURNING conversation_id,title,starts_at`);
    const results=[];
    async function alert(id,kind,body){
      const {rows}=await db.query(`INSERT INTO notifications (business_id,conversation_id,kind,body)
        SELECT business_id,id,$2,$3 FROM conversations WHERE id=$1 RETURNING *`,[id,kind,body]);
      results.push(...rows);
    }
    for(const row of pending.rows){
      const name=row.name||'Customer';
      if(row.late){
        await db.query('UPDATE conversations SET escalated_at=now() WHERE id=$1',[row.id]);
        await alert(row.id,'lead_escalated',name+' has waited over 30 minutes for a human response.');
      }
      if(row.due){
        // Collapse missed steps after downtime, so a restart never floods the bell.
        await db.query(`UPDATE conversations SET sales_due_at=CASE WHEN NOT $2 THEN reminder_steps[1] END,reminder_steps=ARRAY(
          SELECT t FROM unnest(reminder_steps) t WHERE t>now() AND NOT $2 ORDER BY t)
          WHERE id=$1`,[row.id,row.closed]);
        if(!row.closed) await alert(row.id,'sales_reminder','Follow up with '+name+' now.');
      }
    }
    for(const m of appointments.rows){
      const time=m.starts_at.toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit'});
      await alert(m.conversation_id,'meeting_due',m.title+' starts at '+time+' IST.');
    }
    return results;
  });
  for(const n of alerts) publish(n.business_id,'notification',n);
  return alerts.length;
}

export function startSalesAlerts(){
  let running=false;
  const run=async()=>{
    if(running)return;
    running=true;
    try{await salesAlerts()}catch(e){console.error('[sales] Alert check failed',e.code||e.name)}
    finally{running=false}
  };
  const timer=setInterval(run,60000);
  timer.unref();
  return ()=>clearInterval(timer);
}
