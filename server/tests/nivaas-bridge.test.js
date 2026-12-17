import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import pg from 'pg';
import express from 'express';
import 'dotenv/config';

const source = new URL('../../../nivaas/server/src/routes/public.js',import.meta.url);
test('Nivaas receiver corrects placeholder name and records one pending visit', { skip: !existsSync(source) }, async () => {
  const schema='nv_bridge_test_'+randomUUID().replaceAll('-','');
  const admin=new pg.Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:4000});
  let pool,server;
  try {
    await admin.connect(); await admin.query(`CREATE SCHEMA ${schema}`);
    process.env.PGOPTIONS=`-c search_path=${schema},public`;
    ({pool}=await import('../../../nivaas/server/src/db.js'));
    await pool.query(await fs.readFile(new URL('../../../nivaas/server/db/schema.sql',import.meta.url),'utf8'));
    const {default:router}=await import(source);
    const app=express();app.use(express.json());app.use(router);
    app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
    server=app.listen(0,'127.0.0.1'); await new Promise(resolve=>server.once('listening',resolve));
    const org=(await pool.query("INSERT INTO orgs(name) VALUES ('Isolated bridge test') RETURNING id,bridge_secret")).rows[0];
    const url=`http://127.0.0.1:${server.address().port}/bridge/leadsathi/${org.id}?secret=${org.bridge_secret}`;
    const send=async body=>{
      const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      const data=await res.json(); assert.equal(res.status,200,JSON.stringify(data)); return data;
    };
    const payload={event:'hot_lead',lead:{id:randomUUID(),name:'Test customer',phone:'9876543210',tag:'hot',summary:'Interested buyer',lead_fields:{budget:'₹80 L'}}};
    const result=await send(payload);
    payload.lead.name='Toshak';payload.lead.lead_fields.visit=new Date(Date.now()+86400e3).toISOString();
    await send(payload);await send(payload);
    const lead=(await pool.query('SELECT name,stage FROM leads WHERE id=$1',[result.lead_id])).rows[0];
    assert.equal(lead.name,'Toshak');assert.equal(lead.stage,'visit_scheduled');
    const visits=(await pool.query('SELECT status FROM site_visits WHERE lead_id=$1',[result.lead_id])).rows;
    assert.equal(visits.length,1);assert.equal(visits[0].status,'scheduled');
    assert.equal((await pool.query('SELECT count(*)::int n FROM leads')).rows[0].n,1);
  } finally {
    if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
    if(pool) await pool.end();
    if(admin._connected){await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await admin.end();}
  }
});
