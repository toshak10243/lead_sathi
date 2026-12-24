import 'dotenv/config';
import pg from 'pg';
import {readdir,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const env=process.env;
function check(name,ok,required=true){
  console.log(`[${ok?'PASS':required?'BLOCKED':'REVIEW'}] ${name}`);
  if(!ok&&required)process.exitCode=1;
}
function https(value){
  try{
    const url=new URL(value);
    return url.protocol==='https:'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  }catch{return false}
}
check('Production mode',env.NODE_ENV==='production');
check('API HTTPS URL',https(env.PUBLIC_URL));
check('Dashboard HTTPS URL',https(env.CLIENT_URL));
check('Explicit JWT secret meets startup requirements',env.JWT_SECRET?.length>=32&&!/dev-secret|change-this/.test(env.JWT_SECRET));
check('Signup email sender configured',env.RESEND_API_KEY&&env.EMAIL_FROM);
check('AI provider key configured',env.GEMINI_API_KEY||env.ANTHROPIC_API_KEY);
check('Meta onboarding configuration',env.META_APP_ID&&env.META_APP_SECRET&&env.META_WA_CONFIG_ID,false);
check('Media storage configuration',env.SUPABASE_URL&&env.SUPABASE_SERVICE_ROLE_KEY,false);
let rates;
try{rates=JSON.parse(env.AI_RATES_USD_PER_MILLION||'{}')}catch{}
for(const provider of ['GEMINI','ANTHROPIC']){
  if(!env[provider+'_API_KEY'])continue;
  const rate=rates?.[provider.toLowerCase()+':'+env[provider+'_MODEL']];
  check(provider+' explicit model and token rates',env[provider+'_MODEL']&&
    [rate?.input,rate?.output].every(n=>Number.isFinite(n)&&n>=0),false);
}
if(!env.DATABASE_URL)check('Database URL configured',false);
else{
  let client;
  try{
    client=new pg.Client({connectionString:env.DATABASE_URL,connectionTimeoutMillis:5000,statement_timeout:5000});
    await client.connect();
    const dir=new URL('../db/migrations/',import.meta.url);
    const files=(await readdir(dir)).filter(f=>/^\d{4}_.*\.sql$/.test(f));
    const {rows}=await client.query('SELECT version,checksum FROM schema_migrations');
    const applied=new Map(rows.map(row=>[row.version,row.checksum]));
    let current=files.length>0&&files.length===rows.length;
    for(const file of files){
      const hash=createHash('sha256').update(await readFile(new URL(file,dir))).digest('hex');
      if(hash!==applied.get(file.slice(0,4)))current=false;
    }
    check('Connected database matches release migrations',current);
  }catch{check('Database and migration ledger readable',false)}
  finally{await client?.end().catch(()=>{})}
}
