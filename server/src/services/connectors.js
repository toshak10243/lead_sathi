import { z } from 'zod';
import { decryptToken } from './crypto.js';
import { q } from '../db.js';
import { requestJson } from './webhook-http.js';

export const CONNECTORS = [
  {id:'webhook',name:'Custom webhook / Make / Zapier / n8n',mode:'automation',description:'Send standard leads to an automation or custom CRM receiver.'},
  {id:'nivaas',name:'Nivaas',mode:'direct',description:'Compatible with the existing Nivaas lead bridge.'},
  {id:'hubspot',name:'HubSpot contacts',mode:'direct',description:'Search, create and update contacts using a private app token. Read/write contact scopes required.'},
  {id:'custom_api',name:'Custom CRM API',mode:'api',description:'Map fields to a JSON API; use the returned record ID for later updates.'},
  {id:'zoho',name:'Zoho via automation',mode:'automation',description:'Use a Make, Zapier, n8n or custom Zoho workflow webhook. No native OAuth connector.'},
  {id:'sheets',name:'Google Sheets via automation',mode:'automation',description:'Your automation writes or updates rows; a spreadsheet link alone cannot receive leads.'},
];
export const SOURCES = ['id','name','first_name','last_name','phone','email','channel','tag','summary','business','budget','city','requirement','project','location','timeline','visit','config','purpose','capacity','bill','roof'];
const path = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/).max(150).refine(v => !v.split('.').some(k=>['__proto__','prototype','constructor'].includes(k)), 'Unsafe field path');
export const connectionSchema = z.object({
  connector:z.enum(['webhook','nivaas','hubspot','custom_api','zoho','sheets']),
  enabled:z.boolean().default(true), url:z.string().trim().max(2048).default(''),
  update_url:z.string().trim().max(2048).default(''), test_url:z.string().trim().max(2048).default(''),
  auth_type:z.enum(['none','bearer','api_key']).default('none'),
  auth_header:z.string().regex(/^[A-Za-z][A-Za-z0-9-]*$/).max(80).default('X-API-Key').refine(v=>!['host','content-length','connection','transfer-encoding','content-type','idempotency-key','x-leadsathi-event-id'].includes(v.toLowerCase()),'Reserved authentication header'),
  field_mapping:z.record(z.string(),path).default({}).refine(v=>Object.keys(v).every(k=>SOURCES.includes(k)), 'Unknown source field').refine(v=>{const paths=Object.values(v);return paths.every((p,i)=>paths.every((other,j)=>i===j|| (p!==other&&!p.startsWith(other+'.')&&!other.startsWith(p+'.'))));},'Destination fields must be unique and must not overlap'),
  body_root:z.union([z.literal(''),path]).default(''),
  id_path:path.default('id'), duplicate_key:z.enum(['phone','conversation_id']).default('phone'),
  duplicate_action:z.enum(['update','skip']).default('update'),
}).refine(c=>c.connector!=='hubspot'||c.duplicate_key==='phone','HubSpot contacts are matched by phone').refine(c=>c.connector!=='hubspot'||Object.values(c.field_mapping).every(p=>!p.includes('.')),'HubSpot mappings require flat internal property names').transform(c=>c.connector==='hubspot'?{...c,auth_type:'bearer'}:c);

export function standardLead(payload) {
  const l=payload.lead, f=l.lead_fields||{}, parts=(l.name||'').trim().split(/\s+/);
  return {id:l.id,name:l.name||'',first_name:parts[0]||'',last_name:parts.slice(1).join(' '),phone:l.phone||'',email:f.email||'',
    channel:l.channel_type,tag:l.tag,summary:l.summary||'',business:payload.business||'',...Object.fromEntries(SOURCES.filter(k=>!['id','name','phone','channel','tag','summary','business','first_name','last_name'].includes(k)).map(k=>[k,f[k]||(k==='requirement'?f.need:'')||'']))};
}
export function setPath(object,path,value) {
  const parts=path.split('.');let target=object;
  for(const key of parts.slice(0,-1)) target=target[key] ||= {};
  target[parts.at(-1)]=value;
}
export function getPath(object,path) { return path.split('.').reduce((v,k)=>v?.[k],object); }
export function mappedFields(config,payload) {
  const lead=standardLead(payload), result={};
  const mapping=Object.keys(config.field_mapping).length ? config.field_mapping : Object.fromEntries(SOURCES.map(k=>[k,k]));
  for(const [source,destination] of Object.entries(mapping)) if(lead[source] !== '' && lead[source] != null) setPath(result,destination,lead[source]);
  return result;
}
export function connectionTarget(config) { return config.connector==='hubspot' ? 'https://api.hubapi.com/crm/v3/objects/contacts' : config.url; }
export async function loadConnection(businessId,db={query:q}) {
  const {rows:[row]}=await db.query('SELECT * FROM crm_connections WHERE business_id=$1',[businessId]);
  if(row) return {...row,config:connectionSchema.parse(row.config)};
  const {rows:[business]}=await db.query('SELECT settings FROM businesses WHERE id=$1',[businessId]);
  const legacy=business?.settings?.integrations||{};
  return {version:0,auth_secret:null,config:connectionSchema.parse({connector:legacy.crm==='nivaas'?'nivaas':'webhook',url:legacy.webhook_url||''})};
}
export function authHeaders(connection) {
  const {config}=connection;
  if(config.auth_type==='none' && config.connector!=='hubspot') return {};
  const token=decryptToken(connection.auth_secret);
  if(!token) throw new Error('CRM authentication is missing. Save a new credential.');
  return {[config.auth_type==='api_key' && config.connector!=='hubspot'?config.auth_header:'Authorization']:config.auth_type==='api_key' && config.connector!=='hubspot'?token:`Bearer ${token}`};
}
export function dedupeKey(config,payload) {
  return config.duplicate_key==='phone'?payload.lead.phone.replace(/\D/g,''):payload.lead.id;
}

export async function deliverConnector(connection,payload,eventId,remoteId,transport=requestJson) {
  const {config}=connection,headers=authHeaders(connection),fields=mappedFields(config,payload);
  if(config.connector==='hubspot') {
    let id=remoteId;
    if(!id) {
      const phone=payload.lead.phone;
      const result=await transport('https://api.hubapi.com/crm/v3/objects/contacts/search',{method:'POST',headers,body:{filterGroups:[{filters:[{propertyName:'phone',operator:'EQ',value:phone}]}],limit:2},eventId});
      if((result.data.results||[]).length>1) throw new Error('CRM has multiple matching contacts. Merge duplicates before retrying.');
      id=result.data.results?.[0]?.id;
    }
    if(id && config.duplicate_action==='skip') return {status:200,leadId:String(id),skipped:true};
    const properties=Object.keys(config.field_mapping).length?fields:{firstname:standardLead(payload).first_name||'Customer',lastname:standardLead(payload).last_name,phone:payload.lead.phone};
    const result=await transport(connectionTarget(config)+(id?'/'+encodeURIComponent(id):''),{method:id?'PATCH':'POST',headers,body:{properties},eventId});
    if(!result.data.id) throw new Error('CRM response is missing the contact ID.');
    return {status:result.status,leadId:String(result.data.id)};
  }
  if(config.connector==='custom_api') {
    if(remoteId && config.duplicate_action==='skip') return {status:200,leadId:remoteId,skipped:true};
    if(remoteId && !config.update_url) throw new Error('CRM update URL is required for repeat updates.');
    const body={}; if(config.body_root) setPath(body,config.body_root,fields);else Object.assign(body,fields);
    const url=remoteId?config.update_url.replace('{id}',encodeURIComponent(remoteId)):config.url;
    const result=await transport(url,{method:remoteId?'PATCH':'POST',headers,body,eventId});
    const id=getPath(result.data,config.id_path)||remoteId;
    if(!id || !['string','number'].includes(typeof id)) throw new Error('CRM response is missing its record ID. Check the response ID path.');
    return {status:result.status,leadId:String(id)};
  }
  if(remoteId && config.duplicate_action==='skip') return {status:200,leadId:remoteId,skipped:true};
  const body={...payload,schema_version:'1.0',dedupe_key:dedupeKey(config,payload),duplicate_action:config.duplicate_action,
    ...(Object.keys(config.field_mapping).length?{mapped_fields:fields}:{})};
  const result=await transport(config.url,{method:'POST',headers,body,eventId});
  return {status:result.status,leadId:result.data.lead_id?String(result.data.lead_id):null};
}

export async function checkConnection(connection,transport=requestJson) {
  authHeaders(connection);
  const url=connection.config.connector==='hubspot'?connectionTarget(connection.config)+'?limit=1':connection.config.test_url;
  if(!url) return {remote_tested:false,message:'Configuration valid. Send an existing lead below to verify CRM acceptance.'};
  await transport(url,{method:'GET',headers:authHeaders(connection)});
  return {remote_tested:true,message:'Read-only connection test passed. Lead delivery is verified separately.'};
}
