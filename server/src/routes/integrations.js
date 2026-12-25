import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { Router } from '../middleware/router.js';
import { requireAuth, requireOwner } from './auth.js';
import { one, many, q, withTransaction } from '../db.js';
import { config as appConfig } from '../config.js';
import { encryptToken, decryptToken } from '../services/crypto.js';
import { CONNECTORS,SOURCES,connectionSchema,loadConnection,connectionTarget,checkConnection,mappedFields } from '../services/connectors.js';
import { webhookTarget } from '../services/webhook-http.js';
import { publish } from '../services/events.js';

export const integrations = Router();
integrations.use(requireAuth,requireOwner);
function metadata(row) {
  return {config:row.config,version:row.version,has_credential:!!row.auth_secret,callback_enabled:!!row.callback_secret,
    callback_url:`${appConfig.publicUrl}/webhooks/crm/${row.business_id}`,last_test_at:row.last_test_at||null,last_test_ok:row.last_test_ok??null};
}
integrations.get('/connection',async(req,res)=>{
  const row=await loadConnection(req.businessId);
  res.json({...metadata({...row,business_id:req.businessId}),connectors:CONNECTORS,sources:SOURCES});
});
const saveSchema=z.object({config:connectionSchema,credential:z.string().max(8192).refine(v=>!/[\r\n\x00]/.test(v)&&!v.startsWith('enc::'),'Invalid credential').optional(),clear_credential:z.boolean().default(false)});
integrations.put('/connection',async(req,res)=>{
  const parsed=saveSchema.safeParse(req.body);
  if(!parsed.success) return res.status(400).json({error:parsed.error.issues.map(i=>i.message).join(', ')});
  const {config,credential,clear_credential}=parsed.data;
  const target=connectionTarget(config);
  if(config.enabled && !target) return res.status(400).json({error:'Enter the CRM receiver URL.'});
  try {
    if(target) await webhookTarget(target);
    for(const value of [config.update_url,config.test_url]) if(value) {
      await webhookTarget(value.replace('{id}','example'));
      if(new URL(value.replace('{id}','example')).origin!==new URL(target).origin) throw new Error('CRM test and update URLs must use the same origin as the receiver.');
    }
  } catch(e) {return res.status(400).json({error:/^CRM |^Webhook |^Enter a valid/.test(e.message)?e.message:'Could not validate the CRM destination.'});}
  if(config.connector==='custom_api' && config.duplicate_action==='update' && !config.update_url.includes('{id}')) return res.status(400).json({error:'Custom API updates require an update URL containing {id}.'});
  const old=await loadConnection(req.businessId);
  const origin=value=>{try{return new URL(value).origin;}catch{return '';}};
  const originChanged=origin(connectionTarget(old.config))!==origin(target);
  const connectorChanged=old.config.connector!==config.connector;
  let secret=clear_credential?null:old.auth_secret;
  if(credential) secret=encryptToken(credential);
  if((originChanged||connectorChanged) && !credential) secret=null;
  if(config.enabled && (config.connector==='hubspot'||config.auth_type!=='none') && !secret) return res.status(400).json({error:'Enter a credential for this CRM destination.'});
  const row=await one(`INSERT INTO crm_connections(business_id,config,auth_secret) VALUES ($1,$2,$3)
    ON CONFLICT(business_id) DO UPDATE SET config=EXCLUDED.config,auth_secret=EXCLUDED.auth_secret,
    version=crm_connections.version+CASE WHEN (crm_connections.config-'enabled') IS DISTINCT FROM (EXCLUDED.config-'enabled') OR crm_connections.auth_secret IS DISTINCT FROM EXCLUDED.auth_secret THEN 1 ELSE 0 END,
    updated_at=now(),last_test_at=NULL,last_test_ok=NULL RETURNING *`,[req.businessId,config,secret]);
  res.json(metadata(row));
});
integrations.post('/preview',async(req,res)=>{
  const parsed=connectionSchema.safeParse(req.body?.config);
  if(!parsed.success) return res.status(400).json({error:parsed.error.issues.map(i=>i.message).join(', ')});
  const payload={event:'hot_lead',business:'Example business',lead:{id:'example-conversation',name:'Example Customer',phone:'919999999999',channel_type:'website',tag:'hot',summary:'Example inquiry',lead_fields:{budget:'Example budget',city:'Example city',visit:'2026-12-01T15:00:00+05:30'}}};
  res.json({connector:parsed.data.connector,mapped_fields:mappedFields(parsed.data,payload),note:'Preview only. No data was sent to a CRM.'});
});
integrations.post('/connection/test' ,async(req,res)=>{
  const connection=await loadConnection(req.businessId);
  if(!connection.config.enabled || !connectionTarget(connection.config)) return res.status(400).json({error:'Save an enabled connection first.'});
  try {
    const result=await checkConnection(connection);
    await q('UPDATE crm_connections SET last_test_at=now(),last_test_ok=$2 WHERE business_id=$1',[req.businessId,result.remote_tested?true:null]);
    res.json(result);
  } catch {
    await q('UPDATE crm_connections SET last_test_at=now(),last_test_ok=false WHERE business_id=$1',[req.businessId]);
    res.status(502).json({error:'CRM connection test failed. Check the token, scopes, destination and test URL.'});
  }
});
integrations.post('/connection/callback-secret',async(req,res)=>{
  const row=await one('SELECT business_id FROM crm_connections WHERE business_id=$1',[req.businessId]);
  if(!row) return res.status(400).json({error:'Save a connector first.'});
  const secret=randomBytes(32).toString('hex');
  await q('UPDATE crm_connections SET callback_secret=$2 WHERE business_id=$1',[req.businessId,encryptToken(secret)]);
  res.json({secret,callback_url:`${appConfig.publicUrl}/webhooks/crm/${req.businessId}`});
});
integrations.get('/catalog',async(req,res)=>res.json(await many('SELECT external_id,content,updated_at FROM crm_catalog WHERE business_id=$1 ORDER BY updated_at DESC LIMIT 200',[req.businessId])));
integrations.get('/callback-events',async(req,res)=>res.json(await many('SELECT event_id,kind,created_at FROM crm_callback_events WHERE business_id=$1 ORDER BY created_at DESC LIMIT 30',[req.businessId])));

const itemSchema=z.object({id:z.string().min(1).max(150),name:z.string().min(1).max(200),description:z.string().max(3000).default(''),price:z.string().max(200).default(''),availability:z.string().max(200).default(''),location:z.string().max(300).default(''),url:z.string().url().max(2048).refine(v=>v.startsWith('https://'),'Catalog links must use HTTPS').optional(),active:z.boolean().default(true)});
const callbackSchema=z.discriminatedUnion('type',[
  z.object({event_id:z.string().min(1).max(150),type:z.literal('lead.updated'),conversation_id:z.string().uuid(),data:z.object({stage:z.enum(['new','contacted','qualified','visit_scheduled','visit_done','negotiation','booked','lost','opted_out']).optional(),assigned_to:z.string().max(200).optional(),remote_id:z.string().max(200).optional()}).refine(v=>Object.keys(v).length>0,'Include a lead update')}),
  z.object({event_id:z.string().min(1).max(150),type:z.literal('catalog.upsert'),items:z.array(itemSchema).min(1).max(200)}),
]);
export const crmCallbacks=Router();
crmCallbacks.post('/:businessId',async(req,res)=>{
  if(!z.string().uuid().safeParse(req.params.businessId).success) return res.sendStatus(404);
  const connection=await one('SELECT config,callback_secret FROM crm_connections WHERE business_id=$1',[req.params.businessId]);
  if(!connection?.config.enabled || !connection.callback_secret) return res.sendStatus(401);
  const timestamp=req.get('x-leadsathi-timestamp')||'',signature=req.get('x-leadsathi-signature')||'';
  const secret=decryptToken(connection.callback_secret);
  if(!secret || !/^\d{10}$/.test(timestamp) || Math.abs(Date.now()/1000-Number(timestamp))>300) return res.sendStatus(401);
  const expected=createHmac('sha256',secret).update(timestamp+'.').update(req.rawBody||Buffer.alloc(0)).digest('hex');
  if(!/^[a-f0-9]{64}$/.test(signature)||!timingSafeEqual(Buffer.from(signature),Buffer.from(expected))) return res.sendStatus(401);
  const parsed=callbackSchema.safeParse(req.body);
  if(!parsed.success) return res.status(400).json({error:'Invalid CRM callback payload.'});
  const body=parsed.data,businessId=req.params.businessId;
  const result=await withTransaction(async db=>{
    const inserted=await db.query('INSERT INTO crm_callback_events(business_id,event_id,kind) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING event_id',[businessId,body.event_id,body.type]);
    if(!inserted.rowCount) return {duplicate:true};
    if(body.type==='lead.updated') {
      const terminal=['booked','lost','opted_out'].includes(body.data.stage);
      const updated=await db.query(`UPDATE conversations SET crm_state=crm_state||$3::jsonb,
        ai_enabled=CASE WHEN $4 THEN false ELSE ai_enabled END, automation_version=automation_version+CASE WHEN $4 THEN 1 ELSE 0 END,
        reminder_steps=CASE WHEN $4 THEN '{}' ELSE reminder_steps END,
        sales_due_at=CASE WHEN $4 THEN NULL ELSE sales_due_at END,
        tag=CASE WHEN $5 IN ('lost','opted_out') THEN 'cold' ELSE tag END WHERE id=$1 AND business_id=$2 RETURNING id`,
        [body.conversation_id,businessId,JSON.stringify({...body.data,updated_at:new Date().toISOString()}),terminal,body.data.stage||'']);
      if(!updated.rowCount) {const err=new Error('Conversation not found');err.status=404;throw err;}
    } else {
      for(const item of body.items) await db.query(`INSERT INTO crm_catalog(business_id,external_id,content) VALUES ($1,$2,$3)
        ON CONFLICT(business_id,external_id) DO UPDATE SET content=EXCLUDED.content,updated_at=now()`,[businessId,item.id,item]);
    }
    return {accepted:true};
  });
  if(body.type==='lead.updated' && !result.duplicate) publish(businessId,'conversation',{conversationId:body.conversation_id});
  res.json({ok:true,...result});
});
