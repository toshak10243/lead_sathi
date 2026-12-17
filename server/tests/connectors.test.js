import test from 'node:test';
import assert from 'node:assert/strict';
import { connectionSchema,mappedFields,deliverConnector,checkConnection } from '../src/services/connectors.js';
import { encryptToken } from '../src/services/crypto.js';

const payload={business:'Example',lead:{id:'conversation-1',name:'Toshak Sharma',phone:'919876543210',tag:'hot',channel_type:'website',summary:'Qualified inquiry',lead_fields:{budget:'80 lakh',email:'test@example.test'}}};
const connection=config=>({config:connectionSchema.parse(config),auth_secret:encryptToken('fake-test-credential')});
test('field mapping supports nested safe paths and rejects collisions/prototype paths',()=>{
  const c=connection({connector:'custom_api',field_mapping:{name:'customer.full_name',phone:'customer.phone',budget:'budget'}});
  assert.deepEqual(mappedFields(c.config,payload),{customer:{full_name:'Toshak Sharma',phone:'919876543210'},budget:'80 lakh'});
  for(const mapping of [{name:'__proto__.polluted'},{name:'customer',phone:'customer.phone'},{name:'same',phone:'same'}]) assert.equal(connectionSchema.safeParse({connector:'webhook',field_mapping:mapping}).success,false);
  assert.equal({}.polluted,undefined);
});
test('HubSpot searches by phone then creates or patches a remembered contact',async()=>{
  const c=connection({connector:'hubspot',auth_type:'bearer'}),calls=[];
  const send=async(url,options)=>{calls.push({url,...options});return url.endsWith('/search')?{status:200,data:{results:[]}}:{status:201,data:{id:'123'}};};
  const first=await deliverConnector(c,payload,'event-1',null,send);
  assert.equal(first.leadId,'123');assert.equal(calls[0].body.filterGroups[0].filters[0].value,payload.lead.phone);
  assert.equal(calls[1].body.properties.firstname,'Toshak');assert.equal(calls[1].headers.Authorization,'Bearer fake-test-credential');
  calls.length=0;await deliverConnector(c,payload,'event-2','123',send);
  assert.equal(calls.length,1);assert.equal(calls[0].method,'PATCH');assert.match(calls[0].url,/contacts\/123$/);
});
test('HubSpot duplicate skip and multiple-match protection prevent unintended writes',async()=>{
  const c=connection({connector:'hubspot',duplicate_action:'skip'});let calls=0;
  const result=await deliverConnector(c,payload,'event',null,async()=>{calls++;return{status:200,data:{results:[{id:'existing'}]}};});
  assert.equal(calls,1);assert.equal(result.skipped,true);
  await assert.rejects(deliverConnector(c,payload,'event',null,async()=>({status:200,data:{results:[{id:'1'},{id:'2'}]}})),/multiple/);
});
test('custom API wraps mapped fields, extracts IDs and updates using encoded record ID',async()=>{
  const c=connection({connector:'custom_api',url:'https://crm.example/leads',update_url:'https://crm.example/leads/{id}',auth_type:'api_key',auth_header:'X-Key',body_root:'data',id_path:'result.id',field_mapping:{name:'full_name',phone:'phone'}});
  const calls=[];const send=async(url,options)=>{calls.push({url,...options});return{status:200,data:{result:{id:'record/1'}}};};
  assert.equal((await deliverConnector(c,payload,'event',null,send)).leadId,'record/1');
  assert.deepEqual(calls[0].body,{data:{full_name:'Toshak Sharma',phone:'919876543210'}});assert.equal(calls[0].headers['X-Key'],'fake-test-credential');
  await deliverConnector(c,payload,'event-2','record/1',send);assert.match(calls[1].url,/record%2F1$/);assert.equal(calls[1].method,'PATCH');
});
test('webhooks preserve Nivaas envelope and transmit mapping and dedupe policy',async()=>{
  const c=connection({connector:'nivaas',url:'https://example.test/bridge',field_mapping:{budget:'Budget'},duplicate_action:'skip'});let sent;
  await deliverConnector(c,payload,'event',null,async(url,options)=>{sent=options.body;return{status:200,data:{lead_id:'n1'}};});
  assert.equal(sent.lead,payload.lead);assert.equal(sent.dedupe_key,payload.lead.phone);assert.equal(sent.duplicate_action,'skip');assert.deepEqual(sent.mapped_fields,{Budget:'80 lakh'});
});
test('connection test never creates a lead and does not claim an untested remote connection',async()=>{
  const generic=connection({connector:'webhook',url:'https://example.test/hook'});
  const r=await checkConnection(generic,async()=>{throw new Error('Must not send')});assert.equal(r.remote_tested,false);
  const hubspot=connection({connector:'hubspot'});let method;
  assert.equal((await checkConnection(hubspot,async(url,options)=>{method=options.method;return{status:200,data:{}}})).remote_tested,true);
  assert.equal(method,'GET');
});
