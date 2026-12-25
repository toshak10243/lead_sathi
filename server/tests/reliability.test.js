import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createHmac } from 'node:crypto';
import fs from 'node:fs/promises';
import pg from 'pg';
import 'dotenv/config';

// All writes go into a fresh schema, never existing business tables.
const schema = 'ls_test_' + randomUUID().replaceAll('-','');
const admin = new pg.Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:4000});
let pool, server, crm, agent, intentJobs, base, token, businessId, userId;
const originalFetch = global.fetch;
let aiResponse = {reply:'Please share your budget.',lead:{},tag:'warm',summary:'Inquiry',owner_alert:''};
let blockGeneration;
const accountEmails = [];
before(async () => {
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${schema}`);
  process.env.PGOPTIONS = `-c search_path=${schema},public`;
  process.env.NODE_ENV='test'; process.env.PORT='0';
  process.env.GEMINI_API_KEY='test-key-never-sent-outside'; process.env.ANTHROPIC_API_KEY='';
  process.env.META_APP_ID='test-meta-app'; process.env.META_APP_SECRET='test-meta-secret';
  process.env.RESEND_API_KEY='test-email-key'; process.env.EMAIL_FROM='LeadSathi <accounts@example.test>';
  process.env.SUPABASE_URL='https://storage.example.test';
  process.env.SUPABASE_SERVICE_ROLE_KEY='test-storage-key';
  global.fetch = async (url,options) => {
    if (String(url) === 'https://api.resend.com/emails') {
      accountEmails.push(JSON.parse(options.body));
      return new Response(JSON.stringify({id:randomUUID()}),{status:200});
    }
    if (String(url).startsWith('https://generativelanguage.googleapis.com/')) {
      if (blockGeneration) await blockGeneration();
      return new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify(aiResponse)}]}}]}),{status:200});
    }
    return originalFetch(url,options);
  };
  ({pool}=await import('../src/db.js'));
  await pool.query(await fs.readFile(new URL('../db/schema.sql',import.meta.url),'utf8'));
  ({server}=await import('../src/index.js'));
  if (!server.listening) await new Promise(resolve=>server.once('listening',resolve));
  base=`http://127.0.0.1:${server.address().port}`;
  crm=await import('../src/services/crm.js'); agent=await import('../src/services/agent.js');
  intentJobs=await import('../src/services/intent-jobs.js');
});
after(async () => {
  global.fetch=originalFetch;
  if(server) { server.closeAllConnections(); await new Promise(resolve=>server.close(resolve)); }
  if(pool) await pool.end();
  if(admin._connected) { await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await admin.end(); }
});
async function request(path,{method='GET',body,auth=token}={}) {
  const res=await originalFetch(base+path,{method,headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest',...(auth?{Authorization:`Bearer ${auth}`}:{})},body:body?JSON.stringify(body):undefined});
  const data=await res.json().catch(()=>null);
  return {status:res.status,data,cookie:res.headers.get('set-cookie')};
}
function jwtFromCookie(result) { return result.cookie?.match(/ls_session=([^;]+)/)?.[1]; }
async function verifyFromEmail(email) {
  const mail=accountEmails.findLast(message=>message.to.includes(email) && message.subject.includes('Verify'));
  assert.ok(mail,`No verification email for ${email}`);
  const link=mail.text.match(/https?:\/\/\S+/)?.[0];
  const verificationToken=new URL(link).hash.slice('#verify='.length);
  return request('/auth/verify-email',{method:'POST',auth:null,body:{token:verificationToken}});
}
test('sales pilot reliability',async t => {
  await t.test('startup, ready probe and validation return controlled responses',async()=>{
    assert.equal((await request('/readyz')).status,200);
    const bad=await request('/auth/login',{method:'POST',body:{email:'bad',password:''}});
    assert.equal(bad.status,400); assert.match(bad.data.error,/Validation/);
  });
  await t.test('signup keeps phone and creates all business records',async()=>{
    const result=await request('/auth/signup',{method:'POST',body:{businessName:'Pilot Builder',name:'',email:'owner@example.test',password:'test-pass-123',phone:'919876543210',industry:'real estate'}});
    assert.equal(result.status,201); assert.equal(result.data.verification_required,true);
    assert.equal((await request('/auth/login',{method:'POST',auth:null,body:{email:'owner@example.test',password:'test-pass-123'}})).status,403);
    const verified=await verifyFromEmail('owner@example.test');
    assert.equal(verified.status,200); token=jwtFromCookie(verified); userId=verified.data.user.id;
    assert.ok(token);
    assert.equal((await verifyFromEmail('owner@example.test')).status,400);
    assert.equal((await request('/auth/session',{auth:null})).status,401);
    assert.equal((await originalFetch(base+'/auth/session',{headers:{Cookie:`ls_session=${token}`}})).status,200);
    assert.equal((await request('/api/events?token='+token,{auth:null})).status,401);
    const me=await request('/api/me'); businessId=me.data.business.id;
    assert.equal(me.data.business.owner_phone,'919876543210');
    assert.equal(me.data.setup.knowledge,false);
    await pool.query("UPDATE businesses SET settings=$2 WHERE id=$1",[businessId,{ai:{reply_delay_sec:0},integrations:{webhook_url:'https://crm.example/bridge'}}]);
  });
  await t.test('owner can request or cancel a plan without granting a subscription',async()=>{
    assert.equal((await request('/api/plan',{auth:null})).status,401);
    assert.equal((await request('/api/plan/request',{method:'PUT',body:{plan:'custom'}})).status,400);
    const pending=await request('/api/plan/request',{method:'PUT',body:{plan:'growth'}});
    assert.equal(pending.status,200);
    assert.equal(pending.data.plan,'pilot');
    assert.equal(pending.data.requested,'growth');
    assert.equal((await request('/api/plan/request',{method:'DELETE'})).data.requested,null);
    assert.equal((await request('/api/plan')).data.plan,'pilot');
  });
  await t.test('monthly AI usage stores model rates at response time',async()=>{
    const {recordUsage,measureUsage}=await import('../src/services/plan-usage.js');
    const rates={input:2,output:5};
    assert.deepEqual(measureUsage('anthropic',{usage:{input_tokens:20,output_tokens:10}},rates),
      {inputTokens:20,outputTokens:10,usd:0.00009});
    assert.equal(measureUsage('gemini',{},rates).usd,null);
    const before=process.env.AI_RATES_USD_PER_MILLION;
    try{
      process.env.AI_RATES_USD_PER_MILLION=JSON.stringify({'gemini:test':rates});
      await recordUsage(businessId,'gemini','test','reply',{usageMetadata:{promptTokenCount:100,candidatesTokenCount:15,thoughtsTokenCount:5}});
      delete process.env.AI_RATES_USD_PER_MILLION;
      await recordUsage(businessId,'anthropic','test','intent',{usage:{input_tokens:50,output_tokens:8}});
      const {usage}= (await request('/api/plan')).data;
      assert.equal(usage.calls,2);
      assert.equal(usage.intent_calls,1);
      assert.equal(usage.input_tokens,150);
      assert.equal(usage.output_tokens,28);
      assert.equal(usage.estimated_usd,0.0003);
      assert.equal(usage.unpriced,1);
    }finally{
      if(before===undefined)delete process.env.AI_RATES_USD_PER_MILLION;
      else process.env.AI_RATES_USD_PER_MILLION=before;
    }
  });
  await t.test('platform access, stale decisions and manual receipts across businesses',async()=>{
    const previous=process.env.SUPER_ADMIN_USER_IDS;
    const other=(await pool.query("INSERT INTO businesses(name) VALUES ('Sample Studio') RETURNING id")).rows[0].id;
    const makeRequest=async()=> (await pool.query("INSERT INTO plan_requests(business_id,plan) VALUES ($1,'growth') RETURNING request_id",[other])).rows[0].request_id;
    const endpoint='/api/platform/'+other;
    try{
      process.env.SUPER_ADMIN_USER_IDS='';
      assert.equal((await request('/api/platform',{auth:null})).status,401);
      assert.equal((await request('/api/platform')).status,403);
      assert.equal((await request(endpoint+'/history')).status,403);
      assert.equal((await request(endpoint+'/decision',{method:'POST',body:{}})).status,403);
      assert.equal((await request(endpoint+'/receipts',{method:'POST',body:{}})).status,403);
      assert.equal((await request('/api/me')).data.superAdmin,false);
      process.env.SUPER_ADMIN_USER_IDS=userId;
      assert.equal((await request('/api/me')).data.superAdmin,true);
      const pending=await makeRequest();
      const list=await request('/api/platform?filter=pending&q=Studio');
      assert.equal(list.status,200);
      assert.equal(list.data.total,1);
      assert.equal(list.data.items[0].request_id,pending);
      assert.equal(list.data.items[0].owner_email,undefined);
      assert.equal(list.data.items[0].widget_key,undefined);
      const decide=(requestId,approve)=>request(endpoint+'/decision',{method:'POST',body:{requestId,approve}});
      await pool.query('DELETE FROM plan_requests WHERE business_id=$1',[other]);
      const replacement=await makeRequest();
      assert.equal((await decide(pending,true)).status,409);
      assert.equal((await decide(replacement,false)).status,204);
      assert.equal((await pool.query('SELECT plan FROM businesses WHERE id=$1',[other])).rows[0].plan,'pilot');
      const fresh=await makeRequest();
      const race=await Promise.all([decide(fresh,true),decide(fresh,true)]);
      assert.deepEqual(race.map(r=>r.status).sort(),[204,409]);
      assert.equal((await pool.query('SELECT plan FROM businesses WHERE id=$1',[other])).rows[0].plan,'growth');
      assert.equal((await request('/api/plan')).data.plan,'pilot');
      const pay=(reference,amountPaise)=>request(endpoint+'/receipts',{method:'POST',body:{reference,amountPaise}});
      assert.equal((await pay('REF-1',-5)).status,400);
      assert.equal((await pay('REF-1',10099)).status,201);
      assert.equal((await pay('ref-1',10099)).status,409);
      const history=(await request(endpoint+'/history')).data;
      assert.equal(history.decisions.length,2);
      assert.equal(history.receipts.length,1);
      assert.equal(history.receipts[0].amount_paise,'10099');
      const result=(await request('/api/platform?filter=growth')).data;
      assert.equal(result.summary.received,'10099');
      assert.equal(result.items[0].received,'10099');
      assert.equal((await request('/api/platform?page=0')).status,400);
    }finally{
      if(previous===undefined)delete process.env.SUPER_ADMIN_USER_IDS;
      else process.env.SUPER_ADMIN_USER_IDS=previous;
      await pool.query('DELETE FROM businesses WHERE id=$1',[other]);
    }
  });
  await t.test('terminal job alerts send once, then rearm after recovery',async()=>{
    const {pollJobAlerts}=await import('../src/services/job-alerts.js');
    const fingerprint=randomUUID();
    const inserted=(await pool.query(`INSERT INTO inbound_jobs(fingerprint,body,status)
      VALUES ($1,'{}','failed') RETURNING id`,[fingerprint])).rows[0];
    const sent=[];
    const send=async (_url, options) => { sent.push(JSON.parse(options.body)); return {ok:true}; };
    await pollJobAlerts(send,'https://alerts.example.test/hook');
    await pollJobAlerts(send,'https://alerts.example.test/hook');
    assert.deepEqual(sent.map(item=>item.job_type),['inbound']);
    assert.equal(sent[0].failed_count,1);
    await pool.query("UPDATE inbound_jobs SET status='done' WHERE id=$1",[inserted.id]);
    await pollJobAlerts(send,'https://alerts.example.test/hook');
    await pool.query("UPDATE inbound_jobs SET status='failed' WHERE id=$1",[inserted.id]);
    await pollJobAlerts(send,'https://alerts.example.test/hook');
    assert.equal(sent.length,2);
    await pool.query('DELETE FROM inbound_jobs WHERE id=$1',[inserted.id]);
  });
  await t.test('CSV imports normalize phones, skip invalid and duplicate rows, and update leads',async()=>{
    const first=await request('/api/leads/import',{method:'POST',body:{duplicateMode:'skip',rows:[
      {rowNumber:2,name:'Imported lead',phone:'+91 98765-43299',leadFields:{looking_for:'2 BHK',budget:'₹80 L'},notes:'First note'},
      {rowNumber:3,name:'Repeated phone',phone:'9876543299'},
      {rowNumber:4,name:'Invalid phone',phone:'1234'},
    ]}});
    assert.equal(first.status,200);
    assert.deepEqual([first.data.imported,first.data.updated,first.data.skipped,first.data.errors.length],[1,0,2,2]);
    const created=(await pool.query(`SELECT ct.phone,ct.channel_type,c.tag,c.lead_fields,c.summary,c.ai_enabled,c.unread
      FROM contacts ct JOIN conversations c ON c.contact_id=ct.id
      WHERE ct.business_id=$1 AND ct.phone='9876543299'`,[businessId])).rows[0];
    assert.equal(created.phone,'9876543299');assert.equal(created.channel_type,'imported');assert.equal(created.tag,'new');
    assert.equal(created.lead_fields.looking_for,'2 BHK');assert.equal(created.summary,'First note');
    assert.equal(created.ai_enabled,false);assert.equal(created.unread,false);

    const updated=await request('/api/leads/import',{method:'POST',body:{duplicateMode:'update',rows:[
      {rowNumber:2,name:'Updated lead',phone:'09876543299',status:'Hot',channel:'Trade Show',leadFields:{preferred_area:'South Bengaluru'},notes:'Updated note'},
    ]}});
    assert.deepEqual([updated.data.imported,updated.data.updated,updated.data.skipped],[0,1,0]);
    const lead=(await pool.query(`SELECT ct.name,ct.phone,ct.channel_type,c.tag,c.lead_fields,c.summary
      FROM contacts ct JOIN conversations c ON c.contact_id=ct.id
      WHERE ct.business_id=$1 AND ct.phone='9876543299'`,[businessId])).rows[0];
    assert.deepEqual(lead,{name:'Updated lead',phone:'9876543299',channel_type:'Trade Show',tag:'hot',
      lead_fields:{looking_for:'2 BHK',budget:'₹80 L',preferred_area:'South Bengaluru',notes:'Updated note'},summary:'Updated note'});

    const exported=await originalFetch(base+'/api/export.csv',{headers:{Authorization:`Bearer ${token}`}});
    const {parseCsv}=await import('../../client/src/lib/csv.js');
    const parsed=parseCsv(await exported.text());
    assert.deepEqual(parsed.headers.slice(0,8),['name','phone','status','channel','looking_for','budget','preferred_area','notes']);
    const exportedLead=parsed.rows.find(row=>row.cells[1]==='9876543299');
    assert.ok(exportedLead);
    const values=Object.fromEntries(parsed.headers.map((header,index)=>[header,exportedLead.cells[index]]));
    const roundTrip=await request('/api/leads/import',{method:'POST',body:{duplicateMode:'update',rows:[{
      name:values.name,phone:values.phone,status:values.status,channel:values.channel,
      leadFields:{looking_for:values.looking_for,budget:values.budget,preferred_area:values.preferred_area},
      notes:values.notes,
    }]}});
    assert.deepEqual([roundTrip.data.imported,roundTrip.data.updated,roundTrip.data.skipped],[0,1,0]);
    const reimported=(await pool.query(`SELECT c.tag,c.channel_type FROM conversations c JOIN contacts ct ON ct.id=c.contact_id
      WHERE ct.business_id=$1 AND ct.phone='9876543299'`,[businessId])).rows[0];
    assert.deepEqual(reimported,{tag:'hot',channel_type:'Trade Show'});
  });
  await t.test('500-row CSV import completes within 30 seconds',async()=>{
    const rows=Array.from({length:500},(_,i)=>({rowNumber:i+2,name:`Bulk lead ${i}`,phone:String(7999000000+i)}));
    const started=performance.now();
    const result=await request('/api/leads/import',{method:'POST',body:{duplicateMode:'skip',rows}});
    const elapsed=performance.now()-started;
    assert.equal(result.status,200);
    assert.deepEqual([result.data.imported,result.data.updated,result.data.skipped],[500,0,0]);
    assert.ok(elapsed<30000,`500-row import took ${Math.round(elapsed)} ms`);
    const duplicates=await request('/api/leads/import',{method:'POST',body:{duplicateMode:'skip',rows}});
    assert.deepEqual([duplicates.data.imported,duplicates.data.skipped],[0,500]);
  });
  let conversationId;
  await t.test('actual extracted name replaces placeholder; phone creates CRM outbox entry',async()=>{
    // Reproduce the existing Test customer record from an earlier version.
    const ct=await pool.query("INSERT INTO contacts(business_id,channel_type,external_id,name) VALUES ($1,'website',$2,'Test customer') RETURNING id",[businessId,`test-${userId}`]);
    await pool.query("INSERT INTO conversations(business_id,contact_id,channel_type) VALUES ($1,$2,'website')",[businessId,ct.rows[0].id]);
    aiResponse={reply:'Thanks Toshak. What is your budget?',lead:{name:'Toshak',phone:'9876543210'},tag:'warm',summary:'Aravali Heights inquiry',owner_alert:''};
    const result=await request('/api/test-chat',{method:'POST',body:{text:'My name is Toshak and my phone is 9876543210'}});
    assert.equal(result.status,200); conversationId=result.data.conv.id;
    const contact=(await pool.query('SELECT name,phone FROM contacts WHERE id=$1',[ct.rows[0].id])).rows[0];
    assert.deepEqual(contact,{name:'Toshak',phone:'9876543210'});
    assert.equal((await pool.query('SELECT count(*)::int n FROM crm_deliveries')).rows[0].n,1);
  });
  await t.test('already-hot lead gets later visit update, and duplicate sync is deduped',async()=>{
    aiResponse={reply:'We have your visit request.',lead:{name:'Toshak',phone:'9876543210',budget:'₹80 L'},tag:'hot',summary:'Wants Aravali Heights',owner_alert:''};
    await request('/api/test-chat',{method:'POST',body:{text:'80 lakh budget'}});
    aiResponse={...aiResponse,lead:{...aiResponse.lead,visit:'2026-11-12T15:00:00+05:30'},summary:'Aravali Heights visit requested'};
    await request('/api/test-chat',{method:'POST',body:{text:'Visit on November 12 at 3 pm'}});
    const jobs=(await pool.query('SELECT payload FROM crm_deliveries ORDER BY created_at')).rows;
    assert.equal(jobs.length,3); assert.equal(jobs.at(-1).payload.lead.lead_fields.visit,'2026-11-12T15:00:00+05:30');
    assert.equal(await crm.enqueueCrmSync(businessId,conversationId),null);
  });
  await t.test('CRM failure is persisted, retry survives worker invocation and sends latest snapshot',async()=>{
    await crm.processCrmDelivery(async()=>{throw new Error('CRM returned HTTP 503')});
    const failed=(await pool.query('SELECT * FROM crm_deliveries WHERE attempts=1')).rows[0];
    assert.equal(failed.status,'pending'); assert.match(failed.last_error,/503/);
    await pool.query('UPDATE crm_deliveries SET next_attempt_at=now()');
    let payload;
    await crm.processCrmDelivery(async(url,data,id)=>{payload=data;assert.equal(id,failed.id);return{status:200,leadId:'remote-test'};});
    assert.equal(payload.lead.name,'Toshak'); assert.ok(payload.lead.lead_fields.visit);
    assert.equal((await pool.query('SELECT status FROM crm_deliveries WHERE id=$1',[failed.id])).rows[0].status,'delivered');
    await pool.query('UPDATE crm_deliveries SET attempts=5 WHERE status=\'pending\'');
    await crm.processCrmDelivery(async()=>{throw new Error('CRM returned HTTP 401')});
    const terminal=(await pool.query("SELECT id FROM crm_deliveries WHERE status='failed'")).rows[0];
    assert.ok(terminal);
    assert.deepEqual((await request('/api/integrations/deliveries?failed=true&page=1')).data.map(d=>d.id),[terminal.id]);
    assert.deepEqual((await request('/api/integrations/deliveries?failed=true&page=2')).data,[]);
    assert.equal((await request('/api/workspace-counts')).data.failures.crm,1);
    assert.equal((await request(`/api/integrations/deliveries/${terminal.id}/retry`,{method:'POST'})).status,200);
    assert.equal((await request('/api/workspace-counts')).data.failures.crm,0);
    await crm.processCrmDelivery(async()=>({status:200,leadId:'recovered-test'}));
    assert.equal((await pool.query('SELECT status FROM crm_deliveries WHERE id=$1',[terminal.id])).rows[0].status,'delivered');
  });
  await t.test('takeover cancels an in-flight AI response, missing conversation returns 404',async()=>{
    let release, started;
    const began=new Promise(resolve=>{started=resolve});
    blockGeneration=()=>new Promise(resolve=>{release=resolve;started()});
    const pending=request('/api/test-chat',{method:'POST',body:{text:'Tell me more'}});
    await began;
    const result=await request(`/api/conversations/${conversationId}`,{method:'PATCH',body:{ai_enabled:false}});
    assert.equal(result.status,200);
    release(); blockGeneration=null;
    assert.equal((await pending).data.reply,null);
    assert.equal((await request(`/api/conversations/${randomUUID()}`,{method:'PATCH',body:{ai_enabled:false}})).status,404);
  });
  await t.test('disconnected delivery is not reported sent; test messages stay local',async()=>{
    await assert.rejects(agent.deliver({status:'disconnected'},{channel_type:'whatsapp',external_id:'real-customer'},'hello'),/disconnected/);
    assert.deepEqual(await agent.deliver(null,{external_id:'test-example'},'hello'),{status:'local'});
  });
  await t.test('team invitations, payroll permissions, and assigned-only sales access',async t=>{
    const teamContact=await pool.query(`INSERT INTO contacts(business_id,channel_type,external_id,name,phone)
      VALUES ($1,'website',$2,'Assigned team lead','9876543211') RETURNING id`,
    [businessId,`sample-team-${randomUUID()}`]);
    const teamConversation=(await pool.query(`INSERT INTO conversations(business_id,contact_id,channel_type)
      VALUES ($1,$2,'website') RETURNING id`,[businessId,teamContact.rows[0].id])).rows[0].id;
    const managerInvite=await request('/api/team',{method:'POST',body:{
      name:'Team Manager',email:'manager@example.test',role:'manager',phone:'9876543210',
      joining_date:'2026-01-15',monthly_salary:52000,monthly_incentive:3000,monthly_deductions:1000,
    }});
    assert.equal(managerInvite.status,201);
    const managerInfo=await request('/auth/invite/lookup',{method:'POST',auth:null,body:{token:managerInvite.data.inviteToken}});
    assert.equal(managerInfo.data.email,'manager@example.test');
    const managerAccept=await request('/auth/invite',{method:'POST',auth:null,body:{token:managerInvite.data.inviteToken,password:'manager-pass-123'}});
    assert.equal(managerAccept.status,200);
    const managerToken=jwtFromCookie(await verifyFromEmail('manager@example.test'));
    const managerList=await request('/api/team?month=2026-12',{auth:managerToken});
    const managerRow=managerList.data.find(member=>member.id===managerInvite.data.id);
    assert.equal(managerRow.monthly_salary,undefined);
    assert.equal(managerRow.payment_status,undefined);
    assert.equal((await request('/api/team/payroll.csv?month=2026-12',{auth:managerToken})).status,403);
    assert.equal((await request(`/api/privacy/customers/${teamConversation}/export`,{auth:managerToken})).status,403);
    assert.equal((await request('/api/channels/operations',{auth:managerToken})).status,403);
    assert.equal((await request('/api/media',{auth:managerToken})).status,200);
    assert.equal((await request('/api/media/products',{method:'POST',auth:managerToken,body:{name:'Blocked product'}})).status,403);
    const ownerRow=(await request('/api/team?month=2026-12')).data.find(member=>member.id===userId);
    assert.equal(ownerRow.role,'owner');
    assert.equal((await request(`/api/team/${userId}`,{method:'PATCH',body:{monthly_salary:10000}})).status,200);
    assert.equal(Number((await request('/api/team?month=2026-12')).data.find(member=>member.id===userId).monthly_salary),10000);
    assert.equal((await request('/api/settings',{method:'PUT',body:{settings:{teams:{manager_can_view_payroll:true},integrations:{webhook_url:''}}}})).status,200);
    assert.equal(Number((await request('/api/team?month=2026-12',{auth:managerToken})).data.find(member=>member.id===managerInvite.data.id).monthly_salary),52000);
    assert.equal((await request('/api/team/payroll.csv?month=2026-12',{auth:managerToken})).status,200);
    assert.equal((await request('/api/settings',{method:'PUT',body:{settings:{teams:{manager_can_view_payroll:false}}}})).status,200);
    assert.equal((await request(`/api/team/${managerInvite.data.id}/payment`,{method:'PUT',auth:managerToken,body:{
      month:'2026-12',status:'paid',payment_date:'2026-12-17',payment_mode:'upi',
    }})).status,403);
    const payment=await request(`/api/team/${managerInvite.data.id}/payment`,{method:'PUT',body:{
      month:'2026-12',status:'paid',payment_date:'2026-12-17',payment_mode:'upi',notes:'December payroll',
    }});
    assert.equal(payment.status,200);
    assert.equal((await request('/api/team?month=2026-12')).data.find(member=>member.id===managerInvite.data.id).payment_status,'paid');
    assert.equal((await request('/api/team?month=2026-12',{auth:managerToken})).data.find(member=>member.id===managerInvite.data.id).payment_status,undefined);

    const salesInvite=await request('/api/team',{method:'POST',body:{
      name:'Assigned Sales',email:'sales@example.test',role:'sales_executive',monthly_salary:26000,
    }});
    assert.equal(salesInvite.status,201);
    const salesAccept=await request('/auth/invite',{method:'POST',auth:null,body:{token:salesInvite.data.inviteToken,password:'sales-pass-123'}});
    assert.equal(salesAccept.status,200);
    const salesToken=jwtFromCookie(await verifyFromEmail('sales@example.test'));
    assert.equal((await request('/auth/login',{method:'POST',auth:null,body:{email:'sales@example.test',password:'sales-pass-123'}})).status,200);
    assert.equal((await request('/api/team',{auth:salesToken})).status,403);
    assert.equal((await request('/api/plan',{auth:salesToken})).status,403);
    assert.equal((await request('/api/plan/request',{auth:salesToken,method:'PUT',body:{plan:'growth'}})).status,403);
    assert.equal((await request('/api/work-list?view=crm',{auth:salesToken})).status,403);
    assert.deepEqual((await request('/api/workspace-counts',{auth:salesToken})).data.failures,{});
    assert.equal((await request('/api/work-list?view=inbox',{auth:salesToken})).data.items.some(c=>c.id===teamConversation),false);
    assert.equal((await request('/api/media',{auth:salesToken})).status,403);
    assert.equal((await request('/api/channels/operations',{auth:salesToken})).status,403);
    assert.equal((await request(`/api/privacy/customers/${teamConversation}/export`,{auth:salesToken})).status,403);
    assert.equal((await request(`/api/privacy/customers/${teamConversation}`,{method:'DELETE',auth:salesToken})).status,403);
    assert.equal((await request('/api/channels',{auth:salesToken})).status,403);
    assert.equal((await request('/api/settings',{method:'PUT',auth:salesToken,body:{name:'Forbidden'}})).status,403);
    assert.deepEqual((await request('/api/me',{auth:salesToken})).data.business.settings,{});
    assert.equal((await request('/api/conversations',{auth:salesToken})).data.items.some(conv=>conv.id===teamConversation),false);
    assert.equal((await request(`/api/conversations/${teamConversation}`,{auth:salesToken})).status,404);
    assert.equal((await request(`/api/conversations/${teamConversation}`,{method:'PATCH',auth:salesToken,body:{assigned_to:salesInvite.data.id}})).status,403);
    assert.equal((await request(`/api/conversations/${teamConversation}`,{method:'PATCH',body:{assigned_to:salesInvite.data.id}})).status,200);
    assert.equal((await request('/api/conversations',{auth:salesToken})).data.items.some(conv=>conv.id===teamConversation),true);

    await t.test('sales ranking, scoped actions, reminders, meetings and revenue',async()=>{
      const {salesAlerts}=await import('../src/services/sales.js');
      const month=new Date(Date.now()+19800000).toISOString().slice(0,7);
      const day=new Date(Date.now()+19800000).toISOString().slice(0,10);
      const id=teamConversation;
      const run=(body,auth=salesToken)=>request('/api/sales/leads/'+id,{auth,method:'POST',body});
      const list=async(view='ranked')=>(await request('/api/sales/leads?view='+view+'&search=Assigned',{auth:salesToken})).data.rows;
      const first=(await list()).find(a=>a.id===id);
      assert.equal(first.score,18);
      assert.equal((await request('/api/sales/revenue?month='+month,{auth:salesToken})).status,403);
      assert.equal((await run({action:'sale',amount:10,date:day})).status,403);
      await pool.query(`UPDATE conversations SET tag='hot',lead_fields='{"budget":"50k","timeline":"soon"}',
        ad_source='{"campaign":"Sales test"}' WHERE id=$1`,[id]);
      await pool.query(`INSERT INTO messages(conversation_id,sender,body,created_at)
        VALUES ($1,'customer','Please call',now()-interval '40 minutes'),($1,'ai','Hello',now())`,[id]);
      assert.equal((await list('waiting'))[0].score,65);
      assert.equal((await run({action:'sequence',plan:'fast'})).status,204);
      assert.equal((await list('sequences'))[0].steps.length,3);
      await pool.query("UPDATE conversations SET reminder_steps[1]=now()-interval '1 minute' WHERE id=$1",[id]);
      const start=new Date(Date.now()+600000).toISOString();
      const book={action:'book',title:'Site visit',start,minutes:30};
      assert.equal((await run(book)).status,204);
      assert.equal((await run(book)).status,409);
      assert.equal((await list())[0].score,80);
      const calendar='/api/sales/calendar?month='+new Date(Date.parse(start)+19800000).toISOString().slice(0,7);
      const meeting=(await request(calendar,{auth:salesToken})).data[0].id;
      await Promise.all([salesAlerts(),salesAlerts()]);
      await salesAlerts();
      const notices=await pool.query(`SELECT kind FROM notifications WHERE conversation_id=$1
        AND kind IN ('lead_escalated','meeting_due','sales_reminder') ORDER BY kind`,[id]);
      assert.deepEqual(notices.rows.map(n=>n.kind),['lead_escalated','meeting_due','sales_reminder']);
      const scoped=(await request('/api/sales/alerts',{auth:salesToken})).data;
      assert.equal(scoped.filter(n=>n.conversation_id===id).length,3);
      assert.equal((await request('/api/sales/alerts',{auth:managerToken})).data.some(n=>n.conversation_id===id),false);
      assert.ok((await list('sequences'))[0].due);
      assert.equal((await run({action:'attended'})).status,204);
      assert.equal((await list('waiting')).length,0);
      assert.equal((await run({action:'meeting',meeting,status:'cancelled'})).status,204);
      await agent.saveMessage(id,'customer','Thanks');
      assert.equal((await list('sequences')).length,0);
      assert.equal((await run({action:'sale',amount:1234.56,date:day},token)).status,204);
      assert.equal((await run({action:'sequence',plan:'fast'})).status,409);
      assert.equal((await request('/api/sales/spend',{method:'PUT',body:{month,amount:100,campaign:'Sales test'}})).status,204);
      const report=(await request('/api/sales/revenue?month='+month)).data.find(r=>r.campaign==='Sales test');
      assert.deepEqual([report.sales,report.converted,+report.spend,+report.revenue],[1,1,100,1234.56]);
      assert.equal((await run({action:'void'},token)).status,204);
      await pool.query("UPDATE conversations SET attended_at=NULL WHERE id=$1",[id]);
      await agent.saveMessage(id,'owner','Failed reply',null,{status:'failed'});
      assert.equal((await list('waiting')).length,1);
      await agent.saveMessage(id,'owner','Handled');
      assert.equal((await list('waiting')).length,0);
      await pool.query("UPDATE conversations SET tag='new',lead_fields='{}',ad_source=NULL WHERE id=$1",[id]);
    });

    await t.test('Customer 360 links across channels with scoped history and reversible membership',async()=>{
      const url='/api/customers/'+teamConversation;
      const other=(await pool.query(`WITH contact AS (
        INSERT INTO contacts(business_id,channel_type,external_id,name,phone)
        VALUES ($1,'whatsapp','profile-check','Profile Example','+91 98765 43211') RETURNING id)
        INSERT INTO conversations(business_id,contact_id,channel_type)
        SELECT $1,id,'whatsapp' FROM contact RETURNING id,contact_id`,[businessId])).rows[0];
      const target=other.id;
      await pool.query(`INSERT INTO messages(conversation_id,sender,body)
        SELECT $1,'customer','Private message '||n FROM generate_series(1,42) n`,[target]);
      await pool.query(`INSERT INTO call_logs(business_id,conversation_id,caller_name,phone,via)
        VALUES ($1,$2,'Pilot','9876543211','phone')`,[businessId,target]);
      const before=await request(url);
      assert.equal(before.status,200);
      assert.equal(before.data.members.length,1);
      assert.ok(before.data.matches.some(m=>m.id===target));
      assert.ok((await request(url+'?search=Profile')).data.matches.some(m=>m.id===target));
      const change=(action,auth)=>request(url+'/links',{method:'POST',auth,body:{target,action}});
      assert.equal((await change('link',salesToken)).status,403);
      assert.equal((await change('link',managerToken)).status,204);
      assert.equal((await change('link',token)).status,409);
      const full=(await request(url)).data;
      assert.equal(full.members.length,2);
      assert.equal(full.events.length,40);
      const more=(await request(url+'?cursor='+full.next)).data;
      const events=[...full.events,...more.events].filter(e=>e.conversationId===target);
      assert.equal(new Set(events.map(e=>e.id)).size,44);
      assert.ok(events.some(e=>e.sender==='call'));
      const limited=(await request(url,{auth:salesToken})).data;
      assert.equal(limited.members.length,1);
      assert.deepEqual(limited.matches,[]);
      assert.ok(limited.events.every(e=>e.conversationId===teamConversation));
      assert.equal((await request('/api/customers/'+target,{auth:salesToken})).status,404);
      assert.equal((await change('unlink',token)).status,204);
      assert.equal((await request(url)).data.members.length,1);
      assert.equal((await request(url+'?cursor='+full.next)).status,400);
      assert.equal((await request('/api/customers/'+target)).data.events.length,40);
      await pool.query('DELETE FROM contacts WHERE id=$1',[other.contact_id]);
    });

    const secondSales=(await pool.query(`INSERT INTO users
      (business_id,name,email,password_hash,role,account_status,invite_accepted,email_verified_at)
      SELECT business_id,'Second Sales',$2,password_hash,'sales_executive','active',true,now()
      FROM users WHERE id=$1 RETURNING id`,[salesInvite.data.id,`second-${randomUUID()}@example.test`])).rows[0].id;
    const workflow=await request('/api/leads/import',{method:'POST',body:{duplicateMode:'skip',rows:[
      {name:'Workflow A',phone:'7998123001'}, {name:'Workflow B',phone:'7998123002'},
      {name:'Workflow C',phone:'7998123003'},
    ]}});
    assert.equal(workflow.status,200);
    const assigned=(await pool.query(`SELECT c.id,c.assigned_to,ct.phone FROM conversations c
      JOIN contacts ct ON ct.id=c.contact_id WHERE c.business_id=$1 AND ct.phone=ANY($2::text[])
      ORDER BY ct.phone`,[businessId,['7998123001','7998123002','7998123003']])).rows;
    assert.equal(assigned.length,3);
    assert.equal(assigned[0].assigned_to,assigned[2].assigned_to);
    assert.notEqual(assigned[0].assigned_to,assigned[1].assigned_to);
    assert.deepEqual(new Set(assigned.map(row=>row.assigned_to)),new Set([salesInvite.data.id,secondSales]));
    assert.equal((await request('/api/settings',{method:'PUT',body:{settings:{teams:{auto_assign:false}}}})).status,200);
    assert.equal((await request('/api/leads/import',{method:'POST',body:{duplicateMode:'skip',rows:[
      {name:'Manual queue',phone:'7998123004'},
    ]}})).status,200);
    const manual=(await pool.query(`SELECT c.assigned_to FROM conversations c JOIN contacts ct ON ct.id=c.contact_id
      WHERE ct.business_id=$1 AND ct.phone='7998123004'`,[businessId])).rows[0];
    assert.equal(manual.assigned_to,null);
    assert.equal((await request('/api/settings',{method:'PUT',body:{settings:{teams:{auto_assign:true}}}})).status,200);
    const owned=assigned.find(row=>row.assigned_to===salesInvite.data.id);
    const other=assigned.find(row=>row.assigned_to===secondSales);
    assert.equal((await request(`/api/conversations/${other.id}/follow-up`,{method:'PATCH',auth:salesToken,
      body:{due_at:new Date(Date.now()-3600000).toISOString(),note:'Call tomorrow'}})).status,404);
    assert.equal((await request(`/api/conversations/${owned.id}/follow-up`,{method:'PATCH',auth:salesToken,
      body:{due_at:new Date(Date.now()-3600000).toISOString(),note:'Discuss budget'}})).status,200);
    assert.equal((await request('/api/follow-ups/due',{auth:salesToken})).data.some(row=>row.id===owned.id),true);
    assert.equal((await request('/api/follow-ups/due',{auth:salesToken})).data.some(row=>row.id===other.id),false);
    const {remindDueFollowups}=await import('../src/services/followups.js');
    assert.ok(await remindDueFollowups()>=1);
    await remindDueFollowups();
    const notices=(await pool.query("SELECT count(*)::int n FROM notifications WHERE conversation_id=$1 AND kind='followup_overdue'",[owned.id])).rows[0].n;
    assert.equal(notices,1);
    await pool.query(`UPDATE conversations SET ad_source=$2,crm_state=$3 WHERE id=$1`,
      [owned.id,{campaign:'Winter Sale'},{stage:'booked'}]);
    const report=await request('/api/reports/conversions?days=30',{auth:salesToken});
    assert.equal(report.status,200);
    assert.equal(report.data.rows.find(row=>row.campaign==='Winter Sale')?.converted,1);
    assert.equal((await request(`/api/conversations/${owned.id}/follow-up`,{method:'PATCH',auth:salesToken,
      body:{due_at:null}})).status,200);
    assert.equal((await request('/api/follow-ups/due',{auth:salesToken})).data.some(row=>row.id===owned.id),false);
    await pool.query('DELETE FROM contacts WHERE phone=ANY($1::text[]) AND business_id=$2',
      [['7998123001','7998123002','7998123003','7998123004'],businessId]);
    await pool.query('DELETE FROM users WHERE id=$1',[secondSales]);

    assert.equal((await request('/api/settings',{method:'PUT',body:{name:'Wrong'},auth:managerToken})).status,403);
    assert.equal((await request('/api/integrations/deliveries',{auth:salesToken})).status,403);
    await request(`/api/team/${salesInvite.data.id}`,{method:'DELETE'});
    assert.equal((await pool.query('SELECT assigned_to FROM conversations WHERE id=$1',[teamConversation])).rows[0].assigned_to,null);
    assert.equal((await request('/api/me',{auth:salesToken})).status,401);
    const another=await request('/auth/signup',{method:'POST',body:{businessName:'Other',email:'other@example.test',password:'other-pass-123'}});
    assert.equal(another.status,201);
    const otherToken=jwtFromCookie(await verifyFromEmail('other@example.test'));
    assert.deepEqual((await request('/api/integrations/deliveries',{auth:otherToken})).data,[]);
    assert.equal((await request(`/api/conversations/${conversationId}/calls`,{auth:otherToken})).status,404);
    assert.equal((await request(`/api/privacy/customers/${teamConversation}/export`,{auth:otherToken})).status,404);
    assert.deepEqual((await request('/api/channels/operations',{auth:otherToken})).data.jobs,[]);
  });
  await t.test('customer privacy export, deletion and retention stay tenant scoped',async()=>{
    const phone='9876501234';
    const contacts=[];
    const conversations=[];
    for (const [channel,storedPhone] of [['website',phone],['whatsapp',`+91 ${phone}`]]) {
      const contact=(await pool.query(`INSERT INTO contacts(business_id,channel_type,external_id,name,phone)
        VALUES ($1,$2,$3,'Privacy Customer',$4) RETURNING id`,[businessId,channel,`privacy-${randomUUID()}`,storedPhone])).rows[0];
      const conversation=(await pool.query(`INSERT INTO conversations(business_id,contact_id,channel_type)
        VALUES ($1,$2,$3) RETURNING id`,[businessId,contact.id,channel])).rows[0];
      contacts.push(contact.id); conversations.push(conversation.id);
      await pool.query(`INSERT INTO messages(conversation_id,sender,body) VALUES ($1,'customer','Private chat text')`,[conversation.id]);
    }
    await pool.query(`INSERT INTO call_logs(business_id,conversation_id,caller_name,phone,via)
      VALUES ($1,$2,'Owner',$3,'phone')`,[businessId,conversations[0],phone]);
    const exported=await request(`/api/privacy/customers/${conversations[0]}/export`);
    assert.equal(exported.status,200);
    assert.equal(exported.data.contacts.length,2);
    assert.equal(exported.data.conversations.length,2);
    assert.equal(exported.data.messages.length,2);
    assert.equal(exported.data.calls.length,1);
    const removed=await request(`/api/privacy/customers/${conversations[0]}`,{method:'DELETE'});
    assert.equal(removed.status,200);
    assert.equal(removed.data.deleted_conversations,2);
    assert.equal((await request(`/api/privacy/customers/${conversations[0]}/export`)).status,404);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM contacts WHERE id=ANY($1::uuid[])',[contacts])).rows[0].n,0);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM messages WHERE conversation_id=ANY($1::uuid[])',[conversations])).rows[0].n,0);
    const oldContact=(await pool.query(`INSERT INTO contacts(business_id,channel_type,external_id,name,phone)
      VALUES ($1,'website',$2,'Expired Customer','9876501235') RETURNING id`,[businessId,`privacy-${randomUUID()}`])).rows[0];
    const oldConv=(await pool.query(`INSERT INTO conversations(business_id,contact_id,channel_type,last_message_at)
      VALUES ($1,$2,'website',now()-interval '60 days') RETURNING id`,[businessId,oldContact.id])).rows[0];
    const shared=[];
    for (const [channel,age] of [['website','60 days'],['whatsapp','1 day']]) {
      const contact=(await pool.query(`INSERT INTO contacts(business_id,channel_type,external_id,name,phone)
        VALUES ($1,$2,$3,'Shared phone','9876501236') RETURNING id`,[businessId,channel,`privacy-${randomUUID()}`])).rows[0];
      const conv=(await pool.query(`INSERT INTO conversations(business_id,contact_id,channel_type,last_message_at)
        VALUES ($1,$2,$3,now()-$4::interval) RETURNING id`,[businessId,contact.id,channel,age])).rows[0];
      shared.push(conv.id);
    }
    assert.equal((await request('/api/settings',{method:'PUT',body:{settings:{privacy:{customer_days:30,audit_days:0,failed_job_days:30}}}})).status,200);
    const rawJob=(await pool.query(`INSERT INTO inbound_jobs(fingerprint,body,status,created_at)
      VALUES ($1,'{"private":"payload"}'::jsonb,'failed',now()-interval '31 days') RETURNING id`,[randomUUID()])).rows[0];
    const {runRetention}=await import('../src/services/privacy.js');
    await runRetention();
    assert.equal((await request(`/api/privacy/customers/${oldConv.id}/export`)).status,404);
    assert.equal((await request(`/api/privacy/customers/${shared[0]}/export`)).data.conversations.length,2);
    assert.deepEqual((await pool.query('SELECT body FROM inbound_jobs WHERE id=$1',[rawJob.id])).rows[0].body,{});
    assert.equal((await request('/api/settings',{method:'PUT',body:{settings:{privacy:{customer_days:0}}}})).status,200);
  });
  await t.test('webhook target policy rejects private and unsafe destinations',async()=>{
    const {webhookTarget,publicAddress}=await import('../src/services/webhook-http.js');
    for(const url of ['http://example.com','https://127.0.0.1/x','https://[::1]/x','https://169.254.169.254/x','https://user:pass@example.com']) await assert.rejects(webhookTarget(url));
    assert.equal(publicAddress('10.0.0.4'),false); assert.equal(publicAddress('8.8.8.8'),true);
    const {parseJson}=await import('../src/services/ai.js');
    assert.throws(()=>parseJson('not JSON')); assert.throws(()=>parseJson('{"reply":42}'));
  });
  await t.test('inbound events persist before acknowledgement and recover after retry',async()=>{
    const {storeInbound,processInboundJob}=await import('../src/services/inbound.js');
    const event={object:'page',entry:[{id:'test-page',messaging:[]}]};
    const first=await storeInbound(event);const repeated=await storeInbound(event);
    assert.equal(first.id,repeated.id);
    await processInboundJob(async()=>{throw new Error('temporary failure')});
    assert.equal((await pool.query('SELECT status FROM inbound_jobs WHERE id=$1',[first.id])).rows[0].status,'pending');
    await pool.query('UPDATE inbound_jobs SET next_attempt_at=now()');
    let processed;
    await processInboundJob(async body=>{processed=body});assert.deepEqual(processed,event);
    const job=(await pool.query('SELECT status,body FROM inbound_jobs WHERE id=$1',[first.id])).rows[0];
    assert.equal(job.status,'done');assert.deepEqual(job.body,{});
    assert.equal(await processInboundJob(async()=>{}),false);
  });
  await t.test('channel health, failed reasons and owner replay are scoped and safe',async()=>{
    const {encryptToken}=await import('../src/services/crypto.js');
    const phoneId=`phone-${randomUUID()}`;
    await pool.query(`INSERT INTO channels(business_id,type,status,display_name,phone_number_id,access_token)
      VALUES ($1,'whatsapp','connected','Test number',$2,$3) ON CONFLICT(business_id,type)
      DO UPDATE SET status='connected',phone_number_id=EXCLUDED.phone_number_id,access_token=EXCLUDED.access_token`,
    [businessId,phoneId,encryptToken('test-meta-token')]);
    const before=(await request('/api/channels')).data.find(row=>row.type==='whatsapp');
    assert.equal(before.health.state,'unknown');
    assert.equal(before.access_token,undefined);
    const priorFetch=global.fetch;
    global.fetch=async url => {
      assert.match(String(url),/\/debug_token\?/);
      return new Response(JSON.stringify({data:{is_valid:true,app_id:'test-meta-app',
        expires_at:Math.floor(Date.now()/1000)+864000,scopes:['whatsapp_business_messaging']}}),{status:200});
    };
    try { assert.equal((await request('/api/channels/whatsapp/check',{method:'POST'})).status,200); }
    finally { global.fetch=priorFetch; }
    const healthy=(await request('/api/channels')).data.find(row=>row.type==='whatsapp');
    assert.equal(healthy.health.state,'healthy');
    assert.deepEqual(healthy.granted_permissions,['whatsapp_business_messaging']);
    await pool.query("UPDATE channels SET token_expires_at=now()+interval '2 days' WHERE id=$1",[healthy.id]);
    assert.equal((await request('/api/channels')).data.find(row=>row.id===healthy.id).health.state,'warning');
    await pool.query("UPDATE channels SET token_expires_at=now()-interval '1 minute' WHERE id=$1",[healthy.id]);
    assert.equal((await request('/api/channels')).data.find(row=>row.id===healthy.id).health.state,'error');
    await pool.query("UPDATE channels SET token_expires_at=now()+interval '10 days' WHERE id=$1",[healthy.id]);
    const providerId=`provider-${randomUUID()}`;
    const sent=(await pool.query(`INSERT INTO messages(conversation_id,sender,body,status,provider_id)
      VALUES ($1,'ai','Test reply','sent',$2) RETURNING id`,[conversationId,providerId])).rows[0];
    const {processMetaBody}=await import('../src/routes/webhooks.js');
    await processMetaBody({object:'whatsapp_business_account',entry:[{changes:[{value:{
      metadata:{phone_number_id:phoneId},statuses:[{id:providerId,status:'failed',errors:[{code:131026,title:'Message undeliverable'}]}],
    }}]}]});
    const failed=(await pool.query('SELECT status,error FROM messages WHERE id=$1',[sent.id])).rows[0];
    assert.equal(failed.status,'failed'); assert.match(failed.error,/131026.*Message undeliverable/);
    assert.equal((await request('/api/channels/operations')).data.messages.some(row=>row.id===sent.id),true);
    const event={object:'whatsapp_business_account',entry:[{changes:[{value:{metadata:{phone_number_id:phoneId},messages:[]}}]}]};
    const {storeInbound,processInboundJob}=await import('../src/services/inbound.js');
    const job=await storeInbound(event);
    assert.equal((await pool.query('SELECT business_id FROM inbound_jobs WHERE id=$1',[job.id])).rows[0].business_id,businessId);
    await pool.query(`UPDATE inbound_jobs SET attempts=5,next_attempt_at=now() WHERE id=$1`,[job.id]);
    await processInboundJob(async()=>{const error=new Error('private provider details');error.meta={code:10};throw error;});
    const operations=await request('/api/channels/operations');
    const listed=operations.data.jobs.find(row=>row.id===job.id);
    assert.equal(listed.replayable,true);
    assert.match(listed.last_error,/permission/i);
    assert.equal(JSON.stringify(operations.data).includes('private provider details'),false);
    assert.equal((await request('/api/channels')).data.find(row=>row.id===healthy.id).health.state,'error');
    global.fetch=async () => new Response(JSON.stringify({data:{is_valid:true,app_id:'test-meta-app',
      expires_at:Math.floor(Date.now()/1000)+864000,scopes:['whatsapp_business_messaging']}}),{status:200});
    try { assert.equal((await request('/api/channels/whatsapp/check',{method:'POST'})).status,200); }
    finally { global.fetch=priorFetch; }
    assert.equal((await request('/api/channels')).data.find(row=>row.id===healthy.id).health.state,'error',
      'valid token check must not hide an observed permission failure');
    const otherLogin=await request('/auth/login',{method:'POST',auth:null,body:{email:'other@example.test',password:'other-pass-123'}});
    const otherToken=jwtFromCookie(otherLogin);
    assert.deepEqual((await request('/api/channels/operations',{auth:otherToken})).data.jobs,[]);
    assert.equal((await request(`/api/channels/inbound/${job.id}/replay`,{method:'POST',auth:otherToken})).status,404);
    assert.equal((await request(`/api/channels/inbound/${job.id}/replay`,{method:'POST'})).status,202);
    assert.equal((await request(`/api/channels/inbound/${job.id}/replay`,{method:'POST'})).status,404);
    await processInboundJob(async()=>{});
    assert.equal((await pool.query('SELECT status,body FROM inbound_jobs WHERE id=$1',[job.id])).rows[0].status,'done');
    assert.equal((await storeInbound(event)).id,job.id);
    await pool.query("DELETE FROM channels WHERE business_id=$1 AND type='whatsapp'",[businessId]);
  });
  await t.test('invalid settings and private webhook URLs cannot be saved',async()=>{
    assert.equal((await request('/api/settings',{method:'PUT',body:{settings:{ai:{max_ai_replies:-1}}}})).status,400);
    assert.equal((await request('/api/settings',{method:'PUT',body:{settings:{integrations:{webhook_url:'https://127.0.0.1/private'}}}})).status,400);
  });
  await t.test('AI intent signals create positive customers even when chat replies are paused',async()=>{
    await pool.query("UPDATE intent_jobs SET status='done' WHERE status='pending'");
    aiResponse={reply:'Pricing depends on your needs.',lead:{},tag:'warm',summary:'Price enquiry',owner_alert:'',
      intent_signals:[{theme_id:'price-enquiry',confidence:94,reason:'Asked for the price.',score_keys:[]}]};
    const price=await request('/api/test-chat',{method:'POST',body:{text:'What is the price?'}});
    assert.equal(price.status,200);
    assert.equal((await pool.query("SELECT count(*)::int n FROM intent_jobs WHERE status='pending'")).rows[0].n,1);
    assert.equal(await intentJobs.processIntentJob(),true);
    let priceEntry;
    for(let i=0;i<30&&!priceEntry;i++) {
      await new Promise(resolve=>setTimeout(resolve,25));
      priceEntry=(await request('/api/positive-customers?theme=price-enquiry')).data.items[0];
    }
    assert.ok(priceEntry,'paused-chat price intent should persist asynchronously');
    assert.equal(priceEntry.theme_name,'Price Enquiry');
    assert.equal(priceEntry.trigger_message,'What is the price?');
    assert.equal(priceEntry.confidence,94);

    aiResponse={...aiResponse,intent_signals:[{theme_id:'call-requests',confidence:96,reason:'Asked for a call.',score_keys:[]}]};
    const call=await request('/api/test-chat',{method:'POST',body:{text:'Please call me'}});
    assert.equal(call.status,200);
    assert.equal(await intentJobs.processIntentJob(),true);
    let callEntry;
    for(let i=0;i<30&&!callEntry;i++) {
      await new Promise(resolve=>setTimeout(resolve,25));
      callEntry=(await pool.query("SELECT * FROM positive_customer_signals WHERE business_id=$1 AND theme_id='call-requests' ORDER BY detected_at DESC LIMIT 1",[businessId])).rows[0];
    }
    assert.ok(callEntry,'paused-chat intent analysis should persist asynchronously');
    assert.equal(callEntry.trigger_message,'Please call me');
    assert.equal((await request('/api/positive-customers/count')).data.count,2);
    const changed=await request(`/api/positive-customers/${callEntry.id}`,{method:'PATCH',body:{theme_id:'price-enquiry',status:'booked'}});
    assert.equal(changed.status,200);
    assert.equal(changed.data.theme_id,'price-enquiry');
    assert.equal(changed.data.status,'booked');
    assert.equal(changed.data.score,20);
    assert.equal((await request('/api/positive-customers/count')).data.count,1);
    aiResponse={...aiResponse,intent_signals:[{theme_id:'price-enquiry',confidence:91,reason:'Asked about price.',score_keys:[]}]};
    const first=await agent.saveMessage(price.data.conv.id,'customer','What is the rate for this product?','rapid-intent-1');
    const second=await agent.saveMessage(price.data.conv.id,'customer','Any discount available?','rapid-intent-2');
    assert.ok(first?.id && second?.id);
    assert.equal(await intentJobs.processIntentJob(),true);
    assert.equal(await intentJobs.processIntentJob(),true);
    const rapid=(await pool.query(`SELECT trigger_message FROM positive_customer_signals
      WHERE trigger_message_id IN ($1,$2) ORDER BY trigger_message`,[first.id,second.id])).rows;
    assert.deepEqual(rapid.map(row=>row.trigger_message),['Any discount available?','What is the rate for this product?']);
    const scored=(await request('/api/positive-customers?theme=price-enquiry')).data.items.find(signal=>signal.id===priceEntry.id);
    assert.equal(scored.total_score,20,'repeated price questions count once toward the customer score');
    await request(`/api/conversations/${price.data.conv.id}`,{method:'PATCH',body:{ai_enabled:true}});
  });
  await t.test('call attempts are logged with caller and support outcomes and durations',async()=>{
    const started=await request(`/api/conversations/${conversationId}/calls`,{method:'POST',body:{via:'phone'}});
    assert.equal(started.status,201);
    assert.equal(started.data.status,'initiated');
    assert.equal(started.data.caller_name,'Pilot Builder');
    assert.equal(started.data.phone,'9876543210');
    assert.ok(started.data.started_at);
    assert.equal((await request(`/api/calls/${started.data.id}`,{method:'PATCH',body:{status:'connected',duration_seconds:95}})).data.duration_seconds,95);
    assert.equal((await request(`/api/calls/${started.data.id}`,{method:'PATCH',body:{status:'connected'}})).status,400);

    const history=await request(`/api/conversations/${conversationId}/calls`);
    assert.equal(history.status,200);
    assert.equal(history.data[0].status,'connected');
    assert.equal(history.data[0].caller_name,'Pilot Builder');
    assert.equal(history.data[0].duration_seconds,95);
  });
  await t.test('owner-first click-to-call records signed provider outcomes',async()=>{
    const {config}=await import('../src/config.js');
    const {callbackUrl,twilioSignature}=await import('../src/services/calling.js');
    const old={...config.calling,publicUrl:config.publicUrl};
    const sid='CA'+'b'.repeat(32);
    const secondSid='CA'+'d'.repeat(32);
    config.calling.twilioAccountSid='AC'+'a'.repeat(32);
    config.calling.twilioAuthToken='test-calling-secret';
    config.calling.twilioFromNumber='+919999999999';
    config.publicUrl='https://api.example.test';
    let providerRequest;
    let providerCalls=0;
    const previousFetch=global.fetch;
    global.fetch=async (url,options)=>{
      if(String(url).startsWith('https://api.twilio.com/')) {
        providerRequest={url:String(url),body:String(options.body)};
        return new Response(JSON.stringify({sid:providerCalls++ === 0 ? sid : secondSid}),{status:201});
      }
      return previousFetch(url,options);
    };
    try {
      const started=await request(`/api/conversations/${conversationId}/calls`,{method:'POST',body:{via:'auto'}});
      assert.equal(started.status,201);
      assert.equal(started.data.handoff,'provider');
      assert.equal(started.data.via,'twilio');
      assert.match(providerRequest.body,/To=%2B919876543210/);
      assert.equal((await request(`/api/calls/${started.data.id}`,{method:'PATCH',body:{status:'connected',duration_seconds:1}})).status,404);
      const path=`/webhooks/twilio/calls/${started.data.id}?leg=customer`;
      const payload={CallSid:'CA'+'c'.repeat(32),ParentCallSid:sid,CallStatus:'completed',CallDuration:'42'};
      const form=new URLSearchParams(payload);
      const forged=await originalFetch(base+path,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','X-Twilio-Signature':'invalid'},body:form});
      assert.equal(forged.status,401);
      const signed=await originalFetch(base+path,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','X-Twilio-Signature':twilioSignature(callbackUrl(started.data.id,'customer'),payload)},body:form});
      assert.equal(signed.status,200);
      const history=await request(`/api/conversations/${conversationId}/calls`);
      assert.equal(history.data[0].status,'connected');
      assert.equal(history.data[0].duration_seconds,42);
      assert.equal((await request(`/api/conversations/${conversationId}/calls?offset=1`)).data[0].status,'connected');
      const missed=await request(`/api/conversations/${conversationId}/calls`,{method:'POST',body:{via:'auto'}});
      assert.equal(missed.status,201);
      const ownerPayload={CallSid:secondSid,CallStatus:'no-answer'};
      const ownerForm=new URLSearchParams(ownerPayload);
      const ownerResult=await originalFetch(base+`/webhooks/twilio/calls/${missed.data.id}?leg=owner`,{
        method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',
          'X-Twilio-Signature':twilioSignature(callbackUrl(missed.data.id,'owner'),ownerPayload)},body:ownerForm,
      });
      assert.equal(ownerResult.status,200);
      assert.equal((await request(`/api/conversations/${conversationId}/calls`)).data[0].status,'missed');
    } finally {
      Object.assign(config.calling,{twilioAccountSid:old.twilioAccountSid,twilioAuthToken:old.twilioAuthToken,twilioFromNumber:old.twilioFromNumber});
      config.publicUrl=old.publicUrl;
      global.fetch=previousFetch;
    }
  });
  await t.test('website history uses server cursors; disconnect stops access and failed sends are stored',async()=>{
    const b=(await pool.query('SELECT widget_key FROM businesses WHERE id=$1',[businessId])).rows[0];
    aiResponse={reply:'Thanks for your inquiry.',lead:{},tag:'warm',summary:'Website inquiry',owner_alert:''};
    const url=`/widget/${b.widget_key}/messages`;
    const send=await request(url,{method:'POST',body:{visitorId:'isolated-visitor',text:'Hello'}});
    assert.equal(send.status,200);
    const messages=(await request(url+'?visitorId=isolated-visitor')).data;
    assert.deepEqual(messages.map(m=>m.sender),['customer','ai']);
    const last=messages.at(-1);
    assert.deepEqual((await request(url+`?visitorId=isolated-visitor&since=${encodeURIComponent(last.created_at)}&afterId=${last.id}`)).data,[]);
    await request('/api/channels/website',{method:'DELETE'});
    assert.equal((await request(url+'?visitorId=isolated-visitor')).status,404);
    const channel=(await pool.query("SELECT * FROM channels WHERE business_id=$1 AND type='website'",[businessId])).rows[0];
    const out=await agent.handleInbound({channel,externalId:'isolated-visitor',text:'More information'});
    assert.equal(out.reply,null);
    const saved=(await pool.query("SELECT status FROM messages WHERE conversation_id=$1 AND sender='ai' ORDER BY created_at DESC LIMIT 1",[out.conv.id])).rows[0];
    assert.equal(saved.status,'failed');
    assert.equal((await request('/api/channels/website/connect',{method:'POST'})).status,200);
  });
  await t.test('malformed AI output triggers safe handoff without fabricated pricing',async()=>{
    await request(`/api/conversations/${conversationId}`,{method:'PATCH',body:{ai_enabled:true}});
    aiResponse={reply:42};
    const result=await request('/api/test-chat',{method:'POST',body:{text:'What is the price?'}});
    assert.equal(result.status,200);assert.doesNotMatch(result.data.reply,/1,85,000|subsid|\.env/i);
    assert.equal((await pool.query('SELECT ai_enabled FROM conversations WHERE id=$1',[conversationId])).rows[0].ai_enabled,false);
  });
  await t.test('connector settings encrypt credentials, redact reads and cancel stale queued jobs',async()=>{
    const body={config:{connector:'custom_api',url:'https://8.8.8.8/leads',update_url:'https://8.8.8.8/leads/{id}',auth_type:'bearer',field_mapping:{name:'name',phone:'phone'}},credential:'never-echo-this-token'};
    const saved=await request('/api/integrations/connection',{method:'PUT',body});
    assert.equal(saved.status,200);assert.equal(saved.data.version,1);assert.equal(saved.data.has_credential,true);
    assert.ok(!JSON.stringify(saved.data).includes(body.credential));
    const encrypted=(await pool.query('SELECT auth_secret FROM crm_connections WHERE business_id=$1',[businessId])).rows[0].auth_secret;
    assert.match(encrypted,/^enc::/);assert.ok(!encrypted.includes(body.credential));
    const read=await request('/api/integrations/connection');assert.ok(!JSON.stringify(read.data).includes(body.credential));
    await pool.query("UPDATE crm_deliveries SET status='pending',next_attempt_at=now() WHERE business_id=$1",[businessId]);
    await crm.processCrmDelivery(async()=>{throw new Error('Must not send stale config')});
    assert.equal((await pool.query("SELECT count(*)::int n FROM crm_deliveries WHERE status='cancelled'")).rows[0].n,1);
    const bad=await request('/api/integrations/connection',{method:'PUT',body:{...body,config:{...body.config,test_url:'https://1.1.1.1/read'}}});
    assert.equal(bad.status,400);
    const preview=await request('/api/integrations/preview',{method:'POST',body:{config:body.config}});assert.equal(preview.status,200);assert.equal(preview.data.mapped_fields.name,'Example Customer');
  });
  await t.test('signed CRM callbacks enforce tenant boundaries, reject replay and pause closed leads',async()=>{
    const rotated=await request('/api/integrations/connection/callback-secret',{method:'POST'});assert.equal(rotated.status,200);
    const secret=rotated.data.secret;
    const send=async(body,{timestamp=String(Math.floor(Date.now()/1000)),key=secret}={})=>{
      const raw=JSON.stringify(body),signature=createHmac('sha256',key).update(timestamp+'.'+raw).digest('hex');
      const r=await originalFetch(base+`/webhooks/crm/${businessId}`,{method:'POST',headers:{'Content-Type':'application/json','X-LeadSathi-Timestamp':timestamp,'X-LeadSathi-Signature':signature},body:raw});
      return {status:r.status,data:await r.json().catch(()=>null)};
    };
    const body={event_id:'crm-status-1',type:'lead.updated',conversation_id:conversationId,data:{stage:'booked',assigned_to:'Sales owner'}};
    assert.equal((await send(body,{key:'wrong'})).status,401);
    assert.equal((await send(body,{timestamp:'1000000000'})).status,401);
    assert.equal((await send({...body,event_id:'unknown-conv',conversation_id:randomUUID()})).status,404);
    assert.equal((await pool.query("SELECT 1 FROM crm_callback_events WHERE event_id='unknown-conv'")).rowCount,0);
    assert.equal((await send(body)).status,200);assert.equal((await send(body)).data.duplicate,true);
    const conv=(await pool.query('SELECT ai_enabled,crm_state FROM conversations WHERE id=$1',[conversationId])).rows[0];
    assert.equal(conv.ai_enabled,false);assert.equal(conv.crm_state.stage,'booked');assert.equal(conv.crm_state.assigned_to,'Sales owner');
    assert.equal((await request(`/api/conversations/${conversationId}`,{method:'PATCH',body:{ai_enabled:true}})).status,409);
    await send({...body,event_id:'reopened',data:{stage:'contacted'}});
    assert.equal((await pool.query('SELECT ai_enabled FROM conversations WHERE id=$1',[conversationId])).rows[0].ai_enabled,false);
    const catalog={event_id:'catalog-1',type:'catalog.upsert',items:[{id:'product-1',name:'Generic product',price:'₹100',active:true}]};
    assert.equal((await send(catalog)).status,200);assert.equal((await request('/api/integrations/catalog')).data[0].content.name,'Generic product');
  });
  await t.test('pausing a connector holds jobs without blocking other businesses or changing its revision',async()=>{
    const loaded=(await request('/api/integrations/connection')).data;
    await crm.enqueueCrmSync(businessId,conversationId,'manual_sync');
    await pool.query("UPDATE crm_deliveries SET status='cancelled' WHERE business_id=$1 AND connection_version=0",[businessId]);
    const paused=await request('/api/integrations/connection',{method:'PUT',body:{config:{...loaded.config,enabled:false}}});
    assert.equal(paused.status,200);assert.equal(paused.data.version,loaded.version);
    assert.equal(await crm.processCrmDelivery(async()=>{throw new Error('Paused jobs must not send')}),false);
    assert.equal((await pool.query("SELECT count(*)::int n FROM crm_deliveries WHERE business_id=$1 AND connection_version=$2 AND status='pending'",[businessId,loaded.version])).rows[0].n,1);
    const resumed=await request('/api/integrations/connection',{method:'PUT',body:{config:loaded.config}});
    assert.equal(resumed.data.version,loaded.version);
    await crm.processCrmDelivery(async()=>({status:200,leadId:'generic-record'}));
    assert.equal((await pool.query("SELECT status FROM crm_deliveries WHERE business_id=$1 AND connection_version=$2",[businessId,loaded.version])).rows[0].status,'delivered');
  });
  await t.test('catalog CSV, photo upload, and AI WhatsApp and Instagram delivery work together',async()=>{
    const sent=[];
    const priorFetch=global.fetch;
    global.fetch=async (url,options) => {
      const address=String(url);
      if (address.startsWith('https://storage.example.test/storage/v1/object/')) {
        return new Response('',{status:200});
      }
      if (address.startsWith('https://graph.facebook.com/')) {
        sent.push(JSON.parse(options.body));
        return new Response(JSON.stringify({messages:[{id:`meta-${sent.length}`}]}),{status:200,headers:{'Content-Type':'application/json'}});
      }
      return priorFetch(url,options);
    };
    try {
      const imported=await request('/api/media/products/import',{method:'POST',body:{rows:[
        {rowNumber:2,name:'Red Banarasi Silk Saree',category:'Silk',collection:'Wedding collection',price_min:4200,price_max:4800,description:'Red wedding saree',tags:['red','silk'],stock_status:'in_stock'},
        {rowNumber:3,name:'Sold cotton saree',category:'Cotton',stock_status:'out_of_stock'},
        {rowNumber:4,name:'',stock_status:'in_stock'},
      ]}});
      assert.equal(imported.status,200);
      assert.deepEqual([imported.data.imported,imported.data.skipped],[2,1]);
      const item=(await request('/api/media')).data.items.find(product=>product.name==='Red Banarasi Silk Saree');
      assert.equal(item.collection,'Wedding collection');
      const form=new FormData();
      form.append('file',new Blob([Buffer.from([0xff,0xd8,0xff,0x00])],{type:'image/jpeg'}),'red-saree.jpg');
      const upload=await originalFetch(`${base}/api/media/products/${item.id}/media`,{method:'POST',headers:{Authorization:`Bearer ${token}`},body:form});
      assert.equal(upload.status,201);
      const channel=(await pool.query(`INSERT INTO channels(business_id,type,status,phone_number_id,access_token)
        VALUES ($1,'whatsapp','connected','test-phone-id','test-meta-token') RETURNING *`,[businessId])).rows[0];
      aiResponse={reply:'Here is the Red Banarasi Silk Saree.',lead:{},tag:'warm',summary:'Interested in red silk saree',owner_alert:''};
      const response=await agent.handleInbound({channel,externalId:'919876500001',name:'Saree Customer',phone:'9876500001',
        text:'Show me red silk saree photos under 5000',externalMsgId:'catalog-e2e-1',awaitReply:true});
      assert.ok(response.reply);
      assert.deepEqual(sent.map(body=>body.type),['text','image']);
      assert.equal(sent[1].image.link.includes(item.id),true);
      const saved=(await pool.query("SELECT media FROM messages WHERE conversation_id=$1 AND sender='ai' ORDER BY created_at DESC LIMIT 1",[response.conv.id])).rows[0];
      assert.equal(saved.media.length,1);
      assert.equal(saved.media[0].item_name,'Red Banarasi Silk Saree');
      aiResponse={reply:'The Sold cotton saree is available.',lead:{},tag:'warm',summary:'Asked about sold item',owner_alert:''};
      const sold=await agent.handleInbound({channel,externalId:'919876500002',name:'Another Customer',phone:'9876500002',
        text:'Show me the Sold cotton saree photo',externalMsgId:'catalog-e2e-2',awaitReply:true});
      assert.match(sold.reply,/out of stock/i);
      assert.deepEqual(sent.map(body=>body.type),['text','image','text']);
      const instagram=(await pool.query(`INSERT INTO channels(business_id,type,status,page_id,access_token)
        VALUES ($1,'instagram','connected','test-page-id','test-page-token') RETURNING *`,[businessId])).rows[0];
      aiResponse={reply:'Here is the Red Banarasi Silk Saree.',lead:{},tag:'warm',summary:'Asked for product photo',owner_alert:''};
      const instagramReply=await agent.handleInbound({channel:instagram,externalId:'ig-catalog-customer',name:'IG Customer',
        text:'Show red silk saree photo',externalMsgId:'catalog-e2e-3',awaitReply:true});
      assert.ok(instagramReply.reply);
      assert.equal(sent.at(-2).message.text,'Here is the Red Banarasi Silk Saree.');
      assert.equal(sent.at(-1).message.attachment.type,'image');
      const repeated=await request('/api/media/products/import',{method:'POST',body:{rows:[
        {name:'Red Banarasi Silk Saree',category:'Silk',collection:'Festive',price_min:4200,price_max:4800,description:'Red wedding saree',tags:['red','silk'],stock_status:'in_stock'},
      ]}});
      assert.equal(repeated.data.updated,1);
      assert.equal((await request('/api/media')).data.items.find(product=>product.id===item.id).media.length,1);
    } finally { global.fetch=priorFetch; }
  });
  await t.test('server search and cursors reach past 1,000 leads without repeats',async()=>{
    await pool.query(`INSERT INTO contacts(business_id,channel_type,external_id,name,phone)
      SELECT $1,'imported','scale-'||n,CASE WHEN n=1105 THEN 'Needle at tail' ELSE 'Scale lead '||n END,
        '98'||lpad(n::text,8,'0') FROM generate_series(1,1105) n`,[businessId]);
    await pool.query(`INSERT INTO conversations(business_id,contact_id,channel_type,tag,last_message_at,lead_fields)
      SELECT $1,id,'imported','new','2026-01-01T00:00:00Z',
        CASE WHEN name='Needle at tail' THEN '{"budget":"Special amount"}'::jsonb ELSE '{}'::jsonb END
      FROM contacts WHERE business_id=$1 AND external_id LIKE 'scale-%'`,[businessId]);
    const today=new Date().toISOString().slice(0,10);
    const overview=await request(`/api/overview?start=${today}&end=${today}&zone=UTC`);
    assert.equal(overview.status,200);
    assert.ok(overview.data.some(row=>row.channel==='imported'&&row.n>=1105));
    assert.equal((await request('/api/overview?start=2026-02-30&end=2026-03-01')).status,400);
    const filtered='/api/conversations?channel=imported&sort=recent&limit=2&since=2000-01-01T00:00:00.000Z';
    const first=await request(filtered);
    assert.equal(first.status,200);
    assert.ok(first.data.nextCursor);
    const second=await request(filtered+'&cursor='+encodeURIComponent(first.data.nextCursor));
    assert.equal(second.status,200);
    assert.equal(new Set([...first.data.items,...second.data.items].map(item=>item.id)).size,4);
    const found=await request('/api/conversations?tag=new&q=Needle&limit=25');
    assert.equal(found.status,200);
    assert.equal(found.data.total,1);
    assert.equal(found.data.items[0].name,'Needle at tail');
    assert.equal((await request('/api/conversations?q=Special%20amount')).data.total,1);
    assert.equal((await request('/api/conversations?tag=new&q=%25')).data.total,0);
    assert.equal((await request('/api/conversations?limit=0')).status,400);
    let cursor=null,firstCursor=null,total=null;
    const seen=new Set();
    for(let page=0;page<30;page++) {
      const response=await request(`/api/conversations?tag=new&limit=100${cursor?`&cursor=${encodeURIComponent(cursor)}`:''}`);
      assert.equal(response.status,200);
      total=response.data.total;
      for(const row of response.data.items) { assert.equal(seen.has(row.id),false); seen.add(row.id); }
      if(!firstCursor) firstCursor=response.data.nextCursor;
      cursor=response.data.nextCursor;
      if(!cursor) break;
    }
    assert.ok(total>1000);
    assert.equal(seen.size,total);
    assert.equal(cursor,null);
    assert.equal((await request(`/api/conversations?tag=hot&limit=100&cursor=${encodeURIComponent(firstCursor)}`)).status,400);
    const scale=(await pool.query(`SELECT c.id FROM conversations c JOIN contacts ct ON ct.id=c.contact_id
      WHERE c.business_id=$1 AND ct.external_id LIKE 'scale-%' ORDER BY ct.external_id LIMIT 130`,[businessId])).rows;
    const messageIds=[];
    for(let n=0;n<scale.length;n++) {
      const message=(await pool.query(`INSERT INTO messages(conversation_id,sender,body)
        VALUES ($1,'customer',$2) RETURNING id`,[scale[n].id,`Scale trigger ${n+1}`])).rows[0];
      messageIds.push([scale[n].id,message.id,n+1]);
    }
    for(const [conversationId,messageId,n] of messageIds) {
      await pool.query(`INSERT INTO positive_customer_signals
        (business_id,conversation_id,theme_id,theme_name,reason,confidence,trigger_message_id,trigger_message,score,theme_points,detected_at)
        VALUES ($1,$2,'price-enquiry','Price Enquiry','Scale reason',90,$3,$4,$5,20,'2026-01-01T00:00:00Z')`,
      [businessId,conversationId,messageId,`Scale trigger ${n}`,n===130?60:20]);
    }
    const matched=await request('/api/positive-customers?theme=price-enquiry&status=new&score=positive&q=Scale%20trigger%20130');
    assert.equal(matched.status,200);
    assert.equal(matched.data.total,1);
    assert.equal(matched.data.items[0].trigger_message,'Scale trigger 130');
    let signalCursor=null,signalTotal=null;
    const signalIds=new Set();
    for(let page=0;page<15;page++) {
      const response=await request(`/api/positive-customers?theme=price-enquiry&limit=25${signalCursor?`&cursor=${encodeURIComponent(signalCursor)}`:''}`);
      assert.equal(response.status,200);
      signalTotal=response.data.total;
      for(const item of response.data.items) { assert.equal(signalIds.has(item.id),false); signalIds.add(item.id); }
      signalCursor=response.data.nextCursor;
      if(!signalCursor) break;
    }
    assert.ok(signalTotal>125);
    assert.equal(signalIds.size,signalTotal);
    assert.equal(signalCursor,null);
    assert.equal((await request('/api/positive-customers?score=invalid')).status,400);
  });
  await t.test('10,000 older conversations remain searchable in Inbox, CRM and the follow-up queue',async()=>{
    await pool.query(`WITH added AS (
      INSERT INTO contacts(business_id,channel_type,external_id,name,phone)
      SELECT $1,'imported','bulk-'||n,'Volume '||n,'91'||lpad(n::text,10,'0')
      FROM generate_series(1,10000) n RETURNING id,business_id,external_id
    ) INSERT INTO conversations(business_id,contact_id,channel_type,tag,last_message_at,unread,followup_due_at)
      SELECT business_id,id,'imported',CASE WHEN external_id='bulk-10000' THEN 'warm' ELSE 'hot' END,
        '2020-01-01'::timestamptz-substring(external_id from 6)::int*interval '1 minute',true,now()-interval '1 day'
      FROM added`,[businessId]);
    await pool.query(`INSERT INTO messages(conversation_id,sender,body)
      SELECT c.id,'customer',CASE WHEN ct.external_id='bulk-10000' THEN 'Unique archived text' ELSE 'Sample inquiry' END
      FROM conversations c JOIN contacts ct ON c.contact_id=ct.id
      WHERE c.business_id=$1 AND ct.external_id LIKE 'bulk-%'`,[businessId]);
    assert.equal((await request('/api/plan')).data.status,'reached');
    const start=performance.now();
    for(const view of ['inbox','crm','queue']){
      const url='/api/work-list?view='+view+'&q=Volume&limit=25';
      const result=await request(url+'&page=400');
      assert.equal(result.status,200);
      assert.equal(result.data.total,10000);
      assert.equal(result.data.items.length,25);
      assert.equal(result.data.unread,10000);
      const exact=await request('/api/work-list?view='+view+'&q=Volume%2010000');
      assert.equal(exact.data.total,1);
      assert.equal(exact.data.items[0].name,'Volume 10000');
    }
    assert.equal((await request('/api/work-list?view=inbox&q=Unique%20archived&unread=true')).data.total,1);
    assert.equal((await request('/api/work-list?view=queue&q=Volume&filter=hot')).data.total,9999);
    assert.equal((await request('/api/work-list?view=queue&q=Volume&filter=due')).data.total,10000);
    assert.equal((await request('/api/work-list?view=crm&q=91%200000010000')).data.total,1);
    assert.ok((await request('/api/workspace-counts')).data.unread>=10000);
    t.diagnostic('11 sequential requests on 10,000 added records: '+Math.round(performance.now()-start)+' ms');
    const burst=performance.now();
    const results=await Promise.all(Array.from({length:12},(_,i)=>
      request('/api/work-list?view='+['inbox','queue','crm'][i%3]+'&q=Volume&page='+(i+1))));
    assert.ok(results.every(r=>r.status===200&&r.data.total===10000&&r.data.items.length===25));
    t.diagnostic('12 concurrent requests on 10,000 added conversations and messages: '+Math.round(performance.now()-burst)+' ms');
    assert.equal((await request('/api/work-list?view=inbox&limit=101')).status,400);
    assert.equal((await request('/api/work-list?view=queue&sort=invalid')).status,400);
  });
  await t.test('password recovery, cookie CSRF checks, and logout revoke sessions',async()=>{
    const missing=await request('/auth/forgot-password',{method:'POST',auth:null,body:{email:'missing@example.test'}});
    const asked=await request('/auth/forgot-password',{method:'POST',auth:null,body:{email:'owner@example.test'}});
    assert.equal(missing.status,200); assert.deepEqual(missing.data,asked.data);
    let mail=accountEmails.findLast(message=>message.subject.includes('Reset') && message.to.includes('owner@example.test'));
    let resetToken=new URL(mail.text.match(/https?:\/\/\S+/)[0]).hash.slice('#reset='.length);
    assert.equal((await pool.query('SELECT token_hash FROM auth_tokens WHERE user_id=$1 AND kind=$2',[userId,'reset_password'])).rows[0].token_hash.length,64);
    assert.equal((await request('/auth/reset-password',{method:'POST',auth:null,body:{token:'not-a-valid-token',password:'new-test-pass-123'}})).status,400);
    await pool.query("UPDATE auth_tokens SET expires_at=now()-interval '1 minute',created_at=now()-interval '2 minutes' WHERE user_id=$1 AND kind='reset_password'",[userId]);
    assert.equal((await request('/auth/reset-password',{method:'POST',auth:null,body:{token:resetToken,password:'new-test-pass-123'}})).status,400);
    await request('/auth/forgot-password',{method:'POST',auth:null,body:{email:'owner@example.test'}});
    mail=accountEmails.findLast(message=>message.subject.includes('Reset') && message.to.includes('owner@example.test'));
    resetToken=new URL(mail.text.match(/https?:\/\/\S+/)[0]).hash.slice('#reset='.length);
    assert.equal((await request('/auth/reset-password',{method:'POST',auth:null,body:{token:resetToken,password:'new-test-pass-123'}})).status,200);
    assert.equal((await request('/auth/reset-password',{method:'POST',auth:null,body:{token:resetToken,password:'another-pass-123'}})).status,400);
    assert.equal((await request('/api/me')).status,401);
    assert.equal((await request('/auth/login',{method:'POST',auth:null,body:{email:'owner@example.test',password:'test-pass-123'}})).status,401);
    const login=await request('/auth/login',{method:'POST',auth:null,body:{email:'owner@example.test',password:'new-test-pass-123'}});
    assert.equal(login.status,200); assert.ok(login.cookie.includes('HttpOnly; SameSite=Lax'));
    assert.equal(login.data.token,undefined);
    const sessionCookie=login.cookie.split(';')[0];
    const evil=await originalFetch(base+'/api/notifications/read',{method:'POST',headers:{Cookie:sessionCookie,Origin:'https://evil.example','X-Requested-With':'XMLHttpRequest'}});
    assert.equal(evil.status,403);
    const noHeader=await originalFetch(base+'/api/notifications/read',{method:'POST',headers:{Cookie:sessionCookie}});
    assert.equal(noHeader.status,403);
    const allowed=await originalFetch(base+'/api/notifications/read',{method:'POST',headers:{Cookie:sessionCookie,'X-Requested-With':'XMLHttpRequest'}});
    assert.equal(allowed.status,204);
    const contact=(await pool.query(`INSERT INTO contacts(business_id,channel_type,external_id,name)
      VALUES ($1,'website',$2,'Cookie test') RETURNING id`,[businessId,`auth-${randomUUID()}`])).rows[0];
    const conversation=(await pool.query(`INSERT INTO conversations(business_id,contact_id,channel_type,unread)
      VALUES ($1,$2,'website',true) RETURNING id`,[businessId,contact.id])).rows[0];
    const detail=await originalFetch(base+`/api/conversations/${conversation.id}`,{headers:{Cookie:sessionCookie}});
    assert.equal(detail.status,200);
    assert.equal((await pool.query('SELECT unread FROM conversations WHERE id=$1',[conversation.id])).rows[0].unread,true);
    const blockedRead=await originalFetch(base+`/api/conversations/${conversation.id}/read`,{method:'POST',headers:{Cookie:sessionCookie}});
    assert.equal(blockedRead.status,403);
    const marked=await originalFetch(base+`/api/conversations/${conversation.id}/read`,{method:'POST',headers:{Cookie:sessionCookie,'X-Requested-With':'XMLHttpRequest'}});
    assert.equal(marked.status,204);
    assert.equal((await pool.query('SELECT unread FROM conversations WHERE id=$1',[conversation.id])).rows[0].unread,false);
    const logoutResponse=await originalFetch(base+'/auth/logout',{method:'POST',headers:{Cookie:sessionCookie,'X-Requested-With':'XMLHttpRequest'}});
    assert.equal(logoutResponse.status,204);
    assert.match(logoutResponse.headers.get('set-cookie'),/Max-Age=0/);
    assert.equal((await originalFetch(base+'/auth/session',{headers:{Cookie:sessionCookie}})).status,401);
  });
  await t.test('email delivery failure leaves an unverified account recoverable',async()=>{
    const workingFetch=global.fetch;
    global.fetch=(url,options) => String(url)==='https://api.resend.com/emails'
      ? Promise.resolve(new Response('{}',{status:503})) : workingFetch(url,options);
    try {
      const signup=await request('/auth/signup',{method:'POST',auth:null,body:{
        businessName:'Email recovery test',email:'mail-failure@example.test',password:'mail-failure-pass',
      }});
      assert.equal(signup.status,503);
      assert.match(signup.data.error,/Account created/);
      const generic=await request('/auth/resend-verification',{method:'POST',auth:null,body:{email:'mail-failure@example.test'}});
      const unknown=await request('/auth/resend-verification',{method:'POST',auth:null,body:{email:'nobody@example.test'}});
      assert.deepEqual(generic.data,unknown.data);
      assert.equal((await pool.query("SELECT count(*)::int n FROM auth_tokens t JOIN users u ON u.id=t.user_id WHERE u.email='mail-failure@example.test'")).rows[0].n,0);
    } finally { global.fetch=workingFetch; }
    assert.equal((await request('/auth/resend-verification',{method:'POST',auth:null,body:{email:'mail-failure@example.test'}})).status,200);
    assert.equal((await verifyFromEmail('mail-failure@example.test')).status,200);
  });
});
