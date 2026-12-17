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
let pool, server, crm, agent, base, token, businessId, userId;
const originalFetch = global.fetch;
let aiResponse = {reply:'Please share your budget.',lead:{},tag:'warm',summary:'Inquiry',owner_alert:''};
let blockGeneration;
before(async () => {
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${schema}`);
  process.env.PGOPTIONS = `-c search_path=${schema},public`;
  process.env.NODE_ENV='test'; process.env.PORT='0';
  process.env.GEMINI_API_KEY='test-key-never-sent-outside'; process.env.ANTHROPIC_API_KEY='';
  global.fetch = async (url,options) => {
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
});
after(async () => {
  global.fetch=originalFetch;
  if(server) { server.closeAllConnections(); await new Promise(resolve=>server.close(resolve)); }
  if(pool) await pool.end();
  if(admin._connected) { await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await admin.end(); }
});
async function request(path,{method='GET',body,auth=token}={}) {
  const res=await originalFetch(base+path,{method,headers:{'Content-Type':'application/json',...(auth?{Authorization:`Bearer ${auth}`}:{})},body:body?JSON.stringify(body):undefined});
  const data=await res.json().catch(()=>null);
  return {status:res.status,data};
}
test('sales pilot reliability',async t => {
  await t.test('startup, ready probe and validation return controlled responses',async()=>{
    assert.equal((await request('/readyz')).status,200);
    const bad=await request('/auth/login',{method:'POST',body:{email:'bad',password:''}});
    assert.equal(bad.status,400); assert.match(bad.data.error,/Validation/);
  });
  await t.test('signup keeps phone and creates all business records',async()=>{
    const result=await request('/auth/signup',{method:'POST',body:{businessName:'Pilot Builder',name:'',email:'owner@example.test',password:'test-pass-123',phone:'919876543210',industry:'real estate'}});
    assert.equal(result.status,200); token=result.data.token; userId=result.data.user.id;
    const me=await request('/api/me'); businessId=me.data.business.id;
    assert.equal(me.data.business.owner_phone,'919876543210');
    assert.equal(me.data.setup.knowledge,false);
    await pool.query("UPDATE businesses SET settings=$2 WHERE id=$1",[businessId,{ai:{reply_delay_sec:0},integrations:{webhook_url:'https://crm.example/bridge'}}]);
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
    assert.equal((await request(`/api/integrations/deliveries/${terminal.id}/retry`,{method:'POST'})).status,200);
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
  await t.test('staff cannot change integration, cannot see another business history; removed access is rejected',async()=>{
    const member=await request('/api/team',{method:'POST',body:{email:'staff@example.test',password:'staff-pass-123',name:'Staff'}});
    const login=await request('/auth/login',{method:'POST',body:{email:'staff@example.test',password:'staff-pass-123'}});
    assert.equal((await request('/api/settings',{method:'PUT',body:{name:'Wrong'},auth:login.data.token})).status,403);
    assert.equal((await request('/api/integrations/deliveries',{auth:login.data.token})).status,403);
    await request(`/api/team/${member.data.id}`,{method:'DELETE'});
    assert.equal((await request('/api/me',{auth:login.data.token})).status,401);
    const another=await request('/auth/signup',{method:'POST',body:{businessName:'Other',email:'other@example.test',password:'other-pass-123'}});
    assert.deepEqual((await request('/api/integrations/deliveries',{auth:another.data.token})).data,[]);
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
  await t.test('invalid settings and private webhook URLs cannot be saved',async()=>{
    assert.equal((await request('/api/settings',{method:'PUT',body:{settings:{ai:{max_ai_replies:-1}}}})).status,400);
    assert.equal((await request('/api/settings',{method:'PUT',body:{settings:{integrations:{webhook_url:'https://127.0.0.1/private'}}}})).status,400);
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
});
